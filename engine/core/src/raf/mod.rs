//! RAF (Fujifilm RAW) image decoder.
//!
//! ## File structure
//!
//! 1. 108-byte container header (magic, camera model, offsets)
//! 2. JPEG preview with EXIF
//! 3. CFA header (Fujifilm TLV: raw/output dims, crop offsets, CFA pattern)
//! 4. CFA data section — a TIFF with Fujifilm tags (0xF001–0xF014)
//!    pointing to the pixel strip; besides the frame's size, bit depth,
//!    strip, black levels (0xF00A) and as-shot white balance (0xF00D), its
//!    0xF000 sub-IFD may hold the lens tables (0xF00B, 0xF00F, 0xF010) that
//!    `lens` turns into the lens pass's radial curves
//!
//! ## Processing pipeline
//!
//! 1. Parse RAF container → offsets to sections, each checked to lie in
//!    the file (`read_container`; every reader goes through it)
//! 2. Parse CFA header (TLV) → 6×6 CFA pattern (present for X-Trans,
//!    absent for Bayer: the sensor is read from the file), crop offsets
//! 3. Parse CFA data TIFF → raw dims, strip offset/length, and the strip's
//!    layout (two-byte samples, 12- or 14-bit samples packed in 32-bit
//!    words, or compressed: `strip_layout`)
//! 4. Read pixel data, crop to output area
//! 5. Normalize, demosaic (X-Trans or Bayer), auto WB, gamma

pub mod base_curves;
pub mod film_looks;
pub mod compression;
pub mod develop;
pub mod standard_curve;
pub mod highlights;
pub mod lens;
mod markesteijn;
pub mod wb_presets;
pub mod xtrans;

use serde::{Deserialize, Serialize};

use crate::black_level::BlackLevels;
use crate::monochrome::Monochrome;
use crate::dng::color;
use crate::dng::tiff::TiffReader;
use crate::dng::demosaic;

/// Which demosaic algorithm `read_raf_opts` uses for X-Trans sensors.
#[derive(Clone, Copy, PartialEq, Debug, Serialize, Deserialize)]
pub enum DemosaicMode {
    /// Full Markesteijn multi-pass (production quality).
    Markesteijn,
    /// Nearest-same-colour lookup, phase-faithful but deliberately dumb.
    /// Used only for the demosaic-localisation experiment.
    Nearest,
}

/// Decode options for `read_raf_opts`.
#[derive(Clone, Copy)]
pub struct RafDecodeOpts {
    pub demosaic: DemosaicMode,
    /// Whether to apply the post-demosaic chroma denoise.
    pub denoise: bool,
}

impl Default for RafDecodeOpts {
    fn default() -> Self {
        Self { demosaic: DemosaicMode::Markesteijn, denoise: true }
    }
}

/// EXIF and Fujifilm makernote metadata extracted from the embedded JPEG preview.
#[derive(Debug, Clone, Default)]
pub struct RafExifInfo {
    /// EXIF orientation tag (0x0112). Defaults to 1 (no rotation) when absent.
    pub orientation: u16,
    /// Fujifilm FilmMode makernote tag (0x1401). None when absent or unreadable.
    pub film_mode: Option<u16>,
    /// Fujifilm WhiteBalance makernote tag (0x1002). None when absent or unreadable.
    pub white_balance: Option<u16>,
    /// Fujifilm DynamicRange makernote tag (0x1400). None when absent or unreadable.
    pub dynamic_range: Option<u16>,
    /// The makernote tag 0x1003, which holds the colour setting and says
    /// when the camera shot in monochrome ([`monochrome_for_colour_tag`]).
    /// None when absent or unreadable.
    pub colour_mode: Option<u16>,
}

/// The monochrome mode the makernote tag 0x1003 records, for the values
/// the camera writes for its monochrome modes: 0x300 and 0x500 plain, then
/// each with a red (0x301, 0x501), yellow (0x302, 0x502) or green (0x303,
/// 0x503) filter, and 0x310 sepia. Every other value is a colour setting.
pub fn monochrome_for_colour_tag(value: u16) -> Option<Monochrome> {
    match value {
        0x300 | 0x500 => Some(Monochrome::Plain),
        0x301 | 0x501 => Some(Monochrome::RedFilter),
        0x302 | 0x502 => Some(Monochrome::YellowFilter),
        0x303 | 0x503 => Some(Monochrome::GreenFilter),
        0x310 => Some(Monochrome::Sepia),
        _ => None,
    }
}

pub struct RafImage {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<f32>,
    pub exif_info: RafExifInfo,
    pub debug_log: Vec<String>,
}

/// Every per-image decision the local render stage needs, settled once by
/// `prepare_raf` from the whole frame (CFA phase, white balance, camera
/// matrix, film simulation). Serializable so a worker rendering one band can
/// be handed exactly what the others use.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RafRenderParams {
    /// Mosaic dimensions — the cropped frame before EXIF orientation.
    pub width: u32,
    pub height: u32,
    /// 6×6 CFA (standard 0=R, 1=G, 2=B indices), phase-aligned to row 0.
    pub cfa: Vec<u8>,
    pub is_xtrans: bool,
    pub demosaic: DemosaicMode,
    pub denoise: bool,
    pub cam_to_srgb: [f32; 9],
    pub film_mode: Option<u16>,
    pub orientation: u16,
    /// The raw value at which the sensor clips, in raw units, which the
    /// mosaic's 1.0 stands for (before white balance). It is the bit
    /// depth's largest value: no RAF tag this decoder reads records a
    /// lower saturation. 0 in params written before it was recorded.
    #[serde(default)]
    pub white_level: u32,
    /// The level at which each channel (R, G, B) clips, in the units of the
    /// mosaic and of the linear renders (`develop::render_linear_band`,
    /// `develop::render_binned_linear`): linear camera RGB at the as-shot
    /// white balance, where the white level is 1.0 before that balance.
    /// A reconstructed value can lie above it. `None` in params written
    /// before it was recorded.
    #[serde(default)]
    pub clip_levels: Option<[f32; 3]>,
    /// What the linear renders need to reconstruct clipped channels
    /// (`highlights`), measured once over the whole frame so every band
    /// and the binned view use the same. `None` when nothing in the frame
    /// comes near its clip level, and in params written before it existed.
    #[serde(default)]
    pub highlight_chroma: Option<highlights::ChromaGrid>,
    /// The makernote's tag 0x1003 (`RafExifInfo::colour_mode`): whether,
    /// and how, the camera shot in monochrome ([`RafRenderParams::monochrome`]).
    /// `None` when absent, and in params written before it was recorded.
    #[serde(default)]
    pub colour_mode: Option<u16>,
}

impl RafRenderParams {
    /// The monochrome mode the camera shot in, if it did.
    pub fn monochrome(&self) -> Option<Monochrome> {
        self.colour_mode.and_then(monochrome_for_colour_tag)
    }

    /// Final (displayed) dimensions after EXIF orientation.
    pub fn oriented_size(&self) -> (u32, u32) {
        match self.orientation {
            5..=8 => (self.height, self.width),
            _ => (self.width, self.height),
        }
    }
}

/// Output of `prepare_raf`: the white-balanced mosaic (`width`×`height`
/// f32, row-major) plus the parameters to render it.
pub struct RafMosaic {
    pub params: RafRenderParams,
    pub mosaic: Vec<f32>,
    pub exif_info: RafExifInfo,
    pub debug_log: Vec<String>,
    /// The lens corrections the file's tables offer (`lens`), on the
    /// oriented frame; the develop chain's lens pass applies them, the
    /// baked decode (`read_raf`) does not.
    pub lens: Option<crate::lens::LensDescription>,
}

/// How far (in rows) any `render_rgb` output pixel reaches into the mosaic:
/// the demosaic (Markesteijn's for X-Trans, the Bayer one's is shorter), the
/// separable chroma median 1 and the unsharp mask 1.
pub const RENDER_REACH_ROWS: u32 = markesteijn::REACH as u32 + 1 + 1;

const _: () = assert!(demosaic::REACH <= markesteijn::REACH as u32);

/// Rows of mosaic context rendered above and below each band and then
/// discarded. At least `RENDER_REACH_ROWS`, so a band's output matches the
/// whole-frame render exactly, and a multiple of the 6-row CFA period, so
/// every band's source starts at CFA phase 0.
pub const BAND_HALO_ROWS: u32 = RENDER_REACH_ROWS.div_ceil(6) * 6;

/// Bands never get shorter than this (except a frame shorter than it), so
/// the halo stays a modest fraction of the rendered rows.
const MIN_BAND_ROWS: u32 = 96;

/// A horizontal slice `[y0, y1)` of the (unoriented) frame, rendered from
/// mosaic rows `[src_y0, src_y1)`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RafBand {
    pub y0: u32,
    pub y1: u32,
    pub src_y0: u32,
    pub src_y1: u32,
}

/// Split a `height`-row frame into at most `max_bands` bands of near-equal
/// height whose boundaries fall on the 6-row CFA period.
pub fn plan_bands(height: u32, max_bands: u32) -> Vec<RafBand> {
    let periods = height.div_ceil(6).max(1);
    let max_by_size = (height / MIN_BAND_ROWS).max(1);
    let count = max_bands.clamp(1, max_by_size).min(periods);
    (0..count)
        .map(|i| {
            let y0 = (periods * i / count * 6).min(height);
            let y1 = (periods * (i + 1) / count * 6).min(height);
            RafBand {
                y0,
                y1,
                src_y0: y0.saturating_sub(BAND_HALO_ROWS),
                src_y1: (y1 + BAND_HALO_ROWS).min(height),
            }
        })
        .collect()
}

/// A band for frame rows `[y0, y1)` or a few more: it starts on the 6-row
/// CFA period (at 0 when it would start inside the first halo), so its
/// source starts at CFA phase 0, and it carries `plan_bands`' halo. For
/// renders that need particular rows (a reduced frame's bands, `raw::scaled`)
/// rather than an even split of the frame.
pub fn band_for_rows(height: u32, y0: u32, y1: u32) -> RafBand {
    let y1 = y1.min(height);
    let y0 = if y0 <= BAND_HALO_ROWS { 0 } else { y0 / 6 * 6 };
    RafBand { y0, y1, src_y0: y0.saturating_sub(BAND_HALO_ROWS), src_y1: (y1 + BAND_HALO_ROWS).min(height) }
}

/// One rendered band, already EXIF-oriented, with its rectangle in the
/// final (oriented) image.
pub struct RafBandPixels {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    /// RGBA f32, `width`×`height`.
    pub pixels: Vec<f32>,
}

/// Render one band. `src` holds mosaic rows `[band.src_y0, band.src_y1)` of
/// the frame `prepare_raf` produced. The result is bit-identical to the
/// same rows of a whole-frame render.
pub fn render_band(src: &[f32], params: &RafRenderParams, band: RafBand) -> Result<RafBandPixels, String> {
    let w = params.width as usize;
    let src_h = check_band(src, params, band)?;
    let mut clamped = crate::decode::try_with_capacity(src.len()).ok_or(NO_MEMORY)?;
    clamped.extend_from_slice(src);
    let clamped = baked_mosaic(clamped);
    let rgb = render_rgb(&clamped, w, src_h, params)?;
    drop(clamped);
    orient_band(rgb, params, band, true)
}

/// The mosaic as the baked decode has always seen it: below black clamped
/// to 0. `prepare_raf` keeps what the file holds for the linear path, and
/// no sample there exceeds its channel's white-balance gain (samples are
/// capped at the white level), so this alone reproduces the old clamp of
/// every sample to 0..1 before white balance, bit for bit.
fn baked_mosaic(mut mosaic: Vec<f32>) -> Vec<f32> {
    for v in mosaic.iter_mut() {
        *v = v.max(0.0);
    }
    mosaic
}

/// Check that `src` holds exactly mosaic rows `[band.src_y0, band.src_y1)`
/// of a frame described by `params`, with the band inside it at CFA phase 0.
/// Returns the number of source rows.
fn check_band(src: &[f32], params: &RafRenderParams, band: RafBand) -> Result<usize, String> {
    let w = params.width as usize;
    let valid = band.src_y0.is_multiple_of(6)
        && band.src_y0 <= band.y0
        && band.y0 < band.y1
        && band.y1 <= band.src_y1
        && band.src_y1 <= params.height;
    if !valid {
        return Err(format!("Invalid RAF band {band:?} for a {}-row frame", params.height));
    }
    let src_h = (band.src_y1 - band.src_y0) as usize;
    if src.len() != w * src_h {
        return Err(format!("RAF band source has {} values, expected {}", src.len(), w * src_h));
    }
    Ok(src_h)
}

/// Cut the band's own rows out of `rgb` (rendered from the band's source
/// rows), convert to RGBA (clamped to 0..1 when `clamp`) and apply the EXIF
/// orientation, placing the result in the oriented image. Takes `rgb` by
/// value and frees it before orienting, to keep peak memory at one band.
fn orient_band(rgb: Vec<f32>, params: &RafRenderParams, band: RafBand, clamp: bool) -> Result<RafBandPixels, String> {
    let w = params.width as usize;
    let skip = (band.y0 - band.src_y0) as usize * w * 3;
    let take = (band.y1 - band.y0) as usize * w * 3;
    let rows = &rgb[skip..skip + take];
    let rgba = if clamp { rgb_to_rgba(rows) } else { rgb_to_rgba_unclamped(rows) }?;
    drop(rgb);

    let band_h = band.y1 - band.y0;
    let (ow, oh, pixels) = crate::orientation::try_apply_exif_orientation_owned(params.width, band_h, rgba, params.orientation)
        .ok_or(NO_MEMORY)?;
    let (x, y) = match params.orientation {
        3 | 4 => (0, params.height - band.y1),
        5 | 8 => (band.y0, 0),
        6 | 7 => (params.height - band.y1, 0),
        _ => (0, band.y0),
    };
    Ok(RafBandPixels { x, y, width: ow, height: oh, pixels })
}

/// The camera model and the as-shot white balance multipliers (`[R, 1, B]`,
/// tag 0xF00D) of a RAF, read from its headers without decoding pixels.
/// `None` for the multipliers when the file has no as-shot tag (the decode
/// then uses grey world).
pub fn read_wb_info(data: &[u8]) -> Result<(String, Option<[f32; 3]>), String> {
    let container = read_container(data)?;
    let meta = parse_cfa_tiff(container.cfa_section)?;
    Ok((container.model, meta.as_shot_wb))
}

/// `len` bytes of `data` from `offset`, or `None` when they are not all
/// in it. The sum is checked: on a 32-bit target a wrapped sum would
/// otherwise pass the bound and the slice would trap.
fn slice(data: &[u8], offset: usize, len: usize) -> Option<&[u8]> {
    data.get(offset..offset.checked_add(len)?)
}

/// A RAF's container, read once: the camera model and the header's three
/// sections, each checked to lie inside the file.
struct RafContainer<'a> {
    model: String,
    /// The embedded JPEG preview, when the header points at one inside the file.
    jpeg: Option<&'a [u8]>,
    /// The CFA header's records (`present` false when the file has none).
    header: CfaHeaderInfo,
    /// The CFA section: a TIFF whose 0xF000 sub-IFD describes the strip.
    cfa_section: &'a [u8],
}

fn read_container(data: &[u8]) -> Result<RafContainer<'_>, String> {
    if data.len() < 120 {
        return Err("File too small for RAF header".into());
    }
    if &data[0..16] != b"FUJIFILMCCD-RAW " {
        return Err("Not a Fujifilm RAF file (bad magic)".into());
    }
    let model = parse_camera_model(&data[28..60]);
    let section = |at: usize| (read_be_u32(data, at) as usize, read_be_u32(data, at + 4) as usize);
    let (jpeg_offset, jpeg_length) = section(84);
    let jpeg = if jpeg_offset > 0 && jpeg_length > 0 { slice(data, jpeg_offset, jpeg_length) } else { None };
    let (header_offset, header_length) = section(92);
    let header = match slice(data, header_offset, header_length).filter(|h| header_offset > 0 && h.len() >= 4) {
        Some(bytes) => parse_cfa_header(bytes)?,
        None => CfaHeaderInfo::default(),
    };
    let (cfa_offset, cfa_length) = section(100);
    let cfa_section = slice(data, cfa_offset, cfa_length).ok_or("CFA data extends past end of file")?;
    Ok(RafContainer { model, jpeg, header, cfa_section })
}

/// Decode a Fujifilm RAF file with production defaults (Markesteijn demosaic,
/// denoise on). This is the stable public interface called by the WASM bridge;
/// its behaviour is identical to the pre-opts code.
pub fn read_raf(data: &[u8]) -> Result<RafImage, String> {
    read_raf_opts(data, RafDecodeOpts::default())
}

/// Decode a Fujifilm RAF file with caller-supplied options.
///
/// `opts.demosaic` selects the X-Trans demosaic algorithm (Bayer path is
/// always bilinear regardless). `opts.denoise` gates the chroma-median
/// post-demosaic pass.
pub fn read_raf_opts(data: &[u8], opts: RafDecodeOpts) -> Result<RafImage, String> {
    // The baked decode applies no lens correction, as DNG's does not.
    let RafMosaic { params, mosaic, exif_info, debug_log, .. } = prepare_raf(data, opts)?;
    let mosaic = baked_mosaic(mosaic);
    let rgb = render_rgb(&mosaic, params.width as usize, params.height as usize, &params)?;
    drop(mosaic);
    let rgba = rgb_to_rgba(&rgb)?;
    drop(rgb);

    // ── Apply EXIF orientation ─────────────────────────────────
    // Most commonly: 1 (no rotation), 6 (rotate 90° CW), 8 (rotate
    // 90° CCW), 3 (rotate 180°). For 5/6/7/8 the output dimensions
    // are swapped.
    let (final_w, final_h, final_pixels) =
        crate::orientation::try_apply_exif_orientation_owned(params.width, params.height, rgba, params.orientation)
            .ok_or(NO_MEMORY)?;

    Ok(RafImage { width: final_w, height: final_h, pixels: final_pixels, exif_info, debug_log })
}

/// The decoder's whole-frame stage: parse the container, decompress, crop,
/// normalize, detect the CFA phase and white-balance the mosaic, and settle
/// every per-image rendering decision into `RafRenderParams`.
///
/// Everything after this (`render_rgb`) only looks at a bounded
/// neighbourhood of each pixel, so it can run on row bands independently —
/// see `plan_bands` / `render_band`.
pub fn prepare_raf(data: &[u8], opts: RafDecodeOpts) -> Result<RafMosaic, String> {
    let mut debug_log: Vec<String> = Vec::new();
    macro_rules! raf_log {
        ($($arg:tt)*) => { debug_log.push(format!($($arg)*)); };
    }

    let RafContainer { model: camera_model, jpeg, header: cfa_header_info, cfa_section } = read_container(data)?;
    raf_log!("[RAF] camera model: {}", camera_model);

    // EXIF orientation and Fujifilm makernote tags live in the JPEG preview
    // block. Parse them together so we avoid walking the APP1 structure twice.
    let exif_info = jpeg.map(parse_raf_exif).unwrap_or(RafExifInfo { orientation: 1, ..Default::default() });
    let exif_orientation = if exif_info.orientation == 0 { 1 } else { exif_info.orientation };
    raf_log!("[RAF] EXIF orientation: {}", exif_orientation);
    raf_log!("[RAF] film_mode: {:?}, white_balance: {:?}, dynamic_range: {:?}",
        exif_info.film_mode, exif_info.white_balance, exif_info.dynamic_range);

    let cfa_pattern = cfa_header_info.cfa_pattern;
    let crop_top = cfa_header_info.crop_top;
    let crop_left = cfa_header_info.crop_left;
    let out_w = cfa_header_info.output_width;
    let out_h = cfa_header_info.output_height;

    if let Some(ref pat) = cfa_pattern {
        raf_log!("[RAF] CFA pattern from file: [{},{},{},{},{},{}; {},{},{},{},{},{}; ...]",
            pat[0],pat[1],pat[2],pat[3],pat[4],pat[5],
            pat[6],pat[7],pat[8],pat[9],pat[10],pat[11]);
    }
    raf_log!("[RAF] crop: top={}, left={}, output={}x{}",
        crop_top, crop_left, out_w.unwrap_or(0), out_h.unwrap_or(0));

    // ── Parse CFA data TIFF ─────────────────────────────────────

    let cfa_meta = parse_cfa_tiff(cfa_section)?;
    // The CFA dimensions are untrusted: check them before planes are
    // allocated from them (u16 raw plane plus f32 mosaic).
    crate::decode::check_image_size(cfa_meta.width, cfa_meta.height, 6)?;

    let raw_w = cfa_meta.width as usize;
    let raw_h = cfa_meta.height as usize;
    let bits = cfa_meta.bits_per_sample;
    let pixel_offset = cfa_meta.strip_offset as usize;
    let pixel_bytes = cfa_meta.strip_byte_count as usize;

    raf_log!("[RAF] raw {}x{}, {}bit, strip @{} len={}", raw_w, raw_h, bits, pixel_offset, pixel_bytes);

    let pixel_data = slice(cfa_section, pixel_offset, pixel_bytes).ok_or("Pixel data extends past CFA section")?;

    // ── Determine output dimensions and crop ────────────────────

    let (width, height) = output_size(&cfa_header_info, cfa_meta.width, cfa_meta.height)?;
    let w = width as usize;
    let h = height as usize;

    raf_log!("[RAF] output {}x{} (cropped from {}x{}, offset {},{})", w, h, raw_w, raw_h, crop_left, crop_top);

    let white_level: u16 = if bits > 0 && bits <= 16 {
        ((1u32 << bits) - 1) as u16
    } else {
        u16::MAX
    };

    // ── Strip layout, from the file ─────────────────────────────
    let layout = strip_layout(&cfa_meta, pixel_bytes)?;
    raf_log!("[RAF] strip layout: {:?}", layout);

    // ── Read full-frame raw u16 plane (compressed, packed or plain) ──

    let base_pat_for_decompress = cfa_pattern.as_ref().copied().unwrap_or(DEFAULT_XTRANS_CFA);

    // A plain strip is read in place (little-endian u16 samples), never
    // copied into a full-frame plane first: that copy and the crop copy
    // after it were 160 MB of the first view on a 40 MP frame.
    let decompressed: Option<Vec<u16>> = match layout {
        StripLayout::Plain => None,
        StripLayout::Packed { row_bytes, msb_first } => {
            Some(unpack_rows(pixel_data, raw_w, raw_h, bits, row_bytes, msb_first)?)
        }
        StripLayout::Compressed => {
            raf_log!("[RAF] decompressing Fujifilm compressed strip");
            Some(compression::decompress_fuji_strip(pixel_data, raw_w as u32, raw_h as u32, &base_pat_for_decompress)
                .map_err(|e| format!("This camera's compressed RAW format isn't supported yet ({e}). \
                    Set the camera to \"Uncompressed\" RAW, or convert it to DNG."))?)
        }
    };
    let plane_len = decompressed.as_ref().map_or(raw_w * raw_h, Vec::len);
    let raw_at = |i: usize| -> u16 {
        match &decompressed {
            Some(plane) => plane[i],
            None => {
                let off = i * 2;
                if off + 1 < pixel_data.len() { u16::from_le_bytes([pixel_data[off], pixel_data[off + 1]]) } else { 0 }
            }
        }
    };

    // The compressed decoder has not been validated on a real file: if
    // its plane looks like garbage (median near black), bail with a clear
    // error rather than render it. A plain or packed strip is read as it
    // is: a night shot's median can sit at black (DSCF8169, an X-E5 frame
    // under tungsten, has its median 0.1 % above black), and that is a
    // real picture, not a failed decode.
    if layout == StripLayout::Compressed {
        let sample_stride = ((raw_w * raw_h) / 1000).max(1);
        let mut sample_vals: Vec<u16> = (raw_w * 100..plane_len).step_by(sample_stride).map(raw_at).collect();
        sample_vals.sort_unstable();
        let sample_median = sample_vals.get(sample_vals.len() / 2).copied().unwrap_or(0);
        let black_u16 = cfa_meta.black_level.as_ref().map_or(1024.0, BlackLevels::mean) as u16;
        if !sample_vals.is_empty() && sample_median < black_u16.saturating_add(50) {
            return Err(
                "This camera's compressed RAW format isn't supported yet (the decoded \
                 data has no signal). Set the camera to \"Uncompressed\" RAW, or convert \
                 it to DNG.".into()
            );
        }
    }

    // ── Crop to output area ─────────────────────────────────────

    // ── Crop to output area and normalize, in one pass ──────────

    raf_log!("[RAF] white_level={}, black={:?}", white_level, cfa_meta.black_level);

    // Every sample value of a site maps the same way, so the f64 maths runs
    // once per value (at most 65536) and level instead of once per sample
    // (40 million). Each sample has its own site's black level subtracted.
    // Not clamped: a sample below black stays negative, so noise in the
    // shadows averages to black instead of being rectified above it.
    let unit = UnitTables::new(cfa_meta.black_level.as_ref(), white_level, f64::NEG_INFINITY, false);
    let pixel_count = w * h;
    let mut normalized: Vec<f32> = Vec::new();
    normalized.try_reserve_exact(pixel_count).map_err(|_| NO_MEMORY.to_string())?;
    for row in 0..h {
        let src_row = row + crop_top as usize;
        for col in 0..w {
            let src_col = col + crop_left as usize;
            let idx = src_row * raw_w + src_col;
            let v = if idx < plane_len { raw_at(idx).min(white_level) } else { 0 };
            normalized.push(unit.at(src_row, src_col)[v as usize]);
        }
    }
    drop(decompressed);

    // ── Per-pixel white balance (raw CFA-aware) ─────────────────
    // These sensors' raw R≈G≈B for provably-neutral subjects (measured
    // R/G≈0.95, B/G≈0.94), so the as-shot levels from tag 0xF00D
    // (~[1.745, 1, 1.805]) are wrong as direct multipliers — they
    // over-boost R and B and produce a magenta cast. Gray-world
    // auto-WB approximates the correct near-unity multipliers well.
    //
    // The as-shot value is preserved in CfaMeta.as_shot_wb for reference.

    // The sensor's layout is the file's: an X-Trans RAF's CFA header has
    // its 6 × 6 pattern (tag 0x0131), a Bayer RAF's has none (so on all 43
    // bodies of the sample set). Only a file with no CFA header at all
    // falls back to the camera's name, and says so.
    let is_xtrans = match (cfa_pattern, cfa_header_info.present) {
        (Some(_), _) => true,
        (None, true) => false,
        (None, false) => {
            let by_name = camera_model_is_xtrans(&camera_model);
            raf_log!("[RAF] no CFA header: sensor taken from the camera's name ({})", if by_name { "X-Trans" } else { "Bayer" });
            by_name
        }
    };
    let base_pat = cfa_pattern.as_ref().copied().unwrap_or(DEFAULT_XTRANS_CFA);
    let cfa = if is_xtrans {
        let (rs, cs) = detect_cfa_shift(&normalized, w, h, &base_pat, crop_top as usize, crop_left as usize);
        raf_log!("[RAF] CFA phase auto-detected: row_shift={}, col_shift={}", rs, cs);
        shift_cfa(&base_pat, rs, cs)
    } else {
        bayer_cfa(crop_top, crop_left)
    };
    let cfa_period = if is_xtrans { 6 } else { 2 };

    // Use the camera's as-shot WB from tag 0xF00D when present; it is expressed
    // as [r/g, 1, b/g] multipliers. Fall back to gray-world only when absent
    // (e.g. some third-party RAF writers omit the tag). The as-shot values can
    // clip R/B highlights before G, but desaturate_highlights (applied later)
    // handles that by blending towards neutral luma.
    let wb = if let Some(as_shot) = cfa_meta.as_shot_wb {
        raf_log!("[RAF] WB source: as-shot (tag 0xF00D): [{:.4}, {:.4}, {:.4}]",
            as_shot[0], as_shot[1], as_shot[2]);
        as_shot
    } else {
        let gw = auto_wb_gray_world(&normalized, w, h, &cfa, cfa_period);
        raf_log!("[RAF] WB source: gray-world fallback: [{:.4}, {:.4}, {:.4}]",
            gw[0], gw[1], gw[2]);
        gw
    };
    // Each row's multipliers repeat with the CFA period: look them up per
    // column instead of computing two remainders per sample.
    let row_gains: Vec<Vec<f32>> = (0..cfa_period)
        .map(|py| (0..w).map(|col| wb[cfa[py * cfa_period + col % cfa_period] as usize]).collect())
        .collect();
    for (row, line) in normalized.chunks_exact_mut(w).enumerate() {
        for (v, g) in line.iter_mut().zip(&row_gains[row % cfa_period]) {
            *v *= g;
        }
    }

    // The camera → sRGB matrix of `color_matrix_for_model`: the sensor's
    // own from `camera_colour`, or one derived from an XYZ → camera
    // matrix. Column-scaled (neutralized) so
    // that a neutral input (R=G=B, as produced by the as-shot WB) maps to
    // a neutral output — this preserves off-diagonal saturation structure
    // unlike per-row normalization, which scales each row independently and
    // crushes saturation by up to ~5%.
    let cam_to_srgb = color::neutralize_matrix(&color_matrix_for_model(&camera_model));

    let params = RafRenderParams {
        width,
        height,
        cfa: cfa.to_vec(),
        is_xtrans,
        demosaic: opts.demosaic,
        denoise: opts.denoise,
        cam_to_srgb,
        film_mode: exif_info.film_mode,
        colour_mode: exif_info.colour_mode,
        orientation: exif_orientation,
        white_level: u32::from(white_level),
        // A sample is capped at the white level, which is 1.0 before white
        // balance, so each channel clips at exactly its gain.
        clip_levels: Some(wb),
        highlight_chroma: highlights::ChromaGrid::measure(&normalized, w, h, &cfa[..cfa_period * cfa_period], cfa_period, wb),
    };
    raf_log!("[RAF] clip levels: [{:.4}, {:.4}, {:.4}], highlight reconstruction: {}",
        wb[0], wb[1], wb[2], if params.highlight_chroma.is_some() { "on" } else { "nothing clipped" });

    raf_log!("[RAF] demosaic: {}", match (is_xtrans, opts.demosaic) {
        (false, _) => "Bayer (GBTF green, MLRI red and blue)",
        (true, DemosaicMode::Markesteijn) => "X-Trans Markesteijn",
        (true, DemosaicMode::Nearest) => "X-Trans nearest-neighbour (diagnostic)",
    });
    raf_log!(
        "[RAF] cam→sRGB (neutralized): [{:.3} {:.3} {:.3}; {:.3} {:.3} {:.3}; {:.3} {:.3} {:.3}]",
        cam_to_srgb[0], cam_to_srgb[1], cam_to_srgb[2],
        cam_to_srgb[3], cam_to_srgb[4], cam_to_srgb[5],
        cam_to_srgb[6], cam_to_srgb[7], cam_to_srgb[8]
    );
    raf_log!("[RAF] denoise: {}", if opts.denoise {
        "chroma separable median r=1"
    } else {
        "skipped"
    });
    let sim = film_looks::simulation(exif_info.film_mode);
    raf_log!("[RAF] film-sim saturation (linear): {}", sim.saturation);
    raf_log!("[RAF] film_mode={:?} → base curve: {}{}",
        exif_info.film_mode, base_curves::curve_for_film_mode(exif_info.film_mode).name,
        if sim.look.is_some() { ", in its film look" } else { " (luminance-preserving)" });
    let lens = lens::describe(&cfa_meta.lens_tables, width, height, exif_orientation, &mut debug_log);

    Ok(RafMosaic { params, mosaic: normalized, exif_info, debug_log, lens })
}

/// The decoder's local stage: demosaic → color matrix → denoise → tone →
/// gamma → sharpen, from a white-balanced mosaic of `w`×`h` to interleaved
/// RGB. The mosaic's first row must sit at CFA phase 0 (a multiple of 6 rows
/// into the frame) so `params.cfa` applies unshifted.
///
/// Each output pixel depends only on mosaic pixels within
/// `RENDER_REACH_ROWS` of it, which is what makes banded rendering exact.
pub fn render_rgb(mosaic: &[f32], w: usize, h: usize, params: &RafRenderParams) -> Result<Vec<f32>, String> {
    let mut rgb_f32 = render_rgb_unsharpened(mosaic, w, h, params)?;

    // ── Capture sharpening ──────────────────────────────────────
    // A mild luma unsharp mask in display (gamma-encoded) space, to match
    // the crispness of the camera-rendered JPEG / Preview. Kept modest
    // (small radius, low amount) so it sharpens real edges without ringing
    // and is off the demosaic critical path.
    unsharp_mask_luma(&mut rgb_f32, w, h, CAPTURE_SHARPEN_AMOUNT);

    Ok(rgb_f32)
}

/// Demosaic a white-balanced mosaic (first row at CFA phase 0) to
/// interleaved camera RGB, unclamped. A sentence when the output cannot
/// be allocated.
fn demosaic_rgb(mosaic: &[f32], w: usize, h: usize, params: &RafRenderParams) -> Result<Vec<f32>, String> {
    let cfa: [u8; 36] = params.cfa.as_slice().try_into().unwrap_or(DEFAULT_XTRANS_CFA);
    let rgb = if params.is_xtrans {
        match params.demosaic {
            DemosaicMode::Markesteijn => xtrans::demosaic_xtrans(mosaic, w as u32, h as u32, &cfa),
            DemosaicMode::Nearest => Some(xtrans::demosaic_nearest(mosaic, w as u32, h as u32, &cfa)),
        }
    } else {
        demosaic::try_demosaic(mosaic, w as u32, h as u32, &cfa[..4])
    };
    rgb.ok_or_else(|| NO_MEMORY.to_string())
}

/// `render_rgb` without its last step, capture sharpening: gamma-encoded
/// sRGB, not yet clamped. Public so the develop tests can compare the GPU
/// develop maths against today's look; not part of the import path.
#[doc(hidden)]
pub fn render_rgb_unsharpened(mosaic: &[f32], w: usize, h: usize, params: &RafRenderParams) -> Result<Vec<f32>, String> {
    let mut rgb_f32 = demosaic_rgb(mosaic, w, h, params)?;

    color::apply_matrix(&mut rgb_f32, &params.cam_to_srgb);

    // ── Chroma denoise ─────────────────────────────────────────
    // Remove the magenta/green speckle that X-Trans demosaicing leaves on
    // real sensor data by median-filtering the color-difference planes.
    // A median erases isolated false-color pixels while preserving edges
    // and real color regions — unlike a box blur it cannot desaturate.
    if params.denoise {
        // The green-sublattice phase misalignment is now fixed at the source,
        // so this is a mild residual chroma noise pass — not a grid-eraser.
        // Radius 1 (3-wide separable median) removes isolated false-color speckle
        // while leaving real color edges and fine detail intact.
        denoise_chroma(&mut rgb_f32, w, h);
    }

    // ── Film-sim saturation (linear space) ─────────────────────
    // Fuji film sims are much more saturated than a plain colorimetric
    // matrix render. Applied here in linear light — before the tone curve
    // and gamma — where the luma-preserving boost is strongest. Linear
    // saturation can push the minimum channel slightly negative; that is
    // intentional (later RGBA conversion clamps to [0,1]).
    let sim = film_looks::simulation_for(params);
    apply_saturation(&mut rgb_f32, sim.saturation);

    // ── Exposure boost ─────────────────────────────────────────
    // Raw sensor data uses ~30% of the 14-bit range (cameras expose for
    // highlights to preserve headroom). The as-shot WB already boosts R/B
    // ~1.8×, so a smaller scale is needed than with gray-world. Done in
    // linear space.
    const EXPOSURE_SCALE: f32 = 1.3;
    for v in rgb_f32.iter_mut() {
        *v *= EXPOSURE_SCALE;
    }

    // ── Highlight desaturation ──────────────────────────────────
    // Bright areas can clip unevenly across R/G/B channels, which renders
    // blown highlights as a colour cast rather than white. Blend pixels
    // smoothly toward a neutral luminance-gray as they exceed 1.0 so that
    // clipped regions go white instead of tinted.
    desaturate_highlights(&mut rgb_f32);

    // ── Base curve (per-camera tone mapping) ───────────────────
    // Approximates the camera JPEG's tone rendering. The curve provides
    // its own highlight rolloff, replacing the previous Reinhard-style
    // compression, and shapes shadows/midtones to match the in-camera
    // look. Applied in linear light, before sRGB gamma.
    //
    // Prefer the film simulation recorded in the makernote when available;
    // fall back to the generic Provia default.
    // A simulation with a film look (`film_looks`) renders through it
    // instead (`apply_base_curve_or_look`).
    apply_base_curve_or_look(&mut rgb_f32, Some(&sim.curve), sim.look.as_ref());

    // ── sRGB gamma ──────────────────────────────────────────────

    color::apply_srgb_gamma(&mut rgb_f32);

    Ok(rgb_f32)
}

fn rgb_to_rgba_unclamped(rgb: &[f32]) -> Result<Vec<f32>, String> {
    let mut rgba = crate::decode::try_with_capacity(rgb.len() / 3 * 4).ok_or(NO_MEMORY)?;
    for px in rgb.chunks_exact(3) {
        rgba.extend_from_slice(&[px[0], px[1], px[2], 1.0]);
    }
    Ok(rgba)
}

fn rgb_to_rgba(rgb: &[f32]) -> Result<Vec<f32>, String> {
    let mut rgba = crate::decode::try_with_capacity(rgb.len() / 3 * 4).ok_or(NO_MEMORY)?;
    for px in rgb.chunks_exact(3) {
        rgba.push(px[0].clamp(0.0, 1.0));
        rgba.push(px[1].clamp(0.0, 1.0));
        rgba.push(px[2].clamp(0.0, 1.0));
        rgba.push(1.0);
    }
    Ok(rgba)
}

/// The file's 6 × 6 pattern as tag 0x0131 holds it (Fujifilm indices,
/// 0 blue, 1 green, 2 red, uncropped and unshifted; the default X-Trans
/// pattern when the file has none) and the crop's top and left. For
/// diagnostics that study the CFA phase (`tests/raf_phase_sweep.rs`).
pub fn file_cfa_pattern(data: &[u8]) -> Result<([u8; 36], u32, u32), String> {
    let header = read_container(data)?.header;
    Ok((header.cfa_pattern.unwrap_or(DEFAULT_XTRANS_CFA), header.crop_top, header.crop_left))
}

/// Extract the embedded JPEG preview from a RAF file.
///
/// The preview offset (big-endian u32 at byte 84) and length (byte 88) are
/// the same fields used by `read_raf` when parsing EXIF orientation.
pub fn extract_jpeg_preview(data: &[u8]) -> Result<Vec<u8>, String> {
    let jpeg = read_container(data)?.jpeg.ok_or("RAF has no JPEG preview inside the file")?;
    Ok(jpeg.to_vec())
}

/// Parse orientation and Fujifilm makernote tags from the JPEG preview bytes.
///
/// Walks APP1 → TIFF IFD0 → EXIF sub-IFD → Fujifilm makernote IFD.
/// Every step is defensive: on any bounds error or missing tag, the function
/// returns what it has so far rather than panicking.
pub fn parse_raf_exif(jpeg: &[u8]) -> RafExifInfo {
    let mut result = RafExifInfo { orientation: 1, ..Default::default() };

    let Some(tiff) = find_exif_tiff(jpeg) else { return result; };
    if tiff.len() < 8 { return result; }

    let le = tiff[0] == b'I' && tiff[1] == b'I';

    let ru16 = |data: &[u8], o: usize| -> Option<u16> {
        let b = data.get(o..o + 2)?;
        Some(if le { u16::from_le_bytes([b[0], b[1]]) } else { u16::from_be_bytes([b[0], b[1]]) })
    };
    let ru32 = |data: &[u8], o: usize| -> Option<u32> {
        let b = data.get(o..o + 4)?;
        Some(if le { u32::from_le_bytes([b[0], b[1], b[2], b[3]]) } else { u32::from_be_bytes([b[0], b[1], b[2], b[3]]) })
    };

    let ifd0_off = match ru32(tiff, 4) {
        Some(v) => v as usize,
        None => return result,
    };

    // Walk IFD0: collect orientation and the EXIF sub-IFD pointer.
    let Some(ifd0_count) = ru16(tiff, ifd0_off) else { return result; };
    let mut exif_ifd_off: Option<usize> = None;

    for j in 0..ifd0_count as usize {
        let e = ifd0_off + 2 + j * 12;
        let Some(tag) = ru16(tiff, e) else { break; };
        match tag {
            0x0112 => {
                if let Some(v) = ru16(tiff, e + 8) {
                    result.orientation = v;
                }
            }
            0x8769 => {
                if let Some(v) = ru32(tiff, e + 8) {
                    exif_ifd_off = Some(v as usize);
                }
            }
            _ => {}
        }
    }

    let exif_off = match exif_ifd_off {
        Some(o) => o,
        None => return result,
    };

    // Walk the EXIF sub-IFD to find the MakerNote (tag 0x927C).
    let Some(exif_count) = ru16(tiff, exif_off) else { return result; };
    let mut makernote_off: Option<usize> = None;

    for j in 0..exif_count as usize {
        let e = exif_off + 2 + j * 12;
        let Some(tag) = ru16(tiff, e) else { break; };
        if tag == 0x927C {
            // UNDEFINED type: value offset points into tiff data.
            if let Some(off) = ru32(tiff, e + 8) {
                makernote_off = Some(off as usize);
            }
            break;
        }
    }

    let mn_start = match makernote_off {
        Some(o) => o,
        None => return result,
    };

    // Fujifilm makernote: "FUJIFILM" (8 bytes) + u32 LE IFD offset relative
    // to the start of the makernote blob. The internal IFD is always LE.
    let Some(mn_blob) = tiff.get(mn_start..) else { return result; };
    if mn_blob.len() < 12 { return result; }
    if &mn_blob[..8] != b"FUJIFILM" { return result; }

    let mn_ifd_rel = u32::from_le_bytes([mn_blob[8], mn_blob[9], mn_blob[10], mn_blob[11]]) as usize;
    let Some(mn_ifd_blob) = mn_blob.get(mn_ifd_rel..) else { return result; };
    if mn_ifd_blob.len() < 2 { return result; }

    // Makernote IFD is always little-endian regardless of outer TIFF endianness.
    read_makernote_ifd(mn_ifd_blob, &mut result);
    result
}

/// The tags `RafExifInfo` keeps from the Fujifilm makernote's IFD (always
/// little-endian), `mn_ifd_blob` starting at its entry count.
fn read_makernote_ifd(mn_ifd_blob: &[u8], result: &mut RafExifInfo) {
    let mn_u16 = |data: &[u8], o: usize| -> Option<u16> {
        let b = data.get(o..o + 2)?;
        Some(u16::from_le_bytes([b[0], b[1]]))
    };
    let Some(mn_count) = mn_u16(mn_ifd_blob, 0) else { return; };
    for j in 0..mn_count as usize {
        let e = 2 + j * 12;
        let Some(tag) = mn_u16(mn_ifd_blob, e) else { break; };
        match tag {
            0x1002 => { result.white_balance = mn_u16(mn_ifd_blob, e + 8); }
            0x1003 => { result.colour_mode = mn_u16(mn_ifd_blob, e + 8); }
            0x1400 => { result.dynamic_range = mn_u16(mn_ifd_blob, e + 8); }
            0x1401 => { result.film_mode = mn_u16(mn_ifd_blob, e + 8); }
            _ => {}
        }
    }
}

/// Find the TIFF block inside a JPEG's APP1 "Exif\0\0" segment.
/// Returns a slice starting at the TIFF header ("II" or "MM").
fn find_exif_tiff(jpeg: &[u8]) -> Option<&[u8]> {
    let mut i = 2usize;
    while i + 4 < jpeg.len() {
        if jpeg[i] == 0xFF && jpeg[i + 1] == 0xE1 {
            let payload = jpeg.get(i + 4..)?;
            if payload.len() < 6 { return None; }
            if &payload[..4] != b"Exif" { return None; }
            return payload.get(6..);
        }
        i += 1;
    }
    None
}


// ── Helpers ─────────────────────────────────────────────────────

fn read_be_u32(data: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes([data[offset], data[offset + 1], data[offset + 2], data[offset + 3]])
}

fn parse_camera_model(bytes: &[u8]) -> String {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    String::from_utf8_lossy(&bytes[..end]).trim().to_string()
}

/// Auto-detect the X-Trans CFA phase shift (row_shift, col_shift) to apply to
/// the file's base pattern. The green sublattice is physically ~1.8× brighter
/// than R/B sites, so the correct alignment is the (row_shift, col_shift) whose
/// green-labelled positions cluster tightest in per-position raw brightness.
/// Brightness cannot tell red from blue: the best score is shared by shifts
/// that differ by three rows or three columns, which exchange the two. Among
/// those ties the one whose pattern is `raw_frame_cfa`'s is taken, the
/// file's own pattern at the crop. For the pattern rows X-Trans 4 and 5
/// files carry that is the shift (crop + (4, 1)) % 6 that used to break the
/// tie; for the rows X-Trans II and III files carry, that shift is not even
/// among the ties.
fn detect_cfa_shift(
    normalized: &[f32],
    w: usize,
    h: usize,
    base_pat: &[u8; 36],
    crop_top: usize,
    crop_left: usize,
) -> (usize, usize) {
    // Accumulate per-6×6-position mean brightness over the interior of the image.
    // Exclude the outer 1/8 border (overscan / sensor edge effects) and very dark
    // values (< 0.01) that are black pixels or below the black level.
    let row_start = h / 8;
    let row_end   = (7 * h) / 8;
    let col_start = w / 8;
    let col_end   = (7 * w) / 8;

    let mut pos_sum   = [0.0f64; 36];
    let mut pos_count = [0u64; 36];

    for row in row_start..row_end {
        for col in col_start..col_end {
            let v = normalized[row * w + col];
            if v < 0.01 {
                continue;
            }
            let pos = (row % 6) * 6 + (col % 6);
            pos_sum[pos]   += v as f64;
            pos_count[pos] += 1;
        }
    }

    let pos_mean: [f64; 36] = std::array::from_fn(|i| {
        if pos_count[i] > 0 { pos_sum[i] / pos_count[i] as f64 } else { 0.0 }
    });

    // Score each shift by how tightly its green positions cluster in brightness.
    // Lower spread (max−min for green + max−min for non-green) = better alignment.
    let mut best_score = f64::MAX;
    let mut best_shifts: Vec<(usize, usize)> = Vec::new();

    for rs in 0..6 {
        for cs in 0..6 {
            let mut g_min = f64::MAX;
            let mut g_max = f64::MIN;
            let mut non_g_min = f64::MAX;
            let mut non_g_max = f64::MIN;

            for r in 0..6 {
                for c in 0..6 {
                    let pat_idx = ((r + rs) % 6) * 6 + ((c + cs) % 6);
                    let mean = pos_mean[r * 6 + c];
                    if base_pat[pat_idx] == 1 {
                        // Fujifilm index 1 = green
                        if mean < g_min { g_min = mean; }
                        if mean > g_max { g_max = mean; }
                    } else {
                        if mean < non_g_min { non_g_min = mean; }
                        if mean > non_g_max { non_g_max = mean; }
                    }
                }
            }

            let g_spread    = if g_max > g_min { g_max - g_min } else { 0.0 };
            let non_g_spread = if non_g_max > non_g_min { non_g_max - non_g_min } else { 0.0 };
            let score = g_spread + non_g_spread;

            if score < best_score - 1e-6 {
                best_score = score;
                best_shifts.clear();
                best_shifts.push((rs, cs));
            } else if score < best_score + 1e-6 {
                best_shifts.push((rs, cs));
            }
        }
    }

    // Tie-break: red and blue as the file's own pattern places them.
    let from_file = raw_frame_cfa(base_pat, crop_top, crop_left);
    if let Some(&shift) = best_shifts.iter().find(|&&(rs, cs)| shift_cfa(base_pat, rs, cs) == from_file) {
        return shift;
    }

    best_shifts.into_iter().next().unwrap_or((1, 1))
}

/// The file's 6×6 pattern (tag 0x0131) over the cropped picture, in
/// standard indices (0 R, 1 G, 2 B). The tag lists the pattern of the
/// uncropped raw frame last entry first, with 0 red and 2 blue: the colour
/// of the frame's site (row, col) is entry 35 − (6 × (row % 6) + col % 6).
/// For an X-Trans pattern this equals `shift_cfa` of the same entries at
/// one phase (up to the three-row, three-column symmetry), which is how
/// `detect_cfa_shift` uses it. Derived internally from publicly available
/// sources.
fn raw_frame_cfa(base_pat: &[u8; 36], crop_top: usize, crop_left: usize) -> [u8; 36] {
    std::array::from_fn(|i| {
        let (row, col) = (i / 6 + crop_top, i % 6 + crop_left);
        base_pat[35 - ((row % 6) * 6 + col % 6)]
    })
}

/// Shift the file's CFA pattern by (row_offset, col_offset) and exchange
/// its indices 0 and 2, giving the standard convention (0=R, 1=G, 2=B)
/// used by the demosaicer. Read forward this way, the file's entries are
/// the picture's pattern at one shift, which `detect_cfa_shift` finds
/// (`raw_frame_cfa` reads the same entries as the file lays them out).
fn shift_cfa(pat: &[u8; 36], row_offset: usize, col_offset: usize) -> [u8; 36] {
    let mut out = [0u8; 36];
    for r in 0..6 {
        for c in 0..6 {
            let v = pat[((r + row_offset) % 6) * 6 + ((c + col_offset) % 6)];
            out[r * 6 + c] = match v {
                0 => 2, // Fuji 0 = Blue → standard 2
                2 => 0, // Fuji 2 = Red  → standard 0
                _ => v, // 1 = Green
            };
        }
    }
    out
}

/// Legacy hand-tuned saturation matrix. Superseded by the real per-camera
/// matrix (`color_matrix_for_model` + `normalize_matrix_rows`); retained
/// behind `#[allow(dead_code)]` as a one-line revert in case the per-camera
/// matrix regresses on some model.
///
/// The big +/- coefficients made warm tones pop but amplified any per-pixel
/// mosaic residual into a visible grid, which the post-demosaic blur then had
/// to hide. Rows sum to 1.0 so gray stayed neutral.
#[allow(dead_code)]
const SIMPLE_CAM_TO_SRGB: [f32; 9] = [
     3.0, -1.0, -1.0,
    -1.0,  3.0, -1.0,
    -2.0, -1.5,  4.5,
];

/// Capture-sharpening strength (fraction of the high-pass detail added
/// back). Kept mild so it does not amplify chroma speckle from demosaicing.
const CAPTURE_SHARPEN_AMOUNT: f32 = 0.10;

/// Mild luma unsharp mask on interleaved RGB. Sharpens the luminance high-
/// frequency detail only (chroma is left untouched), which avoids the color
/// fringing a per-channel unsharp mask produces at edges.
///
/// The low-pass is a separable 3×3 tent kernel (`[1,2,1]/4` each axis), so
/// this is O(N) and cheap. `amount` scales the recovered high-pass detail.
fn unsharp_mask_luma(rgb: &mut [f32], w: usize, h: usize, amount: f32) {
    if amount <= 0.0 || w < 3 || h < 3 {
        return;
    }
    let n = w * h;

    // Luma plane (Rec.709) of the current (gamma-encoded) RGB.
    let mut luma = vec![0.0f32; n];
    for i in 0..n {
        let o = i * 3;
        luma[i] = 0.2126 * rgb[o] + 0.7152 * rgb[o + 1] + 0.0722 * rgb[o + 2];
    }

    // Separable [1,2,1]/4 blur of the luma plane (reflect at edges).
    let mut tmp = vec![0.0f32; n];
    for row in 0..h {
        for col in 0..w {
            let l = luma[row * w + col.saturating_sub(1)];
            let c = luma[row * w + col];
            let r = luma[row * w + (col + 1).min(w - 1)];
            tmp[row * w + col] = (l + 2.0 * c + r) * 0.25;
        }
    }
    let mut blur = vec![0.0f32; n];
    for row in 0..h {
        let up = row.saturating_sub(1) * w;
        let mid = row * w;
        let dn = (row + 1).min(h - 1) * w;
        for col in 0..w {
            blur[mid + col] = (tmp[up + col] + 2.0 * tmp[mid + col] + tmp[dn + col]) * 0.25;
        }
    }

    // Add the high-pass detail back, scaling RGB by the luma ratio so hue
    // and saturation are preserved.
    for i in 0..n {
        let detail = luma[i] - blur[i];
        let target = luma[i] + amount * detail;
        if luma[i] > 1e-4 {
            let scale = (target / luma[i]).max(0.0);
            let o = i * 3;
            rgb[o] *= scale;
            rgb[o + 1] *= scale;
            rgb[o + 2] *= scale;
        }
    }
}

/// Normalize each row of a 3×3 cam→sRGB matrix to sum to 1.0.
///
/// A neutral input (R=G=B, as produced by the gray-world WB) is then mapped
/// to a neutral output, because each output channel becomes a convex-ish
/// combination of equal inputs. This is dcraw's gray-preservation step and
/// is what lets us use a real per-camera color matrix without the magenta
/// cast that comes from composing an un-normalized matrix with our WB.
#[allow(dead_code)]
fn normalize_matrix_rows(m: [f32; 9]) -> [f32; 9] {
    let mut out = m;
    for r in 0..3 {
        let sum = m[r * 3] + m[r * 3 + 1] + m[r * 3 + 2];
        if sum.abs() > 1e-6 {
            out[r * 3] /= sum;
            out[r * 3 + 1] /= sum;
            out[r * 3 + 2] /= sum;
        }
    }
    out
}

/// Boost chroma to approximate the Fujifilm film-simulation look, which is
/// more saturated than a plain colorimetric matrix render. Luma-preserving
/// (Rec.709): each channel is pushed away from the pixel's luma by `factor`,
/// so grays stay neutral and only colored pixels gain saturation.
fn apply_saturation(rgb: &mut [f32], factor: f32) {
    if (factor - 1.0).abs() < 1e-4 { return; }
    let n = rgb.len() / 3;
    for i in 0..n {
        let o = i * 3;
        let luma = 0.2126 * rgb[o] + 0.7152 * rgb[o + 1] + 0.0722 * rgb[o + 2];
        rgb[o]     = luma + factor * (rgb[o]     - luma);
        rgb[o + 1] = luma + factor * (rgb[o + 1] - luma);
        rgb[o + 2] = luma + factor * (rgb[o + 2] - luma);
    }
    // (final RGBA conversion already clamps to [0,1])
}

/// Suppress chroma noise (the colored speckle X-Trans demosaicing leaves on
/// real, noisy sensor data) by median-filtering the color-difference planes.
/// Luma carries the detail and is left untouched. A 3×3 median removes
/// isolated false-color speckle while preserving edges and the chroma of
/// uniform colored regions — it does not average neighbors, so it cannot
/// desaturate a real color region the way a box blur would.
fn denoise_chroma(rgb: &mut [f32], w: usize, h: usize) {
    if w == 0 || h == 0 {
        return;
    }
    let n = w * h;

    // Extract per-pixel luma and three chroma-difference planes (R−luma, G−luma, B−luma).
    let mut luma = vec![0.0f32; n];
    let mut cr = vec![0.0f32; n];
    let mut cg = vec![0.0f32; n];
    let mut cb = vec![0.0f32; n];
    for i in 0..n {
        let o = i * 3;
        let l = 0.2126 * rgb[o] + 0.7152 * rgb[o + 1] + 0.0722 * rgb[o + 2];
        luma[i] = l;
        cr[i] = rgb[o]     - l;
        cg[i] = rgb[o + 1] - l;
        cb[i] = rgb[o + 2] - l;
    }

    // Residual chroma speckle from demosaicing (isolated false-color pixels).
    // The CFA phase is now correctly aligned at the source, so there is no
    // period-6 false-colour lattice to erase — a 3-wide median (radius 1)
    // is sufficient to clean up isolated outlier pixels without over-smoothing.
    const CHROMA_MEDIAN_RADIUS: i32 = 1;
    cr = median_filter_separable(&cr, w, h, CHROMA_MEDIAN_RADIUS);
    cg = median_filter_separable(&cg, w, h, CHROMA_MEDIAN_RADIUS);
    cb = median_filter_separable(&cb, w, h, CHROMA_MEDIAN_RADIUS);

    // Recombine: exact luma plus median-filtered chroma.
    for i in 0..n {
        let o = i * 3;
        rgb[o]     = luma[i] + cr[i];
        rgb[o + 1] = luma[i] + cg[i];
        rgb[o + 2] = luma[i] + cb[i];
    }
}

/// 3×3 median filter on a single-channel plane, edge-clamped. Returns a new
/// buffer. Preserves edges far better than a box blur; removes isolated
/// false-color speckle without desaturating adjacent real-color pixels.
#[allow(dead_code)]
fn median_filter_3x3_plane(plane: &[f32], w: usize, h: usize) -> Vec<f32> {
    let mut out = vec![0.0f32; w * h];
    for row in 0..h {
        for col in 0..w {
            let mut win = [0.0f32; 9];
            let mut k = 0;
            for dy in -1i32..=1 {
                let r = (row as i32 + dy).clamp(0, h as i32 - 1) as usize;
                for dx in -1i32..=1 {
                    let c = (col as i32 + dx).clamp(0, w as i32 - 1) as usize;
                    win[k] = plane[r * w + c];
                    k += 1;
                }
            }
            out[row * w + col] = median9(win);
        }
    }
    out
}

/// Median of 9 values via partial selection (find the 5th-smallest).
#[inline]
#[allow(dead_code)]
fn median9(mut v: [f32; 9]) -> f32 {
    for i in 0..5 {
        let mut m = i;
        for j in (i + 1)..9 {
            if v[j] < v[m] {
                m = j;
            }
        }
        v.swap(i, m);
    }
    v[4]
}

/// Median of an odd-length window (`len` ≤ 33) via partial selection up to the
/// middle index. Allocation-free.
#[inline]
fn median_window(vals: &[f32]) -> f32 {
    let n = vals.len();
    let mid = n / 2;
    let mut v = [0.0f32; 33];
    v[..n].copy_from_slice(vals);
    for i in 0..=mid {
        let mut m = i;
        for j in (i + 1)..n {
            if v[j] < v[m] {
                m = j;
            }
        }
        v.swap(i, m);
    }
    v[mid]
}

/// Separable median filter (horizontal pass then vertical pass) of half-width
/// `radius`, edge-clamped. A separable approximation to a full (2r+1)² median:
/// far cheaper, while still erasing periodic structure up to the window width.
/// Used on the chroma planes to remove the CFA-period (6 px) false-colour
/// lattice, which a 3×3 median's reach cannot cover.
fn median_filter_separable(plane: &[f32], w: usize, h: usize, radius: i32) -> Vec<f32> {
    let width = (2 * radius + 1) as usize;
    let mut buf = vec![0.0f32; width];

    let mut tmp = vec![0.0f32; w * h];
    for row in 0..h {
        let base = row * w;
        for col in 0..w {
            if radius == 1 && col >= 1 && col + 1 < w {
                tmp[base + col] = median3(plane[base + col - 1], plane[base + col], plane[base + col + 1]);
                continue;
            }
            for k in -radius..=radius {
                let c = (col as i32 + k).clamp(0, w as i32 - 1) as usize;
                buf[(k + radius) as usize] = plane[base + c];
            }
            tmp[base + col] = median_window(&buf);
        }
    }

    // Row-major so each output row reads whole source rows; walking columns
    // strides the full row width per sample and thrashes the cache.
    let mut out = vec![0.0f32; w * h];
    for row in 0..h {
        let base = row * w;
        if radius == 1 {
            let up = row.saturating_sub(1) * w;
            let dn = (row + 1).min(h - 1) * w;
            for col in 0..w {
                out[base + col] = median3(tmp[up + col], tmp[base + col], tmp[dn + col]);
            }
            continue;
        }
        for col in 0..w {
            for k in -radius..=radius {
                let r = (row as i32 + k).clamp(0, h as i32 - 1) as usize;
                buf[(k + radius) as usize] = tmp[r * w + col];
            }
            out[base + col] = median_window(&buf);
        }
    }
    out
}

/// Middle of three values; returns the same element `median_window` would.
#[inline(always)]
fn median3(a: f32, b: f32, c: f32) -> f32 {
    let (lo, hi) = if b < a { (b, a) } else { (a, b) };
    if c < lo {
        lo
    } else if c < hi {
        c
    } else {
        hi
    }
}

/// Blend over-exposed pixels toward neutral gray so that blown highlights
/// render white instead of pink. The as-shot WB boost makes R and B clip
/// before G; without this step, areas just above 1.0 show a pink fringe
/// because R/B are at 1.0 while G still has headroom. Values remain
/// unclamped here — the final RGBA conversion clamps to [0,1].
/// The last tone step of the display-referred renders (`render_rgb` and
/// `develop::develop_reference`), on interleaved linear sRGB: without a
/// look, `curve` on luminance with negatives clamped to 0
/// (`color::apply_lut`); with one, the look (`crate::film_look`) in linear
/// Rec. 2020, back to sRGB and negatives clamped to 0 the same way.
fn apply_base_curve_or_look(rgb: &mut [f32], curve: Option<&[f32]>, look: Option<&crate::film_look::FilmLook>) {
    let Some(look) = look else {
        if let Some(curve) = curve {
            color::apply_lut(rgb, curve);
        }
        return;
    };
    use crate::working_space::{apply, conversion, Gamut};
    let space = crate::film_look::LookSpace::new();
    let to_2020 = conversion(Gamut::Srgb, Gamut::Rec2020);
    let to_srgb = conversion(Gamut::Rec2020, Gamut::Srgb);
    for px in rgb.chunks_exact_mut(3) {
        let c = apply(&to_2020, [px[0], px[1], px[2]]);
        let out = apply(&to_srgb, crate::film_look::render(&space, look, curve, c));
        for k in 0..3 {
            px[k] = out[k].max(0.0);
        }
    }
}

fn desaturate_highlights(rgb: &mut [f32]) {
    let n = rgb.len() / 3;
    for i in 0..n {
        let r = rgb[i * 3];
        let g = rgb[i * 3 + 1];
        let b = rgb[i * 3 + 2];
        let m = r.max(g).max(b);
        if m > 1.0 {
            let t = ((m - 1.0) / 0.5).min(1.0);
            rgb[i * 3]     = r + t * (m - r);
            rgb[i * 3 + 1] = g + t * (m - g);
            rgb[i * 3 + 2] = b + t * (m - b);
        }
    }
}

/// Gray-world auto white balance: scale each CFA channel so all three
/// average values match. Works well for scenes with mixed colors that
/// average to neutral. Robust against scenes with strong color casts
/// up to a point.
fn auto_wb_gray_world(normalized: &[f32], w: usize, h: usize, cfa: &[u8], cfa_period: usize) -> [f32; 3] {
    let mut sums = [0.0f64; 3];
    let mut counts = [0u64; 3];
    // Skip the outer 5% margin (overscan or sensor edge effects).
    let m_y = h / 20;
    let m_x = w / 20;
    for row in m_y..(h - m_y) {
        for col in m_x..(w - m_x) {
            let v = normalized[row * w + col];
            if v < 0.001 { continue; } // skip black/overscan
            let cfa_idx = (row % cfa_period) * cfa_period + (col % cfa_period);
            let color = cfa[cfa_idx] as usize;
            sums[color] += v as f64;
            counts[color] += 1;
        }
    }
    let avg = [
        if counts[0] > 0 { sums[0] / counts[0] as f64 } else { 1.0 },
        if counts[1] > 0 { sums[1] / counts[1] as f64 } else { 1.0 },
        if counts[2] > 0 { sums[2] / counts[2] as f64 } else { 1.0 },
    ];
    let g = avg[1].max(1e-6);
    [
        (g / avg[0].max(1e-6)) as f32,
        1.0,
        (g / avg[2].max(1e-6)) as f32,
    ]
}

pub(crate) const DEFAULT_XTRANS_CFA: [u8; 36] = [
    1, 0, 2, 1, 2, 0,
    2, 1, 1, 0, 1, 1,
    0, 1, 1, 2, 1, 1,
    1, 2, 0, 1, 0, 2,
    0, 1, 1, 2, 1, 1,
    2, 1, 1, 0, 1, 1,
];

// ── CFA header parser (TLV) ────────────────────────────────────

#[derive(Default)]
struct CfaHeaderInfo {
    /// Whether the file has a CFA header at all.
    present: bool,
    /// Tag 0x0131: the 6 × 6 pattern of an X-Trans sensor (a Bayer RAF has none).
    cfa_pattern: Option<[u8; 36]>,
    crop_top: u32,
    crop_left: u32,
    output_width: Option<u32>,
    output_height: Option<u32>,
}

/// The CFA header's records: a big-endian count, then tag, length and
/// value. A pattern entry other than 0, 1 or 2 is refused (it would index
/// a three-colour table).
fn parse_cfa_header(header: &[u8]) -> Result<CfaHeaderInfo, String> {
    let mut info = CfaHeaderInfo { present: true, ..Default::default() };
    let Some(count) = slice(header, 0, 4) else { return Ok(info) };
    let entry_count = u32::from_be_bytes(count.try_into().unwrap_or_default());
    let mut pos = 4usize;
    for _ in 0..entry_count {
        let Some(record) = slice(header, pos, 4) else { break };
        let tag = u16::from_be_bytes([record[0], record[1]]);
        let val_len = u16::from_be_bytes([record[2], record[3]]) as usize;
        pos += 4;
        let Some(value) = slice(header, pos, val_len) else { break };
        let be16 = |o: usize| u16::from_be_bytes([value[o], value[o + 1]]) as u32;
        match tag {
            // Crop offsets: top, left.
            0x0110 if val_len == 4 => (info.crop_top, info.crop_left) = (be16(0), be16(2)),
            // Output dimensions: height, width.
            0x0111 if val_len == 4 => (info.output_height, info.output_width) = (Some(be16(0)), Some(be16(2))),
            0x0131 if val_len == 36 => {
                if value.iter().any(|&c| c > 2) {
                    return Err("The RAF's colour filter pattern has a colour other than red, green or blue".into());
                }
                let mut pat = [0u8; 36];
                pat.copy_from_slice(value);
                info.cfa_pattern = Some(pat);
            }
            _ => {}
        }
        pos += val_len;
    }
    Ok(info)
}

/// The picture's size: the CFA header's output size within the frame
/// left by its crop. A crop that starts past the frame, or leaves no
/// pixels, is refused.
fn output_size(header: &CfaHeaderInfo, raw_w: u32, raw_h: u32) -> Result<(u32, u32), String> {
    let room_w = raw_w.checked_sub(header.crop_left);
    let room_h = raw_h.checked_sub(header.crop_top);
    let (Some(room_w), Some(room_h)) = (room_w, room_h) else {
        return Err(format!("The RAF's crop ({}, {}) starts outside its {raw_w}x{raw_h} frame", header.crop_left, header.crop_top));
    };
    let width = header.output_width.unwrap_or(room_w).min(room_w);
    let height = header.output_height.unwrap_or(room_h).min(room_h);
    // Below one 6 × 6 tile there is nothing the demosaics can place.
    if width < 6 || height < 6 {
        return Err(format!("The RAF's picture ({width}x{height}) is too small to develop"));
    }
    Ok((width, height))
}

/// How the strip holds its samples, from the CFA section's own tags.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum StripLayout {
    /// Two bytes a sample, little-endian.
    Plain,
    /// `bits` a sample packed into little-endian 32-bit words, each row
    /// `row_bytes` long, the first sample in a word's high bits
    /// (`msb_first`) or its low bits.
    Packed { row_bytes: usize, msb_first: bool },
    /// Fujifilm's compressed strip (`compression`).
    Compressed,
}

/// The layout tags 0xF004 (bytes a word, 0 for two-byte samples), 0xF005
/// (words a row) and 0xF006 (1 when a word's first sample is in its high
/// bits) say how the strip is stored; a strip of two-byte samples shorter
/// than the frame is compressed. Measured on the sample set: the X-A5,
/// X-A7, X-T100, X-T200 and XF10 pack 14 bits high bits first, the X-E1,
/// X-Pro1 and FinePix X100 12 bits low bits first, and every other
/// uncompressed body writes two bytes a sample.
fn strip_layout(meta: &CfaMeta, strip_len: usize) -> Result<StripLayout, String> {
    let (w, h) = (meta.width as usize, meta.height as usize);
    match meta.word_bytes {
        0 if strip_len >= w * h * 2 => Ok(StripLayout::Plain),
        0 => Ok(StripLayout::Compressed),
        4 => {
            let bits = meta.bits_per_sample as usize;
            if !(8..=16).contains(&bits) {
                return Err(format!("This RAF's packed layout of {bits}-bit samples isn't supported"));
            }
            let row_bytes = (meta.words_per_row as usize).checked_mul(4).ok_or("The RAF's packed rows are too long")?;
            if row_bytes.saturating_mul(8) < w * bits {
                return Err("The RAF's packed rows are shorter than its frame".into());
            }
            if row_bytes.checked_mul(h).is_none_or(|need| need > strip_len) {
                return Err(format!("Pixel data too small: expected {} rows of {row_bytes} bytes, got {strip_len} bytes", h));
            }
            Ok(StripLayout::Packed { row_bytes, msb_first: meta.msb_first })
        }
        n => Err(format!("This RAF stores its samples in {n}-byte words, a layout this app doesn't read yet")),
    }
}

/// A packed strip's samples, `w` × `h` of `bits` each, row by row
/// (`StripLayout::Packed`).
fn unpack_rows(strip: &[u8], w: usize, h: usize, bits: u32, row_bytes: usize, msb_first: bool) -> Result<Vec<u16>, String> {
    let mut out: Vec<u16> = Vec::new();
    out.try_reserve_exact(w * h).map_err(|_| NO_MEMORY.to_string())?;
    let mask = (1u64 << bits) - 1;
    for row in strip.chunks_exact(row_bytes).take(h) {
        let mut words = row.chunks_exact(4).map(|b| u64::from(u32::from_le_bytes([b[0], b[1], b[2], b[3]])));
        let (mut acc, mut held) = (0u64, 0u32);
        for _ in 0..w {
            if held < bits {
                // `strip_layout` checked that a row's words hold `w` samples.
                let word = words.next().unwrap_or(0);
                acc = if msb_first { (acc << 32) | word } else { acc | (word << held) };
                held += 32;
            }
            held -= bits;
            let v = if msb_first {
                let v = acc >> held;
                acc &= (1u64 << held) - 1;
                v
            } else {
                let v = acc & mask;
                acc >>= bits;
                v
            };
            out.push(v as u16);
        }
    }
    Ok(out)
}

const NO_MEMORY: &str = "not enough memory for the RAF's pixels";

// ── CFA data TIFF parser ────────────────────────────────────────

struct CfaMeta {
    width: u32,
    height: u32,
    bits_per_sample: u32,
    strip_offset: u32,
    strip_byte_count: u32,
    /// Tags 0xF004–0xF006: bytes a word of a packed strip (0 for none),
    /// words a row, and whether a word's first sample is in its high bits
    /// (`strip_layout`).
    word_bytes: u32,
    words_per_row: u32,
    msb_first: bool,
    black_level: Option<BlackLevels>,
    as_shot_wb: Option<[f32; 3]>,
    /// The lens tables of the 0xF000 sub-IFD (`lens`).
    lens_tables: lens::LensTables,
}

/// For each position of the black-level tile, a table from raw sample
/// (0..=white level) to 0..1 with that position's level subtracted
/// (clamped to 0..1 when asked; otherwise below black is negative). Sites
/// with the same level share a table, so a file with one level has the one
/// table the decoder has always built.
struct UnitTables {
    rows: usize,
    cols: usize,
    site: Vec<usize>,
    tables: Vec<Vec<f32>>,
}

impl UnitTables {
    /// `min_range` floors white minus black (`f64::NEG_INFINITY` for none).
    fn new(black: Option<&BlackLevels>, white_level: u16, min_range: f64, clamp: bool) -> Self {
        let uniform = BlackLevels::uniform(0.0);
        let black = black.unwrap_or(&uniform);
        let (rows, cols) = black.period();
        let max_val = white_level as f64;
        let mut levels: Vec<f64> = Vec::new();
        let mut tables: Vec<Vec<f32>> = Vec::new();
        let mut site = Vec::with_capacity(rows * cols);
        for r in 0..rows {
            for c in 0..cols {
                let b = black.at(r, c, 0);
                let i = match levels.iter().position(|&l| l == b) {
                    Some(i) => i,
                    None => {
                        let range = (max_val - b).max(min_range);
                        levels.push(b);
                        tables.push(
                            (0..=white_level as u32)
                                .map(|v| {
                                    let u = (v as f64 - b) / range;
                                    (if clamp { u.clamp(0.0, 1.0) } else { u }) as f32
                                })
                                .collect(),
                        );
                        levels.len() - 1
                    }
                };
                site.push(i);
            }
        }
        Self { rows, cols, site, tables }
    }

    /// The table for the sample at (`raw_row`, `raw_col`) of the uncropped
    /// raw frame, where the black-level tile starts.
    #[inline]
    fn at(&self, raw_row: usize, raw_col: usize) -> &[f32] {
        if self.tables.len() == 1 {
            return &self.tables[0];
        }
        &self.tables[self.site[(raw_row % self.rows) * self.cols + raw_col % self.cols]]
    }
}

/// A Bayer RAF's pattern over the cropped picture, as the 36 entries
/// `RafRenderParams::cfa` holds (Bayer uses the first four), 0 R, 1 G, 2 B.
/// The sensor is RGGB from its own top-left corner, so the picture's
/// pattern depends on whether the crop starts on an odd row or column: a
/// GFX 100's starts on row 7 and its pattern is GBRG, a GFX 50S II's on
/// row 8 and column 12 and its is RGGB. A Bayer RAF's CFA header has no
/// pattern record of its own (X-Trans files have one, tag 0x0131).
fn bayer_cfa(crop_top: u32, crop_left: u32) -> [u8; 36] {
    const SENSOR: [[u8; 2]; 2] = [[0, 1], [1, 2]];
    let at = |row: u32, col: u32| SENSOR[((row + crop_top) % 2) as usize][((col + crop_left) % 2) as usize];
    let cell = [at(0, 0), at(0, 1), at(1, 0), at(1, 1)];
    std::array::from_fn(|i| cell[i % 4])
}

fn parse_cfa_tiff(cfa_section: &[u8]) -> Result<CfaMeta, String> {
    let reader = TiffReader::new(cfa_section)
        .map_err(|e| format!("CFA data is not a valid TIFF: {e}"))?;

    let ifd0 = reader.read_ifd(0)
        .map_err(|e| format!("Cannot read CFA TIFF IFD0: {e}"))?;

    let sub_ifd_offset = ifd0.iter()
        .find(|e| e.tag == 0xF000)
        .and_then(|e| e.as_u32())
        .ok_or("CFA TIFF missing tag 0xF000 (Fujifilm sub-IFD)")?;

    let sub_ifd = reader.read_ifd_at(sub_ifd_offset)
        .map_err(|e| format!("Cannot read Fujifilm sub-IFD: {e}"))?;

    let get_u32 = |tag: u16| -> Option<u32> {
        sub_ifd.iter().find(|e| e.tag == tag).and_then(|e| e.as_u32())
    };

    let width = get_u32(0xF001).ok_or("Missing 0xF001 (width)")?;
    let height = get_u32(0xF002).ok_or("Missing 0xF002 (height)")?;
    let bits = get_u32(0xF003).unwrap_or(14);
    let strip_offset = get_u32(0xF007).ok_or("Missing 0xF007 (strip offset)")?;
    let strip_byte_count = get_u32(0xF008).ok_or("Missing 0xF008 (strip byte count)")?;

    let word_bytes = get_u32(0xF004).unwrap_or(0);
    let words_per_row = get_u32(0xF005).unwrap_or(0);
    let msb_first = get_u32(0xF006) == Some(1);

    // Tag 0xF00A: one black level per CFA site (36 for X-Trans).
    let black_level = sub_ifd.iter()
        .find(|e| e.tag == 0xF00A)
        .and_then(|e| BlackLevels::from_raf(&e.as_u32_vec()?));

    // Tag 0xF00D: Fujifilm as-shot white balance, LONG[3] in [G, R, B] order.
    // Green is the reference channel (typically 302); R and B are larger when
    // the scene is warm/cool. Normalising to G gives the per-channel multipliers
    // the demosaicker needs to make a neutral gray render as neutral.
    let as_shot_wb = sub_ifd.iter()
        .find(|e| e.tag == 0xF00D)
        .and_then(|e| {
            let vals = e.as_u32_vec()?;
            if vals.len() < 3 { return None; }
            let g = vals[0] as f32;
            let r = vals[1] as f32;
            let b = vals[2] as f32;
            // A channel of 0 is no white balance (it would make the
            // multipliers 0 and every temperature fitted from them NaN):
            // the frame is then read as having none.
            if g < 1.0 || r < 1.0 || b < 1.0 { return None; }
            Some([r / g, 1.0f32, b / g])
        });

    let lens_tables = lens::LensTables::from_ifd(&sub_ifd);

    Ok(CfaMeta { width, height, bits_per_sample: bits, strip_offset, strip_byte_count, word_bytes, words_per_row, msb_first, black_level, as_shot_wb, lens_tables })
}

// ── X-Trans detection ───────────────────────────────────────────

/// The sensor by the camera's name, for a RAF with no CFA header only:
/// the header's pattern record decides for every other (`prepare_raf`).
fn camera_model_is_xtrans(model: &str) -> bool {
    let m = model.to_uppercase();
    if m.contains("X-A") || m.contains("GFX") || m.contains("XF") {
        return false;
    }
    m.contains("X-T") || m.contains("X-H") || m.contains("X-PRO") || m.contains("X-E")
        || m.contains("X-S") || m.contains("X100") || m.contains("X70")
        || m.contains("X-M")
}

// ── Color matrices ──────────────────────────────────────────────

/// XYZ → camera matrices (× 10000) of the bodies `camera_colour` has no
/// matrix for, by exact model (`fujifilm_model_is`).
const XYZ_TO_CAMERA: &[(&[&str], [f64; 9])] = &[
    (&["X-H2S"], [12662.0, -5961.0, -1025.0, -4129.0, 12025.0, 2399.0, -752.0, 1455.0, 6531.0]),
    (
        &["X-T2", "X-T1", "X-T10", "X-E2", "X-Pro1", "X100S", "X100T"],
        [10413.0, -3996.0, -993.0, -3721.0, 11640.0, 2361.0, -733.0, 1540.0, 6011.0],
    ),
];

/// A GFX body with no matrix of its own.
const XYZ_TO_CAMERA_GFX: [f64; 9] = [11771.0, -4689.0, -1322.0, -3625.0, 11999.0, 1830.0, -612.0, 1412.0, 6466.0];

/// X-Trans 3 (X-T20, X-E3, X-H1, X-Pro2, X100F) and any other body.
const XYZ_TO_CAMERA_DEFAULT: [f64; 9] = [11434.0, -4948.0, -1210.0, -3746.0, 12042.0, 1903.0, -666.0, 1479.0, 6365.0];

/// The camera → sRGB matrix of a RAF's body, by its exact model.
fn color_matrix_for_model(model: &str) -> [f32; 9] {
    // A sensor with a matrix in `camera_colour` takes it. Its rows sum to
    // 1, so the neutralizing and row-normalizing callers leave it as it is.
    if let Some(matrix) = crate::camera_colour::fujifilm(model) {
        return matrix;
    }
    let is = |name: &&str| crate::camera_colour::fujifilm_model_is(model, name);
    let cm = XYZ_TO_CAMERA
        .iter()
        .find(|(names, _)| names.iter().any(is))
        .map(|(_, cm)| *cm)
        // A medium-format body this table does not know yet: the family's.
        .unwrap_or(if model.trim_start().to_ascii_uppercase().starts_with("GFX") { XYZ_TO_CAMERA_GFX } else { XYZ_TO_CAMERA_DEFAULT });
    color::color_matrix_to_srgb(&cm.map(|v| v / 10000.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One level: one table, the formula the decoder always used.
    #[test]
    fn one_black_level_builds_the_old_table() {
        let black = BlackLevels::from_raf(&[1020; 36]).unwrap();
        let unit = UnitTables::new(Some(&black), 16383, f64::NEG_INFINITY, true);
        assert_eq!(unit.tables.len(), 1);
        for v in [0u32, 1020, 1021, 5000, 16383] {
            let old = ((v as f64 - 1020.0) / (16383.0 - 1020.0)).clamp(0.0, 1.0) as f32;
            assert_eq!(unit.at(3, 5)[v as usize], old);
        }
        assert_eq!(UnitTables::new(None, 255, f64::NEG_INFINITY, true).at(0, 0)[255], 1.0);
    }

    /// Each site subtracts its own level, the tile starting at the raw
    /// frame's corner.
    #[test]
    fn black_levels_are_subtracted_per_site() {
        let black = BlackLevels::from_raf(&[100, 200, 300, 400]).unwrap();
        let unit = UnitTables::new(Some(&black), 1000, f64::NEG_INFINITY, true);
        assert_eq!(unit.tables.len(), 4);
        assert_eq!(unit.at(0, 0)[100], 0.0);
        assert_eq!(unit.at(0, 1)[200], 0.0);
        assert_eq!(unit.at(1, 0)[300], 0.0);
        assert_eq!(unit.at(3, 3)[400], 0.0);
        assert_eq!(unit.at(2, 1)[600], 0.5, "(600 - 200) / (1000 - 200)");
    }

    /// A Bayer RAF's pattern is the sensor's RGGB as the crop finds it.
    #[test]
    fn a_bayer_rafs_pattern_follows_its_crop() {
        let cell = |top, left| bayer_cfa(top, left)[..4].to_vec();
        assert_eq!(cell(0, 0), [0, 1, 1, 2], "RGGB");
        assert_eq!(cell(8, 12), [0, 1, 1, 2], "a GFX 50S II: RGGB");
        assert_eq!(cell(7, 8), [1, 2, 0, 1], "a GFX 100: GBRG");
        assert_eq!(cell(0, 1), [1, 0, 2, 1], "GRBG");
        assert_eq!(cell(1, 1), [2, 1, 1, 0], "BGGR");
        let whole = bayer_cfa(7, 8);
        assert!((0..36).all(|i| whole[i] == whole[i % 4]));
    }

    fn meta(word_bytes: u32, words_per_row: u32, msb_first: bool, bits: u32) -> CfaMeta {
        CfaMeta { width: 16, height: 8, bits_per_sample: bits, strip_offset: 0, strip_byte_count: 0, word_bytes, words_per_row, msb_first, black_level: None, as_shot_wb: None, lens_tables: Default::default() }
    }

    /// The layout is the file's tags': two-byte samples fill the frame,
    /// fewer bytes are compressed, packed words give their rows.
    #[test]
    fn the_strip_layout_comes_from_the_files_tags() {
        assert_eq!(strip_layout(&meta(0, 0, false, 14), 256), Ok(StripLayout::Plain));
        assert_eq!(strip_layout(&meta(0, 0, false, 14), 100), Ok(StripLayout::Compressed));
        // 16 samples of 14 bits are 7 words.
        assert_eq!(strip_layout(&meta(4, 7, true, 14), 7 * 4 * 8), Ok(StripLayout::Packed { row_bytes: 28, msb_first: true }));
        assert!(strip_layout(&meta(4, 7, true, 14), 7 * 4 * 8 - 1).is_err(), "rows past the strip");
        assert!(strip_layout(&meta(4, 6, true, 14), 6 * 4 * 8).is_err(), "rows too short for the width");
        assert!(strip_layout(&meta(4, u32::MAX, true, 14), 1000).is_err(), "rows that wrap");
        assert!(strip_layout(&meta(4, 7, true, 20), 7 * 4 * 8).is_err(), "samples wider than 16 bits");
        assert!(strip_layout(&meta(2, 7, true, 14), 1000).is_err(), "an unknown word size");
    }

    /// Both packings, against samples packed here by hand.
    #[test]
    fn packed_rows_unpack_in_both_bit_orders() {
        let values: Vec<u16> = (0..16).map(|i| (i * 1021 + 7) as u16 & 0x3fff).collect();
        // High bits first: the samples as one big-endian bit string, cut
        // into 32-bit words stored little-endian.
        let mut bits_msb: Vec<bool> = values.iter().flat_map(|&v| (0..14).rev().map(move |b| v >> b & 1 == 1)).collect();
        bits_msb.resize(7 * 32, false);
        let msb: Vec<u8> = bits_msb.chunks(32).flat_map(|w| w.iter().fold(0u32, |a, &b| a << 1 | b as u32).to_le_bytes()).collect();
        assert_eq!(unpack_rows(&msb, 16, 1, 14, 28, true).unwrap(), values);
        // Low bits first: the samples as one little-endian bit string.
        let twelve: Vec<u16> = values.iter().map(|v| v & 0xfff).collect();
        let mut acc = 0u128;
        for (i, &v) in twelve.iter().enumerate().take(10) {
            acc |= (v as u128) << (12 * i);
        }
        let mut lsb = acc.to_le_bytes()[..15].to_vec();
        lsb.resize(16, 0);
        assert_eq!(unpack_rows(&lsb, 10, 1, 12, 16, false).unwrap(), twelve[..10]);
    }

    /// A RAF container around a CFA header and a CFA section, with each
    /// header field overridable: the traps below are what a damaged or
    /// crafted file can put there.
    struct Crafted {
        header: Vec<u8>,
        sub_ifd: Vec<(u16, u32)>,
        strip: Vec<u8>,
        cfa_offset_override: Option<(u32, u32)>,
    }

    impl Crafted {
        fn new() -> Self {
            // A 12 × 12 plain frame, cropped by (0, 0) to 12 × 12.
            let mut header = Vec::new();
            header.extend_from_slice(&2u32.to_be_bytes());
            header.extend_from_slice(&[0x01, 0x10, 0, 4, 0, 0, 0, 0]);
            header.extend_from_slice(&[0x01, 0x11, 0, 4, 0, 12, 0, 12]);
            Self {
                header,
                sub_ifd: vec![(0xF001, 12), (0xF002, 12), (0xF003, 14)],
                strip: (0..12 * 12).flat_map(|i: u32| ((1024 + i * 37) as u16).to_le_bytes()).collect(),
                cfa_offset_override: None,
            }
        }

        fn bytes(&self) -> Vec<u8> {
            // CFA section: a little-endian TIFF, IFD0 with 0xF000 → sub-IFD.
            let mut tiff = b"II*\0".to_vec();
            tiff.extend_from_slice(&8u32.to_le_bytes());
            let sub_at = 8 + 2 + 12 + 4;
            tiff.extend_from_slice(&1u16.to_le_bytes());
            tiff.extend_from_slice(&0xF000u16.to_le_bytes());
            tiff.extend_from_slice(&4u16.to_le_bytes());
            tiff.extend_from_slice(&1u32.to_le_bytes());
            tiff.extend_from_slice(&(sub_at as u32).to_le_bytes());
            tiff.extend_from_slice(&0u32.to_le_bytes());
            let mut entries = self.sub_ifd.clone();
            let strip_at = sub_at + 2 + 12 * (entries.len() + 2) + 4;
            if !entries.iter().any(|e| e.0 == 0xF007) {
                entries.push((0xF007, strip_at as u32));
            }
            if !entries.iter().any(|e| e.0 == 0xF008) {
                entries.push((0xF008, self.strip.len() as u32));
            }
            entries.sort();
            tiff.extend_from_slice(&(entries.len() as u16).to_le_bytes());
            for (tag, value) in &entries {
                tiff.extend_from_slice(&tag.to_le_bytes());
                tiff.extend_from_slice(&4u16.to_le_bytes());
                tiff.extend_from_slice(&1u32.to_le_bytes());
                tiff.extend_from_slice(&value.to_le_bytes());
            }
            tiff.extend_from_slice(&0u32.to_le_bytes());
            tiff.resize(strip_at.max(tiff.len()), 0);
            tiff.extend_from_slice(&self.strip);

            let mut file = vec![0u8; 120];
            file[..16].copy_from_slice(b"FUJIFILMCCD-RAW ");
            file[28..34].copy_from_slice(b"X-TEST");
            let header_at = file.len() as u32;
            file[92..96].copy_from_slice(&header_at.to_be_bytes());
            file[96..100].copy_from_slice(&(self.header.len() as u32).to_be_bytes());
            file.extend_from_slice(&self.header);
            let (cfa_at, cfa_len) = self.cfa_offset_override.unwrap_or((file.len() as u32, tiff.len() as u32));
            file[100..104].copy_from_slice(&cfa_at.to_be_bytes());
            file[104..108].copy_from_slice(&cfa_len.to_be_bytes());
            file.extend_from_slice(&tiff);
            file
        }

        fn prepare(&self) -> Result<RafMosaic, String> {
            prepare_raf(&self.bytes(), RafDecodeOpts::default())
        }
    }

    #[test]
    fn a_well_formed_crafted_container_prepares() {
        let prep = Crafted::new().prepare().expect("the crafted file prepares");
        assert_eq!((prep.params.width, prep.params.height), (12, 12));
        assert!(!prep.params.is_xtrans, "no pattern record: Bayer");
    }

    #[test]
    fn offsets_that_wrap_or_run_past_the_file_are_refused() {
        let mut c = Crafted::new();
        c.cfa_offset_override = Some((u32::MAX - 3, 16));
        assert!(c.prepare().is_err());
        c.cfa_offset_override = Some((200, u32::MAX));
        assert!(c.prepare().is_err());
        assert!(read_wb_info(&c.bytes()).is_err());
        // A strip whose offset and length wrap.
        let mut c = Crafted::new();
        c.sub_ifd.extend([(0xF007, u32::MAX - 1), (0xF008, 8)]);
        assert!(c.prepare().is_err());
        // A preview pointer past the end is no preview, not a trap.
        let mut bytes = Crafted::new().bytes();
        bytes[84..88].copy_from_slice(&(u32::MAX - 2).to_be_bytes());
        bytes[88..92].copy_from_slice(&16u32.to_be_bytes());
        assert!(extract_jpeg_preview(&bytes).is_err());
        assert!(prepare_raf(&bytes, RafDecodeOpts::default()).is_ok());
    }

    #[test]
    fn a_crop_outside_the_frame_or_an_empty_picture_is_refused() {
        for (top, left) in [(0u16, 13u16), (13, 0), (12, 12)] {
            let mut c = Crafted::new();
            c.header[8..12].copy_from_slice(&[(top >> 8) as u8, top as u8, (left >> 8) as u8, left as u8]);
            assert!(c.prepare().is_err(), "crop {top}, {left}");
        }
        let mut c = Crafted::new();
        c.header[16..20].copy_from_slice(&[0, 0, 0, 12]);
        assert!(c.prepare().is_err(), "an output height of 0");
    }

    #[test]
    fn a_pattern_with_a_fourth_colour_is_refused() {
        let mut c = Crafted::new();
        c.header[3] = 3;
        c.header.extend_from_slice(&[0x01, 0x31, 0, 36]);
        c.header.extend_from_slice(&DEFAULT_XTRANS_CFA);
        assert!(c.prepare().unwrap().params.is_xtrans, "a pattern record: X-Trans");
        let at = c.header.len() - 36;
        c.header[at + 5] = 3;
        assert!(c.prepare().is_err());
    }

    #[test]
    fn a_header_count_past_its_records_stops_at_the_end() {
        let mut c = Crafted::new();
        c.header[..4].copy_from_slice(&u32::MAX.to_be_bytes());
        // A record whose length runs past the header.
        c.header.extend_from_slice(&[0x01, 0x31, 0xff, 0xff]);
        assert!(c.prepare().is_ok());
    }

    #[test]
    fn packed_strips_too_short_for_their_rows_are_refused() {
        let mut c = Crafted::new();
        // 12 samples of 14 bits need 6 words a row; give 5.
        c.sub_ifd.extend([(0xF004, 4), (0xF005, 5), (0xF006, 1)]);
        c.strip.truncate(5 * 4 * 12);
        assert!(c.prepare().is_err());
        let mut c = Crafted::new();
        c.sub_ifd.extend([(0xF004, 4), (0xF005, 6), (0xF006, 1)]);
        c.strip.truncate(6 * 4 * 12);
        assert!(c.prepare().is_ok());
        c.strip.truncate(6 * 4 * 11);
        assert!(c.prepare().is_err());
    }

    #[test]
    fn detect_cfa_shift_finds_correct_phase() {
        // Build a synthetic mosaic where green positions (per a (1,1)-shifted pattern)
        // are 1.8× brighter than R/B sites. Use crop_top=3, crop_left=0, at which
        // the file's pattern (`raw_frame_cfa`) is this one at (1,1):
        //   (3 % 6 + 4) % 6 = 1, (0 % 6 + 1) % 6 = 1
        let target_rs = 1usize;
        let target_cs = 1usize;

        // Build the "true" CFA for the output crop: base_pat shifted by (1,1).
        let base_pat = DEFAULT_XTRANS_CFA;
        let true_cfa = shift_cfa(&base_pat, target_rs, target_cs);

        let w = 48usize;
        let h = 48usize;
        let mut mosaic = vec![0.0f32; w * h];
        for row in 0..h {
            for col in 0..w {
                let cfa_idx = (row % 6) * 6 + (col % 6);
                // Fuji green (index 1 in base_pat) is ~1.8× brighter than R/B.
                // After shift_cfa remapping, green = standard index 1.
                mosaic[row * w + col] = if true_cfa[cfa_idx] == 1 { 0.18 } else { 0.10 };
            }
        }

        // (1,1) is among the best-scoring ties and is the file's pattern, so
        // the detector returns it.
        let (rs, cs) = detect_cfa_shift(&mosaic, w, h, &base_pat, 3, 0);
        assert_eq!((rs, cs), (target_rs, target_cs),
            "detector returned ({rs},{cs}), expected ({target_rs},{target_cs})");
    }

    /// The pattern rows X-Trans II and III files carry in tag 0x0131:
    /// `DEFAULT_XTRANS_CFA` (what X-Trans 4 and 5 files carry) one row up.
    const XTRANS_III_ROWS: [u8; 36] = [
        2, 1, 1, 0, 1, 1,
        0, 1, 1, 2, 1, 1,
        1, 2, 0, 1, 0, 2,
        0, 1, 1, 2, 1, 1,
        2, 1, 1, 0, 1, 1,
        1, 0, 2, 1, 2, 0,
    ];

    /// A mosaic whose green sites (standard index 1 of `cfa`) are brighter
    /// than its red and blue ones, which are equal: brightness alone cannot
    /// tell red from blue.
    fn green_bright_mosaic(cfa: &[u8; 36], w: usize, h: usize) -> Vec<f32> {
        (0..w * h).map(|i| if cfa[(i / w % 6) * 6 + i % w % 6] == 1 { 0.18 } else { 0.10 }).collect()
    }

    /// Whatever the crop, the detector settles red against blue as the
    /// file's pattern lays them out, for both pattern layouts files carry:
    /// that pattern is always among the green-equivalent ties.
    #[test]
    fn the_tie_break_takes_red_and_blue_from_the_files_pattern() {
        let (w, h) = (48, 48);
        for base_pat in [DEFAULT_XTRANS_CFA, XTRANS_III_ROWS] {
            for crop_top in 12..18 {
                for crop_left in 18..24 {
                    let truth = raw_frame_cfa(&base_pat, crop_top, crop_left);
                    let mosaic = green_bright_mosaic(&truth, w, h);
                    let (rs, cs) = detect_cfa_shift(&mosaic, w, h, &base_pat, crop_top, crop_left);
                    assert_eq!(shift_cfa(&base_pat, rs, cs), truth, "crop ({crop_top}, {crop_left}), pattern {:?}", &base_pat[..6]);
                }
            }
        }
    }

    /// For the pattern rows X-Trans 4 and 5 files carry, the file's pattern
    /// is the shift (crop + (4, 1)) % 6 the detector took before it read
    /// the pattern this way: those files decode as they always did.
    #[test]
    fn xtrans_4_and_5_patterns_keep_their_phase() {
        for t in 0..6 {
            for l in 0..6 {
                assert_eq!(raw_frame_cfa(&DEFAULT_XTRANS_CFA, t, l), shift_cfa(&DEFAULT_XTRANS_CFA, (t + 4) % 6, (l + 1) % 6), "crop ({t}, {l})");
            }
        }
    }

    /// An X-Trans III frame cropped at (16, 16): its picture opens on
    /// green, red, green, green, blue, green, and the next row has red and
    /// blue the other way round. Shift (crop + (4, 1)) % 6 is not even a
    /// green-equivalent phase of these rows.
    #[test]
    fn an_xtrans_iii_crop_opens_on_green_then_red() {
        let cfa = raw_frame_cfa(&XTRANS_III_ROWS, 16, 16);
        assert_eq!(cfa[..6], [1, 0, 1, 1, 2, 1]);
        assert_eq!(cfa[6..12], [1, 2, 1, 1, 0, 1]);
        let old = shift_cfa(&XTRANS_III_ROWS, (16 + 4) % 6, (16 + 1) % 6);
        assert!((0..36).any(|i| (old[i] == 1) != (cfa[i] == 1)));
    }

    #[test]
    fn row_normalized_matrix_keeps_gray_neutral() {
        // The row-normalized per-camera matrix must map a neutral input
        // (R=G=B) to a neutral output — no magenta/green cast.
        for model in ["X-T5", "X-T4", "X-T3", "X-T2", "GFX100", "X100VI", "unknown"] {
            let m = normalize_matrix_rows(color_matrix_for_model(model));
            for r in 0..3 {
                let sum = m[r * 3] + m[r * 3 + 1] + m[r * 3 + 2];
                assert!((sum - 1.0).abs() < 1e-5, "{model} row {r} sums to {sum}");
            }
            let mut rgb = [0.5f32, 0.5, 0.5];
            color::apply_matrix(&mut rgb, &m);
            assert!(
                (rgb[0] - 0.5).abs() < 1e-5
                    && (rgb[1] - 0.5).abs() < 1e-5
                    && (rgb[2] - 0.5).abs() < 1e-5,
                "{model} gray → {:?}",
                rgb
            );
        }
    }

    #[test]
    fn unsharp_mask_leaves_flat_field_untouched() {
        // A flat field has no high-frequency detail, so sharpening is a no-op.
        let w = 8;
        let h = 8;
        let mut rgb = vec![0.5f32; w * h * 3];
        unsharp_mask_luma(&mut rgb, w, h, CAPTURE_SHARPEN_AMOUNT);
        for v in &rgb {
            assert!((v - 0.5).abs() < 1e-5, "flat field changed: {v}");
        }
    }

    #[test]
    fn unsharp_mask_increases_edge_contrast_without_color_shift() {
        // A vertical gray step edge should get crisper (the dark side darker,
        // the light side lighter near the edge) while staying neutral gray.
        let w = 9;
        let h = 3;
        let mut rgb = vec![0.0f32; w * h * 3];
        for row in 0..h {
            for col in 0..w {
                let v = if col < w / 2 { 0.3 } else { 0.7 };
                let o = (row * w + col) * 3;
                rgb[o] = v;
                rgb[o + 1] = v;
                rgb[o + 2] = v;
            }
        }
        let before = rgb.clone();
        unsharp_mask_luma(&mut rgb, w, h, CAPTURE_SHARPEN_AMOUNT);

        // Pixel just left of the edge gets darker; just right gets lighter.
        let mid = h / 2;
        let left = (mid * w + (w / 2 - 1)) * 3;
        let right = (mid * w + (w / 2)) * 3;
        assert!(rgb[left] < before[left], "left of edge should darken");
        assert!(rgb[right] > before[right], "right of edge should brighten");
        // Output stays neutral gray (R==G==B) everywhere.
        for i in 0..w * h {
            let o = i * 3;
            assert!((rgb[o] - rgb[o + 1]).abs() < 1e-5 && (rgb[o + 1] - rgb[o + 2]).abs() < 1e-5);
        }
    }

    #[test]
    fn apply_saturation_neutral_gray_unchanged() {
        // A neutral gray pixel (R==G==B) has zero chroma, so boosting
        // saturation must leave it unchanged.
        let mut rgb = vec![0.5f32, 0.5, 0.5];
        apply_saturation(&mut rgb, 1.35);
        assert!((rgb[0] - 0.5).abs() < 1e-5 && (rgb[1] - 0.5).abs() < 1e-5 && (rgb[2] - 0.5).abs() < 1e-5,
            "gray should be unchanged: {:?}", rgb);
    }

    #[test]
    fn apply_saturation_colored_pixel_gains_chroma() {
        // A colored pixel should have a wider channel spread after saturation boost.
        let mut rgb = vec![0.8f32, 0.4, 0.3];
        let before_spread = rgb[0] - rgb[2];
        apply_saturation(&mut rgb, 1.35);
        let after_spread = rgb[0] - rgb[2];
        assert!(after_spread > before_spread,
            "channel spread should increase: before={before_spread} after={after_spread}");
    }

    #[test]
    fn denoise_chroma_leaves_neutral_gray_unchanged() {
        // A uniform gray image has zero chroma on every pixel; median-filtering
        // zero planes and adding them back must yield exactly the original values.
        let w = 8;
        let h = 8;
        let gray = 0.4f32;
        let mut rgb: Vec<f32> = (0..w * h).flat_map(|_| [gray, gray, gray]).collect();
        denoise_chroma(&mut rgb, w, h);
        for (i, &v) in rgb.iter().enumerate() {
            assert!(
                (v - gray).abs() < 1e-5,
                "neutral gray changed at index {i}: expected {gray}, got {v}"
            );
        }
    }

    #[test]
    fn denoise_chroma_reduces_single_off_color_pixel() {
        // A single magenta-ish pixel on an otherwise neutral gray field.
        // A 3×3 median on the chroma planes replaces the isolated outlier
        // with the surrounding gray's zero-chroma, so the center pixel
        // becomes neutral. Mean luma is unaffected.
        let w = 9;
        let h = 9;
        let gray = 0.5f32;
        let mut rgb: Vec<f32> = (0..w * h).flat_map(|_| [gray, gray, gray]).collect();

        // Place a single noisy (magenta-ish) pixel at the center.
        let cx = 4;
        let cy = 4;
        let o = (cy * w + cx) * 3;
        rgb[o]     = 0.8;   // R high
        rgb[o + 1] = 0.3;   // G low
        rgb[o + 2] = 0.8;   // B high

        // Record mean luma before.
        let mean_luma_before: f32 = (0..w * h)
            .map(|i| 0.2126 * rgb[i * 3] + 0.7152 * rgb[i * 3 + 1] + 0.0722 * rgb[i * 3 + 2])
            .sum::<f32>() / (w * h) as f32;

        denoise_chroma(&mut rgb, w, h);

        let mean_luma_after: f32 = (0..w * h)
            .map(|i| 0.2126 * rgb[i * 3] + 0.7152 * rgb[i * 3 + 1] + 0.0722 * rgb[i * 3 + 2])
            .sum::<f32>() / (w * h) as f32;

        // Luma is preserved globally (median on zero-sum chroma planes is a no-op for luma).
        assert!(
            (mean_luma_before - mean_luma_after).abs() < 1e-4,
            "mean luma shifted: before={mean_luma_before} after={mean_luma_after}"
        );

        // The center pixel's chroma spread is eliminated: median picks the
        // surrounding gray's zero chroma, so the pixel becomes neutral.
        let center_r = rgb[o];
        let center_g = rgb[o + 1];
        let center_b = rgb[o + 2];
        let spread_after = (center_r - center_g).abs().max((center_b - center_g).abs());
        let spread_before = (0.8f32 - 0.3f32).abs().max((0.8f32 - 0.3f32).abs());
        assert!(
            spread_after < spread_before * 0.5,
            "off-color pixel chroma not sufficiently reduced: before={spread_before:.3} after={spread_after:.3}"
        );
    }

    #[test]
    fn median3_matches_median_window() {
        let vals = [-1.0f32, 0.0, 0.5, 0.5, 2.0];
        for &a in &vals {
            for &b in &vals {
                for &c in &vals {
                    assert_eq!(median3(a, b, c), median_window(&[a, b, c]), "{a} {b} {c}");
                }
            }
        }
    }

    #[test]
    fn render_params_survive_json_exactly_for_every_camera_matrix() {
        // Workers receive the params as JSON; a float that came back one ulp
        // off would make their bands differ from the whole-frame render.
        for model in ["X100VI", "X-T5", "X-T4", "X-T3", "X-T2", "GFX 100S", "X-UNKNOWN"] {
            let params = RafRenderParams {
                width: 10,
                height: 10,
                cfa: DEFAULT_XTRANS_CFA.to_vec(),
                is_xtrans: true,
                demosaic: DemosaicMode::Markesteijn,
                denoise: true,
                cam_to_srgb: color::neutralize_matrix(&color_matrix_for_model(model)),
                film_mode: Some(0x200),
                colour_mode: Some(0x501),
                orientation: 6,
                white_level: 16383,
                clip_levels: Some([1.7, 1.0, 1.8]),
                highlight_chroma: None,
            };
            let json = serde_json::to_string(&params).unwrap();
            let back: RafRenderParams = serde_json::from_str(&json).unwrap();
            let bits = |m: &[f32; 9]| m.map(f32::to_bits);
            assert_eq!(bits(&back.cam_to_srgb), bits(&params.cam_to_srgb), "{model}");
            assert_eq!(back.cfa, params.cfa);
            assert_eq!(back.film_mode, params.film_mode);
            assert_eq!(back.colour_mode, params.colour_mode);
            assert_eq!(back.orientation, params.orientation);
        }
        // Params written before the tag was recorded: no monochrome.
        let mut json: serde_json::Value = serde_json::to_value(RafRenderParams {
            width: 6, height: 6, cfa: DEFAULT_XTRANS_CFA.to_vec(), is_xtrans: true, demosaic: DemosaicMode::Markesteijn,
            denoise: true, cam_to_srgb: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], film_mode: None, colour_mode: None,
            orientation: 1, white_level: 16383, clip_levels: None, highlight_chroma: None,
        }).unwrap();
        json.as_object_mut().unwrap().remove("colourMode");
        let old: RafRenderParams = serde_json::from_value(json).unwrap();
        assert_eq!(old.colour_mode, None);
        assert_eq!(old.monochrome(), None);
    }

    /// A makernote IFD of `entries` (tag, SHORT value), little-endian.
    fn makernote_ifd(entries: &[(u16, u16)]) -> Vec<u8> {
        let mut v = (entries.len() as u16).to_le_bytes().to_vec();
        for &(tag, value) in entries {
            v.extend_from_slice(&tag.to_le_bytes());
            v.extend_from_slice(&3u16.to_le_bytes());
            v.extend_from_slice(&1u32.to_le_bytes());
            v.extend_from_slice(&value.to_le_bytes());
            v.extend_from_slice(&[0, 0]);
        }
        v.extend_from_slice(&0u32.to_le_bytes());
        v
    }

    #[test]
    fn the_makernote_says_when_the_camera_shot_in_monochrome() {
        let mut info = RafExifInfo::default();
        read_makernote_ifd(&makernote_ifd(&[(0x1002, 0), (0x1003, 0x501), (0x1400, 1)]), &mut info);
        assert_eq!(info.colour_mode, Some(0x501));
        assert_eq!(info.film_mode, None);
        assert_eq!(info.colour_mode.and_then(monochrome_for_colour_tag), Some(Monochrome::RedFilter));

        let mut info = RafExifInfo::default();
        read_makernote_ifd(&makernote_ifd(&[(0x1003, 0), (0x1401, 0x200)]), &mut info);
        assert_eq!((info.colour_mode, info.film_mode), (Some(0), Some(0x200)));
        assert_eq!(info.colour_mode.and_then(monochrome_for_colour_tag), None);

        // A truncated IFD reads what it can and stops.
        let mut info = RafExifInfo::default();
        let ifd = makernote_ifd(&[(0x1401, 0x600), (0x1003, 0x300)]);
        read_makernote_ifd(&ifd[..2 + 12 + 6], &mut info);
        assert_eq!((info.film_mode, info.colour_mode), (Some(0x600), None));
        read_makernote_ifd(&[], &mut info);
    }

    #[test]
    fn only_the_monochrome_values_of_the_colour_tag_are_monochrome() {
        for (v, want) in [
            (0x300, Monochrome::Plain), (0x301, Monochrome::RedFilter), (0x302, Monochrome::YellowFilter),
            (0x303, Monochrome::GreenFilter), (0x310, Monochrome::Sepia), (0x500, Monochrome::Plain),
            (0x501, Monochrome::RedFilter), (0x502, Monochrome::YellowFilter), (0x503, Monochrome::GreenFilter),
        ] {
            assert_eq!(monochrome_for_colour_tag(v), Some(want), "{v:#x}");
        }
        // Colour settings, among them the ones near the monochrome values.
        for v in [0x000, 0x080, 0x100, 0x180, 0x200, 0x304, 0x400, 0x4c0, 0x4e0, 0x504, 0x8000, 0xffff] {
            assert_eq!(monochrome_for_colour_tag(v), None, "{v:#x}");
        }
    }

    #[test]
    fn color_matrix_is_finite_and_sane() {
        // Diagonal-dominant, finite coefficients — a real cam→sRGB matrix,
        // not the degenerate identity returned on inversion failure.
        for model in ["X-T5", "X-T2"] {
        let m = color_matrix_for_model(model);
        for v in m {
            assert!(v.is_finite());
        }
        assert!(m[0] > 0.0 && m[4] > 0.0 && m[8] > 0.0, "diagonal must be positive: {m:?}");
        assert_ne!(m, [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], "matrix inversion failed");
        }
    }
}
