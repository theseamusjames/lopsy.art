//! Finish (spec 5.4, stage 15 of 6.10): a shaped vignette and film grain,
//! the CPU reference of `engine/src/gpu/shaders/develop/finish.wgsl`;
//! change them together. The pass runs last in the develop chain, after
//! sharpening, on display-referred (sRGB-encoded) pixels, in the live frame
//! and in every export.
//!
//! `setImageFinish` takes 9 floats:
//! `[vignetteAmount −100..100, size 0..100, roundness −100..100,
//!   feather 0..100, grainAmount 0..150, grainSize 0..150,
//!   grainRoughness 0..100, seed, grainScale]`.
//! The vignette's ends are real ones: at ±100 the corners reach black or
//! white (past it the darkening factor goes below 0 and the lightening
//! passes white), the midpoint at 100 already sits beyond the corners,
//! roundness 100 is a circle and feather 100 a falloff the whole way from
//! the centre to the corners. Roughness is a mix of two octaves, whole at
//! 100. Grain's amount and size are linear in their values and run to 150.
//! The vignette here replaces the image adjustments' amount-only one: an app
//! that uses this sets that one to 0.
//!
//! **Vignette.** Around the document centre, with `u`, `v` the offsets over
//! the half width and half height (−1..1 at the edges): positive roundness
//! moves toward a circle (the offsets measured in the shorter half side),
//! negative toward a rectangle (a superellipse up to exponent 8). The
//! midpoint of the falloff is at `0.25 + 0.95 · size/100` of the way from
//! the centre to the corners (the superellipse norm is 1 there), its width is `0.05 + 0.95 · feather/100`, and the mask
//! `k` rises with `smoothstep` across it. Negative amounts darken
//! (`v · (1 + a·k)`), positive ones lighten toward white
//! (`v + a·k·(1 − v)`).
//!
//! **Grain.** Two octaves of lattice noise, the second at half the cell
//! size, mixed by roughness. Grain is sized on a reference frame, not in
//! the photo's own pixels: with `s` the size over 100, a cell is
//! `1 + 3s + 3s²` reference pixels wide (`grain_cell`: 1 at size 0, 1.9 at
//! the default 25, 7 at 100 and 12.25 at 150), and `grainScale` says how
//! many document pixels one reference pixel is. The square is there so the
//! slider reaches grain coarse enough to see with the whole photo on
//! screen, where cells of a few reference pixels are under a screen pixel
//! and a change of size shows only as a change of strength. The host chooses the reference (Photonamous: a frame 8000
//! pixels along its longer side, so `grainScale` is the document's share
//! of the photo's full size times the photo's longer side over 8000). The
//! same settings then give the same grain across the frame on a small
//! photo, a large one and a working image of either.
//!
//! A lattice's cells are a whole number of pixels: a size between two
//! whole numbers is a mix of the lattices either side of it
//! (`grain_octave`), and one pixel is the smallest cell. A lattice whose
//! cells were a fraction of a pixel wide would drift against the pixel
//! grid, and the grain's contrast and sharpness would rise and fall with
//! it in a regular weave. Each lattice point's value is an integer hash of
//! its index and the seed (`cell_hash`), so grain is deterministic per
//! photo and the same on every backend; values are interpolated bilinearly
//! with a smoothstep and divided by the spread of the weights
//! (`lattice_noise`), so every pixel has the same contrast wherever it
//! lies in its cell.
//!
//! With `grainScale` 1 or more the cells are `cell · grainScale` document
//! pixels at the grain's whole contrast. Below 1 (a working image, or a
//! photo smaller than the reference frame) the grain is drawn as the
//! reference frame's grain looks once the frame is made that much smaller:
//! a cell spans `cell · grainScale` document pixels, floored at one, and
//! its contrast is scaled by the averaging a downscale does
//! (`working_octave`). A working image's pattern then differs from its
//! export's; the apparent size and contrast match. The grain is added to
//! all channels, weighted toward the midtones. An octave's standard
//! deviation is `GRAIN_EVEN / √12`, about 0.21: at amount 100 and
//! `grainScale` 1 that is 0.05 of the range in the midtones with roughness
//! at either end, and 0.036 at roughness 50.

/// Floats `setImageFinish` takes.
pub const VALUES_LEN: usize = 9;

/// The largest `grainScale`: a photo sixteen times the reference frame.
pub const GRAIN_SCALE_END: f32 = 16.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FinishSettings {
    pub vignette: f32,
    pub size: f32,
    pub roundness: f32,
    pub feather: f32,
    pub grain: f32,
    pub grain_size: f32,
    pub roughness: f32,
    pub seed: u32,
    /// Document pixels per pixel of the frame grain is sized on.
    pub grain_scale: f32,
}

impl FinishSettings {
    pub fn from_values(v: &[f32]) -> Result<Self, String> {
        if v.len() != VALUES_LEN || !v.iter().all(|x| x.is_finite()) {
            return Err(format!("Finish values must be {VALUES_LEN} finite floats"));
        }
        Ok(Self {
            vignette: v[0].clamp(-100.0, 100.0),
            size: v[1].clamp(0.0, 100.0),
            roundness: v[2].clamp(-100.0, 100.0),
            feather: v[3].clamp(0.0, 100.0),
            grain: v[4].clamp(0.0, crate::scene_tone::SLIDER_END),
            grain_size: v[5].clamp(0.0, crate::scene_tone::SLIDER_END),
            roughness: v[6].clamp(0.0, 100.0),
            seed: v[7].abs().min(16_777_216.0) as u32,
            grain_scale: v[8].clamp(1e-3, GRAIN_SCALE_END),
        })
    }
    pub fn is_active(&self) -> bool {
        self.vignette != 0.0 || self.grain != 0.0
    }
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// The vignette mask at document point (`x`, `y`) of a `w`×`h` document.
pub fn vignette_mask(s: &FinishSettings, x: f32, y: f32, w: f32, h: f32) -> f32 {
    let (hw, hh) = (0.5 * w, 0.5 * h);
    let (mut u, mut v) = ((x - hw) / hw, (y - hh) / hh);
    let round = (s.roundness / 100.0).max(0.0);
    let half_min = hw.min(hh);
    u = u + round * ((x - hw) / half_min - u);
    v = v + round * ((y - hh) / half_min - v);
    let n = 2.0 + 6.0 * (-s.roundness / 100.0).max(0.0);
    // The superellipse norm, 1 at the frame's corners.
    let d = (u.abs().powf(n) + v.abs().powf(n)).powf(1.0 / n) / 2f32.powf(1.0 / n);
    let mid = 0.25 + 0.95 * s.size / 100.0;
    let width = 0.05 + 0.95 * s.feather / 100.0;
    smoothstep(mid - 0.5 * width, mid + 0.5 * width, d)
}

/// An integer hash of a position and seed, to 0..1: the output step's
/// dither and the export frame's film edge. Not for grain or any other
/// fine pattern: its mixing is close to linear, and a field of it is 30 to
/// 43 % correlated with itself moved by (239, 958), (106, 256), (576, 258)
/// or (212, 512), whatever the seed. `cell_hash` has no such offsets.
pub fn hash(ix: u32, iy: u32, seed: u32) -> f32 {
    let mut a = ix.wrapping_add(seed.wrapping_mul(747_796_405)).wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    let mut b = iy.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    a = a.wrapping_add(b.wrapping_mul(1_664_525));
    b = b.wrapping_add(a.wrapping_mul(1_664_525));
    a ^= a >> 16;
    b ^= b >> 16;
    a = a.wrapping_add(b.wrapping_mul(1_664_525));
    a ^= a >> 16;
    (a >> 8) as f32 / 16_777_216.0
}

/// A random value in 0..1 for a lattice point and seed: the arithmetic of
/// `include/lattice_hash.wgsl`, exact in integers, so every backend gives
/// the same grain. A field of it is as correlated with itself at any
/// offset as chance makes it (`grain_does_not_repeat`).
pub fn cell_hash(ix: u32, iy: u32, seed: u32) -> f32 {
    let mut h = ix.wrapping_mul(0x8da6_b343) ^ iy.wrapping_mul(0xd816_3841) ^ seed.wrapping_mul(0xcb1a_b31f);
    h = (h ^ (h >> 16)).wrapping_mul(0x7feb_352d);
    h = (h ^ (h >> 15)).wrapping_mul(0x846c_a68b);
    h ^= h >> 16;
    (h >> 8) as f32 / 16_777_216.0
}

/// What `lattice_noise` is scaled by: the root-mean-square spread of the
/// smoothstep's weights over a cell, `∫ w² + (1 − w)²` = 26/35, which is
/// the contrast plain interpolation has on average. Grain is as strong as
/// it was before the weights were divided out, and as strong at every
/// pixel.
pub const GRAIN_EVEN: f32 = 26.0 / 35.0;

/// Sets one lattice's hash apart from the next size's, so two lattices
/// mixed into an octave share no values.
const LATTICE_SEED_STEP: u32 = 0x632b_e5ab;

/// Noise on a lattice of cells `n` pixels wide at pixel (`px`, `py`),
/// centred on 0 with standard deviation `GRAIN_EVEN / √12` at every pixel.
/// With `n` 1 it is the pixel's own hash. Otherwise the four lattice
/// points round the pixel's centre are interpolated and the sum is divided
/// by the spread of its weights: plain interpolation has the full contrast
/// at a lattice point and half of it midway between four.
pub fn lattice_noise(px: u32, py: u32, n: u32, seed: u32) -> f32 {
    if n <= 1 {
        return GRAIN_EVEN * (cell_hash(px, py, seed) - 0.5);
    }
    let (ix, iy) = (px / n, py / n);
    let fx = smoothstep(0.0, 1.0, ((px - ix * n) as f32 + 0.5) / n as f32);
    let fy = smoothstep(0.0, 1.0, ((py - iy * n) as f32 + 0.5) / n as f32);
    let n00 = cell_hash(ix, iy, seed) - 0.5;
    let n10 = cell_hash(ix + 1, iy, seed) - 0.5;
    let n01 = cell_hash(ix, iy + 1, seed) - 0.5;
    let n11 = cell_hash(ix + 1, iy + 1, seed) - 0.5;
    let top = n00 + fx * (n10 - n00);
    let bottom = n01 + fx * (n11 - n01);
    let spread = (fx * fx + (1.0 - fx) * (1.0 - fx)) * (fy * fy + (1.0 - fy) * (1.0 - fy));
    GRAIN_EVEN * (top + fy * (bottom - top)) / spread.sqrt()
}

/// The two lattices an octave of cell `cell` is mixed from and their
/// weights: the whole sizes either side of it, at `1 − t` and `t` over the
/// root of the sum of their squares, so the mix of two independent
/// lattices keeps one lattice's contrast. One pixel is the smallest cell.
fn lattice_mix(cell: f32) -> (u32, f32, f32) {
    let c = cell.max(1.0);
    let lower = c.floor();
    let t = c - lower;
    let norm = ((1.0 - t) * (1.0 - t) + t * t).sqrt();
    (lower as u32, (1.0 - t) / norm, t / norm)
}

/// One octave of grain with cells `cell` pixels wide at pixel (`px`, `py`).
pub fn grain_octave(px: u32, py: u32, cell: f32, seed: u32) -> f32 {
    let (lower, w_lower, w_upper) = lattice_mix(cell);
    let a = lattice_noise(px, py, lower, seed.wrapping_add(lower.wrapping_mul(LATTICE_SEED_STEP)));
    if w_upper <= 0.0 {
        return a;
    }
    let b = lattice_noise(px, py, lower + 1, seed.wrapping_add((lower + 1).wrapping_mul(LATTICE_SEED_STEP)));
    w_lower * a + w_upper * b
}

/// The seed of the second octave.
const FINE_SEED: u32 = 0x9E37_79B9;

/// The width of a grain cell at Grain size `size` (0..150), in pixels of
/// the reference frame: fine steps at the low end, coarse grain at the top.
pub fn grain_cell(size: f32) -> f32 {
    let s = size / 100.0;
    1.0 + 3.0 * s + 3.0 * s * s
}

/// Grain at document point (`x`, `y`) (a pixel's centre), centred on 0.
pub fn grain_noise(s: &FinishSettings, x: f32, y: f32) -> f32 {
    let cell = grain_cell(s.grain_size);
    let r = s.roughness / 100.0;
    let (px, py) = (x.floor().max(0.0) as u32, y.floor().max(0.0) as u32);
    if s.grain_scale >= 1.0 {
        let coarse = grain_octave(px, py, cell * s.grain_scale, s.seed);
        let fine = grain_octave(px, py, 0.5 * cell * s.grain_scale, s.seed ^ FINE_SEED);
        return coarse + r * (fine - coarse);
    }
    let coarse = working_octave(px, py, cell, s.grain_scale, s.seed);
    let fine = working_octave(px, py, 0.5 * cell, s.grain_scale, s.seed ^ FINE_SEED);
    (1.0 - r) * coarse + r * fine
}

/// How many independent pixels each way a lattice's cell counts as when
/// its picture is made smaller, per pixel of the cell: neighbouring pixels
/// share lattice points, so a downscale averages fewer independent values
/// than it averages pixels. Measured on box downscales by 2 to 8 of
/// lattices with cells of 2 to 5 pixels, which `downscale_keeps` then
/// matches within a tenth.
pub const GRAIN_PREVIEW_GAIN: f32 = 1.2;

/// The share of its contrast a lattice of `n`-pixel cells keeps when its
/// picture is drawn at `scale` (< 1). One-pixel cells are independent, and
/// averaging `1 / scale` of them each way leaves `scale`. Larger cells keep
/// nearly all of it while a cell is still several pixels of the smaller
/// picture, and `scale · n · GRAIN_PREVIEW_GAIN` once it is much less than
/// one.
fn downscale_keeps(n: u32, scale: f32) -> f32 {
    if n <= 1 {
        return scale;
    }
    let cells = scale * n as f32 * GRAIN_PREVIEW_GAIN;
    cells / (cells * cells + 1.0).sqrt()
}

/// One octave of grain at a `scale` under 1 (a working image, a photo
/// smaller than the reference frame): what a downscale of the reference
/// frame's octave looks like. A cell spans
/// `cell · scale` working pixels, floored at one, and the octave's
/// contrast is what the downscale leaves of its two lattices.
fn working_octave(px: u32, py: u32, cell: f32, scale: f32, seed: u32) -> f32 {
    let (lower, w_lower, w_upper) = lattice_mix(cell);
    let kept = ((w_lower * downscale_keeps(lower, scale)).powi(2) + (w_upper * downscale_keeps(lower + 1, scale)).powi(2)).sqrt();
    kept * grain_octave(px, py, cell * scale, seed)
}

/// One encoded pixel through the finish at document point (`x`, `y`),
/// clamped at 0.
pub fn finish_pixel(rgb: [f32; 3], s: &FinishSettings, x: f32, y: f32, w: f32, h: f32) -> [f32; 3] {
    finish_pixel_unclamped(rgb, s, x, y, w, h).map(|v| v.max(0.0))
}

/// `finish_pixel` with negative results kept: the working space's.
fn finish_pixel_unclamped(rgb: [f32; 3], s: &FinishSettings, x: f32, y: f32, w: f32, h: f32) -> [f32; 3] {
    let mut c = rgb;
    if s.vignette != 0.0 {
        let k = vignette_mask(s, x, y, w, h);
        let a = s.vignette / 100.0;
        for v in c.iter_mut() {
            *v = if a < 0.0 { *v * (1.0 + a * k) } else { *v + a * k * (1.0 - *v) };
        }
    }
    if s.grain != 0.0 {
        let y_l = crate::colorimetry::rec709_luma([c[0], c[1], c[2]]);
        let mid = 0.3 + 0.7 * (4.0 * y_l * (1.0 - y_l)).clamp(0.0, 1.0);
        let g = 0.24 * s.grain / 100.0 * mid * grain_noise(s, x, y);
        for v in c.iter_mut() {
            *v += g;
        }
    }
    c
}

/// The finish over RGBA f32 (`w`×`h`, encoded), alpha untouched.
pub fn finish_reference(rgba: &[f32], w: usize, h: usize, s: &FinishSettings) -> Vec<f32> {
    finish_reference_at(rgba, w, h, s, None)
}

/// `finish_reference` for a document that is `region` of a larger
/// picture: the vignette of the whole picture and its grain, at each
/// pixel's place in it (`tile::whole_point`).
pub fn finish_reference_at(rgba: &[f32], w: usize, h: usize, s: &FinishSettings, region: Option<crate::tile::Region>) -> Vec<f32> {
    finish_over(rgba.to_vec(), w, h, s, region, finish_pixel)
}

/// The finish as the working space runs it (`finish.wgsl`, u_space 1):
/// `rgba` rendered linear Rec. 2020, carried into the display encoding
/// (`working_space::to_display_reference`), finished there with negatives
/// kept, and decoded back (`working_space::from_display_reference`).
pub fn finish_working_reference_at(rgba: &[f32], w: usize, h: usize, s: &FinishSettings, region: Option<crate::tile::Region>) -> Vec<f32> {
    let display = crate::working_space::to_display_reference(rgba);
    crate::working_space::from_display_reference(&finish_over(display, w, h, s, region, finish_pixel_unclamped))
}

type FinishPixel = fn([f32; 3], &FinishSettings, f32, f32, f32, f32) -> [f32; 3];

fn finish_over(mut out: Vec<f32>, w: usize, h: usize, s: &FinishSettings, region: Option<crate::tile::Region>, pixel: FinishPixel) -> Vec<f32> {
    let (fw, fh) = region.map_or((w as f32, h as f32), |r| (r.whole_width as f32, r.whole_height as f32));
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            let (px, py) = crate::tile::whole_point(region, x, y);
            let c = pixel([out[i], out[i + 1], out[i + 2]], s, px, py, fw, fh);
            out[i..i + 3].copy_from_slice(&c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Grain's amount and size take 150; the vignette's ends stay at 100.
    #[test]
    fn grain_takes_150_and_the_vignette_keeps_its_ends() {
        let s = FinishSettings::from_values(&[-150.0, 150.0, 150.0, 150.0, 150.0, 150.0, 150.0, 1.0, 1.0]).unwrap();
        assert_eq!((s.vignette, s.size, s.roundness, s.feather), (-100.0, 100.0, 100.0, 100.0));
        assert_eq!((s.grain, s.grain_size, s.roughness), (150.0, 150.0, 100.0));
        let s = FinishSettings::from_values(&[0.0, 50.0, 0.0, 50.0, 400.0, 400.0, 0.0, 1.0, 1.0]).unwrap();
        assert_eq!((s.grain, s.grain_size), (150.0, 150.0));
        for c in [[0.0f32; 3], [1.0; 3], [0.5, 0.1, 0.9]] {
            for x in [0.5f32, 37.5, 99.5] {
                let out = finish_pixel(c, &s, x, 20.5, 100.0, 40.0);
                assert!(out.iter().all(|v| v.is_finite() && *v >= 0.0), "{out:?}");
            }
        }
    }

    fn settings(v: [f32; VALUES_LEN]) -> FinishSettings {
        FinishSettings::from_values(&v).unwrap()
    }

    #[test]
    fn the_vignette_darkens_corners_not_the_centre() {
        let s = settings([-80.0, 50.0, 0.0, 50.0, 0.0, 0.0, 0.0, 1.0, 1.0]);
        let (w, h) = (300.0, 200.0);
        assert_eq!(vignette_mask(&s, 150.0, 100.0, w, h), 0.0);
        assert!(vignette_mask(&s, 1.0, 1.0, w, h) > 0.9);
        let corner = finish_pixel([0.5; 3], &s, 1.0, 1.0, w, h);
        assert!(corner[0] < 0.2);
        let light = settings([80.0, 50.0, 0.0, 50.0, 0.0, 0.0, 0.0, 1.0, 1.0]);
        assert!(finish_pixel([0.5; 3], &light, 1.0, 1.0, w, h)[0] > 0.8);
        // Bigger size moves the falloff outward.
        let big = settings([-80.0, 100.0, 0.0, 10.0, 0.0, 0.0, 0.0, 1.0, 1.0]);
        assert!(vignette_mask(&big, 20.0, 20.0, w, h) < vignette_mask(&s, 20.0, 20.0, w, h));
        // Roundness +100: the same mask at the same distance across and down.
        let round = settings([-80.0, 40.0, 100.0, 40.0, 0.0, 0.0, 0.0, 1.0, 1.0]);
        let across = vignette_mask(&round, 150.0 + 70.0, 100.0, w, h);
        let down = vignette_mask(&round, 150.0, 100.0 + 70.0, w, h);
        assert!((across - down).abs() < 1e-5, "{across} vs {down}");
    }

    #[test]
    fn grain_is_deterministic_per_seed_and_follows_full_resolution() {
        let s = settings([0.0, 0.0, 0.0, 0.0, 60.0, 50.0, 30.0, 42.0, 1.0]);
        let other = settings([0.0, 0.0, 0.0, 0.0, 60.0, 50.0, 30.0, 43.0, 1.0]);
        let a: Vec<f32> = (0..64).map(|i| grain_noise(&s, i as f32 + 0.5, 3.5)).collect();
        let b: Vec<f32> = (0..64).map(|i| grain_noise(&s, i as f32 + 0.5, 3.5)).collect();
        let c: Vec<f32> = (0..64).map(|i| grain_noise(&other, i as f32 + 0.5, 3.5)).collect();
        assert_eq!(a, b);
        assert_ne!(a, c);
        // Dividing by the weights' spread takes a pixel midway between
        // four lattice points to twice the plain interpolation's end.
        assert!(a.iter().all(|v| v.abs() <= 1.1));
        let mean = a.iter().sum::<f32>() / a.len() as f32;
        assert!(mean.abs() < 0.15);
    }

    /// The grain of a `w`×`h` picture.
    fn grain_field(s: &FinishSettings, w: usize, h: usize) -> Vec<f32> {
        (0..w * h).map(|i| grain_noise(s, (i % w) as f32 + 0.5, (i / w) as f32 + 0.5)).collect()
    }

    /// How alike a field and itself moved by (`dx`, `dy`) are, −1..1.
    fn correlation(field: &[f32], w: usize, h: usize, dx: usize, dy: usize) -> f32 {
        let (mut ab, mut aa, mut bb) = (0.0f64, 0.0f64, 0.0f64);
        for y in 0..h - dy {
            for x in 0..w - dx {
                let (a, b) = (field[y * w + x] as f64, field[(y + dy) * w + x + dx] as f64);
                ab += a * b;
                aa += a * a;
                bb += b * b;
            }
        }
        (ab / (aa * bb).sqrt()) as f32
    }

    /// The hash grain had before was 30 to 43 % correlated with itself at
    /// these offsets (and their sums), whatever the seed, which showed as
    /// repetition and diagonal streaks. Chance gives about 1/√pixels here.
    #[test]
    fn grain_does_not_repeat() {
        let (w, h) = (900, 1300);
        for (size, roughness) in [(0.0, 0.0), (0.0, 100.0), (25.0, 50.0), (100.0, 0.0)] {
            let field = grain_field(&settings([0.0, 0.0, 0.0, 0.0, 60.0, size, roughness, 77.0, 1.0]), w, h);
            for (dx, dy) in [(239, 958), (106, 256), (576, 258), (212, 512), (27, 446), (309, 89), (209, 838), (504, 226)] {
                let c = correlation(&field, w, h, dx, dy);
                assert!(c.abs() < 0.03, "size {size}, roughness {roughness}: {c} at ({dx}, {dy})");
            }
        }
        // The old hash, for the record: the test above is one it fails.
        let old: Vec<f32> = (0..w * h).map(|i| hash((i % w) as u32, (i / w) as u32, 77) - 0.5).collect();
        assert!(correlation(&old, w, h, 239, 958) > 0.3);
    }

    /// Lattice cells a fraction of a pixel wide drift against the pixel
    /// grid, and plain interpolation then has full contrast in the columns
    /// that land on lattice points and half midway: a weave every 21 pixels
    /// at a cell of 1.05. Every column and row has the same contrast now,
    /// at full size and on a working image.
    #[test]
    fn grain_contrast_is_even_across_the_picture() {
        let (w, h) = (128, 4096);
        for (size, roughness, scale) in [(0.0, 0.0, 1.0), (2.0, 0.0, 1.0), (4.0, 100.0, 1.0), (25.0, 50.0, 1.0), (25.0, 0.0, 0.6), (50.0, 50.0, 0.45), (100.0, 30.0, 0.3)] {
            let s = settings([0.0, 0.0, 0.0, 0.0, 60.0, size, roughness, 77.0, scale]);
            // Down the picture and, with the axes swapped, across it.
            for swap in [false, true] {
                let column_power: Vec<f32> = (0..w)
                    .map(|x| {
                        (0..h).map(|y| {
                            let (px, py) = if swap { (y, x) } else { (x, y) };
                            grain_noise(&s, px as f32 + 0.5, py as f32 + 0.5).powi(2)
                        }).sum::<f32>() / h as f32
                    })
                    .collect();
                let (low, high) = column_power.iter().fold((f32::MAX, 0.0f32), |(l, hi), v| (l.min(*v), hi.max(*v)));
                // 4096 samples of a variance scatter by about 3 %; the weave was a factor of 2 to 4.
                assert!(high / low < 1.3, "size {size}, roughness {roughness}, scale {scale}: column power {low}..{high}");
            }
        }
    }

    /// An octave is as strong whatever its cell: its standard deviation
    /// is `GRAIN_EVEN / √12`, for whole cells and the mixes between them.
    #[test]
    fn an_octave_is_as_strong_at_every_size() {
        let expected = GRAIN_EVEN / 12f32.sqrt();
        for cell in [1.0, 1.05, 1.5, 1.75, 2.0, 2.6, 4.0, 5.5] {
            let n = 400 * 400;
            let power = (0..n).map(|i| grain_octave(i % 400, i / 400, cell, 5).powi(2)).sum::<f32>() / n as f32;
            assert!((power.sqrt() / expected - 1.0).abs() < 0.03, "cell {cell}: {} against {expected}", power.sqrt());
        }
    }

    /// Standard deviation of grain over a `w`×`h` area at `scale`, after a
    /// box downscale by `factor` (1 for none).
    fn grain_std(s: &FinishSettings, w: usize, h: usize, factor: usize) -> f32 {
        let mut vals = Vec::new();
        for by in 0..h / factor {
            for bx in 0..w / factor {
                let mut sum = 0.0;
                for dy in 0..factor {
                    for dx in 0..factor {
                        sum += grain_noise(s, (bx * factor + dx) as f32 + 0.5, (by * factor + dy) as f32 + 0.5);
                    }
                }
                vals.push(sum / (factor * factor) as f32);
            }
        }
        let mean = vals.iter().sum::<f32>() / vals.len() as f32;
        (vals.iter().map(|v| (v - mean) * (v - mean)).sum::<f32>() / vals.len() as f32).sqrt()
    }

    #[test]
    fn working_scale_grain_matches_a_downscaled_export() {
        for factor in [2usize, 3, 5] {
            for (size, roughness) in [(0.0, 0.0), (0.0, 100.0), (25.0, 50.0), (50.0, 30.0), (100.0, 0.0), (100.0, 100.0), (150.0, 0.0)] {
                let full = settings([0.0, 0.0, 0.0, 0.0, 60.0, size, roughness, 77.0, 1.0]);
                let working = FinishSettings { grain_scale: 1.0 / factor as f32, ..full };
                // The export at full size, box-downscaled, against the
                // working render of the same area.
                let exported = grain_std(&full, 120 * factor, 80 * factor, factor);
                let previewed = grain_std(&working, 120, 80, 1);
                let ratio = previewed / exported;
                assert!((0.85..1.2).contains(&ratio), "1/{factor}, size {size}, roughness {roughness}: {previewed} vs {exported}");
                // Full-resolution cells sampled once per working pixel
                // would be too strong, while a cell is small enough for
                // the downscale to average several.
                if size <= 50.0 {
                    assert!(previewed < 0.9 * grain_std(&full, 120, 80, 1));
                }
            }
        }
    }

    #[test]
    fn full_resolution_grain_mixes_two_octaves_by_roughness() {
        let (px, py) = (17u32, 9u32);
        let cell = grain_cell(50.0);
        assert_eq!((grain_cell(0.0), grain_cell(100.0), grain_cell(150.0)), (1.0, 7.0, 12.25));
        let coarse = grain_octave(px, py, cell, 42);
        let fine = grain_octave(px, py, 0.5 * cell, 42 ^ FINE_SEED);
        for roughness in [0.0, 30.0, 100.0] {
            let s = settings([0.0, 0.0, 0.0, 0.0, 60.0, 50.0, roughness, 42.0, 1.0]);
            assert_eq!(grain_noise(&s, 17.5, 9.5), coarse + roughness / 100.0 * (fine - coarse));
        }
        // A whole cell is one lattice; between two, both.
        assert_eq!(grain_octave(px, py, 2.0, 42), lattice_noise(px, py, 2, 42u32.wrapping_add(2u32.wrapping_mul(LATTICE_SEED_STEP))));
        assert_ne!(grain_octave(px, py, 2.5, 42), grain_octave(px, py, 2.0, 42));
        // Half a pixel is no cell: the smallest is one.
        assert_eq!(grain_octave(px, py, 0.5, 42), grain_octave(px, py, 1.0, 42));
    }

    /// Grain is sized on a reference frame: a photo twice the frame has
    /// cells twice as many pixels wide, at the same contrast, and the scale
    /// has an end.
    #[test]
    fn a_larger_frame_has_larger_cells_at_the_same_contrast() {
        let twice = settings([0.0, 0.0, 0.0, 0.0, 60.0, 50.0, 30.0, 42.0, 2.0]);
        let cell = grain_cell(50.0);
        let coarse = grain_octave(17, 9, 2.0 * cell, 42);
        let fine = grain_octave(17, 9, cell, 42 ^ FINE_SEED);
        assert_eq!(grain_noise(&twice, 17.5, 9.5), coarse + 0.3 * (fine - coarse));
        let once = settings([0.0, 0.0, 0.0, 0.0, 60.0, 50.0, 30.0, 42.0, 1.0]);
        let std = |s: &FinishSettings| grain_std(s, 400, 400, 1);
        assert!((std(&twice) / std(&once) - 1.0).abs() < 0.05, "{} against {}", std(&twice), std(&once));
        // The same grain across the frame: the larger photo reduced to the smaller one's size.
        assert!((grain_std(&twice, 800, 800, 2) / grain_std(&FinishSettings { grain_scale: 0.5, ..once }, 200, 200, 1) - 1.0).abs() < 0.3);
        assert_eq!(settings([0.0, 0.0, 0.0, 0.0, 60.0, 50.0, 30.0, 42.0, 1e9]).grain_scale, GRAIN_SCALE_END);
    }

    #[test]
    fn settings_parse_and_off_is_identity() {
        assert!(FinishSettings::from_values(&[0.0; 8]).is_err());
        assert!(FinishSettings::from_values(&[f32::NAN; 9]).is_err());
        let off = settings([0.0, 50.0, 0.0, 50.0, 0.0, 50.0, 50.0, 1.0, 1.0]);
        assert!(!off.is_active());
        assert_eq!(finish_pixel([0.3, 0.4, 0.5], &off, 1.0, 1.0, 10.0, 10.0), [0.3, 0.4, 0.5]);
    }
}
