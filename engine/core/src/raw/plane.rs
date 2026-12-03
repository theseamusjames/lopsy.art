//! The prepared plane every format but RAF decodes to, and its renders:
//! stored samples to linear camera RGB at the as-shot white balance
//! ([`fill_plane`]: linearization table, black level per position, white
//! level scale, as-shot gain), then bands ([`render_linear_band`]: the
//! clipped channels reconstructed, the Bayer demosaic, the orientation) and
//! the binned first view ([`render_binned_linear`]). A plane is `width` x
//! `height` values behind a 2x2 Bayer filter, or `width` x `height` x 3 for a
//! DNG's LinearRaw ([`PlaneKind`]); its parameters are any type with a
//! [`PlaneLayout`] ([`PlaneParams`]): DNG's, ARW's, CR2's and NEF's.

use serde::{Deserialize, Serialize};

use crate::black_level::BlackLevels;
use crate::raw::band::{Band, BandPixels};
use crate::raw::highlights::ChromaGrid;

/// What a prepared plane's samples are.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlaneKind {
    /// Three samples a pixel, already demosaiced (a DNG's `LinearRaw`).
    Linear,
    /// One sample a pixel behind a 2×2 Bayer colour filter.
    Bayer,
}

/// The stored samples a prepared plane is cut from: `width` × rows ×
/// `samples` values, of which the `width_out` × `height_out` area from
/// (`top`, `left`) is kept.
pub(crate) struct StoredPlane<'a> {
    pub values: &'a [u16],
    pub width: usize,
    pub samples: usize,
    pub top: usize,
    pub left: usize,
    pub width_out: usize,
    pub height_out: usize,
}

/// How stored values become the prepared plane's: the linearization
/// table, the black level of each position (relative to the kept area's
/// top-left), the scale of each sample plane (`plane_scales`), and the
/// as-shot gain of each colour.
pub(crate) struct PlaneMapping<'a> {
    pub kind: PlaneKind,
    /// The Bayer pattern from the kept area's top-left.
    pub cfa: [u8; 4],
    pub table: Option<&'a [u16]>,
    pub black: &'a BlackLevels,
    /// Where the kept area's top-left falls in the black level tile (rows,
    /// columns): the tile starts at the active area's top-left.
    pub black_origin: (usize, usize),
    pub scales: &'a [f64],
    pub gain: [f32; 3],
    /// The file's `OpcodeList2` polynomials, applied to each linear
    /// reference value (0..1) before the as-shot gain (`dng::opcodes`).
    pub maps: Option<&'a crate::dng::opcodes::LinearMaps>,
}

/// Each sample plane's scale, `1 / (white level − the plane's largest
/// black level over the kept area)`, and that largest black level. An
/// error when a white level is not above its black level.
pub(crate) fn plane_scales(
    black: &BlackLevels,
    delta_h: &[f64],
    delta_v: &[f64],
    whites: &[u32],
    w: usize,
    h: usize,
    spp: usize,
) -> Result<(Vec<f64>, Vec<f64>), String> {
    if whites.is_empty() {
        return Err("there is no white level".into());
    }
    let white_of = |s: usize| f64::from(*whites.get(s).unwrap_or(&whites[0]));
    // The largest black level of each sample plane over the active area.
    let (br, bc) = black.period();
    // A delta list shorter than the area leaves the rest of it at 0.
    let max_delta = |d: &[f64], n: usize| {
        let m = d.iter().take(n).copied().fold(f64::NEG_INFINITY, f64::max);
        if d.len() < n { m.max(0.0) } else { m }
    };
    let plane_black_max: Vec<f64> = (0..spp)
        .map(|s| {
            let tile = (0..br).flat_map(|r| (0..bc).map(move |c| (r, c))).map(|(r, c)| black.at(r, c, s) - delta_h.get(c).copied().unwrap_or(0.0) - delta_v.get(r).copied().unwrap_or(0.0));
            tile.fold(f64::MIN, f64::max) + max_delta(delta_h, w) + max_delta(delta_v, h)
        })
        .collect();
    let scales: Vec<f64> = (0..spp)
        .map(|s| {
            let range = white_of(s) - plane_black_max[s];
            if range > 0.0 && range.is_finite() {
                Ok(1.0 / range)
            } else {
                Err(format!("the white level {} is not above the black level {}", white_of(s), plane_black_max[s]))
            }
        })
        .collect::<Result<_, _>>()?;
    Ok((scales, plane_black_max))
}

/// The prepared plane: each kept stored value through `raw_of` (what the
/// file stores), the linearization table, minus its position's black
/// level, times its plane's scale, clipped at 1 (values below 0 are kept),
/// times its colour's as-shot gain. The DNG specification's mapping of raw
/// values to linear reference values, shared by the DNG and the Sony ARW
/// decodes.
pub(crate) fn fill_plane(src: &StoredPlane, raw_of: impl Fn(u16) -> u16, m: &PlaneMapping) -> Result<Vec<f32>, String> {
    let (w, h) = (src.width_out, src.height_out);
    let spp = match m.kind {
        PlaneKind::Linear => 3usize,
        PlaneKind::Bayer => 1usize,
    };
    // Every index below stays inside the stored values.
    let need = src.top.checked_add(h).and_then(|n| n.checked_mul(src.width)).and_then(|n| n.checked_mul(src.samples));
    if src.left.checked_add(w).is_none_or(|e| e > src.width) || spp > src.samples || need.is_none_or(|n| n > src.values.len()) || m.scales.len() < spp {
        return Err(format!("the {w}×{h} area at {},{} is outside the stored image", src.left, src.top));
    }
    let mut plane: Vec<f32> = Vec::new();
    plane.try_reserve_exact(w * h * spp).map_err(|_| "not enough memory for the raw pixels".to_string())?;
    let colour_of = |row: usize, col: usize, s: usize| -> usize {
        match m.kind {
            PlaneKind::Linear => s,
            PlaneKind::Bayer => m.cfa[(row & 1) * 2 + (col & 1)] as usize,
        }
    };
    let last = m.table.map_or(0, |t| t.len().saturating_sub(1));
    // Each tile row's black levels, built once instead of three remainders
    // a sample (`BlackLevels::row_template`, the same sums), when they are
    // a small table (the tile is at most 64 rows).
    let (o0, o1) = m.black_origin;
    let phases = m.black.tile_rows();
    let templates: Option<Vec<Vec<f64>>> =
        (phases.saturating_mul(w).saturating_mul(spp) <= 1 << 22).then(|| (0..phases).map(|p| m.black.row_template(p, o1, w, spp)).collect());
    for row in 0..h {
        let r = row + o0;
        let (template, delta) = match &templates {
            Some(t) => (Some(&t[r % phases]), m.black.row_delta(r)),
            None => (None, 0.0),
        };
        for col in 0..w {
            let i = ((row + src.top) * src.width + col + src.left) * src.samples;
            for s in 0..spp {
                let raw = raw_of(src.values[i + s]);
                let lin = match m.table {
                    Some(t) if !t.is_empty() => t[(raw as usize).min(last)],
                    _ => raw,
                };
                let black = match template {
                    Some(t) => t[col * spp + s] + delta,
                    None => m.black.at(r, col + o1, s),
                };
                let mut v = ((f64::from(lin) - black) * m.scales[s]).min(1.0);
                if let Some(maps) = m.maps {
                    v = maps.apply(s, v);
                }
                plane.push(v as f32 * m.gain[colour_of(row, col, s)]);
            }
        }
    }
    Ok(plane)
}

/// What the band and binned renders need to know about a prepared plane:
/// its size, what its samples are, its Bayer pattern and its orientation.
/// The renders below take anything that has one ([`PlaneParams`]): a DNG's
/// `DngRenderParams` or an ARW's, CR2's or NEF's (`raw::bayer::BayerParams`), so all
/// formats render through the same code.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PlaneLayout {
    pub width: u32,
    pub height: u32,
    pub kind: PlaneKind,
    pub samples_per_pixel: u32,
    pub cfa: [u8; 4],
    pub orientation: u16,
}

impl PlaneLayout {
    /// The final (displayed) size after orientation.
    pub fn oriented_size(&self) -> (u32, u32) {
        match self.orientation {
            5..=8 => (self.height, self.width),
            _ => (self.width, self.height),
        }
    }

    pub(crate) fn row_len(&self) -> usize {
        self.width as usize * self.samples_per_pixel as usize
    }
}

/// Parameters of a prepared plane the shared renders can draw.
pub trait PlaneParams {
    fn layout(&self) -> PlaneLayout;
    /// The chroma a Bayer plane's clipped channels are reconstructed from,
    /// when it has one.
    fn highlight_chroma(&self) -> Option<&ChromaGrid> {
        None
    }
}

impl PlaneParams for PlaneLayout {
    fn layout(&self) -> PlaneLayout {
        *self
    }
}

/// How far (in rows) a rendered pixel reaches into the plane: the Bayer
/// demosaic's `REACH`, and the reconstruction's `REACH_ROWS` more when
/// clipped channels are reconstructed; none for LinearRaw.
pub fn reach_rows<P: PlaneParams + ?Sized>(params: &P) -> u32 {
    match params.layout().kind {
        PlaneKind::Linear => 0,
        PlaneKind::Bayer => crate::raw::demosaic::REACH + if params.highlight_chroma().is_some() { crate::raw::highlights::REACH_ROWS } else { 0 },
    }
}

// Bands come from `raw::band::plan_bands`, whose halo must cover a Bayer plane's
// reach.
const _: () = assert!(crate::raw::demosaic::REACH + crate::raw::highlights::REACH_ROWS <= crate::raw::band::BAND_HALO_ROWS);

fn check_band(src: &[f32], params: &PlaneLayout, band: Band, reach: u32) -> Result<usize, String> {
    let phase_ok = params.kind == PlaneKind::Linear || band.src_y0 % 2 == 0;
    let valid = phase_ok && band.src_y0 <= band.y0 && band.y0 < band.y1 && band.y1 <= band.src_y1 && band.src_y1 <= params.height;
    if !valid {
        return Err(format!("Invalid plane band {band:?} for a {}-row frame", params.height));
    }
    // A band edge inside the frame needs the demosaic's context rows.
    let context_ok = (band.y0 == band.src_y0 && band.src_y0 == 0 || band.y0 - band.src_y0 >= reach)
        && (band.src_y1 == params.height || band.src_y1 - band.y1 >= reach);
    if !context_ok {
        return Err(format!("Plane band {band:?} has fewer than {reach} rows of context"));
    }
    let src_h = (band.src_y1 - band.src_y0) as usize;
    if src.len() != params.row_len() * src_h {
        return Err(format!("Plane band source has {} values, expected {}", src.len(), params.row_len() * src_h));
    }
    Ok(src_h)
}

/// The sentence a render returns when its output cannot be allocated.
const NO_MEMORY: &str = "not enough memory for the RAW's linear pixels";

/// An empty vector with room for `n` values, or the sentence.
fn try_capacity(n: usize) -> Result<Vec<f32>, String> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| NO_MEMORY.to_string())?;
    Ok(v)
}

/// Orient a band's RGBA rows and place them in the oriented image, as the
/// RAF renders do.
fn orient_band(rgba: Vec<f32>, params: &PlaneLayout, band: Band) -> Result<BandPixels, String> {
    band.place(rgba, params.width, params.height, params.orientation).ok_or_else(|| NO_MEMORY.to_string())
}

/// Render one band to linear camera RGB. `src` holds plane rows
/// `[band.src_y0, band.src_y1)` (`width × samplesPerPixel` values a row).
/// The result is oriented RGBA f32 (alpha 1), unclamped, and bit-identical
/// to the same rows of a whole-frame render. Bands from
/// `raw::band::plan_bands` have enough context for either kind.
pub fn render_linear_band<P: PlaneParams + ?Sized>(src: &[f32], params: &P, band: Band) -> Result<BandPixels, String> {
    let (grid, reach) = (params.highlight_chroma(), reach_rows(params));
    let params = &params.layout();
    let src_h = check_band(src, params, band, reach)?;
    let w = params.width as usize;
    let skip = (band.y0 - band.src_y0) as usize;
    let rows = (band.y1 - band.y0) as usize;
    let mut rgba = try_capacity(w * rows * 4)?;
    match params.kind {
        PlaneKind::Linear => {
            for px in src[skip * w * 3..(skip + rows) * w * 3].chunks_exact(3) {
                rgba.extend_from_slice(&[px[0], px[1], px[2], 1.0]);
            }
        }
        PlaneKind::Bayer => {
            // Clipped channels first, with the chroma at the rows' place in
            // the frame, as a RAF's are.
            let reconstructed = match grid {
                Some(g) => g.try_reconstruct(src, w, src_h, band.src_y0 as usize, &params.cfa, 2)?,
                None => None,
            };
            let src = reconstructed.as_deref().unwrap_or(src);
            let rgb = crate::raw::demosaic::try_demosaic(src, params.width, src_h as u32, &params.cfa).ok_or(NO_MEMORY)?;
            // Pixels clipped in every channel, neutral (`neutral_clipped`);
            // without a chroma grid nothing came near its clip level.
            let clip = grid.map(|g| g.clip);
            for px in rgb[skip * w * 3..(skip + rows) * w * 3].chunks_exact(3) {
                let c = clip.map_or([px[0], px[1], px[2]], |clip| neutral_clipped([px[0], px[1], px[2]], clip, 3));
                rgba.extend_from_slice(&[c[0], c[1], c[2], 1.0]);
            }
        }
    }
    orient_band(rgba, params, band)
}

/// A pixel with `channels` (or more) of its channels at or near their clip
/// levels, made neutral.
///
/// **Why it is not neutral already.** The plane is camera RGB times the
/// as-shot gains, so channel `c` clips at `clip[c]`, the gain: unequal
/// levels (1.65, 1, 2.17 on the 5D3 at about 3700 K). A clipped channel
/// records only that the light was at least its clip level, so a glint
/// clipped in every channel comes out at the clip levels themselves, the
/// gains' colour: magenta at a tungsten white, pink at the RGB files'.
///
/// **What it is made instead.** A clipped channel is a lower bound, so a
/// pixel clipped in every channel says nothing about its colour; what it
/// most likely is, a specular reflection of the light the scene is lit by,
/// is neutral at the as-shot white, the plane's white. The lowest neutral
/// that meets every channel's bound is at the highest clip level (or at the
/// pixel's largest channel, if reconstruction has put one higher), and the
/// pixel is moved there, no further: the data says no more, and a neutral
/// lifted above it would make the edge of a blown area climb as it reaches
/// the clip and keep a blown sky white while Exposure is pulled down
/// (measured, `tests/clipped_rim.rs`). The GPU applies the user's white
/// balance after this, so a white balance moved off the as-shot one tints
/// a clipped glint as it tints any neutral; keeping it white there is the
/// RAW step's to do, after the white balance.
///
/// **Which pixels.** The move is weighted by how clipped the pixel's
/// `channels`-th most clipped channel is (`raw::highlights::clip_weight`
/// of its value/clip ratio: nothing below 90 %, all from 98 %, smoothstep
/// between), so the change is continuous and a pixel with fewer channels
/// near clip is untouched. A Bayer plane (whose renders reconstruct a
/// partly clipped pixel from the colour around it first,
/// `raw::highlights`) takes 3: only a pixel clipped everywhere, where there
/// is nothing to reconstruct from. A LinearRaw plane (demosaiced before it
/// reached us, nothing reconstructed) takes 2: its glints are ringed by
/// pixels with two channels clipped and the third pulled down by the
/// converter's demosaic, whose hue is the same artefact.
#[inline]
pub fn neutral_clipped(px: [f32; 3], clip: [f32; 3], channels: usize) -> [f32; 3] {
    let mut ratio: [f32; 3] = std::array::from_fn(|c| px[c] / clip[c]);
    ratio.sort_unstable_by(|a, b| b.total_cmp(a));
    let governing = ratio[channels.clamp(1, 3) - 1];
    if !(governing > crate::raw::highlights::RAMP_START) {
        return px;
    }
    let w = crate::raw::highlights::clip_weight(governing, 1.0);
    let top = px.iter().chain(clip.iter()).copied().fold(0.0f32, f32::max);
    px.map(|v| v + w * (top - v))
}

/// Largest factor the binned view considers.
const MAX_BIN_FACTOR: u32 = 24;

/// Whether a `factor`×`factor` block holds every colour: any factor for
/// LinearRaw, an even one for Bayer.
pub fn is_valid_bin_factor<P: PlaneParams + ?Sized>(params: &P, factor: u32) -> bool {
    match params.layout().kind {
        PlaneKind::Linear => factor >= 1,
        PlaneKind::Bayer => factor >= 2 && factor % 2 == 0,
    }
}

/// The coarsest valid factor that keeps the long edge at least
/// `min_long_edge`, else the finest valid one.
pub fn binned_factor_for<P: PlaneParams + ?Sized>(params: &P, min_long_edge: u32) -> u32 {
    let params = &params.layout();
    let long = params.width.max(params.height);
    let valid: Vec<u32> = (1..=MAX_BIN_FACTOR).filter(|&f| is_valid_bin_factor(params, f)).collect();
    valid.iter().copied().filter(|&f| long / f >= min_long_edge).max().or_else(|| valid.first().copied()).unwrap_or(2)
}

/// The binned first view of the whole plane: each output pixel is, per
/// colour, the mean of that colour's samples in its block. No demosaic.
/// Oriented RGBA f32 in the same units as [`render_linear_band`]. Returns
/// (width, height, pixels) after orientation.
pub fn render_binned_linear<P: PlaneParams + ?Sized>(plane: &[f32], params: &P, factor: u32) -> Result<(u32, u32, Vec<f32>), String> {
    // A sample near its clip level is reconstructed exactly as the band
    // render reconstructs it, so the two agree.
    let grid = params.highlight_chroma();
    let thresholds = grid.map_or([f32::INFINITY; 3], |g| g.thresholds());
    let params = &params.layout();
    let (w, h) = (params.width as usize, params.height as usize);
    if plane.len() != params.row_len() * h {
        return Err(format!("DNG plane has {} values, expected {}", plane.len(), params.row_len() * h));
    }
    if !is_valid_bin_factor(params, factor) {
        return Err(format!("Bin factor {factor} leaves a colour out of some blocks"));
    }
    let f = factor as usize;
    let (bw, bh) = (w / f, h / f);
    if bw == 0 || bh == 0 {
        return Err(format!("A {w}×{h} frame is smaller than one {f}×{f} block"));
    }
    let mut rgba = try_capacity(bw * bh * 4)?;
    rgba.resize(bw * bh * 4, 0.0);
    let mut sums: Vec<[f32; 3]> = Vec::new();
    sums.try_reserve_exact(bw).map_err(|_| NO_MEMORY.to_string())?;
    sums.resize(bw, [0.0; 3]);
    let mut counts = [0.0f32; 3];
    for c in 0..3 {
        counts[c] = match params.kind {
            PlaneKind::Linear => (f * f) as f32,
            PlaneKind::Bayer => (0..f * f).filter(|&i| params.cfa[((i / f) & 1) * 2 + ((i % f) & 1)] as usize == c).count() as f32,
        };
    }
    for by in 0..bh {
        sums.iter_mut().for_each(|s| *s = [0.0; 3]);
        for dy in 0..f {
            let row = by * f + dy;
            match params.kind {
                PlaneKind::Linear => {
                    let line = &plane[row * w * 3..(row * w + bw * f) * 3];
                    for (sum, block) in sums.iter_mut().zip(line.chunks_exact(f * 3)) {
                        for px in block.chunks_exact(3) {
                            sum[0] += px[0];
                            sum[1] += px[1];
                            sum[2] += px[2];
                        }
                    }
                }
                PlaneKind::Bayer => {
                    let line = &plane[row * w..row * w + bw * f];
                    let phase = (row & 1) * 2;
                    for (bx, (sum, block)) in sums.iter_mut().zip(line.chunks_exact(f)).enumerate() {
                        for (i, &v) in block.iter().enumerate() {
                            let c = params.cfa[phase + (i & 1)] as usize;
                            let v = match grid {
                                Some(g) if v >= thresholds[c] => g.sample(plane, w, h, bx * f + i, row, 0, &params.cfa, 2),
                                _ => v,
                            };
                            sum[c] += v;
                        }
                    }
                }
            }
        }
        for (bx, sum) in sums.iter().enumerate() {
            let o = (by * bw + bx) * 4;
            let mean = [sum[0] / counts[0], sum[1] / counts[1], sum[2] / counts[2]];
            // A Bayer block clipped in every channel, neutral, as the band
            // render makes its pixels (a LinearRaw plane already is).
            let px = match (params.kind, grid) {
                (PlaneKind::Bayer, Some(g)) => neutral_clipped(mean, g.clip, 3),
                _ => mean,
            };
            rgba[o..o + 4].copy_from_slice(&[px[0], px[1], px[2], 1.0]);
        }
    }
    crate::orientation::try_apply_exif_orientation_owned(bw as u32, bh as u32, rgba, params.orientation).ok_or_else(|| NO_MEMORY.to_string())
}

/// [`render_binned_linear`] with the factor [`binned_factor_for`] picks.
pub fn render_binned_linear_for<P: PlaneParams + ?Sized>(plane: &[f32], params: &P, min_long_edge: u32) -> Result<(u32, u32, Vec<f32>), String> {
    render_binned_linear(plane, params, binned_factor_for(params, min_long_edge))
}

/// Measure, once over a whole prepared Bayer plane, the chroma its clipped
/// channels are reconstructed from (`raw::highlights::ChromaGrid`, period
/// 2), with each channel clipping at `clip`. `None` for LinearRaw, without
/// clip levels, or when nothing comes near its clip level.
pub fn measure_highlight_chroma(plane: &[f32], layout: &PlaneLayout, clip: Option<[f32; 3]>) -> Option<ChromaGrid> {
    if layout.kind != PlaneKind::Bayer {
        return None;
    }
    ChromaGrid::measure(plane, layout.width as usize, layout.height as usize, &layout.cfa, 2, clip?)
}
