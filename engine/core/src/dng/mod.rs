//! DNG raw image decoder with Apple ProRAW support.
//!
//! ## Architecture
//!
//! - `tiff.rs`    — TIFF IFD parser (both LE and BE), extracts all DNG-specific
//!                  tags from IFD0 and SubIFDs.
//! - `ljpeg.rs`   — Lossless JPEG decoder (SOF3, all 7 predictor modes). Apple
//!                  ProRAW uses this for pixel data compression. Not the same as
//!                  regular lossy JPEG.
//! - `demosaic.rs` — Bayer CFA demosaicing (GBTF green, MLRI red and blue) for every Bayer format.
//!                  Not used for Linear DNG (Apple ProRAW) which is pre-demosaiced.
//! - `color.rs`   — White balance, color matrix (camera RGB → XYZ → sRGB),
//!                  sRGB gamma, and LUT application.
//!
//! ## Processing pipeline
//!
//! For both Linear DNG (Apple ProRAW) and standard CFA DNG:
//!   LinearizationTable → keep the ActiveArea and DefaultCrop → normalize →
//!   WB(AsShotNeutral) → neutralized cam→sRGB matrix → BaselineExposure →
//!   ProfileToneCurve → sRGB gamma → auto-levels → EXIF orientation
//!
//! Checked on real files: Apple ProRAW (LinearRaw, 10-bit with a
//! LinearizationTable), and Adobe DNG Converter 9.8 files of a Canon EOS 5D
//! Mark III frame (`tests/dng_adobe.rs`): the Bayer mosaic uncompressed and
//! as lossless JPEG tiles (an active area masking a border, a 2 × 2 black
//! level, a default crop), and its LinearRaw variants, uncompressed and
//! lossless. Each lines up with its own preview and macOS's decode, with
//! hues within 2° of them; the uncompressed and lossless files decode bit
//! for bit the same. Lossy JPEG DNGs (`Compression` 34892) are read as
//! tiles of 8-bit LinearRaw RGB (`decode_lossy_tiled`) for the linear path,
//! whose `OpcodeList2` makes them linear (`opcodes`), and for this baked
//! decode, which applies the same polynomials after normalizing.
//!
//! (This baked decode leaves the gain map off by default — see the
//! ProfileGainTableMap note below. The linear path, `linear::prepare_dng`,
//! applies it by the specification: `gain_map`.)
//!
//! The TIFF Orientation tag (0x0112) is applied last so portrait shots
//! (orientation 6/8) load upright; see `crate::orientation`.
//!
//! ## Key discoveries
//!
//! - Apple ProRAW stores 10-bit sensor data with a non-linear LinearizationTable
//!   (tag 50712) that maps raw ADC codes to linearized 16-bit values. The table
//!   is roughly cubic — raw code 100 maps to ~160 (out of 65535), not ~6400.
//!   Without applying the table, shadow values are ~40x too bright and the tonal
//!   response is completely wrong, producing blown-out images with extreme
//!   contrast scenes (e.g., concert with stage lighting). Always apply the table
//!   before normalization when present.
//!
//! - Apple ProRAW (Linear DNG) carries camera-native linear data that DOES need
//!   the color matrix. Despite AsShotNeutral≈[1,1,1], the pixels are NOT in sRGB
//!   — they are in camera native space and require the WB + matrix pass for
//!   correct color (green foliage, neutral whites). Skipping the matrix leaves
//!   a desaturated gray-green cast.
//!
//! - The raw inverse-ColorMatrix (camera→XYZ→sRGB) does not preserve neutral:
//!   its row sums are far from 1 (~3 / 0.6 / 1.9 for Apple), so a neutral gray
//!   maps to magenta. `color::neutralize_matrix` column-scales the matrix to
//!   force neutral→neutral while keeping the off-diagonal saturation structure.
//!   Always applied to the ColorMatrix path; the ForwardMatrix path is already
//!   neutral-preserving by construction and is NOT neutralized.
//!
//! - After LinearizationTable is applied, WhiteLevel (65535) is authoritative for
//!   normalization. The measured-max heuristic (for detecting Apple's wrong
//!   WhiteLevel on un-linearized data) is skipped when a table is present.
//!
//! - ProfileGainTableMap (tag 52525, DNG 1.6) is Apple's proprietary
//!   local-tone map. Correct application requires an underdocumented
//!   overrange/diffuse-white normalization; without it the image washes out.
//!   Disabled by default (set `DNG_ENABLE_GAINMAP=1` to opt in). The parse and
//!   apply code is kept intact so it can be enabled for experimentation.
//!
//! - ProfileGainTableMap data is stored in big-endian byte order regardless of
//!   the TIFF file's byte order (DNG SDK stream serialization always uses BE).
//!
//! - The ProfileToneCurve in Apple ProRAW is intentionally near-linear (barely
//!   an S-curve). Apple wants maximum editing latitude. The "look" that camera
//!   apps show comes from additional rendering, not the DNG metadata.
//!
//! - ColorMatrix1 is calibrated for illuminant A (tungsten), ColorMatrix2 for
//!   D65 (daylight). Since our XYZ→sRGB matrix assumes D65, we prefer CM2.
//!
//! ## Future work
//!
//! - ProfileHueSatMapData (tags 50937/50938): per-hue color adjustments.
//! - ProfileLookTable (tag 50981): 3D LUT for profile "look".
//! - Move gain table map processing to a background thread/worker — it's
//!   O(width × height) with 8 gain lookups per pixel, ~2-3s for 24MP.
//! - Support additional compression formats (JPEG XL).
//! - Test with DNGs from other converters and cameras.

pub mod tiff;
pub(crate) mod ljpeg;
pub mod demosaic;
pub mod color;
pub mod camera_color;
pub mod linear;
pub mod gain_map;
pub mod opcodes;
pub mod preview;

use tiff::{TiffReader, IfdEntry, TagId};
use crate::black_level::BlackLevels;

/// Luminance-percentile clip fractions for the default ProRAW auto-levels
/// stretch. Conservative values keep shadow and highlight detail while still
/// pulling the histogram out to true black/white. White is clipped less than
/// black to protect bright highlight detail (e.g. petal texture).
const AUTO_LEVELS_BLACK_CLIP: f64 = 0.002;
const AUTO_LEVELS_WHITE_CLIP: f64 = 0.001;

pub struct DngImage {
    pub width: u32,
    pub height: u32,
    /// f32 RGBA in [0, 1] sRGB, ready for GPU upload.
    pub pixels: Vec<f32>,
    /// BaselineExposure EV value from DNG metadata (0.0 if absent).
    pub baseline_exposure: f64,
    /// ProfileToneCurve control points as (input, output) pairs in [0, 1].
    /// Empty if the DNG has no tone curve.
    pub tone_curve: Vec<(f64, f64)>,
    /// Debug log lines from the processing pipeline.
    pub debug_log: Vec<String>,
}

/// The main image as the file stores it: its IFDs and its samples before
/// linearization, black subtraction or any colour step. Shared by the baked
/// decode (`read_dng`) and the linear one (`linear::prepare_dng`).
pub(crate) struct StoredImage {
    pub ifd0: Vec<IfdEntry>,
    pub main_ifd: Vec<IfdEntry>,
    pub width: u32,
    pub height: u32,
    pub bits: u32,
    pub samples: u32,
    pub photo_interp: u16,
    /// `width × height × samples` values (CFA: `samples` is read as 1).
    pub pixel_data: Vec<u16>,
    /// Values the decode was asked for: `width × height` for CFA data,
    /// times `samples` for LinearRaw.
    pub expected_pixels: usize,
    /// The samples are 8-bit values moved into the high byte (uncompressed
    /// and deflate data at 8 bits a sample), so `>> 8` gives what the file
    /// stores.
    pub eight_bit_shifted: bool,
    /// The samples are 16-bit values of a big-endian file read as
    /// little-endian (uncompressed and deflate data), so `swap_bytes`
    /// gives what the file stores.
    pub byte_swapped: bool,
    /// The samples are lossy JPEG tiles' (compression 34892): 8-bit values
    /// stored through a curve that the file's `OpcodeList2` maps back to
    /// linear ([`decode_lossy_tiled`]).
    pub lossy: bool,
}

impl StoredImage {
    pub fn is_linear(&self) -> bool {
        self.photo_interp == 34892
    }

    pub fn is_cfa(&self) -> bool {
        self.photo_interp == 32803
    }
}

/// Read and decompress the main image. Every offset and count comes from
/// the file, so each is checked before it is used.
pub(crate) fn read_stored_image(data: &[u8], debug_log: &mut Vec<String>) -> Result<StoredImage, String> {
    macro_rules! dng_log {
        ($($arg:tt)*) => { debug_log.push(format!($($arg)*)); };
    }
    let reader = TiffReader::new(data)?;

    let ifd0 = reader.read_ifd(0)?;

    // Dump all IFD0 tags for diagnostics
    let mut ifd0_tags: Vec<String> = Vec::new();
    for entry in &ifd0 {
        let val_preview = if entry.raw_bytes.len() <= 16 {
            format!("{:?}", &entry.raw_bytes)
        } else {
            format!("[{} bytes]", entry.raw_bytes.len())
        };
        ifd0_tags.push(format!("{}(type={},n={},{})", entry.tag, entry.typ, entry.count, val_preview));
    }
    dng_log!("[DNG tags] IFD0 ({} entries): {}", ifd0.len(), ifd0_tags.join(", "));

    let main_ifd = find_main_image_ifd(&reader)?;

    // Dump SubIFD tags too
    let mut sub_tags: Vec<String> = Vec::new();
    for entry in &main_ifd {
        sub_tags.push(format!("{}(type={},n={})", entry.tag, entry.typ, entry.count));
    }
    dng_log!("[DNG tags] SubIFD ({} entries): {}", main_ifd.len(), sub_tags.join(", "));

    let width = get_tag_u32(&main_ifd, TagId::ImageWidth)?;
    let height = get_tag_u32(&main_ifd, TagId::ImageLength)?;
    let bps = get_tag_u16_vec(&main_ifd, TagId::BitsPerSample).unwrap_or_else(|_| vec![16]);
    let bits = bps.first().copied().unwrap_or(16) as u32;
    let compression = get_tag_u16(&main_ifd, TagId::Compression).unwrap_or(1);
    let photo_interp = get_tag_u16(&main_ifd, TagId::PhotometricInterpretation).unwrap_or(32803);
    let samples = get_tag_u16(&main_ifd, TagId::SamplesPerPixel).unwrap_or(1) as u32;
    if samples == 0 || samples > 4 {
        return Err(format!("Unsupported SamplesPerPixel: {samples}"));
    }

    let is_linear = photo_interp == 34892;

    let strip_offsets = get_tag_u32_vec(&main_ifd, TagId::StripOffsets)
        .or_else(|_| get_tag_u32_vec(&main_ifd, TagId::TileOffsets))?;
    let strip_counts = get_tag_u32_vec(&main_ifd, TagId::StripByteCounts)
        .or_else(|_| get_tag_u32_vec(&main_ifd, TagId::TileByteCounts))?;

    crate::decode::check_image_size(width, height, 8)?;
    let tile_width = get_tag_u32(&main_ifd, TagId::TileWidth).ok();
    let tile_height = get_tag_u32(&main_ifd, TagId::TileLength).ok();

    let row_samples = width as usize * if is_linear { samples as usize } else { 1 };
    // Strips (not tiles, which are decoded one by one from the file) are
    // joined into one stream. Each must lie in the file and none may
    // overlap another, so the stream is never longer than the file: a
    // file naming its bytes many times over cannot make it any longer.
    let tiled = tile_width.is_some() && tile_height.is_some();
    let joined_strips = || -> Result<Vec<u8>, String> { joined_ranges(data, &strip_offsets, &strip_counts) };
    let pixel_data: Vec<u16> = match compression {
        1 => decode_uncompressed(&joined_strips()?, bits, row_samples)?,
        7 => {
            if let (Some(tw), Some(th)) = (tile_width, tile_height) {
                decode_ljpeg_tiled(data, &strip_offsets, &strip_counts, width, height, tw, th, samples)?
            } else {
                ljpeg::decode_lossless_jpeg(&joined_strips()?)?
            }
        }
        8 | 32946 if !tiled => decode_deflate(&joined_strips()?, bits, row_samples, height as usize)?,
        8 | 32946 => return Err("Tiled deflate DNG data is not supported".into()),
        // Baseline (lossy) JPEG tiles of LinearRaw data.
        34892 => {
            let lossy = |why: String| format!("{LOSSY_REFUSAL}: {why}");
            if !is_linear || bits != 8 || samples != 3 {
                return Err(lossy(format!("only 8-bit LinearRaw RGB is read (this is {bits}-bit, {samples} samples, PhotometricInterpretation {photo_interp})")));
            }
            let (Some(tw), Some(th)) = (tile_width, tile_height) else {
                return Err(lossy("only tiled data is read, and this is in strips".into()));
            };
            decode_lossy_tiled(data, &strip_offsets, &strip_counts, width, height, tw, th).map_err(lossy)?
        }
        _ => return Err(format!("Unsupported DNG compression: {compression}")),
    };

    let expected_pixels = width as usize * height as usize * if is_linear { samples as usize } else { 1 };

    if pixel_data.len() < expected_pixels {
        return Err(format!(
            "Decoded pixel count mismatch: got {} values, expected {} ({}x{}x{})",
            pixel_data.len(), expected_pixels, width, height, samples
        ));
    }
    let eight_bit_shifted = bits == 8 && matches!(compression, 1 | 8 | 32946);
    let byte_swapped = bits == 16 && matches!(compression, 1 | 8 | 32946) && !reader.is_little_endian();
    Ok(StoredImage { ifd0, main_ifd, width, height, bits, samples, photo_interp, pixel_data, expected_pixels, eight_bit_shifted, byte_swapped, lossy: compression == 34892 })
}

/// What a DNG that uses lossy JPEG compression and cannot be read is
/// refused with, followed by the reason.
pub const LOSSY_REFUSAL: &str = "This DNG uses lossy JPEG compression, which is not supported yet";

/// Lossy JPEG tiles (compression 34892) of an 8-bit, three-sample
/// LinearRaw image, decoded with the baseline JPEG decoder the engine
/// already uses for previews (`jpeg-decoder`; the Adobe colour transform
/// the converter writes is undone there) into `width × height × 3` values
/// 0..255. Every tile must decode to RGB at least the size of its part of
/// the image and no larger than a tile; a tile that does not refuses the
/// file rather than leaving a hole.
/// Whether a lossy tile's JPEG frame header (from `read_info`, before any
/// pixel buffer is made) is one to decode: a baseline (sequential DCT)
/// frame, as the specification requires of lossy DNG data, of RGB (three
/// components, as the IFD's three samples), at least the size of its part
/// of the image (`part`) and no larger than a tile. jpeg-decoder sizes its
/// buffers from this header, so a header that claims more than the tile
/// is refused here rather than allocated.
fn lossy_tile_header(width: u16, height: u16, format: jpeg_decoder::PixelFormat, process: jpeg_decoder::CodingProcess, tile: (u32, u32), part: (usize, usize)) -> Result<(), String> {
    let (fw, fh) = (usize::from(width), usize::from(height));
    if process != jpeg_decoder::CodingProcess::DctSequential {
        return Err(format!("is {process:?} JPEG, not baseline"));
    }
    if format != jpeg_decoder::PixelFormat::RGB24 {
        return Err(format!("is {format:?}, not three-component RGB"));
    }
    if fw < part.0 || fh < part.1 || fw > tile.0 as usize || fh > tile.1 as usize {
        return Err(format!("is {fw}×{fh}, not between its {}×{} part of the image and the {}×{} tile", part.0, part.1, tile.0, tile.1));
    }
    Ok(())
}

fn decode_lossy_tiled(file_data: &[u8], offsets: &[u32], byte_counts: &[u32], image_w: u32, image_h: u32, tile_w: u32, tile_h: u32) -> Result<Vec<u16>, String> {
    // TIFF tiles are multiples of 16; one larger than the image rounded up
    // to 16 holds nothing more, and would let a tile's header claim more.
    let (max_w, max_h) = (image_w.max(1).next_multiple_of(16), image_h.max(1).next_multiple_of(16));
    if tile_w == 0 || tile_h == 0 || tile_w > max_w || tile_h > max_h {
        return Err(format!("a {tile_w}×{tile_h} tile for a {image_w}×{image_h} image"));
    }
    let across = image_w.div_ceil(tile_w) as usize;
    let down = image_h.div_ceil(tile_h) as usize;
    let tiles = across * down;
    if offsets.len() != tiles || byte_counts.len() != tiles {
        return Err(format!("{} tile offsets and {} byte counts for {tiles} tiles", offsets.len(), byte_counts.len()));
    }
    let (w, h) = (image_w as usize, image_h as usize);
    let mut image: Vec<u16> = Vec::new();
    image.try_reserve_exact(w * h * 3).map_err(|_| "not enough memory for the DNG's pixels".to_string())?;
    image.resize(w * h * 3, 0);
    for t in 0..tiles {
        let (tx, ty) = (t % across, t / across);
        let start = offsets[t] as usize;
        let bytes = start.checked_add(byte_counts[t] as usize).and_then(|end| file_data.get(start..end)).ok_or_else(|| format!("tile {t} lies outside the file"))?;
        let (x0, y0) = (tx * tile_w as usize, ty * tile_h as usize);
        let (cw, ch) = ((w - x0).min(tile_w as usize), (h - y0).min(tile_h as usize));
        // The header first: nothing is allocated from it until it passes.
        let mut decoder = jpeg_decoder::Decoder::new(bytes);
        decoder.read_info().map_err(|e| format!("tile {t} has no readable JPEG header ({e})"))?;
        let header = decoder.info().ok_or_else(|| format!("tile {t} has no frame"))?;
        lossy_tile_header(header.width, header.height, header.pixel_format, header.coding_process, (tile_w, tile_h), (cw, ch)).map_err(|why| format!("tile {t} {why}"))?;
        decoder.set_max_decoding_buffer_size(tile_w as usize * tile_h as usize * 3);
        let px = decoder.decode().map_err(|e| format!("tile {t} does not decode ({e})"))?;
        let info = decoder.info().ok_or_else(|| format!("tile {t} has no frame"))?;
        let (fw, fh) = (usize::from(info.width), usize::from(info.height));
        if info.pixel_format != jpeg_decoder::PixelFormat::RGB24 || fw < cw || fh < ch || fw > tile_w as usize || fh > tile_h as usize || px.len() != fw * fh * 3 {
            return Err(format!("tile {t} decodes to {fw}×{fh} {:?}, not {cw}×{ch} RGB", info.pixel_format));
        }
        for row in 0..ch {
            let src = &px[row * fw * 3..(row * fw + cw) * 3];
            let dst = ((y0 + row) * w + x0) * 3;
            for (d, &v) in image[dst..dst + cw * 3].iter_mut().zip(src) {
                *d = u16::from(v);
            }
        }
    }
    Ok(image)
}

/// The part of the stored image that is the picture: the `ActiveArea`
/// (the sensor area with image data; the rest is masked), and inside it
/// the `DefaultCrop` (the area the camera's maker means to be shown).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ImageArea {
    /// The kept rectangle in the stored image.
    pub top: usize,
    pub left: usize,
    pub width: usize,
    pub height: usize,
    /// The kept rectangle's top-left relative to the active area's, where
    /// the black level tile and the colour filter pattern start.
    pub from_active: (usize, usize),
    /// Whether `DefaultCrop` was applied (false when the file has none, or
    /// one this decoder does not apply: see [`image_area`]).
    pub default_crop_applied: bool,
    /// The active area's size, which positions relative to the image (a
    /// `ProfileGainTableMap`'s) are fractions of.
    pub active_width: usize,
    pub active_height: usize,
}

/// The picture's area in a `width` × `height` stored image: `ActiveArea`
/// (top, left, bottom, right; the whole image when absent), then
/// `DefaultCropOrigin` and `DefaultCropSize` inside it. The crop is applied
/// when it is whole pixels inside the active area and `DefaultScale` is
/// absent or 1, 1 (the case for the files this was checked on); otherwise
/// the whole active area is kept. An error when the active area does not
/// fit the image.
pub(crate) fn image_area(ifd0: &[IfdEntry], main: &[IfdEntry], width: u32, height: u32) -> Result<ImageArea, String> {
    let (sw, sh) = (width as usize, height as usize);
    let active = get_tag_u32_vec(main, TagId::ActiveArea).or_else(|_| get_tag_u32_vec(ifd0, TagId::ActiveArea)).ok();
    let (top, left, bottom, right) = match active {
        Some(a) if a.len() == 4 => (a[0] as usize, a[1] as usize, a[2] as usize, a[3] as usize),
        Some(_) => return Err("ActiveArea does not have four values".into()),
        None => (0, 0, sh, sw),
    };
    if !(top < bottom && left < right && bottom <= sh && right <= sw) {
        return Err(format!("ActiveArea {top},{left},{bottom},{right} is outside the {sw}×{sh} image"));
    }
    let (aw, ah) = (right - left, bottom - top);
    let whole = ImageArea { top, left, width: aw, height: ah, from_active: (0, 0), default_crop_applied: false, active_width: aw, active_height: ah };
    // DefaultCrop is RATIONAL, SHORT or LONG.
    let pair = |tag: TagId| -> Option<[f64; 2]> {
        let r = get_rational_array_either(main, ifd0, tag);
        let v: Vec<f64> = if r.is_empty() {
            get_tag_u32_vec(main, tag).or_else(|_| get_tag_u32_vec(ifd0, tag)).ok()?.iter().map(|&x| f64::from(x)).collect()
        } else {
            r
        };
        (v.len() == 2 && v.iter().all(|x| x.is_finite())).then(|| [v[0], v[1]])
    };
    let (Some(origin), Some(size)) = (pair(TagId::DefaultCropOrigin), pair(TagId::DefaultCropSize)) else {
        return Ok(whole);
    };
    let scale_is_one = pair(TagId::DefaultScale).is_none_or(|s| s == [1.0, 1.0]);
    let whole_pixels = origin.iter().chain(size.iter()).all(|v| *v >= 0.0 && (v - v.round()).abs() < 1e-6);
    if !(scale_is_one && whole_pixels) {
        return Ok(whole);
    }
    // Origin and size are horizontal, then vertical.
    let (cx, cy, cw, ch) = (origin[0] as usize, origin[1] as usize, size[0] as usize, size[1] as usize);
    // Checked: on a 32-bit target a wrapped sum would pass the bound.
    if cw == 0 || ch == 0 || cx.checked_add(cw).is_none_or(|e| e > aw) || cy.checked_add(ch).is_none_or(|e| e > ah) {
        return Ok(whole);
    }
    Ok(ImageArea { top: top + cy, left: left + cx, width: cw, height: ch, from_active: (cy, cx), default_crop_applied: true, active_width: aw, active_height: ah })
}

/// A 2×2 colour filter pattern that starts `(dy, dx)` into `pattern`.
pub(crate) fn shift_cfa(pattern: [u8; 4], (dy, dx): (usize, usize)) -> [u8; 4] {
    std::array::from_fn(|i| pattern[(((i >> 1) + dy) & 1) * 2 + (((i & 1) + dx) & 1)])
}

pub fn read_dng(data: &[u8]) -> Result<DngImage, String> {
    let mut debug_log: Vec<String> = Vec::new();
    let stored = read_stored_image(data, &mut debug_log)?;
    let lossy = stored.lossy;
    macro_rules! dng_log {
        ($($arg:tt)*) => { debug_log.push(format!($($arg)*)); };
    }
    // OpcodeList2's polynomials, as the linear path applies them
    // (`opcodes`): a lossy file needs them to be linear and is refused
    // without them; a file without the list decodes as before.
    let opcode_list2 = stored.main_ifd.iter().find(|e| e.tag == TagId::OpcodeList2 as u16).or_else(|| stored.ifd0.iter().find(|e| e.tag == TagId::OpcodeList2 as u16));
    let stored_spp = if stored.is_linear() { stored.samples as usize } else { 1 };
    let maps = match opcode_list2.map(|e| opcodes::read_opcode_list2(&e.raw_bytes, stored.width, stored.height, stored_spp)) {
        Some(Ok(maps)) => Some(maps),
        Some(Err(why)) if lossy => return Err(format!("{LOSSY_REFUSAL}: its OpcodeList2 cannot be applied ({why})")),
        None if lossy => return Err(format!("{LOSSY_REFUSAL}: it has no OpcodeList2 to make its samples linear")),
        _ => None,
    };
    let StoredImage { ifd0, main_ifd, width, height, bits, samples, photo_interp, mut pixel_data, expected_pixels, .. } = stored;
    let is_linear = photo_interp == 34892;
    let is_cfa = photo_interp == 32803;

    // DNG stores document-level color metadata in IFD0, image data tags in SubIFDs.
    // Prefer ColorMatrix2/ForwardMatrix2 (D65 illuminant) over CM1/FM1 (illuminant A)
    // since our XYZ→sRGB matrix assumes D65.
    let color_matrix2 = get_rational_array_either(&ifd0, &main_ifd, TagId::ColorMatrix2);
    let color_matrix1 = get_rational_array_either(&ifd0, &main_ifd, TagId::ColorMatrix1);
    let color_matrix = if color_matrix2.len() >= 9 { color_matrix2 } else { color_matrix1 };
    let forward_matrix2 = get_rational_array_either(&ifd0, &main_ifd, TagId::ForwardMatrix2);
    let forward_matrix1 = get_rational_array_either(&ifd0, &main_ifd, TagId::ForwardMatrix1);
    let forward_matrix = if forward_matrix2.len() >= 9 { forward_matrix2 } else { forward_matrix1 };
    let as_shot_neutral = get_rational_array_either(&ifd0, &main_ifd, TagId::AsShotNeutral);
    let baseline_exposure = get_rational(&ifd0, TagId::BaselineExposure)
        .or_else(|| get_rational(&main_ifd, TagId::BaselineExposure));

    // LinearizationTable (tag 50712): maps raw ADC codes to linearized values.
    // Apple ProRAW uses a non-linear 10-bit→16-bit table (roughly cubic) so the
    // 10-bit codes encode a compressed dynamic range. Without applying this table,
    // shadow values end up dramatically too bright and the tonal response is wrong.
    let linearization_table = get_tag_u16_vec(&main_ifd, TagId::LinearizationTable)
        .or_else(|_| get_tag_u16_vec(&ifd0, TagId::LinearizationTable))
        .ok();

    if let Some(ref lut) = linearization_table.as_ref().filter(|t| !t.is_empty()) {
        dng_log!("[DNG meta] linearizationTable: {} entries, range [{}, {}]",
            lut.len(), lut.first().copied().unwrap_or(0), lut.last().copied().unwrap_or(0));
        let max_idx = lut.len() - 1;
        for v in pixel_data[..expected_pixels].iter_mut() {
            *v = lut[(*v as usize).min(max_idx)];
        }
    }

    // WhiteLevel: check SubIFD first (per-image), then IFD0, then compute from data.
    let white_level = get_tag_u32(&main_ifd, TagId::WhiteLevel)
        .or_else(|_| get_tag_u32(&ifd0, TagId::WhiteLevel))
        .ok();

    // BlackLevel: may be RATIONAL (type 5), SHORT (type 3) or LONG (type 4).
    // Every value is kept: one per position of the BlackLevelRepeatDim tile
    // and per sample, plus the per-column and per-row deltas when present.
    let black_level_rational = get_rational_array_either(&ifd0, &main_ifd, TagId::BlackLevel);
    let black_values: Vec<f64> = if !black_level_rational.is_empty() {
        black_level_rational
    } else {
        get_tag_u32_vec(&main_ifd, TagId::BlackLevel)
            .or_else(|_| get_tag_u32_vec(&ifd0, TagId::BlackLevel))
            .map(|v| v.iter().map(|&x| x as f64).collect())
            .unwrap_or_default()
    };
    let black_repeat = get_tag_u32_vec(&main_ifd, TagId::BlackLevelRepeatDim)
        .ok()
        .and_then(|v| (v.len() == 2).then(|| (v[0], v[1])));
    let black = if black_values.is_empty() {
        BlackLevels::uniform(0.0)
    } else {
        BlackLevels::from_dng(black_repeat, &black_values, samples as usize)
    }
    .with_deltas(
        get_rational_array(&main_ifd, TagId::BlackLevelDeltaH),
        get_rational_array(&main_ifd, TagId::BlackLevelDeltaV),
    );

    // Keep the picture: the active area (the rest of a sensor's data is
    // masked, dark border) and the default crop inside it. The black level
    // tile and the colour filter pattern start at the active area's
    // top-left; `from_active` carries them to the kept area's.
    let area = image_area(&ifd0, &main_ifd, width, height)?;
    let (dy, dx) = area.from_active;
    let (pixel_data, width, height, expected_pixels) = if (area.top, area.left, area.width, area.height) == (0, 0, width as usize, height as usize) {
        (pixel_data, width, height, expected_pixels)
    } else {
        let stride = if is_linear { samples as usize } else { 1 };
        let mut kept: Vec<u16> = Vec::new();
        kept.try_reserve_exact(area.width * area.height * stride).map_err(|_| "not enough memory for the DNG's pixels".to_string())?;
        for row in area.top..area.top + area.height {
            let start = (row * width as usize + area.left) * stride;
            kept.extend_from_slice(&pixel_data[start..start + area.width * stride]);
        }
        dng_log!("[DNG step] kept {}×{} at {},{} (active area, default crop {})", area.width, area.height, area.left, area.top, area.default_crop_applied);
        let n = kept.len();
        (kept, area.width as u32, area.height as u32, n)
    };

    // Determine normalization range. After the LinearizationTable (if present),
    // pixel values are in the table's output range and WhiteLevel is authoritative.
    // Without a table, WhiteLevel may be 65535 even for 10/12/14-bit data (Apple
    // ProRAW does this), so fall back to measured max when WhiteLevel is clearly wrong.
    let measured_max = pixel_data[..expected_pixels].iter().copied().max().unwrap_or(1) as f64;
    // Lossy data is 8-bit through a curve: its WhiteLevel is the
    // specification's, not a guess to check against the data.
    let max_val = if linearization_table.is_some() || lossy {
        // Table was applied; WhiteLevel matches the table's output range.
        white_level.map(|wl| wl as f64).unwrap_or(measured_max.max(1.0))
    } else if let Some(wl) = white_level {
        let wl_f = wl as f64;
        if measured_max > 0.0 && measured_max < wl_f * 0.25 {
            measured_max
        } else {
            wl_f
        }
    } else {
        measured_max.max(1.0)
    };
    dng_log!("[DNG meta] measured data max={:.0}, using maxVal={:.0}", measured_max, max_val);

    let mut rgb_f32: Vec<f32>;

    if is_linear && samples >= 3 {
        rgb_f32 = Vec::with_capacity((width * height * 3) as usize);
        let w = width as usize;
        for i in 0..(width * height) as usize {
            let (row, col) = (i / w, i % w);
            for s in 0..3 {
                let b = black.at(row + dy, col + dx, s);
                let v = pixel_data[i * samples as usize + s] as f64;
                let x = ((v - b) / (max_val - b)).max(0.0);
                rgb_f32.push(maps.as_ref().map_or(x, |m| m.apply(s as usize, x)) as f32);
            }
        }
    } else if is_cfa {
        let cfa_pattern = get_tag_u8_vec(&main_ifd, TagId::CfaPattern)
            .unwrap_or_else(|_| vec![0, 1, 1, 2]);
        let cfa_pattern: [u8; 4] = match cfa_pattern.as_slice() {
            [a, b, c, d] if cfa_pattern.iter().all(|&v| v <= 2) => shift_cfa([*a, *b, *c, *d], (dy, dx)),
            _ => return Err("The colour filter pattern is not a 2×2 red, green and blue pattern".into()),
        };

        let w = width as usize;
        let normalized: Vec<f32> = pixel_data[..expected_pixels]
            .iter()
            .enumerate()
            .map(|(i, &v)| {
                let b = black.at(i / w + dy, i % w + dx, 0);
                let x = ((v as f64 - b) / (max_val - b)).max(0.0);
                maps.as_ref().map_or(x, |m| m.apply(0, x)) as f32
            })
            .collect();

        rgb_f32 = demosaic_balanced(normalized, width, height, &cfa_pattern, &as_shot_neutral)?;
    } else {
        return Err(format!("Unsupported PhotometricInterpretation: {photo_interp}"));
    }

    let ci = centre_index(width, height);
    macro_rules! dbg_center {
        ($label:expr, $data:expr) => {
            log_centre(&mut debug_log, ci, $label, &$data)
        };
    }

    dbg_center!("after normalize", rgb_f32);

    dng_log!("[DNG meta] whiteLevel={:?} black={:.1} maxVal={:.1} bits={} samples={} linear={} cfa={}",
        white_level, black.mean(), max_val, bits, samples, is_linear, is_cfa);
    dng_log!("[DNG meta] asShotNeutral={:?}", &as_shot_neutral);
    dng_log!("[DNG meta] forwardMatrix len={} colorMatrix len={}", forward_matrix.len(), color_matrix.len());
    if forward_matrix.len() >= 9 {
        dng_log!("[DNG meta] forwardMatrix: [{:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}]",
            forward_matrix[0],forward_matrix[1],forward_matrix[2],
            forward_matrix[3],forward_matrix[4],forward_matrix[5],
            forward_matrix[6],forward_matrix[7],forward_matrix[8]);
    }
    if color_matrix.len() >= 9 {
        dng_log!("[DNG meta] colorMatrix: [{:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}]",
            color_matrix[0],color_matrix[1],color_matrix[2],
            color_matrix[3],color_matrix[4],color_matrix[5],
            color_matrix[6],color_matrix[7],color_matrix[8]);
    }

    // Apply white balance and color matrix unconditionally.
    //
    // Linear DNG (Apple ProRAW) carries camera-native linear data even when
    // AsShotNeutral≈[1,1,1]. The WB + matrix pass is required for correct
    // color — omitting it leaves the image in camera native space (gray-green
    // cast). See module-level docs for the full rationale.
    let wb = (as_shot_neutral.len() >= 3).then(|| color::white_balance_multipliers(&as_shot_neutral));
    // Color matrix (camera RGB → XYZ → sRGB)
    let matrix = if !forward_matrix.is_empty() && forward_matrix.len() >= 9 {
        // ForwardMatrix maps AsShotNeutral→D50 white by construction;
        // it is neutral-preserving and must NOT be column-scaled.
        let mat = color::forward_matrix_to_srgb(&forward_matrix);
        dng_log!("[DNG step] fwd→sRGB matrix: [{:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}]",
            mat[0],mat[1],mat[2],mat[3],mat[4],mat[5],mat[6],mat[7],mat[8]);
        Some(mat)
    } else if !color_matrix.is_empty() && color_matrix.len() >= 9 {
        let mut mat = color::color_matrix_to_srgb(&color_matrix);
        // The inverse-ColorMatrix camera→sRGB does not preserve neutral
        // (its row sums are far from 1), so a neutral gray maps to magenta.
        // Column-scaling (neutralize) forces neutral→neutral while keeping
        // the off-diagonal saturation structure — same fix as the RAF path.
        mat = color::neutralize_matrix(&mat);
        dng_log!("[DNG step] cm→sRGB matrix (neutralized): [{:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}; {:.4},{:.4},{:.4}]",
            mat[0],mat[1],mat[2],mat[3],mat[4],mat[5],mat[6],mat[7],mat[8]);
        Some(mat)
    } else {
        dng_log!("[DNG step] WARNING: no color matrix found");
        None
    };

    // ProfileGainTableMap — DNG 1.6 per-pixel local tone mapping.
    //
    // Disabled by default. Apple's gain map is proprietary local-tone mapping
    // that requires an underdocumented overrange/diffuse-white normalization;
    // without it the image washes out. Set DNG_ENABLE_GAINMAP=1 to opt in.
    // BaselineExposure always runs unconditionally, whether or not the gain
    // map is active, so that the downstream tone curve sees correctly-exposed
    // linear values in both cases.
    //
    // When the gain map IS enabled, pipeline order is:
    //   1. BaselineExposure (lifts exposure into linear space)
    //   2. Optional DNG_GAINMAP_SCALE multiplier (tunable overrange lift for highlight crush)
    //   3. Gain map LUT (maps weight → gain scalar)
    //   4. ProfileToneCurve → sRGB gamma (downstream, unchanged)
    //
    // BaselineExposure is NOT used in the gain-map weight formula (DNG spec).

    // White balance, the matrix, then BaselineExposure, unconditionally so
    // it runs exactly once regardless of whether the gain map is active.
    bake_colour(&mut rgb_f32, wb, matrix.as_ref(), baseline_exposure, &mut debug_log, ci);

    let gain_map_entry = main_ifd.iter().find(|e| e.tag == TagId::ProfileGainTableMap as u16);
    let has_gain_map = gain_map_entry.is_some()
        || ifd0.iter().any(|e| e.tag == TagId::ProfileGainTableMap as u16);

    // Gain map is opt-in: only apply when DNG_ENABLE_GAINMAP is set.
    let gainmap_enabled = std::env::var("DNG_ENABLE_GAINMAP").is_ok();

    if has_gain_map {
        if !gainmap_enabled {
            dng_log!("[DNG step] ProfileGainTableMap found but SKIPPED by default — set DNG_ENABLE_GAINMAP=1 to enable");
        } else {
            // Tunable diffuse-white input scale: multiply pixels before the gain map
            // so bright regions exceed 1.0 and reach the highlight-crush region of the LUT.
            let gainmap_scale: f32 = std::env::var("DNG_GAINMAP_SCALE")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(1.0);
            if gainmap_scale != 1.0 {
                dng_log!("[DNG step] DNG_GAINMAP_SCALE={:.3} — scaling pixels before gain map", gainmap_scale);
                for v in &mut rgb_f32 {
                    *v *= gainmap_scale;
                }
            }
            dbg_center!("after gainmap-scale", rgb_f32);

            let apply_gtm = |rgb: &mut Vec<f32>, gtm: &GainTableMap, label: &str, debug_log: &mut Vec<String>| {
                debug_log.push(format!("[DNG step] ProfileGainTableMap ({}): {}x{} grid, {} table pts, weights=[{:.2},{:.2},{:.2},{:.2},{:.2}]",
                    label, gtm.points_v, gtm.points_h, gtm.num_table_points,
                    gtm.weights[0], gtm.weights[1], gtm.weights[2], gtm.weights[3], gtm.weights[4]));
                // Log LUT at center grid point to see contrast range
                let center_row = gtm.points_v as usize / 2;
                let center_col = gtm.points_h as usize / 2;
                let tp = gtm.num_table_points as usize;
                let rs = gtm.points_h as usize * tp;
                let base = center_row * rs + center_col * tp;
                if base + tp <= gtm.data.len() {
                    let g0 = gtm.data[base];
                    let g64 = gtm.data[base + tp / 4];
                    let g128 = gtm.data[base + tp / 2];
                    let g192 = gtm.data[base + 3 * tp / 4];
                    let g256 = gtm.data[base + tp - 1];
                    debug_log.push(format!("[DNG step] center grid LUT: [0]={:.3} [1/4]={:.3} [1/2]={:.3} [3/4]={:.3} [end]={:.3}",
                        g0, g64, g128, g192, g256));
                }
                apply_gain_table_map(rgb, width, height, gtm);
            };

            if let Some(entry) = gain_map_entry {
                dng_log!("[DNG step] found ProfileGainTableMap tag: {} raw bytes", entry.raw_bytes.len());
                match parse_gain_table_map(&entry.raw_bytes) {
                    Ok(gtm) => {
                        apply_gtm(&mut rgb_f32, &gtm, "SubIFD", &mut debug_log);
                        dbg_center!("after gainmap", rgb_f32);
                    }
                    Err(e) => {
                        dng_log!("[DNG step] ProfileGainTableMap parse FAILED: {}", e);
                    }
                }
            } else {
                // Fall back: check IFD0
                let gain_map_entry_ifd0 = ifd0.iter().find(|e| e.tag == TagId::ProfileGainTableMap as u16);
                if let Some(entry) = gain_map_entry_ifd0 {
                    match parse_gain_table_map(&entry.raw_bytes) {
                        Ok(gtm) => {
                            apply_gtm(&mut rgb_f32, &gtm, "IFD0", &mut debug_log);
                            dbg_center!("after gainmap", rgb_f32);
                        }
                        Err(e) => {
                            dng_log!("[DNG step] ProfileGainTableMap (IFD0) parse FAILED: {}", e);
                        }
                    }
                }
            }
        }
    }

    // ProfileToneCurve
    let tone_curve_raw = get_rational_array_either(&ifd0, &main_ifd, TagId::ProfileToneCurve);
    let tone_curve: Vec<(f64, f64)> = tone_curve_raw
        .chunks_exact(2)
        .map(|pair| (pair[0], pair[1]))
        .collect();

    // The TIFF Orientation tag (0x0112). Orientation lives in IFD0.
    let orientation = get_tag_u16(&ifd0, TagId::Orientation)
        .or_else(|_| get_tag_u16(&main_ifd, TagId::Orientation))
        .unwrap_or(1);
    let (out_w, out_h, rgba) = bake_finish(rgb_f32, width, height, &tone_curve, orientation, true, &mut debug_log)?;

    Ok(DngImage {
        width: out_w,
        height: out_h,
        pixels: rgba,
        baseline_exposure: baseline_exposure.unwrap_or(0.0),
        tone_curve,
        debug_log,
    })
}

/// The index of the centre pixel's red value in interleaved RGB, for the
/// debug log's samples.
pub(crate) fn centre_index(width: u32, height: u32) -> usize {
    ((height / 2) as usize * width as usize + (width / 2) as usize) * 3
}

/// Log the centre pixel of interleaved RGB after a step.
pub(crate) fn log_centre(debug_log: &mut Vec<String>, ci: usize, label: &str, rgb: &[f32]) {
    if ci + 2 < rgb.len() {
        debug_log.push(format!("[DNG step] {}: r={:.5} g={:.5} b={:.5}", label, rgb[ci], rgb[ci + 1], rgb[ci + 2]));
    }
}

/// The Bayer demosaic of a mosaic of camera values, run at the as-shot
/// white balance: each sample scaled by its colour's white-balance
/// multiplier first and each channel scaled back after, so what follows
/// (which applies the white balance itself) is unchanged. The demosaic
/// interpolates through colour differences, which are smooth only on
/// balanced values: run on the camera's own, it lost 18 dB on a neutral zone
/// plate and 1.2 dB on photographs (`tests/bayer_demosaic.rs`'s images, at
/// gains of 0.48, 1 and 0.62). Without `AsShotNeutral` the values go in as
/// they are.
fn demosaic_balanced(mut mosaic: Vec<f32>, width: u32, height: u32, cfa: &[u8], as_shot_neutral: &[f64]) -> Result<Vec<f32>, String> {
    let demosaic = |m: &[f32]| demosaic::try_demosaic(m, width, height, cfa).ok_or_else(|| "not enough memory for the decoded image".to_string());
    if as_shot_neutral.len() < 3 || cfa.len() < 4 {
        return demosaic(&mosaic);
    }
    let wb = color::white_balance_multipliers(as_shot_neutral);
    let w = width as usize;
    for (i, v) in mosaic.iter_mut().enumerate() {
        *v *= wb[usize::from(cfa[(i / w & 1) * 2 + (i % w & 1)]).min(2)];
    }
    let mut rgb = demosaic(&mosaic)?;
    drop(mosaic);
    for px in rgb.chunks_exact_mut(3) {
        for (v, g) in px.iter_mut().zip(wb) {
            *v /= g;
        }
    }
    Ok(rgb)
}

/// The baked decode's colour steps on demosaiced camera RGB (interleaved,
/// 3 values a pixel), in this order: the white-balance multipliers, the
/// camera → linear sRGB matrix, then `BaselineExposure` (when more than
/// 0.001 EV). Each is skipped when absent. Shared by `read_dng` and the
/// Sony ARW decode (`arw::read_arw`).
pub(crate) fn bake_colour(
    rgb: &mut [f32],
    wb: Option<[f32; 3]>,
    matrix: Option<&[f32; 9]>,
    baseline_exposure: Option<f64>,
    debug_log: &mut Vec<String>,
    ci: usize,
) {
    if let Some(wb) = wb {
        debug_log.push(format!("[DNG step] WB multipliers: [{:.4}, {:.4}, {:.4}]", wb[0], wb[1], wb[2]));
        color::apply_white_balance(rgb, &wb);
        log_centre(debug_log, ci, "after WB", rgb);
    }
    if let Some(mat) = matrix {
        color::apply_matrix(rgb, mat);
        log_centre(debug_log, ci, "after matrix", rgb);
    }
    if let Some(ev) = baseline_exposure {
        if ev.abs() > 0.001 {
            let scale = (2.0f64).powf(ev) as f32;
            for v in rgb.iter_mut() {
                *v *= scale;
            }
            log_centre(debug_log, ci, "after baselineExposure", rgb);
        }
    }
}

/// The baked decode's last steps on linear sRGB (interleaved, 3 values a
/// pixel): the tone curve (when it has two points or more), the sRGB
/// transfer, the auto-levels stretch (when `auto_levels`; else a clamp to
/// 0..1), alpha, and the EXIF orientation so
/// the image loads upright (orientations 5..=8 swap width and height).
/// Returns the oriented `(width, height, RGBA f32)`. Shared by `read_dng`
/// and `arw::read_arw`.
pub(crate) fn bake_finish(
    mut rgb_f32: Vec<f32>,
    width: u32,
    height: u32,
    tone_curve: &[(f64, f64)],
    orientation: u16,
    auto_levels: bool,
    debug_log: &mut Vec<String>,
) -> Result<(u32, u32, Vec<f32>), String> {
    let ci = centre_index(width, height);
    if tone_curve.len() >= 2 {
        debug_log.push(format!("[DNG step] applying toneCurve ({} pts), first=({:.4},{:.4}) last=({:.4},{:.4})",
            tone_curve.len(),
            tone_curve[0].0, tone_curve[0].1,
            tone_curve[tone_curve.len() - 1].0, tone_curve[tone_curve.len() - 1].1));
        let lut = build_tone_lut(tone_curve);
        debug_log.push(format!("[DNG step] LUT samples: [0]={:.4} [1024]={:.4} [2048]={:.4} [3072]={:.4} [4095]={:.4}",
            lut[0], lut[1024], lut[2048], lut[3072], lut[4095]));
        color::apply_lut(&mut rgb_f32, &lut);
        log_centre(debug_log, ci, "after toneCurve", &rgb_f32);
    }

    color::apply_srgb_gamma(&mut rgb_f32);
    log_centre(debug_log, ci, "after sRGB gamma (final)", &rgb_f32);

    // Spread the tonal range to fill [0,1]. Apple ships a near-linear
    // ProfileToneCurve, expecting its own gain-map/HDR pass (which we disable —
    // it mis-applies) to add contrast. Without it the render is flat: the
    // histogram bunches in the middle with no true black/white. Derive a
    // black/white point from luminance percentiles and stretch all channels by
    // the same amount (preserving white balance, like a composite-RGB Levels
    // move). This is adaptive normalization, not a fixed creative curve.
    // Without it (`auto_levels` false: a decode that has already set its
    // brightness), values are only clamped to 0..1.
    if !auto_levels {
        for v in &mut rgb_f32 {
            *v = v.clamp(0.0, 1.0);
        }
    }
    let (bp, wp) = if auto_levels { auto_levels_points(&rgb_f32, AUTO_LEVELS_BLACK_CLIP, AUTO_LEVELS_WHITE_CLIP) } else { (0.0, 1.0) };
    if auto_levels {
        debug_log.push(format!("[DNG step] auto-levels: black={:.4} white={:.4} (clip {:.2}%/{:.2}%)",
            bp, wp, AUTO_LEVELS_BLACK_CLIP * 100.0, AUTO_LEVELS_WHITE_CLIP * 100.0));
    }
    if auto_levels && wp - bp > 0.05 {
        let scale = 1.0 / (wp - bp);
        for v in &mut rgb_f32 {
            *v = (((*v as f64 - bp) * scale).clamp(0.0, 1.0)) as f32;
        }
        log_centre(debug_log, ci, "after auto-levels", &rgb_f32);
    }

    // Convert RGB → RGBA f32
    let pixel_count = (width as usize) * (height as usize);
    let mut rgba: Vec<f32> = Vec::new();
    rgba.try_reserve_exact(pixel_count * 4).map_err(|_| "not enough memory for the decoded image".to_string())?;
    for px in rgb_f32[..pixel_count * 3].chunks_exact(3) {
        rgba.extend_from_slice(&[px[0], px[1], px[2], 1.0]);
    }
    drop(rgb_f32);

    let (out_w, out_h, rgba) = crate::orientation::try_apply_exif_orientation_owned(width, height, rgba, orientation)
        .ok_or("not enough memory for the decoded image")?;
    debug_log.push(format!("[DNG step] EXIF orientation: {} → output {}x{}", orientation, out_w, out_h));
    Ok((out_w, out_h, rgba))
}

/// Find black and white points for an auto-levels stretch from a luminance
/// histogram of display-referred RGB (interleaved, 3 channels, in [0,1]).
///
/// Returns `(black, white)` as the luminance values where the cumulative
/// histogram crosses `black_clip` from the bottom and `white_clip` from the
/// top. Using luminance (not per-channel) keeps the stretch neutral so it
/// expands contrast without shifting color balance.
fn auto_levels_points(rgb: &[f32], black_clip: f64, white_clip: f64) -> (f64, f64) {
    const BINS: usize = 1024;
    let n = rgb.len() / 3;
    if n == 0 {
        return (0.0, 1.0);
    }
    let mut hist = [0u64; BINS];
    for px in rgb.chunks_exact(3) {
        let l = 0.2126 * px[0] as f64 + 0.7152 * px[1] as f64 + 0.0722 * px[2] as f64;
        let bin = ((l.clamp(0.0, 1.0) * (BINS as f64 - 1.0)).round() as usize).min(BINS - 1);
        hist[bin] += 1;
    }

    let total = n as f64;
    let black_target = total * black_clip;
    let white_target = total * white_clip;

    let bin_to_val = |bin: usize| bin as f64 / (BINS as f64 - 1.0);

    // Black point: first bin where the cumulative count from the bottom
    // exceeds the clip fraction.
    let mut cum = 0.0;
    let mut black = 0.0;
    for (i, &c) in hist.iter().enumerate() {
        cum += c as f64;
        if cum >= black_target {
            black = bin_to_val(i);
            break;
        }
    }

    // White point: first bin (scanning from the top) where the cumulative
    // count from the top exceeds the clip fraction.
    cum = 0.0;
    let mut white = 1.0;
    for i in (0..BINS).rev() {
        cum += hist[i] as f64;
        if cum >= white_target {
            white = bin_to_val(i);
            break;
        }
    }

    (black, white)
}

struct GainTableMap {
    points_v: u32,
    points_h: u32,
    spacing_v: f64,
    spacing_h: f64,
    origin_v: f64,
    origin_h: f64,
    num_table_points: u32,
    weights: [f32; 5],
    data: Vec<f32>,
}

fn parse_gain_table_map(raw: &[u8]) -> Result<GainTableMap, String> {
    // Header: 4+4+8+8+8+8+4+20 = 64 bytes
    if raw.len() < 64 { return Err(format!("header too short: {} bytes", raw.len())); }

    // ProfileGainTableMap data uses big-endian byte order (DNG SDK stream format)
    // regardless of the TIFF file's byte order.
    let u32_at = |off: usize| u32::from_be_bytes([raw[off], raw[off+1], raw[off+2], raw[off+3]]);
    let f64_at = |off: usize| f64::from_be_bytes([
        raw[off], raw[off+1], raw[off+2], raw[off+3],
        raw[off+4], raw[off+5], raw[off+6], raw[off+7],
    ]);
    let f32_at = |off: usize| f32::from_be_bytes([raw[off], raw[off+1], raw[off+2], raw[off+3]]);

    let points_v = u32_at(0);
    let points_h = u32_at(4);
    let spacing_v = f64_at(8);
    let spacing_h = f64_at(16);
    let origin_v = f64_at(24);
    let origin_h = f64_at(32);
    let num_table_points = u32_at(40);

    if points_v == 0 || points_h == 0 || num_table_points == 0 {
        return Err(format!("zero dimension: {}x{}x{}", points_v, points_h, num_table_points));
    }
    if points_v > 10000 || points_h > 10000 || num_table_points > 10000 {
        return Err(format!("dimension too large: {}x{}x{}", points_v, points_h, num_table_points));
    }

    let weights = [
        f32_at(44), f32_at(48), f32_at(52), f32_at(56), f32_at(60),
    ];

    let total = (points_v as u64 * points_h as u64 * num_table_points as u64) as usize;
    let data_start = 64;
    let data_end = data_start + total * 4;

    if raw.len() < data_end {
        return Err(format!(
            "data too short: need {} bytes ({}x{}x{}x4 + 64), have {} bytes",
            data_end, points_v, points_h, num_table_points, raw.len()
        ));
    }

    let data: Vec<f32> = raw[data_start..data_end]
        .chunks_exact(4)
        .map(|c| f32::from_be_bytes([c[0], c[1], c[2], c[3]]))
        .collect();

    Ok(GainTableMap { points_v, points_h, spacing_v, spacing_h, origin_v, origin_h, num_table_points, weights, data })
}

fn apply_gain_table_map(rgb: &mut [f32], width: u32, height: u32, gtm: &GainTableMap) {
    let w = width as usize;
    let h = height as usize;
    let points_h = gtm.points_h as usize;
    let points_v = gtm.points_v as usize;
    let origin_v = gtm.origin_v as f32;
    let origin_h = gtm.origin_h as f32;
    let spacing_v = (gtm.spacing_v as f32).max(1e-10);
    let spacing_h = (gtm.spacing_h as f32).max(1e-10);
    let table_pts = gtm.num_table_points as usize;
    let col_step = table_pts;
    let row_step = points_h * table_pts;

    let [miw0, miw1, miw2, miw3, miw4] = gtm.weights;

    for row in 0..h {
        // Spatial grid coord: half-pixel image coordinate normalised to [0,1],
        // then mapped into grid space using raw spacing (not spacing*(points-1)).
        let v_image = (row as f32 + 0.5) / h as f32;
        let gv = ((v_image - origin_v) / spacing_v).clamp(0.0, (points_v - 1) as f32);
        let y0 = (gv.floor() as usize).min(points_v - 1);
        let y1 = (y0 + 1).min(points_v - 1);
        let yf = gv - y0 as f32;

        for col in 0..w {
            let idx = (row * w + col) * 3;
            let r = rgb[idx];
            let g = rgb[idx + 1];
            let b = rgb[idx + 2];

            let min_v = r.min(g.min(b));
            let max_v = r.max(g.max(b));
            // DNG spec: weight = clamp(R*w0 + G*w1 + B*w2 + min*w3 + max*w4, 0, 1)
            // No BaselineExposure factor in the weight computation.
            let weight = (miw0 * r + miw1 * g + miw2 * b + miw3 * min_v + miw4 * max_v).clamp(0.0, 1.0);

            let u_image = (col as f32 + 0.5) / w as f32;
            let gx = ((u_image - origin_h) / spacing_h).clamp(0.0, (points_h - 1) as f32);
            let x0 = (gx.floor() as usize).min(points_h - 1);
            let x1 = (x0 + 1).min(points_h - 1);
            let xf = gx - x0 as f32;

            // Index into LUT: weight * num_table_points (×257 for a 257-entry table),
            // clamped to [0, table_pts-1] for safe interpolation.
            let fi = weight * (table_pts as f32);
            let w0 = (fi.floor() as usize).min(table_pts - 1);
            let w1 = (w0 + 1).min(table_pts - 1);
            let wf = (fi - w0 as f32).clamp(0.0, 1.0);

            let entry = |rv: usize, c: usize, t: usize| -> f32 {
                let idx = rv * row_step + c * col_step + t;
                if idx < gtm.data.len() { gtm.data[idx] } else { 1.0 }
            };

            let g000 = entry(y0, x0, w0); let g001 = entry(y0, x0, w1);
            let g010 = entry(y0, x1, w0); let g011 = entry(y0, x1, w1);
            let g100 = entry(y1, x0, w0); let g101 = entry(y1, x0, w1);
            let g110 = entry(y1, x1, w0); let g111 = entry(y1, x1, w1);

            let g00 = g000 + (g001 - g000) * wf;
            let g01 = g010 + (g011 - g010) * wf;
            let g10 = g100 + (g101 - g100) * wf;
            let g11 = g110 + (g111 - g110) * wf;

            let g0 = g00 + (g01 - g00) * xf;
            let g1 = g10 + (g11 - g10) * xf;

            let gain = g0 + (g1 - g0) * yf;

            // Do NOT clamp here — preserve overrange so the downstream tone curve
            // can crush highlights. The final RGBA conversion clamps to [0,1].
            rgb[idx]     = r * gain;
            rgb[idx + 1] = g * gain;
            rgb[idx + 2] = b * gain;
        }
    }
}

/// Build a 4096-entry LUT from ProfileToneCurve control points via linear interpolation.
fn build_tone_lut(curve: &[(f64, f64)]) -> Vec<f32> {
    let size = 4096usize;
    let mut lut = vec![0.0f32; size];
    for i in 0..size {
        let x = i as f64 / (size - 1) as f64;
        // Find the segment containing x
        let mut y = curve.last().map(|&(_, v)| v).unwrap_or(x);
        for w in curve.windows(2) {
            let (x0, y0) = w[0];
            let (x1, y1) = w[1];
            if x <= x1 {
                let t = if (x1 - x0).abs() < 1e-10 { 0.0 } else { (x - x0) / (x1 - x0) };
                y = y0 + t * (y1 - y0);
                break;
            }
        }
        lut[i] = y.clamp(0.0, 1.0) as f32;
    }
    lut
}

/// The most SubIFDs read, as NEF's decode: a camera writes a handful, and
/// each one costs a parse.
pub(crate) const MAX_SUB_IFDS: usize = 16;

/// The main image: the largest IFD, IFD0 or a SubIFD, that holds raw data
/// (CFA or LinearRaw) and is not marked as a preview or other secondary
/// image (`NewSubFileType` 0, which is also what an IFD without the tag
/// is). Most writers put it in a SubIFD behind a preview in IFD0; Leica's
/// M10 bodies put it in IFD0 with their previews in the SubIFDs, one of
/// them nearly the size of the picture. A file with no such IFD keeps the
/// older rule: its largest SubIFD, or IFD0.
fn find_main_image_ifd(reader: &TiffReader) -> Result<Vec<IfdEntry>, String> {
    let ifd0 = reader.read_ifd(0)?;
    let subs: Vec<Vec<IfdEntry>> = get_tag_u32_vec(&ifd0, TagId::SubIFDs).unwrap_or_default().iter().take(MAX_SUB_IFDS).filter_map(|&offset| reader.read_ifd_at(offset).ok()).collect();
    let pixels = |ifd: &[IfdEntry]| u64::from(get_tag_u32(ifd, TagId::ImageWidth).unwrap_or(0)) * u64::from(get_tag_u32(ifd, TagId::ImageLength).unwrap_or(0));
    let is_main_raw = |ifd: &[IfdEntry]| {
        get_tag_u32(ifd, TagId::NewSubFileType).unwrap_or(0) == 0 && matches!(get_tag_u16(ifd, TagId::PhotometricInterpretation), Ok(32803 | 34892))
    };

    let mut best: Option<&Vec<IfdEntry>> = None;
    for ifd in std::iter::once(&ifd0).chain(&subs).filter(|ifd| is_main_raw(ifd)) {
        if best.is_none_or(|b| pixels(ifd) > pixels(b)) {
            best = Some(ifd);
        }
    }
    if best.is_none() {
        for ifd in &subs {
            if pixels(ifd) > best.map_or(0, |b| pixels(b)) {
                best = Some(ifd);
            }
        }
    }
    Ok(best.cloned().unwrap_or(ifd0))
}

/// Uncompressed samples as the file stores them. `row_samples` is how many
/// one row holds, which only the packed depths need.
fn decode_uncompressed(data: &[u8], bits: u32, row_samples: usize) -> Result<Vec<u16>, String> {
    match bits {
        8 => Ok(data.iter().map(|&b| (b as u16) << 8).collect()),
        9..=15 => unpack_bits(data, bits, row_samples),
        16 => {
            if data.len() % 2 != 0 {
                return Err("Odd byte count for 16-bit data".into());
            }
            Ok(data.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect())
        }
        _ => Err(format!("Unsupported bit depth for uncompressed: {bits}")),
    }
}

/// Samples of 9 to 15 bits: packed most significant bit first, whatever
/// the file's byte order, each row starting on a byte (the DNG
/// specification on `BitsPerSample`: the TIFF default `FillOrder`). The
/// Leica Q2 and SL2 store 14 bits this way. Bytes after the last whole
/// row are left out, and the caller checks the count it gets.
fn unpack_bits(data: &[u8], bits: u32, row_samples: usize) -> Result<Vec<u16>, String> {
    let row_bytes = (row_samples * bits as usize).div_ceil(8);
    if row_bytes == 0 {
        return Err("No samples in a row of packed data".into());
    }
    let mut out: Vec<u16> = Vec::new();
    out.try_reserve_exact((data.len() / row_bytes) * row_samples).map_err(|_| "Not enough memory for the DNG's samples".to_string())?;
    let mask = (1u32 << bits) - 1;
    for row in data.chunks_exact(row_bytes) {
        let (mut window, mut held) = (0u32, 0u32);
        let mut bytes = row.iter();
        for _ in 0..row_samples {
            while held < bits {
                // `row_bytes` holds every bit of the row's samples.
                window = (window << 8) | u32::from(bytes.next().copied().unwrap_or(0));
                held += 8;
            }
            held -= bits;
            out.push(((window >> held) & mask) as u16);
        }
    }
    Ok(out)
}

/// The byte ranges `offsets[i]..offsets[i] + counts[i]` of `data`, joined.
/// A range outside the file, or one that overlaps another, is refused.
fn joined_ranges(data: &[u8], offsets: &[u32], counts: &[u32]) -> Result<Vec<u8>, String> {
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for (&off, &count) in offsets.iter().zip(counts) {
        let start = off as usize;
        let end = start.checked_add(count as usize).filter(|&e| e <= data.len()).ok_or("Strip/tile data out of bounds")?;
        ranges.push((start, end));
    }
    let mut sorted = ranges.clone();
    sorted.sort_unstable();
    if sorted.windows(2).any(|p| p[1].0 < p[0].1) {
        return Err("The DNG's strips overlap".into());
    }
    let total: usize = ranges.iter().map(|(s, e)| e - s).sum();
    let mut joined: Vec<u8> = Vec::new();
    joined.try_reserve_exact(total).map_err(|_| "not enough memory for the DNG's data".to_string())?;
    for (start, end) in ranges {
        joined.extend_from_slice(&data[start..end]);
    }
    Ok(joined)
}

/// Deflate data of `rows` rows of `row_samples` samples. The stream is
/// read up to what those rows hold and no further, so a small stream
/// that inflates without end cannot fill memory.
fn decode_deflate(data: &[u8], bits: u32, row_samples: usize, rows: usize) -> Result<Vec<u16>, String> {
    use flate2::read::ZlibDecoder;
    use std::io::Read;

    let row_bytes = (row_samples * bits.max(1) as usize).div_ceil(8);
    let expected = row_bytes.checked_mul(rows).ok_or("The DNG's deflate data is too large")?;
    let mut decompressed = Vec::new();
    decompressed.try_reserve_exact(expected).map_err(|_| "not enough memory for the DNG's data".to_string())?;
    ZlibDecoder::new(data).take(expected as u64).read_to_end(&mut decompressed)
        .map_err(|e| format!("Deflate decompression failed: {e}"))?;

    decode_uncompressed(&decompressed, bits, row_samples)
}

fn decode_ljpeg_tiled(
    file_data: &[u8],
    offsets: &[u32],
    byte_counts: &[u32],
    image_w: u32,
    image_h: u32,
    tile_w: u32,
    tile_h: u32,
    samples: u32,
) -> Result<Vec<u16>, String> {
    // Tile sizes come from the file: a zero or huge tile would divide by
    // zero or overflow the index arithmetic below.
    if tile_w == 0 || tile_h == 0 || tile_w > 65_536 || tile_h > 65_536 {
        return Err(format!("Unsupported DNG tile size {tile_w}x{tile_h}"));
    }
    let tiles_across = (image_w + tile_w - 1) / tile_w;
    let tiles_down = (image_h + tile_h - 1) / tile_h;
    let total_tiles = (tiles_across * tiles_down) as usize;

    if offsets.len() < total_tiles || byte_counts.len() < total_tiles {
        return Err(format!("Not enough tile offsets: {} < {}", offsets.len(), total_tiles));
    }

    let n = image_w as usize * image_h as usize * samples as usize;
    let mut image: Vec<u16> = Vec::new();
    image.try_reserve_exact(n).map_err(|_| "not enough memory for the DNG's pixels".to_string())?;
    image.resize(n, 0);

    for tile_idx in 0..total_tiles {
        let tx = (tile_idx as u32) % tiles_across;
        let ty = (tile_idx as u32) / tiles_across;
        let start = offsets[tile_idx] as usize;
        let count = byte_counts[tile_idx] as usize;

        if start.checked_add(count).is_none_or(|end| end > file_data.len()) {
            return Err("Tile data out of bounds".into());
        }

        let tile_data = &file_data[start..start + count];
        let decoded = ljpeg::decode_lossless_jpeg(tile_data)?;

        let actual_tw = tile_w.min(image_w - tx * tile_w);
        let actual_th = tile_h.min(image_h - ty * tile_h);

        for row in 0..actual_th {
            let dst_y = ty * tile_h + row;
            if dst_y >= image_h { break; }

            for col in 0..actual_tw {
                let dst_x = tx * tile_w + col;
                if dst_x >= image_w { continue; }

                for s in 0..samples {
                    let src_idx = (row as usize * tile_w as usize + col as usize) * samples as usize + s as usize;
                    let dst_idx = (dst_y as usize * image_w as usize + dst_x as usize) * samples as usize + s as usize;
                    if src_idx < decoded.len() {
                        image[dst_idx] = decoded[src_idx];
                    }
                }
            }
        }
    }

    Ok(image)
}

// Tag value extraction helpers

pub(crate) fn get_tag_u16(entries: &[IfdEntry], tag: TagId) -> Result<u16, String> {
    entries.iter()
        .find(|e| e.tag == tag as u16)
        .and_then(|e| e.as_u16())
        .ok_or_else(|| format!("Tag {:?} not found", tag))
}

pub(crate) fn get_tag_u32(entries: &[IfdEntry], tag: TagId) -> Result<u32, String> {
    entries.iter()
        .find(|e| e.tag == tag as u16)
        .and_then(|e| e.as_u32())
        .ok_or_else(|| format!("Tag {:?} not found", tag))
}

pub(crate) fn get_tag_u16_vec(entries: &[IfdEntry], tag: TagId) -> Result<Vec<u16>, String> {
    entries.iter()
        .find(|e| e.tag == tag as u16)
        .and_then(|e| e.as_u16_vec())
        .ok_or_else(|| format!("Tag {:?} not found", tag))
}

pub(crate) fn get_tag_u32_vec(entries: &[IfdEntry], tag: TagId) -> Result<Vec<u32>, String> {
    entries.iter()
        .find(|e| e.tag == tag as u16)
        .and_then(|e| e.as_u32_vec())
        .ok_or_else(|| format!("Tag {:?} not found", tag))
}

pub(crate) fn get_tag_u8_vec(entries: &[IfdEntry], tag: TagId) -> Result<Vec<u8>, String> {
    entries.iter()
        .find(|e| e.tag == tag as u16)
        .map(|e| e.raw_bytes.clone())
        .ok_or_else(|| format!("Tag {:?} not found", tag))
}

pub(crate) fn get_rational_array_either(primary: &[IfdEntry], fallback: &[IfdEntry], tag: TagId) -> Vec<f64> {
    let v = get_rational_array(primary, tag);
    if !v.is_empty() { v } else { get_rational_array(fallback, tag) }
}

pub(crate) fn get_rational_array(entries: &[IfdEntry], tag: TagId) -> Vec<f64> {
    entries.iter()
        .find(|e| e.tag == tag as u16)
        .map(|e| e.as_rational_vec())
        .unwrap_or_default()
}

pub(crate) fn get_rational(entries: &[IfdEntry], tag: TagId) -> Option<f64> {
    entries.iter()
        .find(|e| e.tag == tag as u16)
        .and_then(|e| {
            let v = e.as_rational_vec();
            if v.is_empty() { None } else { Some(v[0]) }
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn longs(tag: TagId, values: &[u32]) -> IfdEntry {
        IfdEntry { tag: tag as u16, typ: 4, count: values.len() as u32, raw_bytes: values.iter().flat_map(|v| v.to_le_bytes()).collect() }
    }

    /// Strips that overlap, or lie past the file, are refused: joined they
    /// could make a stream many times the file's size.
    #[test]
    fn strips_that_overlap_or_leave_the_file_are_refused() {
        let data = vec![7u8; 100];
        assert_eq!(joined_ranges(&data, &[0, 50], &[50, 50]).unwrap().len(), 100);
        assert!(joined_ranges(&data, &[0, 0], &[50, 50]).is_err(), "the same bytes twice");
        assert!(joined_ranges(&data, &[0, 40], &[50, 50]).is_err(), "overlapping");
        assert!(joined_ranges(&data, &[60], &[50]).is_err(), "past the end");
        assert!(joined_ranges(&data, &[u32::MAX], &[u32::MAX]).is_err(), "a sum that wraps");
    }

    /// A small stream that inflates without end is read only as far as the
    /// rows it should hold.
    #[test]
    fn deflate_is_read_only_as_far_as_the_frame() {
        use std::io::Write;
        let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::best());
        z.write_all(&vec![0u8; 8 << 20]).unwrap();
        let bomb = z.finish().unwrap();
        assert!(bomb.len() < 64 << 10);
        // Two rows of four 16-bit samples: 16 bytes, not 8 MB.
        assert_eq!(decode_deflate(&bomb, 16, 4, 2).unwrap().len(), 8);
    }

    /// A default crop whose origin and size wrap is no crop, not a trap.
    #[test]
    fn a_default_crop_that_wraps_is_ignored() {
        let main = vec![longs(TagId::DefaultCropOrigin, &[u32::MAX, 0]), longs(TagId::DefaultCropSize, &[u32::MAX, 10])];
        let area = image_area(&[], &main, 100, 80).unwrap();
        assert_eq!((area.width, area.height, area.default_crop_applied), (100, 80, false));
        let main = vec![longs(TagId::DefaultCropOrigin, &[10, 8]), longs(TagId::DefaultCropSize, &[80, 64])];
        let area = image_area(&[], &main, 100, 80).unwrap();
        assert_eq!((area.left, area.top, area.width, area.height), (10, 8, 80, 64));
    }

    /// A neutral scene seen through unbalanced channels demosaics, once the
    /// white balance is divided out, as the balanced scene does: the
    /// mosaic is balanced before the demosaic, not after.
    #[test]
    fn the_baked_bayer_demosaic_runs_at_the_as_shot_balance() {
        let (w, h) = (48usize, 40usize);
        let cfa = [0u8, 1, 1, 2];
        let neutral = [0.5f64, 1.0, 0.7];
        // A neutral pattern with detail near the sampling limit.
        let grey: Vec<f32> = (0..w * h).map(|i| 0.4 + 0.3 * (((i % w) as f32) * 1.9).sin() * (((i / w) as f32) * 0.7).cos()).collect();
        let camera: Vec<f32> = grey.iter().enumerate().map(|(i, v)| v * neutral[cfa[(i / w & 1) * 2 + (i % w & 1)] as usize] as f32).collect();
        let out = demosaic_balanced(camera.clone(), w as u32, h as u32, &cfa, &neutral).unwrap();
        let want = demosaic::demosaic(&grey, w as u32, h as u32, &cfa);
        for (px, q) in out.chunks_exact(3).zip(want.chunks_exact(3)) {
            for c in 0..3 {
                assert!((px[c] / neutral[c] as f32 - q[c]).abs() < 1e-4, "{px:?} against {q:?}");
            }
        }
        // Without a neutral, the camera values go in as they are.
        assert_eq!(demosaic_balanced(camera.clone(), w as u32, h as u32, &cfa, &[]).unwrap(), demosaic::demosaic(&camera, w as u32, h as u32, &cfa));
    }

    #[test]
    fn packed_samples_are_read_high_bit_first_with_each_row_on_a_byte() {
        // 14 bits: the first seven bytes of a Leica Q2's raw data, four
        // samples near its black level of 512.
        assert_eq!(unpack_bits(&[0x07, 0xe0, 0x20, 0x10, 0x7f, 0x02, 0x01], 14, 4).unwrap(), [504, 513, 508, 513]);
        // 12 bits, three samples to a row: 36 bits in five bytes, the last
        // four bits padding, and the next row starts on its own byte.
        let row = [0xab, 0xc1, 0x23, 0x45, 0x6f];
        let two_rows_and_a_bit: Vec<u8> = row.iter().chain(&row).chain(&[0xff, 0xff]).copied().collect();
        assert_eq!(unpack_bits(&two_rows_and_a_bit, 12, 3).unwrap(), [0xabc, 0x123, 0x456, 0xabc, 0x123, 0x456]);
        assert!(unpack_bits(&row, 12, 0).is_err());
        // 8 and 16 bits keep the forms the decode has always given.
        assert_eq!(decode_uncompressed(&[0x12, 0x34], 8, 2).unwrap(), [0x1200, 0x3400]);
        assert_eq!(decode_uncompressed(&[0x12, 0x34], 16, 1).unwrap(), [0x3412]);
    }

    /// Build a gray ramp of `n` pixels with luminance i/(n-1) (R=G=B).
    fn gray_ramp(n: usize) -> Vec<f32> {
        let mut v = Vec::with_capacity(n * 3);
        for i in 0..n {
            let l = i as f32 / (n - 1) as f32;
            v.extend_from_slice(&[l, l, l]);
        }
        v
    }

    #[test]
    fn auto_levels_finds_clip_percentiles() {
        // Uniform ramp: a 10% clip from each end lands near 0.1 / 0.9.
        let ramp = gray_ramp(1000);
        let (black, white) = auto_levels_points(&ramp, 0.10, 0.10);
        assert!((black - 0.10).abs() < 0.02, "black={black}");
        assert!((white - 0.90).abs() < 0.02, "white={white}");
        assert!(black < white);
    }

    #[test]
    fn auto_levels_tiny_clip_spans_full_range() {
        // With a negligible clip the points sit at the data extremes.
        let ramp = gray_ramp(1000);
        let (black, white) = auto_levels_points(&ramp, 0.0001, 0.0001);
        assert!(black < 0.01, "black={black}");
        assert!(white > 0.99, "white={white}");
    }

    #[test]
    fn auto_levels_empty_is_identity_range() {
        let (black, white) = auto_levels_points(&[], 0.01, 0.01);
        assert_eq!((black, white), (0.0, 1.0));
    }

    #[test]
    fn auto_levels_uses_luminance_not_max_channel() {
        // A blue-only image: luminance is low (0.0722) even though B=1.0.
        // The black/white points must reflect luminance, not the blue channel.
        let pixels = vec![0.0f32, 0.0, 1.0]; // single pixel, R=0 G=0 B=1
        let (black, white) = auto_levels_points(&pixels, 0.0001, 0.0001);
        // Luminance ≈ 0.0722 → both points collapse near that value.
        assert!(black < 0.1 && white < 0.1, "black={black} white={white}");
    }

    /// A baseline JPEG of `w` × `h` RGB, one flat colour (an encoder's
    /// output, not a camera file).
    fn tile(w: u16, h: u16, rgb: [u8; 3]) -> Vec<u8> {
        let px: Vec<u8> = (0..usize::from(w) * usize::from(h)).flat_map(|_| rgb).collect();
        let mut out = Vec::new();
        jpeg_encoder::Encoder::new(&mut out, 100).encode(&px, w, h, jpeg_encoder::ColorType::Rgb).unwrap();
        out
    }

    #[test]
    fn a_lossy_tile_header_is_checked_before_anything_is_allocated() {
        use jpeg_decoder::{CodingProcess::*, PixelFormat::*};
        let ok = |w, h, f, p| lossy_tile_header(w, h, f, p, (480, 480), (480, 400));
        assert!(ok(480, 480, RGB24, DctSequential).is_ok());
        assert!(ok(480, 400, RGB24, DctSequential).is_ok(), "a cut edge tile may be stored at its own size");
        assert!(ok(40000, 40000, RGB24, DctSequential).unwrap_err().contains("40000"), "larger than the tile");
        assert!(ok(481, 480, RGB24, DctSequential).is_err());
        assert!(ok(479, 480, RGB24, DctSequential).is_err(), "smaller than its part");
        assert!(ok(0, 0, RGB24, DctSequential).is_err());
        assert!(ok(480, 480, RGB24, DctProgressive).unwrap_err().contains("baseline"));
        assert!(ok(480, 480, RGB24, Lossless).is_err());
        assert!(ok(480, 480, L8, DctSequential).is_err());
        assert!(ok(480, 480, CMYK32, DctSequential).is_err());
    }

    /// A JPEG frame header claiming 40000 × 40000, a few hundred bytes: the
    /// tile is refused from its header, with no buffer made from the claim.
    #[test]
    fn a_tile_whose_header_claims_a_huge_frame_is_refused_before_decoding() {
        // SOI, a baseline SOF0 of 40000 × 40000 with three components, EOI.
        let mut jpeg = vec![0xFF, 0xD8, 0xFF, 0xC0, 0x00, 17, 8, 0x9C, 0x40, 0x9C, 0x40, 3];
        for id in 1..=3u8 {
            jpeg.extend([id, 0x11, 0]);
        }
        jpeg.extend([0xFF, 0xD9]);
        let n = jpeg.len() as u32;
        let err = decode_lossy_tiled(&jpeg, &[0], &[n], 16, 16, 16, 16).unwrap_err();
        assert!(err.starts_with("tile 0"), "{err}");
        // And a tile size from the IFD past the image is refused outright.
        assert!(decode_lossy_tiled(&jpeg, &[0], &[n], 16, 16, 65_536, 16).is_err());
    }

    #[test]
    fn lossy_tiles_land_in_place_and_a_bad_tile_refuses_the_image() {
        // A 20 × 12 image in 16 × 8 tiles: 2 × 2, the right and bottom
        // ones cut by the image's edge.
        let colours = [[200u8, 40, 40], [40, 200, 40], [40, 40, 200], [120, 120, 120]];
        let mut file = Vec::new();
        let (mut offsets, mut counts) = (Vec::new(), Vec::new());
        for c in colours {
            let t = tile(16, 8, c);
            offsets.push(file.len() as u32);
            counts.push(t.len() as u32);
            file.extend(t);
        }
        let img = decode_lossy_tiled(&file, &offsets, &counts, 20, 12, 16, 8).unwrap();
        assert_eq!(img.len(), 20 * 12 * 3);
        let at = |x: usize, y: usize| -> [u16; 3] { std::array::from_fn(|c| img[(y * 20 + x) * 3 + c]) };
        let near = |a: [u16; 3], b: [u8; 3]| a.iter().zip(b).all(|(&x, y)| x.abs_diff(u16::from(y)) <= 3);
        assert!(near(at(0, 0), colours[0]) && near(at(19, 0), colours[1]) && near(at(0, 11), colours[2]) && near(at(19, 11), colours[3]));
        // Refused, with a sentence: too few tiles, a tile outside the file,
        // a tile that is not JPEG, and a tile too small for its place.
        assert!(decode_lossy_tiled(&file, &offsets[..3], &counts[..3], 20, 12, 16, 8).is_err());
        let mut far = offsets.clone();
        far[1] = file.len() as u32;
        assert!(decode_lossy_tiled(&file, &far, &counts, 20, 12, 16, 8).unwrap_err().contains("outside"));
        let mut garbage = file.clone();
        garbage[offsets[2] as usize..offsets[2] as usize + 4].copy_from_slice(b"junk");
        assert!(decode_lossy_tiled(&garbage, &offsets, &counts, 20, 12, 16, 8).unwrap_err().contains("tile 2"));
        let small = tile(8, 8, [1, 2, 3]);
        let mut short_file = file.clone();
        let (mut so, mut sc) = (offsets.clone(), counts.clone());
        so[0] = short_file.len() as u32;
        sc[0] = small.len() as u32;
        short_file.extend(small);
        assert!(decode_lossy_tiled(&short_file, &so, &sc, 20, 12, 16, 8).unwrap_err().contains("tile 0"));
        assert!(decode_lossy_tiled(&file, &offsets, &counts, 20, 12, 0, 8).is_err());
    }
}
