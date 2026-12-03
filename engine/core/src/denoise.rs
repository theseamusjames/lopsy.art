//! The document's noise reduction with the working space (stage 2n of
//! `engine/src/develop/mod.rs`): the CPU reference of the shaders
//! `develop/denoise_guide.wgsl`, `develop/denoise_first_level.wgsl`,
//! `develop/denoise_level.wgsl` (both through `include/denoise_level.wgsl`)
//! and `develop/denoise_finish.wgsl`, which `engine/src/develop/denoise.rs`
//! drives. Change each pass and its shader together. Without the working
//! space, and for an area's layer, noise reduction is still
//! `crate::detail`'s.
//!
//! ## The method
//!
//! An edge-avoiding à-trous wavelet filter (Dammertz, Sewtz, Hanika and
//! Lensch (2010), "Edge-Avoiding À-Trous Wavelet Transform for fast Global
//! Illumination Filtering"), on the undecimated transform of Holschneider,
//! Kronland-Martinet, Morlet and Tchamitchian (1989), "A real-time
//! algorithm for signal analysis with the help of the wavelet transform",
//! and Shensa (1992), "The discrete wavelet transform: wedding the à trous
//! and Mallat algorithms", with the B3-spline kernel [1 4 6 4 1] / 16 as
//! Starck and Murtagh use it. It runs on the scene-linear composite as it
//! is (linear Rec. 2020, unclamped, negative values included), split into
//! luminance `Y = luma · rgb` and two chroma differences `C1 = R − Y`,
//! `C2 = B − Y` ([`ycc`], [`rgb_from_ycc`]).
//!
//! Each level `k` smooths the image of the level before by the 5 × 5 B3
//! kernel with its taps `step` pixels apart, and stops at edges: a tap's
//! weight falls with its difference from the centre, measured in the
//! standard deviations of **the photo's own noise** in the image compared,
//! at that pixel's level of light. The noise is the Poissonian-Gaussian
//! model of Foi, Trimeche, Katkovnik and Egiazarian (2008), "Practical
//! Poissonian-Gaussian noise modeling and fitting for single-image
//! raw-data", measured per file (`crate::noise_profile`): a sensor sample
//! of expected value `x` has variance `a·x + b`. The pixel's camera RGB
//! (the composite taken back through the RAW step's matrix,
//! [`DenoiseModel::to_camera`]) gives each colour's sample variance; the
//! demosaic's spread table (`noise_profile::spread`) carries it through the
//! demosaic and the level's smoothing to the image compared, and through
//! the camera matrix to luminance and chroma ([`Level`]). A photo that is
//! not RAW (or a RAW one with no profile) takes [`NOMINAL`] in working RGB.
//!
//! The image compared at level 0 is the guide (the composite blurred by the
//! 3 × 3 binomial, [1 2 1] / 4 each way), so single noisy pixels do not
//! stop the filter; at level `k ≥ 1` it is the level's own input. A level
//! keeps, per pixel, the luminance detail it took away (the input's
//! luminance minus its own), times the share the sliders remove, summed
//! over the levels: the finish takes that sum off the photo's luminance.
//! Chroma is averaged across all levels with a guard against luminance
//! edges, and the finish mixes the last level's chroma in. Nothing is
//! clamped, so the mean of a dark, noisy field is kept, and a slider at 0
//! leaves its part exactly as it was.
//!
//! ## The passes
//!
//! With `T0` the composite as YCC (made on the fly), `E` the image compared
//! (the guide for level 0, `T_k` after), and coordinates clamped to the
//! image:
//!
//! 1. Guide ([`guide_pass`]): `G(p)` = the 3 × 3 binomial of `T0`'s Y, C1, C2.
//! 2. Level `k` ([`level_pass`]), step `s_k`, from `T_k = (Y, C1, C2,
//!    removed)` to `T_{k+1}`: at the centre `p`, `cam = to_camera ·
//!    rgb(E(p))`, `sv = a · max(cam, 0) + b` per colour, `σY² = max(luma ·
//!    sv, VARIANCE_FLOOR)` and `σC² = max(chroma · sv, VARIANCE_FLOOR)` with
//!    the level's `luma` and `chroma`. For each of the 25 taps `q = p + s_k
//!    · (dx, dy)`, `h = B3[dx] · B3[dy]`, `dY = E(q).Y − E(p).Y`, `dC² = |E(q).C
//!    − E(p).C|²`; `wY = h · exp(−dY² / (2 τL² σY²))`, `wC = h · exp(−dY² /
//!    (2 τG² σY²) − dC² / (4 τC² σC²))`. `Y' = Σ wY · T_k(q).Y / Σ wY`, `C' =
//!    Σ wC · T_k(q).C / Σ wC`, `removed' = T_k(p).removed + m_j · (T_k(p).Y −
//!    Y')`. The centre tap's weight is `h(0, 0)` in both sums, so neither is
//!    ever 0.
//! 3. Finish ([`finish_pass`]): `ΔY = −T_K.removed`, so the final luminance
//!    is `Y_out = Y(rgb) − T_K.removed`; the smoothed chroma `T_K.C` belongs
//!    to the smoothed luminance `Y_L = T_K.Y` and is scaled to follow the
//!    pixel's own, `g = clamp((Y_out + e) / (Y_L + e), CHROMA_FOLLOW_MIN,
//!    CHROMA_FOLLOW_MAX)` with `e` the model's `follow_floor` (1 where `Y_L
//!    + e` is not above `FOLLOW_EPSILON`); `ΔC = μ · (T_K.C · g − C(rgb))`,
//!    and `out.rgb = rgb + rgb_from_ycc(ΔY, ΔC)`, alpha kept.
//!
//! Why chroma follows luminance: luminance that is not reduced keeps its
//! grain, and a chroma added back as a fixed offset would make that grain
//! the same absolute amount in all three channels, which on a coloured
//! surface changes the ratio between them pixel by pixel (a darker grain
//! pixel comes out more saturated: dark speckle on skin or a red wall).
//! Light does not do that: a darker point of the same surface has the same
//! chromaticity, its channels scaled together. Scaling the chroma with the
//! pixel's luminance keeps the grain the surface's colour. The floor `e`
//! (a few standard deviations of the first level's read noise in
//! luminance) keeps the ratio steady in deep shadow, where luminance is
//! near 0 or below it, and the clamp bounds it where it is not.
//!
//! ## What each slider does
//!
//! - **Luminance** (`nr_luminance`, `n`, 0..150): the share `ν = min(n /
//!   100, 1)` of each level's luminance detail is removed, less what Keep
//!   detail puts back: `m_j = ν · (1 − KEEP_DETAIL[j] · d / 100)` for the
//!   level at full-size index `j`. Past 100 the whole detail goes and the
//!   tolerance widens instead, `τL = LUMA_TOLERANCE · (1 + (n − 100) /
//!   100)`, so stronger edges are smoothed too. At 0 luminance is untouched:
//!   every `m_j` is 0.
//! - **Colour** (`nr_color`, `c`, 0..100): the last level's chroma is mixed
//!   in by `μ = min(c / CHROMA_FADE_IN, 1)` (it fades in over the slider's
//!   first 10), and the slider widens the chroma tolerance `τC` from
//!   `CHROMA_TOLERANCE_MIN` to `CHROMA_TOLERANCE_MAX` standard deviations,
//!   so more of the colour noise's blotches are averaged away. At 0 chroma
//!   is untouched: `μ` is 0.
//! - **Keep detail** (`nr_detail`, `d`, 0..100): at 100 it puts back
//!   `KEEP_DETAIL[j]` of what luminance reduction takes from level `j`
//!   (most at the finest level, none at the coarsest), so fine texture is
//!   spared and coarse mottle still goes.
//!
//! The stage runs when either luminance or colour is above 0
//! (`DetailSettings::reduces_noise`), and not at all when both are 0.
//!
//! ## Size
//!
//! At full size (`pixel_scale` 1) there are [`LEVELS`] levels, steps 1, 2,
//! 4, 8 and 16, and the noise is the profile's, through its demosaic's
//! spread table. At a reduced size (the binned first view, or a held image
//! of a photo larger than the GPU) a pixel is an average of sensor samples,
//! so the noise is modelled as white: the levels are those whose full-size
//! step, scaled, is at least `KEEP_FROM` pixels, at the scaled step
//! rounded, with the three-samples-a-pixel spread, and each colour's sample
//! variance divided by the samples a pixel averages (`pixel_scale² /
//! density`). That is an approximation for previews, exact only at full
//! size; between a scale of 0.5 and 1 (a held image) it overstates the fine
//! noise, which a real resample averages less evenly. When no level is kept
//! (a tiny preview, whose noise is averaged away) the stage does nothing.
//!
//! The stage reads neighbours [`reach`] pixels away on each axis; it does
//! not depend on where a pixel is, so a tile with that much apron equals
//! the whole bit for bit.

use crate::detail::DetailSettings;
use crate::noise_profile::{density, spread, NoiseProfile, NoiseSource, STAGE_GUIDE};
use crate::raf::develop::RawDevelopSettings;
use crate::working_space::{luma, Gamut};

/// Levels at full size: steps 1, 2, 4, 8 and 16.
pub const LEVELS: usize = 5;
/// τL: how many standard deviations of a level's luminance noise a
/// luminance difference may be before it stops luminance being averaged.
pub const LUMA_TOLERANCE: f32 = 3.0;
/// τG: the same for colour: a luminance edge stops colour from being
/// averaged across it.
pub const CHROMA_LUMA_GUARD: f32 = 4.0;
/// τC at a colour slider of 0 and of 100, in standard deviations of a
/// level's chroma noise: `τC = MIN + (MAX − MIN) · c / 100`.
pub const CHROMA_TOLERANCE_MIN: f32 = 2.0;
pub const CHROMA_TOLERANCE_MAX: f32 = 8.0;
/// The colour slider's value from which the last level's chroma is mixed
/// in whole: `μ = min(c / CHROMA_FADE_IN, 1)`.
pub const CHROMA_FADE_IN: f32 = 10.0;
/// Per full-size level (steps 1, 2, 4, 8, 16): the share of that level's
/// removed luminance detail that Keep detail at 100 puts back.
pub const KEEP_DETAIL: [f32; LEVELS] = [0.9, 0.6, 0.3, 0.1, 0.0];
/// The least a noise variance is taken to be, so a photo with no noise in
/// its profile still divides by something.
pub const VARIANCE_FLOOR: f32 = 1e-12;
/// The noise of a photo that is not RAW, or a RAW photo with no profile, in
/// working RGB (scene linear Rec. 2020): about two 8-bit levels of noise at
/// middle grey after an sRGB curve.
pub const NOMINAL: NoiseProfile = NoiseProfile { a: [2.5e-4; 3], b: [4.0e-7; 3], source: NoiseSource::Linear };
/// At a reduced size, a level is kept when its full-size step times the
/// pixel scale is at least this.
pub const KEEP_FROM: f32 = 0.75;
/// The finish scales the smoothed chroma by the pixel's luminance over the
/// smoothed luminance it belongs to, held to this range so a ratio of
/// noisy numbers cannot swing it far.
pub const CHROMA_FOLLOW_MIN: f32 = 0.5;
pub const CHROMA_FOLLOW_MAX: f32 = 2.0;
/// The ratio's floor, `e`, added to both luminances: this many standard
/// deviations of the first level's luminance read noise (the `b` part of
/// the profile), and at least `FOLLOW_FLOOR_MIN`.
pub const FOLLOW_FLOOR_SIGMAS: f32 = 3.0;
pub const FOLLOW_FLOOR_MIN: f32 = 1e-4;
/// Where the smoothed luminance plus the floor is not above this, the
/// chroma is not scaled (a ratio is 1).
pub const FOLLOW_EPSILON: f32 = 1e-6;

/// The B3 spline's taps, [1 4 6 4 1] / 16.
pub const B3: [f32; 5] = [0.0625, 0.25, 0.375, 0.25, 0.0625];
/// The guide's taps, [1 2 1] / 4.
pub const GUIDE_TAPS: [f32; 3] = [0.25, 0.5, 0.25];

/// The 3 × 3 identity, row-major.
pub const IDENTITY: [f32; 9] = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];

/// One level of the filter.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Level {
    /// Pixels between the B3 kernel's taps.
    pub step: u32,
    /// Its full-size level (0 for step 1 … 4 for step 16), for
    /// [`KEEP_DETAIL`] and the removal share.
    pub index: usize,
    /// Per source colour (R, G, B samples): the variance of the compared
    /// image's luminance that unit sample variance in that colour gives,
    /// and the same for its chroma (the mean of C1's and C2's).
    pub luma: [f32; 3],
    pub chroma: [f32; 3],
}

/// What the filter knows about a document's noise.
#[derive(Clone, Debug, PartialEq)]
pub struct DenoiseModel {
    /// Working RGB (scene linear Rec. 2020) to the layer's camera RGB, the
    /// profile's units, row-major: the inverse of the RAW step's matrix, or
    /// the identity.
    pub to_camera: [f32; 9],
    /// Each colour's sample variance `a · max(x, 0) + b`, already scaled for
    /// a reduced size.
    pub a: [f32; 3],
    pub b: [f32; 3],
    /// The levels in order; none when the noise is averaged away.
    pub levels: Vec<Level>,
    /// The finish's floor `e` on the luminance ratio the chroma follows:
    /// `max(FOLLOW_FLOOR_SIGMAS · sqrt(max(levels[0].luma · b,
    /// VARIANCE_FLOOR)), FOLLOW_FLOOR_MIN)`; 0 with no level (unused).
    pub follow_floor: f32,
}

/// The matrix the RAW step applies in the working space, row-major: from
/// the layer's camera RGB (at the as-shot white balance) to scene linear
/// Rec. 2020, exposure gain × `raf::develop::cam_to_working` × diag(white
/// balance ratio), as `raw_develop.wgsl` computes scene RGB.
pub fn raw_camera(settings: &RawDevelopSettings) -> [f32; 9] {
    let m = crate::raf::develop::cam_to_working(settings);
    let gain = f64::from(settings.exposure_ev.exp2());
    std::array::from_fn(|i| (f64::from(m[i]) * f64::from(settings.wb_ratio[i % 3]) * gain) as f32)
}

/// The model of a document: a RAW document's profile and RAW step matrix
/// when its settings carry a profile, [`NOMINAL`] in working RGB otherwise.
pub fn document_model(raw: Option<&RawDevelopSettings>, pixel_scale: f32) -> DenoiseModel {
    match raw.and_then(|s| s.noise.map(|p| (p, raw_camera(s)))) {
        Some((profile, camera)) => model(&profile, camera, pixel_scale),
        None => model(&NOMINAL, IDENTITY, pixel_scale),
    }
}

/// The inverse of a row-major 3 × 3, or `None` when it is singular or not
/// finite.
fn invert(m: [f32; 9]) -> Option<[f32; 9]> {
    let m = m.map(f64::from);
    let c = [
        m[4] * m[8] - m[5] * m[7],
        m[5] * m[6] - m[3] * m[8],
        m[3] * m[7] - m[4] * m[6],
    ];
    let det = m[0] * c[0] + m[1] * c[1] + m[2] * c[2];
    let scale = m.iter().fold(0.0f64, |s, v| s.max(v.abs()));
    if !det.is_finite() || scale == 0.0 || det.abs() <= 1e-9 * scale * scale * scale {
        return None;
    }
    let inv = [
        c[0], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
        c[1], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
        c[2], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
    ];
    let out = inv.map(|v| (v / det) as f32);
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// The levels at a reduced size, as (step, full-size index): each full-size
/// level whose step times `pixel_scale` is at least [`KEEP_FROM`], at that
/// step rounded (at least 1), leaving out one whose step repeats the one
/// kept before it.
fn reduced_levels(pixel_scale: f32) -> Vec<(u32, usize)> {
    let mut out: Vec<(u32, usize)> = Vec::new();
    for j in 0..LEVELS {
        let t = pixel_scale * (1u32 << j) as f32;
        if t < KEEP_FROM {
            continue;
        }
        let step = (t.round() as u32).max(1);
        if out.last().is_some_and(|&(last, _)| last == step) {
            continue;
        }
        out.push((step, j));
    }
    out
}

/// The model for `profile` (in camera RGB) seen through `camera` (camera
/// RGB to working RGB, row-major) at `pixel_scale`. A matrix that cannot be
/// inverted, or a profile that is not finite, gives [`NOMINAL`] with the
/// identity.
pub fn model(profile: &NoiseProfile, camera: [f32; 9], pixel_scale: f32) -> DenoiseModel {
    let sound = profile.a.iter().chain(&profile.b).all(|v| v.is_finite() && *v >= 0.0);
    let (profile, camera, to_camera) = match invert(camera).filter(|_| sound && camera.iter().all(|v| v.is_finite())) {
        Some(inverse) => (*profile, camera, inverse),
        None => (NOMINAL, IDENTITY, IDENTITY),
    };
    let w = luma(Gamut::Rec2020);
    // Y = v · camera RGB; C1 and C2 along the red and blue rows less v.
    let v: [f32; 3] = std::array::from_fn(|k| (0..3).map(|r| f64::from(w[r]) * f64::from(camera[r * 3 + k])).sum::<f64>() as f32);
    let u1: [f32; 3] = std::array::from_fn(|k| camera[k] - v[k]);
    let u2: [f32; 3] = std::array::from_fn(|k| camera[6 + k] - v[k]);
    let full = pixel_scale >= 1.0;
    let (table, plan, scale) = if full {
        let plan = (0..LEVELS).map(|j| (1u32 << j, j)).collect();
        (spread(profile.source), plan, [1.0f32; 3])
    } else {
        let d = density(profile.source);
        let s2 = pixel_scale * pixel_scale;
        (spread(NoiseSource::Linear), reduced_levels(pixel_scale), d.map(|d| s2 / d))
    };
    let levels = plan
        .into_iter()
        .enumerate()
        .map(|(k, (step, index))| {
            let stage = STAGE_GUIDE + k;
            // Every colour noisy at once: each direction's channels weighted,
            // then one factor (`NoiseSpread::together_weights`).
            let (weights, together) = table.together_weights(stage);
            let weighted = |d: [f32; 3]| std::array::from_fn::<f32, 3, _>(|i| d[i] * weights[i]);
            let (v, u1, u2) = (weighted(v), weighted(u1), weighted(u2));
            let unit = |c: usize| std::array::from_fn(|i| if i == c { 1.0 } else { 0.0 });
            Level {
                step,
                index,
                luma: std::array::from_fn(|c| table.variance(stage, v, unit(c)) * together),
                chroma: std::array::from_fn(|c| {
                    0.5 * (table.variance(stage, u1, unit(c)) + table.variance(stage, u2, unit(c))) * together
                }),
            }
        })
        .collect::<Vec<Level>>();
    let b: [f32; 3] = std::array::from_fn(|c| profile.b[c] * scale[c]);
    let follow_floor = levels.first().map_or(0.0, |l| {
        let read = (0..3).map(|c| l.luma[c] * b[c]).sum::<f32>();
        (FOLLOW_FLOOR_SIGMAS * read.max(VARIANCE_FLOOR).sqrt()).max(FOLLOW_FLOOR_MIN)
    });
    DenoiseModel { to_camera, a: std::array::from_fn(|c| profile.a[c] * scale[c]), b, levels, follow_floor }
}

/// How far the stage reads, in pixels on each axis: the guide's one pixel
/// and each level's two taps. 0 with no level (the stage does nothing).
pub fn reach(model: &DenoiseModel) -> u32 {
    if model.levels.is_empty() {
        return 0;
    }
    1 + 2 * model.levels.iter().map(|l| l.step).sum::<u32>()
}

/// The numbers the sliders set, shared by every level.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Strengths {
    /// `1 / (2 τL²)`, `1 / (2 τG²)` and `1 / (4 τC²)`: what a squared
    /// difference over a noise variance is multiplied by in each weight.
    pub luma_factor: f32,
    pub guard_factor: f32,
    pub chroma_factor: f32,
    /// μ: how much of the last level's chroma the finish mixes in.
    pub mix: f32,
    /// `m_j` per full-size level: the share of its luminance detail taken.
    pub removal: [f32; LEVELS],
}

/// The sliders' strengths (the module's "What each slider does").
pub fn strengths(s: &DetailSettings) -> Strengths {
    let (n, c, d) = (s.nr_luminance, s.nr_color, s.nr_detail);
    let tau_l = LUMA_TOLERANCE * (1.0 + (n - 100.0).max(0.0) / 100.0);
    let tau_g = CHROMA_LUMA_GUARD;
    let tau_c = CHROMA_TOLERANCE_MIN + (CHROMA_TOLERANCE_MAX - CHROMA_TOLERANCE_MIN) * c / 100.0;
    let nu = (n / 100.0).min(1.0);
    Strengths {
        luma_factor: 1.0 / (2.0 * tau_l * tau_l),
        guard_factor: 1.0 / (2.0 * tau_g * tau_g),
        chroma_factor: 1.0 / (4.0 * tau_c * tau_c),
        mix: (c / CHROMA_FADE_IN).min(1.0),
        removal: KEEP_DETAIL.map(|k| nu * (1.0 - k * d / 100.0)),
    }
}

/// Linear RGB as (Y, C1, C2) with luminance weights `w`.
pub fn ycc([r, g, b]: [f32; 3], w: [f32; 3]) -> [f32; 3] {
    let y = w[0] * r + w[1] * g + w[2] * b;
    [y, r - y, b - y]
}

/// (Y, C1, C2) back to linear RGB: `R = Y + C1`, `B = Y + C2`, and `G = Y −
/// (w_r · C1 + w_b · C2) / w_g`, which is `(Y − w_r · R − w_b · B) / w_g`
/// for weights that add up to 1, written so that differences with no chroma
/// change all three channels by exactly their luminance.
pub fn rgb_from_ycc([y, c1, c2]: [f32; 3], w: [f32; 3]) -> [f32; 3] {
    [y + c1, y - (w[0] * c1 + w[2] * c2) / w[1], y + c2]
}

/// `model.to_camera` after [`rgb_from_ycc`], row-major: (Y, C1, C2) of
/// working RGB to camera RGB in one matrix, as the level shader takes it.
pub fn ycc_to_camera(model: &DenoiseModel) -> [f32; 9] {
    let w = luma(Gamut::Rec2020).map(f64::from);
    // Columns: what Y, C1 and C2 each add to R, G and B.
    let inverse = [1.0, 1.0, 0.0, 1.0, -w[0] / w[1], -w[2] / w[1], 1.0, 0.0, 1.0];
    let m = model.to_camera.map(f64::from);
    std::array::from_fn(|i| {
        let (r, c) = (i / 3, i % 3);
        (0..3).map(|k| m[r * 3 + k] * inverse[k * 3 + c]).sum::<f64>() as f32
    })
}

/// The index of the pixel `step · (dx, dy)` from (`x`, `y`), clamped.
fn tap(x: usize, y: usize, dx: i32, dy: i32, step: i32, w: usize, h: usize) -> usize {
    let tx = (x as i32 + dx * step).clamp(0, w as i32 - 1) as usize;
    let ty = (y as i32 + dy * step).clamp(0, h as i32 - 1) as usize;
    ty * w + tx
}

/// `T0`: the composite (RGBA) as (Y, C1, C2, 0), what the first level reads
/// in place of a texture (its shader converts each tap it reads).
pub fn first_level_input(img: &[f32]) -> Vec<f32> {
    let w = luma(Gamut::Rec2020);
    img.chunks_exact(4)
        .flat_map(|p| {
            let [y, c1, c2] = ycc([p[0], p[1], p[2]], w);
            [y, c1, c2, 0.0]
        })
        .collect()
}

/// The guide (`denoise_guide.wgsl`): the 3 × 3 binomial of the composite's
/// (Y, C1, C2), in RGB, with 0 in alpha.
pub fn guide_pass(img: &[f32], w: usize, h: usize) -> Vec<f32> {
    let weights = luma(Gamut::Rec2020);
    let mut out = vec![0.0f32; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let mut acc = [0.0f32; 3];
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    let q = tap(x, y, dx, dy, 1, w, h);
                    let k = GUIDE_TAPS[(dx + 1) as usize] * GUIDE_TAPS[(dy + 1) as usize];
                    let c = ycc([img[q * 4], img[q * 4 + 1], img[q * 4 + 2]], weights);
                    for i in 0..3 {
                        acc[i] += k * c[i];
                    }
                }
            }
            out[(y * w + x) * 4..][..4].copy_from_slice(&[acc[0], acc[1], acc[2], 0.0]);
        }
    }
    out
}

/// One level (`include/denoise_level.wgsl`): `t` is the level's input
/// (Y, C1, C2, removed), `e` the image compared (the guide for the first
/// level, `t` itself after), `ycc_camera` [`ycc_to_camera`]'s matrix. The
/// module's pass 2.
#[allow(clippy::too_many_arguments)]
pub fn level_pass(t: &[f32], e: &[f32], w: usize, h: usize, level: &Level, model: &DenoiseModel, ycc_camera: &[f32; 9], st: &Strengths) -> Vec<f32> {
    let step = level.step as i32;
    let removal = st.removal[level.index];
    let mut out = vec![0.0f32; w * h * 4];
    let dot = |a: [f32; 3], b: [f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for y in 0..h {
        for x in 0..w {
            let p = y * w + x;
            let ep = [e[p * 4], e[p * 4 + 1], e[p * 4 + 2]];
            let cam = crate::working_space::apply(ycc_camera, ep);
            let sv: [f32; 3] = std::array::from_fn(|c| model.a[c] * cam[c].max(0.0) + model.b[c]);
            let vy = dot(level.luma, sv).max(VARIANCE_FLOOR);
            let vc = dot(level.chroma, sv).max(VARIANCE_FLOOR);
            let (ky, kg, kc) = (st.luma_factor / vy, st.guard_factor / vy, st.chroma_factor / vc);
            let (mut acc_y, mut sum_y) = (0.0f32, 0.0f32);
            let (mut acc_c, mut sum_c) = ([0.0f32; 2], 0.0f32);
            for dy in -2i32..=2 {
                for dx in -2i32..=2 {
                    let q = tap(x, y, dx, dy, step, w, h);
                    let hw = B3[(dx + 2) as usize] * B3[(dy + 2) as usize];
                    let d_y = e[q * 4] - ep[0];
                    let d_c = [e[q * 4 + 1] - ep[1], e[q * 4 + 2] - ep[2]];
                    let d_c2 = d_c[0] * d_c[0] + d_c[1] * d_c[1];
                    let wy = hw * (-(d_y * d_y) * ky).exp();
                    let wc = hw * (-(d_y * d_y) * kg - d_c2 * kc).exp();
                    acc_y += wy * t[q * 4];
                    sum_y += wy;
                    acc_c[0] += wc * t[q * 4 + 1];
                    acc_c[1] += wc * t[q * 4 + 2];
                    sum_c += wc;
                }
            }
            let y_new = acc_y / sum_y;
            let removed = t[p * 4 + 3] + removal * (t[p * 4] - y_new);
            out[p * 4..][..4].copy_from_slice(&[y_new, acc_c[0] / sum_c, acc_c[1] / sum_c, removed]);
        }
    }
    out
}

/// The ratio the finish scales the smoothed chroma by: the pixel's final
/// luminance over the smoothed luminance, each plus `floor`, clamped to
/// `CHROMA_FOLLOW_MIN..CHROMA_FOLLOW_MAX`; 1 where the smoothed one plus
/// `floor` is not above `FOLLOW_EPSILON`.
pub fn chroma_follow(y_out: f32, y_smooth: f32, floor: f32) -> f32 {
    if y_smooth + floor > FOLLOW_EPSILON {
        ((y_out + floor) / (y_smooth + floor)).clamp(CHROMA_FOLLOW_MIN, CHROMA_FOLLOW_MAX)
    } else {
        1.0
    }
}

/// The finish (`denoise_finish.wgsl`): the composite `img` with the last
/// level's removed luminance taken off and its chroma, scaled to follow
/// the pixel's luminance ([`chroma_follow`] with `follow_floor`), mixed in
/// by `mix`.
pub fn finish_pass(img: &[f32], last: &[f32], mix: f32, follow_floor: f32) -> Vec<f32> {
    let w = luma(Gamut::Rec2020);
    img.chunks_exact(4)
        .zip(last.chunks_exact(4))
        .flat_map(|(p, t)| {
            let rgb = [p[0], p[1], p[2]];
            let c = ycc(rgb, w);
            let g = chroma_follow(c[0] - t[3], t[0], follow_floor);
            let d = rgb_from_ycc([-t[3], mix * (t[1] * g - c[1]), mix * (t[2] * g - c[2])], w);
            [rgb[0] + d[0], rgb[1] + d[1], rgb[2] + d[2], p[3]]
        })
        .collect()
}

/// The stage on the CPU (straight RGBA f32, `w`×`h`), each intermediate
/// image passed to `store` as it is made (the guide, then each level's
/// output), so a test can round it as the GPU's half-float textures do.
/// The result itself is not stored. With nothing to reduce, or no level,
/// the image comes back as it is.
pub fn denoise_reference_stored(
    img: &[f32],
    w: usize,
    h: usize,
    s: &DetailSettings,
    model: &DenoiseModel,
    store: &mut dyn FnMut(&mut [f32]),
) -> Vec<f32> {
    if !s.reduces_noise() || model.levels.is_empty() {
        return img.to_vec();
    }
    let st = strengths(s);
    let ycc_camera = ycc_to_camera(model);
    let mut guide = guide_pass(img, w, h);
    store(&mut guide);
    let mut last = level_pass(&first_level_input(img), &guide, w, h, &model.levels[0], model, &ycc_camera, &st);
    store(&mut last);
    for level in &model.levels[1..] {
        last = level_pass(&last, &last, w, h, level, model, &ycc_camera, &st);
        store(&mut last);
    }
    finish_pass(img, &last, st.mix, model.follow_floor)
}

/// [`denoise_reference_stored`] with nothing rounded.
pub fn denoise_reference(img: &[f32], w: usize, h: usize, s: &DetailSettings, model: &DenoiseModel) -> Vec<f32> {
    denoise_reference_stored(img, w, h, s, model, &mut |_| {})
}

#[cfg(test)]
mod tests {
    use super::*;

    /// SplitMix64, and Box-Muller for a Gaussian.
    struct Rng(u64);

    impl Rng {
        fn next_u64(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
            z ^ (z >> 31)
        }

        fn uniform(&mut self) -> f64 {
            ((self.next_u64() >> 11) as f64 + 0.5) / (1u64 << 53) as f64
        }

        fn gauss(&mut self) -> f64 {
            let (u1, u2) = (self.uniform(), self.uniform());
            (-2.0 * u1.ln()).sqrt() * (std::f64::consts::TAU * u2).cos()
        }
    }

    /// A white, three-samples-a-pixel profile in working RGB: σ about 0.014
    /// at 0.2.
    const PROFILE: NoiseProfile = NoiseProfile { a: [9.0e-4, 8.0e-4, 1.0e-3], b: [1.0e-5, 8.0e-6, 1.2e-5], source: NoiseSource::Linear };

    fn white_model() -> DenoiseModel {
        model(&PROFILE, IDENTITY, 1.0)
    }

    fn settings(n: f32, c: f32, d: f32) -> DetailSettings {
        DetailSettings::from_values(&[0.0, 1.0, 0.0, n, c, d, 1.0]).unwrap()
    }

    /// `w`×`h` of `clean(x, y)` with noise drawn from `PROFILE` per channel.
    fn noisy(w: usize, h: usize, seed: u64, clean: impl Fn(usize, usize) -> [f32; 3]) -> Vec<f32> {
        let mut rng = Rng(seed);
        let mut out = Vec::with_capacity(w * h * 4);
        for y in 0..h {
            for x in 0..w {
                let c = clean(x, y);
                for (ch, &m) in c.iter().enumerate() {
                    let sd = (PROFILE.a[ch] * m.max(0.0) + PROFILE.b[ch]).sqrt();
                    out.push((f64::from(m) + f64::from(sd) * rng.gauss()) as f32);
                }
                out.push(1.0);
            }
        }
        out
    }

    fn ycc_planes(img: &[f32]) -> [Vec<f32>; 3] {
        let w = luma(Gamut::Rec2020);
        let px: Vec<[f32; 3]> = img.chunks_exact(4).map(|p| ycc([p[0], p[1], p[2]], w)).collect();
        std::array::from_fn(|i| px.iter().map(|p| p[i]).collect())
    }

    fn std_dev(v: &[f32]) -> f64 {
        let n = v.len() as f64;
        let mean = v.iter().map(|&x| f64::from(x)).sum::<f64>() / n;
        (v.iter().map(|&x| (f64::from(x) - mean).powi(2)).sum::<f64>() / n).sqrt()
    }

    /// The spread (standard deviation) of the means of 8 × 8 blocks.
    fn blotches(v: &[f32], w: usize, h: usize) -> f64 {
        let means: Vec<f32> = (0..h / 8)
            .flat_map(|by| (0..w / 8).map(move |bx| (by, bx)))
            .map(|(by, bx)| (0..64).map(|i| v[(by * 8 + i / 8) * w + bx * 8 + i % 8]).sum::<f32>() / 64.0)
            .collect();
        std_dev(&means)
    }

    #[test]
    fn zero_settings_and_no_levels_change_nothing() {
        let (w, h) = (24, 16);
        let img = noisy(w, h, 1, |_, _| [0.2, 0.18, 0.15]);
        assert_eq!(denoise_reference(&img, w, h, &settings(0.0, 0.0, 50.0), &white_model()), img);
        let tiny = model(&PROFILE, IDENTITY, 0.03);
        assert!(tiny.levels.is_empty());
        assert_eq!(reach(&tiny), 0);
        assert_eq!(denoise_reference(&img, w, h, &settings(100.0, 100.0, 0.0), &tiny), img);
    }

    #[test]
    fn luminance_at_zero_leaves_luminance_and_colour_at_zero_leaves_colour() {
        let (w, h) = (48, 40);
        let img = noisy(w, h, 2, |x, y| [0.1 + 0.4 * (x / 12 % 2) as f32, 0.2, 0.05 + 0.01 * y as f32]);
        let m = white_model();
        let lw = luma(Gamut::Rec2020);
        // Luminance 0: no level removes anything, so the finish's ΔY is
        // exactly 0 and the colour change keeps luminance up to rounding.
        let s = settings(0.0, 60.0, 30.0);
        let st = strengths(&s);
        assert_eq!(st.removal, [0.0; LEVELS]);
        let mut removed_max = 0.0f32;
        let out = denoise_reference_stored(&img, w, h, &s, &m, &mut |level| {
            removed_max = level.chunks_exact(4).map(|p| p[3].abs()).fold(removed_max, f32::max);
        });
        assert_eq!(removed_max, 0.0, "nothing is removed from luminance");
        let before = ycc_planes(&img);
        let after = ycc_planes(&out);
        for (a, b) in before[0].iter().zip(&after[0]) {
            assert!((a - b).abs() <= 1e-6 * a.abs().max(0.1), "Y {a} -> {b}");
        }
        assert_ne!(before[1], after[1], "colour does change");
        // Colour 0: μ is 0, so ΔC is exactly 0 and the luminance change is
        // the same in all three channels, bit for bit.
        let s = settings(80.0, 0.0, 30.0);
        assert_eq!(strengths(&s).mix, 0.0);
        assert_eq!(rgb_from_ycc([0.0123, 0.0, 0.0], lw), [0.0123; 3]);
        assert_eq!(rgb_from_ycc([-0.0071, -0.0, -0.0], lw), [-0.0071; 3]);
        let out = denoise_reference(&img, w, h, &s, &m);
        let after = ycc_planes(&out);
        for c in 1..3 {
            for (a, b) in before[c].iter().zip(&after[c]) {
                assert!((a - b).abs() <= 1e-6, "C{c} {a} -> {b}");
            }
        }
        assert_ne!(before[0], after[0], "luminance does change");
    }

    #[test]
    fn a_flat_noisy_field_loses_most_of_its_noise_and_blotches() {
        let (w, h) = (128, 128);
        let img = noisy(w, h, 3, |_, _| [0.22, 0.2, 0.17]);
        let m = white_model();
        let before = ycc_planes(&img);
        let luminance = ycc_planes(&denoise_reference(&img, w, h, &settings(100.0, 0.0, 0.0), &m));
        let colour = ycc_planes(&denoise_reference(&img, w, h, &settings(0.0, 25.0, 0.0), &m));
        let (y0, y1) = (std_dev(&before[0]), std_dev(&luminance[0]));
        eprintln!("luminance noise {y0:.5} -> {y1:.5}");
        assert!(y1 < 0.25 * y0, "luminance noise {y0} -> {y1}");
        for c in 1..3 {
            let (c0, c1) = (std_dev(&before[c]), std_dev(&colour[c]));
            let (b0, b1) = (blotches(&before[c], w, h), blotches(&colour[c], w, h));
            eprintln!("C{c}: noise {c0:.5} -> {c1:.5}, blotches {b0:.5} -> {b1:.5}");
            assert!(c1 < c0 / 3.0, "C{c} noise {c0} -> {c1}");
            assert!(b1 < 0.5 * b0, "C{c} blotches {b0} -> {b1}");
        }
    }

    #[test]
    fn a_dark_field_with_negative_values_keeps_its_mean() {
        // Read noise dominates: σ about 0.0035 round a level of 0.004, so
        // about one value in eight is below 0.
        let (w, h) = (192, 192);
        let img = noisy(w, h, 4, |_, _| [0.004, 0.004, 0.004]);
        assert!(img.iter().filter(|v| **v < 0.0).count() > img.len() / 16);
        let out = denoise_reference(&img, w, h, &settings(100.0, 100.0, 0.0), &white_model());
        for c in 0..3 {
            let mean = |v: &[f32]| v.chunks_exact(4).map(|p| f64::from(p[c])).sum::<f64>() / (w * h) as f64;
            let (a, b) = (mean(&img), mean(&out));
            eprintln!("channel {c}: mean {a:.6} -> {b:.6}");
            assert!((a - b).abs() <= 0.01 * a.abs(), "channel {c}: mean {a} -> {b}");
        }
    }

    /// The row-averaged luminance profile of a `w`×`h` image.
    fn profile_across(img: &[f32], w: usize, h: usize) -> Vec<f64> {
        let y = &ycc_planes(img)[0];
        (0..w).map(|x| (0..h).map(|r| f64::from(y[r * w + x])).sum::<f64>() / h as f64).collect()
    }

    /// The 10–90 % width of a rising edge in a profile, from `lo` to `hi`.
    fn edge_width(p: &[f64], lo: f64, hi: f64) -> f64 {
        let cross = |level: f64| {
            let i = p.windows(2).position(|s| s[0] < level && s[1] >= level).unwrap();
            i as f64 + (level - p[i]) / (p[i + 1] - p[i])
        };
        cross(lo + 0.9 * (hi - lo)) - cross(lo + 0.1 * (hi - lo))
    }

    #[test]
    fn a_step_of_twelve_sigma_keeps_its_contrast_and_sharpness_and_a_line_survives() {
        let (w, h) = (64, 160);
        let base = 0.2f32;
        // σ of a pixel's luminance at the base level.
        let lw = luma(Gamut::Rec2020);
        let sigma = (0..3).map(|c| lw[c] * lw[c] * (PROFILE.a[c] * base + PROFILE.b[c])).sum::<f32>().sqrt();
        let step = 12.0 * sigma;
        let edge = 32;
        let stepped = noisy(w, h, 5, |x, _| [base + if x >= edge { step } else { 0.0 }; 3]);
        let s = settings(100.0, 100.0, 0.0);
        let m = white_model();
        let before = profile_across(&stepped, w, h);
        let after = profile_across(&denoise_reference(&stepped, w, h, &s, &m), w, h);
        let contrast = |p: &[f64]| p[edge..edge + 4].iter().sum::<f64>() / 4.0 - p[edge - 4..edge].iter().sum::<f64>() / 4.0;
        let (c0, c1) = (contrast(&before), contrast(&after));
        let (lo, hi) = (f64::from(base), f64::from(base + step));
        let (w0, w1) = (edge_width(&before, lo, hi), edge_width(&after, lo, hi));
        eprintln!("step of 12 σ: contrast {c0:.5} -> {c1:.5}, 10-90 width {w0:.2} -> {w1:.2}");
        assert!((c1 - c0).abs() <= 0.03 * c0, "contrast {c0} -> {c1}");
        assert!(w1 - w0 < 1.0, "width {w0} -> {w1}");
        // A one-pixel line of 12 σ.
        let line = noisy(w, h, 6, |x, _| [base + if x == edge { step } else { 0.0 }; 3]);
        let before = profile_across(&line, w, h);
        let after = profile_across(&denoise_reference(&line, w, h, &s, &m), w, h);
        let height = |p: &[f64]| p[edge] - (p[edge - 6..edge - 2].iter().chain(&p[edge + 3..edge + 7]).sum::<f64>() / 8.0);
        let (h0, h1) = (height(&before), height(&after));
        eprintln!("line of 12 σ: height {h0:.5} -> {h1:.5}");
        assert!(h1 > 0.8 * h0, "the line survives: {h0} -> {h1}");
    }

    /// The high-pass energy of luminance: each pixel less its 3 × 3 mean.
    fn fine_detail(img: &[f32], w: usize, h: usize) -> f64 {
        let y = &ycc_planes(img)[0];
        let mut sum = 0.0f64;
        for py in 1..h - 1 {
            for px in 1..w - 1 {
                let mean = (0..9).map(|i| y[(py + i / 3 - 1) * w + px + i % 3 - 1]).sum::<f32>() / 9.0;
                sum += f64::from(y[py * w + px] - mean).powi(2);
            }
        }
        sum / ((w - 2) * (h - 2)) as f64
    }

    /// A fine texture of about four standard deviations of the noise.
    fn texture(w: usize, h: usize, seed: u64) -> Vec<f32> {
        noisy(w, h, seed, |x, y| {
            let t = 0.03 * ((x as f32 * 1.7).sin() * (y as f32 * 1.3).cos());
            [0.2 + t, 0.2 + t, 0.18 + t]
        })
    }

    #[test]
    fn keep_detail_keeps_fine_texture() {
        let (w, h) = (96, 96);
        let img = texture(w, h, 7);
        let m = white_model();
        let kept = fine_detail(&denoise_reference(&img, w, h, &settings(100.0, 0.0, 100.0), &m), w, h);
        let taken = fine_detail(&denoise_reference(&img, w, h, &settings(100.0, 0.0, 0.0), &m), w, h);
        eprintln!("fine detail: {:.3e} before, {kept:.3e} with keep detail 100, {taken:.3e} with 0", fine_detail(&img, w, h));
        assert!(kept > 2.0 * taken, "keep detail 100 keeps more: {kept} against {taken}");
    }

    #[test]
    fn luminance_past_100_removes_more() {
        let (w, h) = (96, 96);
        let img = texture(w, h, 8);
        let m = white_model();
        let change = |n: f32| {
            let out = denoise_reference(&img, w, h, &settings(n, 0.0, 0.0), &m);
            out.iter().zip(&img).map(|(a, b)| f64::from(a - b).powi(2)).sum::<f64>()
        };
        let (at100, at150) = (change(100.0), change(150.0));
        eprintln!("change: {at100:.4e} at 100, {at150:.4e} at 150");
        assert!(at150 > 1.05 * at100, "{at100} -> {at150}");
    }

    #[test]
    fn the_levels_follow_the_pixel_scale() {
        let plan = |ps: f32| model(&PROFILE, IDENTITY, ps).levels.iter().map(|l| (l.step, l.index)).collect::<Vec<_>>();
        assert_eq!(plan(1.0), vec![(1, 0), (2, 1), (4, 2), (8, 3), (16, 4)]);
        assert_eq!(plan(0.5), vec![(1, 1), (2, 2), (4, 3), (8, 4)]);
        assert_eq!(plan(0.33), vec![(1, 2), (3, 3), (5, 4)]);
        assert_eq!(plan(0.1), vec![(1, 3), (2, 4)]);
        assert_eq!(plan(0.03), vec![]);
        assert_eq!(reach(&model(&PROFILE, IDENTITY, 1.0)), 63);
        assert_eq!(reach(&model(&PROFILE, IDENTITY, 0.5)), 31);
        // At full size the levels take the profile's own spread; reduced,
        // white noise with each colour's variance over the samples a pixel
        // averages.
        let x = NoiseProfile { source: NoiseSource::XTrans, ..PROFILE };
        let full = model(&x, IDENTITY, 1.0);
        assert_eq!((full.a, full.b), (x.a, x.b));
        let t = spread(NoiseSource::XTrans);
        let v = luma(Gamut::Rec2020);
        let want = t.variance(STAGE_GUIDE, v, [1.0, 0.0, 0.0]) * t.together[STAGE_GUIDE][1];
        assert!((full.levels[0].luma[0] - want).abs() <= 1e-6 * want);
        // X-Trans's factor is the same in every channel, so its levels are
        // the table's variance times that factor, as before the factors
        // were per channel: bit for bit, through a real matrix.
        let camera = [1.71, -0.62, -0.09, -0.21, 1.48, -0.27, 0.04, -0.47, 1.43];
        let m = model(&x, camera, 1.0);
        let yv: [f32; 3] = std::array::from_fn(|k| (0..3).map(|r| f64::from(v[r]) * f64::from(camera[r * 3 + k])).sum::<f64>() as f32);
        let u1: [f32; 3] = std::array::from_fn(|k| camera[k] - yv[k]);
        let u2: [f32; 3] = std::array::from_fn(|k| camera[6 + k] - yv[k]);
        for (k, level) in m.levels.iter().enumerate() {
            let stage = STAGE_GUIDE + k;
            let factor = t.together[stage][0];
            for c in 0..3 {
                let unit: [f32; 3] = std::array::from_fn(|i| if i == c { 1.0 } else { 0.0 });
                assert_eq!(level.luma[c], t.variance(stage, yv, unit) * factor, "level {k} colour {c}");
                assert_eq!(level.chroma[c], 0.5 * (t.variance(stage, u1, unit) + t.variance(stage, u2, unit)) * factor, "level {k} colour {c}");
            }
        }
        // Bayer's factors differ by channel: green's, the larger at the
        // guide and level 1, weighs on luminance, which is mostly green.
        let bayer = spread(NoiseSource::Bayer);
        let b = model(&NoiseProfile { source: NoiseSource::Bayer, ..PROFILE }, camera, 1.0);
        for (k, level) in b.levels.iter().take(2).enumerate() {
            let stage = STAGE_GUIDE + k;
            let mean = bayer.together[stage].iter().sum::<f32>() / 3.0;
            let luma_with_mean: f32 = (0..3).map(|c| bayer.variance(stage, yv, std::array::from_fn(|i| if i == c { 1.0 } else { 0.0 })) * mean).sum();
            assert!(level.luma.iter().sum::<f32>() > luma_with_mean, "level {k}");
        }
        let half = model(&x, IDENTITY, 0.5);
        assert!((half.a[0] - x.a[0] * 0.25 / (2.0 / 9.0)).abs() <= 1e-6 * half.a[0]);
        let white = crate::noise_profile::white_noise_factor(STAGE_GUIDE) as f32;
        assert!((half.levels[0].luma[1] - v[1] * v[1] * white).abs() <= 1e-6);
    }

    #[test]
    fn a_camera_matrix_makes_chroma_noisier_than_luminance_and_a_singular_one_falls_back() {
        // A typical X-Trans matrix to sRGB, white balanced and one stop up.
        let settings = RawDevelopSettings {
            wb_ratio: [1.05, 1.0, 0.95],
            cam_to_rgb: [1.71, -0.62, -0.09, -0.21, 1.48, -0.27, 0.04, -0.47, 1.43],
            exposure_ev: 1.0,
            saturation: 1.0,
            highlight_desaturation: false,
            base_curve: None,
            look: None,
            clip_levels: None,
            noise: Some(NoiseProfile { a: [2.0e-4, 1.0e-4, 1.8e-4], b: [4.0e-6, 2.0e-6, 3.6e-6], source: NoiseSource::XTrans }),
        };
        let m = document_model(Some(&settings), 1.0);
        assert_eq!(m.a, settings.noise.unwrap().a);
        let sv = [1.9f32, 1.0, 1.8];
        for level in &m.levels {
            let total = |k: [f32; 3]| (0..3).map(|c| k[c] * sv[c]).sum::<f32>();
            assert!(total(level.chroma) > total(level.luma), "{level:?}");
        }
        // to_camera undoes the RAW step's matrix.
        let camera = raw_camera(&settings);
        let back = crate::working_space::apply(&m.to_camera, crate::working_space::apply(&camera, [0.3, 0.2, 0.1]));
        for (a, b) in back.iter().zip([0.3, 0.2, 0.1]) {
            assert!((a - b).abs() < 1e-5, "{back:?}");
        }
        // Through YCC: the same camera RGB.
        let w = luma(Gamut::Rec2020);
        let rgb = [0.4f32, 0.25, 0.1];
        let direct = crate::working_space::apply(&m.to_camera, rgb);
        let via = crate::working_space::apply(&ycc_to_camera(&m), ycc(rgb, w));
        for (a, b) in direct.iter().zip(via) {
            assert!((a - b).abs() < 1e-5, "{direct:?} {via:?}");
        }
        // A singular matrix, or no profile, gives the nominal model.
        let nominal = model(&NOMINAL, IDENTITY, 1.0);
        let singular = model(&PROFILE, [1.0, 2.0, 3.0, 2.0, 4.0, 6.0, 0.0, 1.0, 0.0], 1.0);
        assert_eq!(singular, nominal);
        assert_eq!(document_model(Some(&RawDevelopSettings { noise: None, ..settings.clone() }), 1.0), nominal);
        assert_eq!(document_model(None, 1.0), nominal);
    }

    /// A flat saturated field with grain in luminance only (the same amount
    /// in all three channels), colour reduction alone: the chroma that
    /// follows each pixel's luminance keeps its channels' ratios far
    /// steadier than chroma added back as an offset, and the mean colour.
    #[test]
    fn grain_keeps_the_surfaces_colour() {
        let (w, h) = (96, 96);
        let lw = luma(Gamut::Rec2020);
        let clean = [0.30f32, 0.08, 0.05];
        let y0 = ycc(clean, lw)[0];
        let mut rng = Rng(9);
        let img: Vec<f32> = (0..w * h)
            .flat_map(|_| {
                let d = 0.04 * y0 * rng.gauss() as f32;
                [clean[0] + d, clean[1] + d, clean[2] + d, 1.0]
            })
            .collect();
        let s = settings(0.0, 25.0, 0.0);
        let m = white_model();
        let mut last = Vec::new();
        let out = denoise_reference_stored(&img, w, h, &s, &m, &mut |v| last = v.to_vec());
        // What the offset form (the smoothed chroma as it is) would give.
        let mix = strengths(&s).mix;
        let offset: Vec<f32> = img
            .chunks_exact(4)
            .zip(last.chunks_exact(4))
            .flat_map(|(p, t)| {
                let c = ycc([p[0], p[1], p[2]], lw);
                let d = rgb_from_ycc([-t[3], mix * (t[1] - c[1]), mix * (t[2] - c[2])], lw);
                [p[0] + d[0], p[1] + d[1], p[2] + d[2], p[3]]
            })
            .collect();
        let ratios = |o: &[f32], ch: usize| -> Vec<f32> { o.chunks_exact(4).map(|p| p[ch] / ycc([p[0], p[1], p[2]], lw)[0]).collect() };
        for ch in [0, 2] {
            let (follow, plain, input) = (std_dev(&ratios(&out, ch)), std_dev(&ratios(&offset, ch)), std_dev(&ratios(&img, ch)));
            eprintln!("channel {ch} / Y: spread {input:.5} in, {plain:.5} offset chroma, {follow:.5} following");
            assert!(follow < plain / 3.0, "channel {ch}: {follow} against {plain}");
        }
        for ch in 0..3 {
            let mean = |o: &[f32]| o.chunks_exact(4).map(|p| f64::from(p[ch])).sum::<f64>() / (w * h) as f64;
            let (a, b) = (mean(&img), mean(&out));
            assert!((a - b).abs() <= 0.01 * a.abs(), "channel {ch}: mean {a} -> {b}");
        }
    }

    /// Fields at 0 and below it, every slider on: finite, means kept.
    #[test]
    fn fields_at_and_below_zero_stay_finite_and_keep_their_mean() {
        let (w, h) = (128, 128);
        let m = white_model();
        assert!(m.follow_floor >= FOLLOW_FLOOR_MIN);
        for (seed, level) in [(10u64, [-0.004f32, -0.005, -0.003]), (11, [0.0, 0.0, 0.0])] {
            let img = noisy(w, h, seed, |_, _| level);
            let out = denoise_reference(&img, w, h, &settings(100.0, 100.0, 0.0), &m);
            assert!(out.iter().all(|v| v.is_finite()));
            for c in 0..3 {
                let mean = |v: &[f32]| v.chunks_exact(4).map(|p| f64::from(p[c])).sum::<f64>() / (w * h) as f64;
                let (a, b) = (mean(&img), mean(&out));
                // 1 % of the level, or of the noise's σ for a field at 0.
                let sigma = f64::from(PROFILE.b[c]).sqrt();
                eprintln!("level {:?}, channel {c}: mean {a:.6} -> {b:.6}", level);
                assert!((a - b).abs() <= 0.01 * f64::from(level[c].abs()).max(sigma), "channel {c}: mean {a} -> {b}");
            }
        }
    }

    #[test]
    fn strengths_follow_the_sliders() {
        let st = strengths(&settings(50.0, 5.0, 100.0));
        assert_eq!(st.mix, 0.5);
        assert!((st.removal[0] - 0.5 * 0.1).abs() < 1e-7 && st.removal[4] == 0.5);
        assert!((st.luma_factor - 1.0 / 18.0).abs() < 1e-7);
        let wide = strengths(&settings(150.0, 100.0, 0.0));
        assert!((wide.luma_factor - 1.0 / (2.0 * 4.5 * 4.5)).abs() < 1e-7);
        assert!((wide.chroma_factor - 1.0 / (4.0 * 64.0)).abs() < 1e-7);
        assert_eq!((wide.mix, wide.removal), (1.0, [1.0; LEVELS]));
    }
}
