//! The chart's patches measured from a RAW file through the format-neutral
//! RAW interface (`crate::raw`), before any matrix.
//!
//! The renders of the RAW interface are linear camera RGB at the file's
//! as-shot white balance, black subtracted, scaled so that each channel
//! clips at the file's clip level for it (`RawDescription::clip_levels`:
//! the as-shot gain of that channel, the sensor's white level being 1.0
//! before the balance). Dividing a render by the clip levels therefore
//! gives the camera's own RGB, unbalanced, over the white level: what a DNG
//! ColorMatrix is written for. Only the rectangle that holds the sampling
//! squares is rendered, band by band at full size (`raw::plan_window_bands`),
//! so the patches are measured from the demosaiced frame as the develop
//! chain sees it, and no band is kept once its samples are taken.

use super::sample::{ChartGeometry, PatchPixels, PatchStats};
use crate::raw::{self, PreparedRaw};

/// How the patches are sampled.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SampleOptions {
    /// Half the sampling square's side, in patch pitches.
    pub half: f64,
    /// The fraction of each channel's samples dropped at each end.
    pub trim: f64,
}

impl Default for SampleOptions {
    fn default() -> Self {
        SampleOptions { half: 0.25, trim: 0.1 }
    }
}

/// Each patch of a chart in a RAW file, measured.
#[derive(Clone, Debug, PartialEq)]
pub struct RawMeasurement {
    /// In the renders' units (as-shot white balance); `None` for a patch
    /// whose square holds no pixel (see `PatchStats::count` for one whose
    /// pixels were all left out).
    pub patches: Vec<Option<PatchStats>>,
    /// The renders' clip levels, which divide them back to the camera's
    /// own RGB; `[1, 1, 1]` when the file gives none (then the "camera RGB"
    /// is already balanced as shot, and a ColorMatrix from it is not the
    /// camera's).
    pub clip_levels: [f64; 3],
    pub clip_levels_known: bool,
    /// The oriented frame's size.
    pub frame: (u32, u32),
}

impl RawMeasurement {
    /// A patch's mean in the camera's own RGB (unbalanced, over the white
    /// level).
    pub fn camera_rgb(&self, i: usize) -> Option<[f64; 3]> {
        self.patches[i].filter(|s| s.count > 0).map(|s| std::array::from_fn(|c| s.mean[c] / self.clip_levels[c]))
    }
}

/// Measure the 24 patches of the chart at `geometry` in a prepared RAW
/// file. Errors are sentences.
pub fn measure_raw(prepared: &PreparedRaw, geometry: &ChartGeometry, options: SampleOptions) -> Result<RawMeasurement, String> {
    let d = &prepared.description;
    let (width, height) = (d.width, d.height);
    let (x, y, w, h) = geometry
        .sampling_bounds(options.half, width, height)
        .ok_or_else(|| format!("the chart's corners lie outside the {width}×{height} frame"))?;
    for i in 0..24 {
        let c = geometry.patch_centre(i);
        if !(c[0] >= 0.0 && c[1] >= 0.0 && c[0] < f64::from(width) && c[1] < f64::from(height)) {
            return Err(format!("patch {} is centred at ({:.0}, {:.0}), outside the {width}×{height} frame", i + 1, c[0], c[1]));
        }
    }
    let clip = d.clip_levels;
    let row = (d.plane_width * d.samples_per_pixel) as usize;
    let plane = prepared.plane();
    // Bands of about 256 rows (or columns, in a frame turned a quarter).
    let max_bands = (w.max(h) / 256).max(1);
    let bands = raw::plan_window_bands(prepared.format, &prepared.params_json, x, y, w, h, max_bands)?;
    let mut pixels: Vec<PatchPixels> = vec![PatchPixels::default(); 24];
    for band in bands {
        let src = plane
            .get(band.src_y0 as usize * row..band.src_y1 as usize * row)
            .ok_or("the band reaches past the prepared plane")?;
        let out = raw::render_linear_band(prepared.format, src, &prepared.params_json, band)?;
        gather(&mut pixels, geometry, options.half, (out.x, out.y, out.width, out.height), &out.pixels, (x, y, w, h), clip);
    }
    Ok(RawMeasurement {
        patches: pixels.iter().map(|p| p.stats(options.trim)).collect(),
        clip_levels: clip.map_or([1.0; 3], |c| c.map(f64::from)),
        clip_levels_known: clip.is_some(),
        frame: (width, height),
    })
}

/// The patches of the chart at `geometry` measured in an RGBA f32 picture
/// already in memory (`width`×`height`), in its own units; `clip` is each
/// channel's clip level when known. For pictures that are not RAW files,
/// and for tests.
pub fn measure_rgba(rgba: &[f32], width: u32, height: u32, geometry: &ChartGeometry, options: SampleOptions, clip: Option<[f32; 3]>) -> Vec<Option<PatchStats>> {
    let mut pixels: Vec<PatchPixels> = vec![PatchPixels::default(); 24];
    if let Some(bounds) = geometry.sampling_bounds(options.half, width, height) {
        gather(&mut pixels, geometry, options.half, (0, 0, width, height), rgba, bounds, clip);
    }
    pixels.iter().map(|p| p.stats(options.trim)).collect()
}

/// Add the samples of an RGBA f32 rectangle (`at`: x, y, width, height in
/// the picture) that lie inside `bounds` and a patch's sampling square.
fn gather(pixels: &mut [PatchPixels], geometry: &ChartGeometry, half: f64, at: (u32, u32, u32, u32), rgba: &[f32], bounds: (u32, u32, u32, u32), clip: Option<[f32; 3]>) {
    let (ax, ay, aw, ah) = at;
    let (x, y, w, h) = bounds;
    for j in 0..ah {
        let py = ay + j;
        if py < y || py >= y + h {
            continue;
        }
        for i in 0..aw {
            let px = ax + i;
            if px < x || px >= x + w {
                continue;
            }
            let Some((patch, offset)) = geometry.patch_at(f64::from(px) + 0.5, f64::from(py) + 0.5, half) else { continue };
            let o = ((j * aw + i) * 4) as usize;
            pixels[patch].add([rgba[o], rgba[o + 1], rgba[o + 2]], offset, clip);
        }
    }
}
