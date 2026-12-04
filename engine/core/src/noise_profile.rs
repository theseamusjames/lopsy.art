//! How noisy a photo's sensor samples are, measured from the RAW file's own
//! data, and how each demosaic spreads that noise over the output's colours
//! and scales: what a noise reduction needs to set its strength by the
//! photo's actual noise rather than by a slider alone.
//!
//! ## The model
//!
//! The Poissonian-Gaussian model of Foi, Trimeche, Katkovnik and
//! Egiazarian (2008), "Practical Poissonian-Gaussian noise modeling and
//! fitting for single-image raw-data": a sensor sample whose expected value
//! is `x` has variance `a·x + b`, shot noise (which grows with the light)
//! plus read noise (which does not). [`NoiseProfile`] holds `a` and `b` per
//! colour in the units of the prepared plane and of the linear renders:
//! linear camera RGB at the as-shot white balance, 1.0 the green channel's
//! white level. The white balance scales colour `c`'s samples by its gain
//! `g`, so its `a` is `g` times the sensor's and its `b` `g²` times.
//!
//! ## The estimator ([`estimate`])
//!
//! A simplified estimator in the spirit of that paper (local statistics of
//! smooth regions, then a fit of variance against level), not its wavelet
//! and maximum-likelihood machinery:
//!
//! 1. The plane is cut into non-overlapping blocks of 48 × 48 pixels (48 is
//!    a multiple of both colour filter periods, 2 and 6), and every whole
//!    block is used.
//! 2. In each block, for each colour, every sample `v[x]` whose neighbours
//!    one filter period to either side lie inside the block (the same
//!    colour, since the filter repeats every period; for three samples a
//!    pixel, the neighbouring pixels' same channel) gives the residual
//!    `r = v[x] − (v[x − period] + v[x + period]) / 2`. Its variance is 1.5 σ²
//!    for white noise, and a linear ramp cancels. The block's estimate for
//!    the colour is `s² = Σr² / (1.5 n)` at the level `m = Σv / n`. A colour
//!    is left out of a block when any of its samples there is at or above
//!    0.9 × its clip level (a clipped area has no noise) or when it has
//!    fewer than 64 residuals.
//! 3. Texture and edges raise a block's `s²`, and noise alone gives the
//!    least, so the lower envelope is taken: each colour's blocks are put in
//!    bins a quarter of a stop wide by level (from 2⁻¹² up; every level
//!    below, negative ones included, in one lowest bin), and in a bin of at
//!    least 24 blocks the 15th percentile of `s²` is the bin's variance `q`,
//!    at the mean level of the blocks at or below that percentile. For pure
//!    noise that percentile lies below the mean: a block's `s²` from `n`
//!    residuals has a relative standard deviation of about √(2 / n_eff),
//!    with n_eff = n / 1.5 because neighbouring residuals share samples, and
//!    the 15th percentile of a normal lies 1.036 standard deviations below
//!    its mean, so `q` is divided by `1 − 1.036 √(2 / n_eff)` at the bin's
//!    median `n`.
//! 4. `q = a·m + b` is fitted per colour by weighted least squares over the
//!    bins, weight (blocks in the bin) / q² so relative errors count
//!    equally, with `a ≥ 0` and `b ≥ 0`: unconstrained first; `a` held at 0
//!    if it came out negative, else `b` held at 0 if it did. With fewer than
//!    three bins, or bins spanning less than a stop, `b` alone is fitted
//!    (`a = 0`). A colour with no bin takes the mean of the others' `a` and
//!    `b`; with no bin for any colour there is no profile.
//! 5. Every number is finite and non-negative, or there is no profile.
//!
//! ## How a demosaic spreads the noise ([`NoiseSpread`], [`spread`])
//!
//! Demosaiced noise is not white. Red and blue are interpolated from a
//! quarter of a Bayer filter's samples (two ninths of an X-Trans one), so
//! their noise is weak from pixel to pixel and strong at coarse scales,
//! which is what shows as colour blotches. A filter on an à-trous pyramid
//! (the undecimated wavelet transform of Holschneider, Kronland-Martinet,
//! Morlet and Tchamitchian (1989), "A real-time algorithm for signal
//! analysis with the help of the wavelet transform", and Shensa (1992),
//! "The discrete wavelet transform: wedding the à trous and Mallat
//! algorithms", as Starck and Murtagh use it) needs the noise of each
//! image it compares pixels of: the unfiltered pixel, the guide (the image
//! blurred by the 3 × 3 binomial kernel, [1 2 1] / 4 each way) and the
//! levels 1 to 4 (the image smoothed by `j` passes of the 5 × 5 B3-spline
//! kernel, [1 4 6 4 1] / 16 each way, pass `i` with its taps 2^i pixels
//! apart). [`NoiseSpread`] holds, for each of those six stages and each
//! source colour, the 3 × 3 covariance of the output's R, G and B noise
//! that unit-variance noise in that colour's samples produces;
//! [`NoiseSpread::variance`] combines them with a profile's sample
//! variances for any direction in camera RGB.
//!
//! - `Linear` (three samples a pixel) is analytic: each colour's noise
//!   reaches only its own channel, scaled by the sum of the stage kernel's
//!   squared weights.
//! - `Bayer` and `XTrans` were measured by simulating the engine's own
//!   renders on a flat field with noise in one colour's samples at a time
//!   (the `#[ignore]`d test `print_measured_spread_tables` prints them) and
//!   are stored as literals. Both demosaics are adaptive (the X-Trans one,
//!   Markesteijn's, followed by a chroma median that is not linear; the
//!   Bayer one's direction weights and fits follow the data), so a table is
//!   its behaviour on a flat noisy field, and the noise of all three
//!   colours together is not the sum of each alone: simulated with every
//!   colour noisy at once (at a high-ISO file's sample variances, R : G : B
//!   1.9 : 1 : 1.8 as on the real files), each channel's variance came out,
//!   for X-Trans, about 1.35 times the table's sum at the pixel, the guide
//!   and level 1, 1.15 at level 2 and near 1 at levels 3 and 4, and for
//!   Bayer, by channel: green 1.33 at the pixel, 1.15 at the guide, 1.10
//!   at level 1 and near 1 beyond; red and blue 1.2 at the pixel, 0.85 at
//!   the guide and level 1, 0.93 at level 2 and near 1 beyond, whatever the
//!   noise's size (the Bayer demosaic takes green from its own samples
//!   alone where the colour difference is the rougher, which noise in one
//!   colour alone makes it, so its table holds no red or blue noise in
//!   green and green's factors carry what all three colours together put
//!   there). [`NoiseSpread::together`] holds those ratios per channel
//!   (X-Trans's as their mean over the three channels, in each; 1 for
//!   three samples a pixel), and [`NoiseSpread::together_weights`] applies
//!   them to a variance from the table: each channel's noise scaled by the
//!   root of its own factor. On real high-ISO Bayer files the per-channel
//!   factors keep red, green and blue predicted alike at the guide, where
//!   one factor for the three left green about 10 % low in σ. What they
//!   cannot carry is the correlation between channels that noise in every
//!   colour at once gives the Bayer demosaic (at the guide, about 0.35
//!   between green and red or blue and 0.2 between red and blue, in the
//!   simulation and on the files alike): the table holds none, so a
//!   direction that adds channels (luminance) is predicted low and one that
//!   subtracts them (colour) high. Every
//!   DNG-plane format (DNG, ARW, CR2, NEF) takes the `Bayer` table; a Bayer
//!   RAF takes it too, although RAF's linear render runs its chroma median
//!   after that demosaic as well, which leaves red and blue about 0.42 to
//!   0.78 of the table's variance at the pixel, the guide and level 1 and
//!   green about 1.01 to 1.04 (`NoiseSource` has no kind for that path).

use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

/// What made the layer's pixels from the sensor's samples.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum NoiseSource {
    /// One sample a pixel behind a 2 × 2 Bayer filter (`raw::demosaic`).
    Bayer,
    /// One sample a pixel behind a 6 × 6 X-Trans filter (Markesteijn).
    XTrans,
    /// Three samples a pixel (a LinearRaw DNG), or a photo that is not RAW.
    Linear,
}

/// The noise of a photo's sensor samples (Foi et al. 2008's model).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoiseProfile {
    /// Variance of one sensor sample of colour c (R, G, B) whose expected
    /// value is x, in the layer's units (linear camera RGB at the as-shot
    /// white balance, 1.0 = green's white level): `a[c]·max(x, 0) + b[c]`.
    pub a: [f32; 3],
    pub b: [f32; 3],
    pub source: NoiseSource,
}

impl NoiseProfile {
    /// The variance of one sample of each colour whose expected value is
    /// that colour's channel of `camera_rgb`.
    pub fn sample_variance(&self, camera_rgb: [f32; 3]) -> [f32; 3] {
        std::array::from_fn(|c| self.a[c] * camera_rgb[c].max(0.0) + self.b[c])
    }
}

/// The share of the sensor's samples that are each colour (R, G, B).
pub fn density(source: NoiseSource) -> [f32; 3] {
    match source {
        NoiseSource::Bayer => [0.25, 0.5, 0.25],
        NoiseSource::XTrans => [2.0 / 9.0, 5.0 / 9.0, 2.0 / 9.0],
        NoiseSource::Linear => [1.0, 1.0, 1.0],
    }
}

/// A prepared plane described generically, for [`estimate`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SampleLayout {
    /// The plane's size in pixels; a row is `width × samples_per_pixel`
    /// values.
    pub width: u32,
    pub height: u32,
    /// 1 (a mosaic) or 3 (R, G, B interleaved).
    pub samples_per_pixel: u32,
    /// The colour filter's period: 2 for Bayer, 6 for X-Trans, 1 for three
    /// samples a pixel.
    pub period: u32,
    /// The colour (0 R, 1 G, 2 B) of the mosaic sample at column `x` and row
    /// `y` is `colours[y % period][x % period]`; only the top-left
    /// `period × period` is used, and none of it for three samples a pixel.
    pub colours: [[u8; 6]; 6],
    pub source: NoiseSource,
}

impl SampleLayout {
    /// A Bayer mosaic whose 2 × 2 pattern from the plane's top-left is
    /// `cfa` (top-left, top-right, bottom-left, bottom-right).
    pub fn bayer(width: u32, height: u32, cfa: [u8; 4]) -> Self {
        let mut colours = [[0u8; 6]; 6];
        for (y, row) in colours.iter_mut().enumerate().take(2) {
            row[0] = cfa[y * 2];
            row[1] = cfa[y * 2 + 1];
        }
        SampleLayout { width, height, samples_per_pixel: 1, period: 2, colours, source: NoiseSource::Bayer }
    }

    /// An X-Trans mosaic whose 6 × 6 pattern from the plane's top-left is
    /// `cfa`, row-major (`cfa[(y % 6) * 6 + x % 6]`).
    pub fn xtrans(width: u32, height: u32, cfa: &[u8; 36]) -> Self {
        let colours = std::array::from_fn(|y| std::array::from_fn(|x| cfa[y * 6 + x]));
        SampleLayout { width, height, samples_per_pixel: 1, period: 6, colours, source: NoiseSource::XTrans }
    }

    /// Three samples a pixel, R, G and B.
    pub fn three_per_pixel(width: u32, height: u32) -> Self {
        SampleLayout { width, height, samples_per_pixel: 3, period: 1, colours: [[0; 6]; 6], source: NoiseSource::Linear }
    }

    /// The layout of a plane the DNG decode's renders draw (DNG, ARW, CR2,
    /// NEF): a Bayer mosaic with its pattern from the plane's top-left, or
    /// three samples a pixel.
    pub fn from_plane(layout: &crate::raw::plane::PlaneLayout) -> Self {
        match layout.kind {
            crate::raw::plane::PlaneKind::Bayer => Self::bayer(layout.width, layout.height, layout.cfa),
            crate::raw::plane::PlaneKind::Linear => Self::three_per_pixel(layout.width, layout.height),
        }
    }

    /// The distance, in values along a row, between a sample and the next
    /// of its colour, and the colour of the value at `i` along row `y`.
    fn step(&self) -> usize {
        if self.samples_per_pixel == 3 { 3 } else { self.period as usize }
    }

    fn colour(&self, i: usize, y: usize) -> usize {
        if self.samples_per_pixel == 3 {
            i % 3
        } else {
            let p = self.period as usize;
            self.colours[y % p][i % p] as usize
        }
    }

    fn is_valid(&self) -> bool {
        let shape = match self.samples_per_pixel {
            1 => (1..=6).contains(&self.period),
            3 => self.period == 1,
            _ => false,
        };
        let p = self.period as usize;
        shape && self.colours.iter().take(p).all(|row| row.iter().take(p).all(|&c| c < 3))
    }
}

/// A block's side in pixels: a multiple of both filter periods.
pub const BLOCK: usize = 48;
/// The fewest residuals a block's colour is measured from.
const MIN_RESIDUALS: u32 = 64;
/// The fewest blocks a bin's percentile is taken from.
const MIN_BLOCKS_PER_BIN: usize = 24;
/// The lower envelope's percentile, and how many standard deviations of a
/// normal lie below the mean there.
const PERCENTILE: f64 = 0.15;
const PERCENTILE_Z: f64 = 1.036;
/// Bins a stop, and the level (log2) below which every block shares one bin.
const BINS_PER_STOP: f64 = 4.0;
const LOWEST_LOG2: f64 = -12.0;
/// A colour at or above this share of its clip level is left out of a block.
const CLIP_FRACTION: f32 = 0.9;

/// One block's measure of one colour.
#[derive(Clone, Copy, Debug)]
struct BlockStat {
    level: f64,
    var: f64,
    n: u32,
}

/// One bin of the lower envelope.
#[derive(Clone, Copy, Debug)]
struct Bin {
    level: f64,
    var: f64,
    blocks: usize,
}

#[derive(Clone, Copy, Default)]
struct Acc {
    r2: f64,
    sum: f64,
    n: u32,
    max: f32,
    finite: bool,
}

/// Each colour's block measures (step 2 of the module's estimator).
fn block_stats(plane: &[f32], layout: &SampleLayout, clip_levels: Option<[f32; 3]>) -> [Vec<BlockStat>; 3] {
    let spp = layout.samples_per_pixel as usize;
    let (w, h) = (layout.width as usize, layout.height as usize);
    let row_len = w * spp;
    let step = layout.step();
    let block_w = BLOCK * spp;
    let mut out: [Vec<BlockStat>; 3] = Default::default();
    for by in 0..h / BLOCK {
        for bx in 0..w / BLOCK {
            let mut acc = [Acc { max: f32::NEG_INFINITY, finite: true, ..Acc::default() }; 3];
            for y in by * BLOCK..(by + 1) * BLOCK {
                let start = y * row_len + bx * block_w;
                let row = &plane[start..start + block_w];
                for phase in 0..step {
                    let a = &mut acc[layout.colour(phase, y)];
                    let mut max = a.max;
                    let mut finite = a.finite;
                    for &v in row[phase..].iter().step_by(step) {
                        max = max.max(v);
                        finite &= v.is_finite();
                    }
                    // Residuals in f32 per row, summed in f64 per block.
                    let (mut r2, mut sum, mut n) = (0.0f32, 0.0f32, 0u32);
                    let mut i = phase + step;
                    while i + step < block_w {
                        let v = row[i];
                        let r = v - 0.5 * (row[i - step] + row[i + step]);
                        r2 += r * r;
                        sum += v;
                        n += 1;
                        i += step;
                    }
                    a.r2 += f64::from(r2);
                    a.sum += f64::from(sum);
                    a.n += n;
                    a.max = max;
                    a.finite = finite;
                }
            }
            for (c, a) in acc.iter().enumerate() {
                let clipped = clip_levels.is_some_and(|clip| a.max >= CLIP_FRACTION * clip[c]);
                if !a.finite || clipped || a.n < MIN_RESIDUALS {
                    continue;
                }
                let n = f64::from(a.n);
                out[c].push(BlockStat { level: a.sum / n, var: a.r2 / (1.5 * n), n: a.n });
            }
        }
    }
    out
}

/// The bin of a level: 0 below 2⁻¹², then a quarter of a stop each.
fn bin_index(level: f64) -> i64 {
    if level < LOWEST_LOG2.exp2() {
        0
    } else {
        1 + ((level.log2() - LOWEST_LOG2) * BINS_PER_STOP).floor() as i64
    }
}

/// The lower envelope of one colour's blocks (step 3).
fn envelope(mut blocks: Vec<BlockStat>) -> Vec<Bin> {
    blocks.sort_by_key(|b| bin_index(b.level));
    let mut bins = Vec::new();
    for group in blocks.chunk_by_mut(|x, y| bin_index(x.level) == bin_index(y.level)) {
        if group.len() < MIN_BLOCKS_PER_BIN {
            continue;
        }
        group.sort_by(|x, y| x.var.total_cmp(&y.var));
        let at = ((group.len() - 1) as f64 * PERCENTILE).round() as usize;
        let level = group[..=at].iter().map(|b| b.level).sum::<f64>() / (at + 1) as f64;
        let mut ns: Vec<u32> = group.iter().map(|b| b.n).collect();
        ns.sort_unstable();
        let n_eff = f64::from(ns[ns.len() / 2]) / 1.5;
        let correction = 1.0 - PERCENTILE_Z * (2.0 / n_eff).sqrt();
        if correction <= 0.25 {
            continue;
        }
        bins.push(Bin { level, var: group[at].var / correction, blocks: group.len() });
    }
    bins
}

/// `q = a·m + b` over the bins (step 4), or `None` with no bin.
fn fit(bins: &[Bin]) -> Option<(f64, f64)> {
    let largest = bins.iter().map(|b| b.var).fold(0.0f64, f64::max);
    // A bin of no noise at all (a constant plane) would have an infinite
    // weight: its variance is floored, far below any other bin's, first.
    let floor = (largest * 1e-6).max(1e-30);
    let (mut sw, mut sm, mut smm, mut sq, mut smq) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for b in bins {
        let w = b.blocks as f64 / b.var.max(floor).powi(2);
        sw += w;
        sm += w * b.level;
        smm += w * b.level * b.level;
        sq += w * b.var;
        smq += w * b.level * b.var;
    }
    if bins.is_empty() || sw <= 0.0 {
        return None;
    }
    let b_alone = (0.0, (sq / sw).max(0.0));
    let log = |m: f64| m.max(LOWEST_LOG2.exp2()).log2();
    let lo = bins.iter().map(|b| log(b.level)).fold(f64::INFINITY, f64::min);
    let hi = bins.iter().map(|b| log(b.level)).fold(f64::NEG_INFINITY, f64::max);
    if bins.len() < 3 || hi - lo < 1.0 {
        return Some(b_alone);
    }
    let det = sw * smm - sm * sm;
    if det <= 0.0 {
        return Some(b_alone);
    }
    let (a, b) = ((sw * smq - sm * sq) / det, (smm * sq - sm * smq) / det);
    let (a, b) = if a < 0.0 {
        b_alone
    } else if b < 0.0 {
        ((smq / smm).max(0.0), 0.0)
    } else {
        (a, b)
    };
    Some((a.max(0.0), b.max(0.0)))
}

/// The noise profile of a prepared plane (the module's estimator), or
/// `None` when the plane does not match `layout`, has no bin for any
/// colour, or a number comes out that is not finite and non-negative.
/// `clip_levels` are each colour's clip level in the plane's units.
pub fn estimate(plane: &[f32], layout: &SampleLayout, clip_levels: Option<[f32; 3]>) -> Option<NoiseProfile> {
    if !layout.is_valid() {
        return None;
    }
    let len = (layout.width as usize).checked_mul(layout.height as usize)?.checked_mul(layout.samples_per_pixel as usize)?;
    if plane.len() != len {
        return None;
    }
    let stats = block_stats(plane, layout, clip_levels);
    let fits: Vec<Option<(f64, f64)>> = stats.into_iter().map(|s| fit(&envelope(s))).collect();
    let found: Vec<(f64, f64)> = fits.iter().flatten().copied().collect();
    if found.is_empty() {
        return None;
    }
    let mean = (found.iter().map(|f| f.0).sum::<f64>() / found.len() as f64, found.iter().map(|f| f.1).sum::<f64>() / found.len() as f64);
    let each: Vec<(f64, f64)> = fits.iter().map(|f| f.unwrap_or(mean)).collect();
    let profile = NoiseProfile {
        a: std::array::from_fn(|c| each[c].0 as f32),
        b: std::array::from_fn(|c| each[c].1 as f32),
        source: layout.source,
    };
    let sound = profile.a.iter().chain(&profile.b).all(|v| v.is_finite() && *v >= 0.0);
    sound.then_some(profile)
}

/// The unfiltered pixel.
pub const STAGE_PIXEL: usize = 0;
/// The guide: the image blurred by the 3 × 3 binomial kernel.
pub const STAGE_GUIDE: usize = 1;
/// The à-trous levels 1 to 4: 1 to 4 passes of the B3 spline, pass `i`
/// with its taps 2^i pixels apart.
pub const STAGE_LEVEL_1: usize = 2;
pub const STAGE_LEVEL_2: usize = 3;
pub const STAGE_LEVEL_3: usize = 4;
pub const STAGE_LEVEL_4: usize = 5;
/// How many stages a [`NoiseSpread`] holds.
pub const STAGES: usize = 6;

/// The B3 spline's taps, [1 4 6 4 1] / 16.
pub const B3: [f64; 5] = [1.0 / 16.0, 4.0 / 16.0, 6.0 / 16.0, 4.0 / 16.0, 1.0 / 16.0];
/// The guide's taps, [1 2 1] / 4.
pub const BINOMIAL_3: [f64; 3] = [0.25, 0.5, 0.25];

/// One direction of a stage's separable kernel, centred (odd length): a
/// single 1 for the pixel, [1 2 1] / 4 for the guide, and for level `j`
/// the B3 spline at spacings 1, 2, … 2^(j−1) composed.
pub fn stage_kernel(stage: usize) -> Vec<f64> {
    match stage {
        STAGE_PIXEL => vec![1.0],
        STAGE_GUIDE => BINOMIAL_3.to_vec(),
        _ => (0..stage - 1).fold(vec![1.0], |k, i| {
            let spacing = 1usize << i;
            let mut out = vec![0.0; k.len() + 4 * spacing];
            for (j, &kv) in k.iter().enumerate() {
                for (t, &bv) in B3.iter().enumerate() {
                    out[j + t * spacing] += kv * bv;
                }
            }
            out
        }),
    }
}

/// What a stage's kernel does to the variance of white noise: the sum of
/// the squared weights of the 2-D kernel (the square of one direction's).
pub fn white_noise_factor(stage: usize) -> f64 {
    stage_kernel(stage).iter().map(|k| k * k).sum::<f64>().powi(2)
}

/// How a demosaic spreads sample noise: `stages[stage][source colour]` is
/// the symmetric 3 × 3 covariance of the output's R, G and B noise that
/// unit-variance noise in that colour's samples produces at that stage,
/// stored as RR, GG, BB, RG, RB, GB.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct NoiseSpread {
    pub stages: [[[f32; 6]; 3]; STAGES],
    /// Per stage and per output channel (R, G, B), how much more noise that
    /// channel has when every colour's samples are noisy at once than the
    /// sum of `stages` over the colours gives: 1 for three samples a pixel;
    /// measured for the mosaics, whose demosaics are adaptive (and X-Trans's
    /// chroma median is not linear). [`NoiseSpread::together_weights`] turns
    /// them into what a variance from [`NoiseSpread::variance`] takes.
    pub together: [[f32; 3]; STAGES],
}

impl NoiseSpread {
    /// The variance of `direction · rgb` at `stage` when the samples of each
    /// colour have `sample_variance` (`NoiseProfile::sample_variance`).
    pub fn variance(&self, stage: usize, direction: [f32; 3], sample_variance: [f32; 3]) -> f32 {
        let [r, g, b] = direction;
        (0..3)
            .map(|c| {
                let k = &self.stages[stage][c];
                let quad = r * r * k[0] + g * g * k[1] + b * b * k[2] + 2.0 * (r * g * k[3] + r * b * k[4] + g * b * k[5]);
                sample_variance[c] * quad
            })
            .sum()
    }

    /// What makes [`NoiseSpread::variance`] the variance with every colour
    /// noisy at once: weights for a direction's R, G and B, and a factor.
    /// `variance(stage, weighted direction, ..) × factor` is the variance
    /// with each channel's noise scaled by the square root of its `together`
    /// factor (a covariance between two channels by the root of their
    /// product). The weights are relative to green's factor, which is the
    /// factor returned, so where a stage's three factors are equal the
    /// weights are exactly 1 and the variance is the table's times that
    /// factor, bit for bit.
    pub fn together_weights(&self, stage: usize) -> ([f32; 3], f32) {
        let t = self.together[stage];
        (t.map(|c| (c / t[1]).sqrt()), t[1])
    }
}

/// The spread of a source: measured for the mosaics, analytic for three
/// samples a pixel.
pub fn spread(source: NoiseSource) -> &'static NoiseSpread {
    static LINEAR: OnceLock<NoiseSpread> = OnceLock::new();
    match source {
        NoiseSource::Bayer => &BAYER_SPREAD,
        NoiseSource::XTrans => &XTRANS_SPREAD,
        NoiseSource::Linear => LINEAR.get_or_init(linear_spread),
    }
}

/// Each colour's noise in its own channel alone, scaled by the stage's
/// kernel.
fn linear_spread() -> NoiseSpread {
    let mut stages = [[[0.0f32; 6]; 3]; STAGES];
    for (stage, entry) in stages.iter_mut().enumerate() {
        let f = white_noise_factor(stage) as f32;
        for (c, k) in entry.iter_mut().enumerate() {
            k[c] = f;
        }
    }
    NoiseSpread { stages, together: [[1.0; 3]; STAGES] }
}

/// The Bayer demosaic's spread (`raw::demosaic::demosaic`), measured by
/// `print_measured_spread_tables`.
static BAYER_SPREAD: NoiseSpread = NoiseSpread {
    stages: [
        // pixel: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [5.658789e-1, 4.266101e-12, 8.680318e-12, -9.043843e-10, 1.883544e-9, 2.128971e-12],
            [4.528545e-6, 5.995903e-1, 4.536901e-6, 1.361805e-3, 3.500201e-6, 1.363975e-3],
            [8.67069e-12, 4.262019e-12, 5.653901e-1, 2.131902e-12, 8.25216e-10, -8.412697e-11],
        ],
        // guide: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [3.022311e-1, 6.001871e-13, 2.622786e-12, -5.873056e-10, 1.596526e-9, -3.287597e-13],
            [5.84984e-7, 1.802834e-1, 5.863433e-7, 2.259152e-4, 3.036667e-7, 2.263159e-4],
            [2.616384e-12, 5.977433e-13, 3.018028e-1, -3.22255e-13, 5.113294e-10, 7.380197e-11],
        ],
        // level 1: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [2.065785e-1, 3.199081e-13, 1.823056e-12, -4.141642e-10, 1.278931e-9, -2.59083e-13],
            [2.270178e-7, 1.111008e-1, 2.272091e-7, 1.003893e-4, 7.786742e-8, 1.00522e-4],
            [1.815669e-12, 3.179967e-13, 2.061354e-1, -2.534218e-13, 3.430572e-10, 1.243321e-10],
        ],
        // level 2: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [5.759943e-2, 6.775351e-14, 5.563145e-13, -4.873658e-11, 5.695359e-10, -7.409568e-14],
            [1.803804e-8, 2.806515e-2, 1.803958e-8, 8.231986e-6, -6.264267e-9, 8.307394e-6],
            [5.508305e-13, 6.741622e-14, 5.725545e-2, -7.188321e-14, 5.855126e-11, 9.768398e-11],
        ],
        // level 3: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [1.457438e-2, 1.671359e-14, 1.44016e-13, 3.687535e-12, 4.534532e-10, -1.794816e-14],
            [3.050062e-9, 7.17764e-3, 3.054989e-9, 4.848448e-7, -2.335835e-9, 5.498568e-7],
            [1.437766e-13, 1.667708e-14, 1.442923e-2, -1.776483e-14, 1.403145e-10, 1.93415e-11],
        ],
        // level 4: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [3.599874e-3, 4.18563e-15, 3.458734e-14, 5.17396e-12, 1.774312e-10, -4.216816e-15],
            [7.373975e-10, 1.809754e-3, 7.394407e-10, 1.507166e-8, -6.038956e-10, 3.898104e-8],
            [3.566866e-14, 4.221858e-15, 3.609695e-3, -4.63183e-15, 2.17273e-10, -5.29004e-11],
        ],
    ],
    // All three colours noisy at once (R : G : B sample variances 1.9 : 1 :
    // 1.8), over the sum of each alone, per channel R, G, B: pixel, guide,
    // levels 1 to 4.
    together: [
        [1.189, 1.328, 1.214],
        [0.850, 1.153, 0.857],
        [0.841, 1.099, 0.848],
        [0.921, 1.029, 0.933],
        [0.983, 1.010, 0.992],
        [1.015, 1.011, 0.993],
    ],
};

/// The X-Trans linear render's spread (Markesteijn, then the chroma median),
/// measured by `print_measured_spread_tables`.
static XTRANS_SPREAD: NoiseSpread = NoiseSpread {
    stages: [
        // pixel: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [1.284962e-1, 9.765929e-3, 9.765929e-3, 1.639499e-2, 1.639499e-2, 9.765929e-3],
            [5.139754e-1, 5.963058e-1, 5.139699e-1, 5.234905e-1, 4.968052e-1, 5.237682e-1],
            [1.211805e-2, 1.211805e-2, 9.42265e-2, 1.211805e-2, 4.646502e-3, 4.646501e-3],
        ],
        // guide: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [9.685205e-2, 1.331365e-3, 1.331365e-3, 5.639563e-3, 5.639564e-3, 1.331365e-3],
            [6.879711e-2, 1.282378e-1, 6.828926e-2, 7.164973e-2, 5.523616e-2, 7.153727e-2],
            [1.624097e-3, 1.624097e-3, 7.441382e-2, 1.624097e-3, -3.118043e-3, -3.118043e-3],
        ],
        // level 1: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [8.268943e-2, 5.898835e-4, 5.898835e-4, 3.60424e-3, 3.604241e-3, 5.898835e-4],
            [3.278906e-2, 8.022829e-2, 3.235092e-2, 3.29051e-2, 2.148033e-2, 3.278187e-2],
            [7.109607e-4, 7.109609e-4, 6.670757e-2, 7.109608e-4, -2.669503e-3, -2.669504e-3],
        ],
        // level 2: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [4.103234e-2, 4.711216e-5, 4.711217e-5, 6.836109e-4, 6.836114e-4, 4.711217e-5],
            [5.391833e-3, 2.359327e-2, 5.28991e-3, 2.358286e-3, 6.459695e-4, 2.31653e-3],
            [4.819407e-5, 4.819409e-5, 3.745882e-2, 4.819408e-5, -7.088831e-4, -7.088834e-4],
        ],
        // level 3: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [1.41514e-2, 5.198125e-6, 5.198122e-6, 6.57725e-5, 6.57727e-5, 5.198124e-6],
            [1.374806e-3, 6.619129e-3, 1.36808e-3, -1.726918e-4, -3.149734e-5, -1.8169e-4],
            [3.276004e-6, 3.27601e-6, 1.379623e-2, 3.276007e-6, -7.83266e-5, -7.832668e-5],
        ],
        // level 4: from R, G and B samples; RR, GG, BB, RG, RB, GB
        [
            [3.937559e-3, 1.107253e-6, 1.107249e-6, 3.040246e-6, 3.040334e-6, 1.107251e-6],
            [3.579469e-4, 1.719018e-3, 3.658817e-4, -1.083954e-4, -6.289863e-6, -1.117365e-4],
            [5.355987e-7, 5.356006e-7, 3.965301e-3, 5.355996e-7, -4.04537e-6, -4.045365e-6],
        ],
    ],
    // All three colours noisy at once (R : G : B sample variances 1.9 : 1 :
    // 1.8), over the sum of each alone: pixel, guide, levels 1 to 4.
    // The same factor in every channel: the mean over them.
    together: [[1.346; 3], [1.380; 3], [1.324; 3], [1.147; 3], [1.057; 3], [1.024; 3]],
};

#[cfg(test)]
mod tests {
    use super::*;

    /// SplitMix64, and Box-Muller for a Gaussian.
    struct Rng(u64);

    impl Rng {
        fn new(seed: u64) -> Self {
            Rng(seed)
        }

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

    const A: [f64; 3] = [3.6e-4, 2.0e-4, 5.0e-4];
    const B: [f64; 3] = [1.0e-5, 4.0e-6, 1.5e-5];

    /// A plane of `layout` whose colour `c` sample at (x, y) has expected
    /// value `level(x, y, c)` and Gaussian noise of the model's variance
    /// `a[c]·x + b[c]` (the Poisson part's normal limit), plus `texture(x,
    /// y)`.
    fn synthetic(layout: &SampleLayout, a: [f64; 3], b: [f64; 3], level: impl Fn(usize, usize, usize) -> f64, texture: impl Fn(usize, usize) -> f64, seed: u64) -> Vec<f32> {
        let mut rng = Rng::new(seed);
        let spp = layout.samples_per_pixel as usize;
        let (w, h) = (layout.width as usize, layout.height as usize);
        let mut out = Vec::with_capacity(w * h * spp);
        for y in 0..h {
            for i in 0..w * spp {
                let c = layout.colour(i, y);
                let x = i / spp;
                let m = level(x, y, c);
                out.push((m + (a[c] * m.max(0.0) + b[c]).sqrt() * rng.gauss() + texture(x, y)) as f32);
            }
        }
        out
    }

    /// Levels from 0.005 to 0.5 down the frame, a gentle ramp across it,
    /// red and blue a little below green as at a daylight white balance.
    fn gradient(w: usize, h: usize) -> impl Fn(usize, usize, usize) -> f64 {
        move |x, y, c| {
            let base = 0.005 * (100.0f64.log2() * y as f64 / h as f64).exp2();
            base * (1.0 + 0.2 * x as f64 / w as f64) * [0.8, 1.0, 0.6][c]
        }
    }

    fn assert_close(p: &NoiseProfile, a: [f64; 3], b: [f64; 3], tol: f64, what: &str) {
        for c in 0..3 {
            let ea = (f64::from(p.a[c]) - a[c]).abs() / a[c];
            let eb = (f64::from(p.b[c]) - b[c]).abs() / b[c];
            assert!(ea <= tol && eb <= tol, "{what}: colour {c}: a {} (want {}), b {} (want {}); {p:?}", p.a[c], a[c], p.b[c], b[c]);
        }
    }

    fn bayer_layout() -> SampleLayout {
        SampleLayout::bayer(1440, 1440, [1, 0, 2, 1])
    }

    fn xtrans_layout() -> SampleLayout {
        SampleLayout::xtrans(1440, 1440, &crate::raf::DEFAULT_XTRANS_CFA)
    }

    #[test]
    fn a_bayer_plane_of_known_noise_is_measured_within_15_percent() {
        let l = bayer_layout();
        let plane = synthetic(&l, A, B, gradient(1440, 1440), |_, _| 0.0, 1);
        let p = estimate(&plane, &l, Some([2.0, 1.0, 2.0])).unwrap();
        assert_eq!(p.source, NoiseSource::Bayer);
        assert_close(&p, A, B, 0.15, "Bayer");
    }

    #[test]
    fn an_xtrans_plane_of_known_noise_is_measured_within_15_percent() {
        let l = xtrans_layout();
        let plane = synthetic(&l, A, B, gradient(1440, 1440), |_, _| 0.0, 2);
        let p = estimate(&plane, &l, Some([2.0, 1.0, 2.0])).unwrap();
        assert_eq!(p.source, NoiseSource::XTrans);
        assert_close(&p, A, B, 0.15, "X-Trans");
    }

    #[test]
    fn a_plane_of_three_samples_a_pixel_is_measured_within_15_percent() {
        let l = SampleLayout::three_per_pixel(1440, 1440);
        let plane = synthetic(&l, A, B, gradient(1440, 1440), |_, _| 0.0, 3);
        let p = estimate(&plane, &l, None).unwrap();
        assert_eq!(p.source, NoiseSource::Linear);
        assert_close(&p, A, B, 0.15, "three a pixel");
    }

    /// Half the blocks (a checkerboard of them) carry a sinusoid several
    /// times the noise's standard deviation.
    #[test]
    fn texture_in_half_the_blocks_still_gives_the_noise_within_25_percent() {
        let texture = |x: usize, y: usize| {
            if (x / BLOCK + y / BLOCK).is_multiple_of(2) {
                0.03 * (x as f64 * 0.9 + y as f64 * 0.4).sin()
            } else {
                0.0
            }
        };
        for (l, seed) in [(bayer_layout(), 4), (xtrans_layout(), 5)] {
            let plane = synthetic(&l, A, B, gradient(1440, 1440), texture, seed);
            let p = estimate(&plane, &l, Some([2.0, 1.0, 2.0])).unwrap();
            assert_close(&p, A, B, 0.25, &format!("{:?} with texture", l.source));
        }
    }

    /// The top third of the frame is blown out: its samples sit at their
    /// clip levels, flat. Left out, it changes nothing; measured, it would
    /// put a bin of no noise at the brightest level.
    #[test]
    fn a_clipped_region_is_left_out() {
        let l = bayer_layout();
        let clip = [0.9f32, 0.55, 0.7];
        let base = gradient(1440, 1440);
        let level = |x: usize, y: usize, c: usize| if y < 480 { 10.0 } else { base(x, y, c) };
        let plane: Vec<f32> = synthetic(&l, A, B, level, |_, _| 0.0, 6)
            .into_iter()
            .enumerate()
            .map(|(i, v)| v.min(clip[l.colour(i % 1440, i / 1440)]))
            .collect();
        let p = estimate(&plane, &l, Some(clip)).unwrap();
        assert_close(&p, A, B, 0.15, "clipped region");
        let unaware = estimate(&plane, &l, None).unwrap();
        assert!((0..3).any(|c| (f64::from(unaware.a[c]) - A[c]).abs() / A[c] > 0.15), "{unaware:?}");
    }

    #[test]
    fn a_constant_plane_gives_zeros_not_nan() {
        let l = SampleLayout::bayer(480, 480, [0, 1, 1, 2]);
        let p = estimate(&vec![0.25; 480 * 480], &l, None).unwrap();
        assert_eq!((p.a, p.b), ([0.0; 3], [0.0; 3]));
    }

    #[test]
    fn a_plane_too_small_for_a_bin_gives_none() {
        let l = SampleLayout::bayer(192, 192, [0, 1, 1, 2]);
        let plane = synthetic(&l, A, B, |_, _, _| 0.2, |_, _| 0.0, 7);
        assert_eq!(estimate(&plane, &l, None), None);
        // Nor a plane of the wrong length.
        assert_eq!(estimate(&plane[1..], &l, None), None);
    }

    #[test]
    fn sample_variance_and_density() {
        let p = NoiseProfile { a: [1.0, 2.0, 3.0], b: [0.5, 0.25, 0.125], source: NoiseSource::Bayer };
        assert_eq!(p.sample_variance([0.5, -1.0, 2.0]), [1.0, 0.25, 6.125]);
        for s in [NoiseSource::Bayer, NoiseSource::XTrans] {
            assert!((density(s).iter().sum::<f32>() - 1.0).abs() < 1e-6);
        }
        assert_eq!(density(NoiseSource::Linear), [1.0; 3]);
    }

    /// Each colour's samples get their own noise level, and the estimate
    /// attributes each to the colour the format's layout names: for RAF
    /// (X-Trans and Bayer, through its parameters' colour filter) and the
    /// DNG-plane formats (`SampleLayout::from_plane`, what DNG, ARW, CR2
    /// and NEF answer; Bayer and three samples a pixel).
    #[test]
    fn each_formats_layout_attributes_each_noise_level_to_its_colour() {
        use crate::raw::plane::{PlaneKind, PlaneLayout};
        use crate::raw::RawFormat;
        let sigmas = [0.002f64, 0.004, 0.008];
        let check = |l: SampleLayout, what: &str| {
            let plane = synthetic(&l, [0.0; 3], sigmas.map(|s| s * s), |_, _, _| 0.2, |_, _| 0.0, 8);
            let p = estimate(&plane, &l, None).unwrap();
            for (c, want) in sigmas.iter().enumerate() {
                let got = f64::from(p.b[c]).sqrt();
                assert!((got / want - 1.0).abs() < 0.1, "{what}: colour {c} σ {got}, want {want}");
            }
        };
        let mut raf = raf_params(768, true);
        let xt = <crate::raw::raf::Raf as RawFormat>::sample_layout(&raf);
        assert_eq!((xt.period, xt.source), (6, NoiseSource::XTrans));
        for y in 0..6 {
            for x in 0..6 {
                assert_eq!(xt.colours[y][x], raf.cfa[y * 6 + x]);
            }
        }
        check(xt, "RAF X-Trans");
        raf.is_xtrans = false;
        raf.cfa = (0..36).map(|i| [2u8, 1, 1, 0][i % 4]).collect();
        let bayer = <crate::raw::raf::Raf as RawFormat>::sample_layout(&raf);
        assert_eq!((bayer.period, bayer.source, bayer.colours[0][..2].to_vec(), bayer.colours[1][..2].to_vec()), (2, NoiseSource::Bayer, vec![2, 1], vec![1, 0]));
        check(bayer, "RAF Bayer");
        let plane = |kind, spp| PlaneLayout { width: 768, height: 768, kind, samples_per_pixel: spp, cfa: [1, 2, 0, 1], orientation: 6 };
        let dng = SampleLayout::from_plane(&plane(PlaneKind::Bayer, 1));
        assert_eq!((dng.colours[0][..2].to_vec(), dng.colours[1][..2].to_vec()), (vec![1, 2], vec![0, 1]));
        check(dng, "DNG-plane Bayer");
        let linear = SampleLayout::from_plane(&plane(PlaneKind::Linear, 3));
        assert_eq!((linear.samples_per_pixel, linear.source), (3, NoiseSource::Linear));
        check(linear, "DNG-plane LinearRaw");
    }

    // ── The spread ────────────────────────────────────────────────

    /// A RAF's render parameters as a real X-Trans 5 body's (or a Bayer
    /// body's with `xtrans` false): its matrix neutralized as
    /// `prepare_raf` does, the chroma denoise on as
    /// `RafDecodeOpts::default()` has it, no highlight reconstruction, no
    /// orientation.
    fn raf_params(size: u32, xtrans: bool) -> crate::raf::RafRenderParams {
        let opts = crate::raf::RafDecodeOpts::default();
        let matrix = crate::camera_colour::fujifilm("X-T5").unwrap();
        crate::raf::RafRenderParams {
            width: size,
            height: size,
            cfa: if xtrans { crate::raf::DEFAULT_XTRANS_CFA.to_vec() } else { (0..36).map(|i| [0u8, 1, 1, 2][i % 4]).collect() },
            is_xtrans: xtrans,
            demosaic: opts.demosaic,
            denoise: opts.denoise,
            cam_to_srgb: crate::dng::color::neutralize_matrix(&matrix),
            film_mode: None,
            orientation: 1,
            white_level: 16383,
            clip_levels: Some([1.9, 1.0, 1.7]),
            highlight_chroma: None,
            colour_mode: None,
        }
    }

    /// The paths whose spread is measured.
    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Path {
        /// The DNG decode's render of a Bayer plane (DNG, ARW, CR2, NEF).
        DngBayer,
        /// RAF's linear render of an X-Trans mosaic.
        RafXTrans,
        /// RAF's linear render of a Bayer mosaic (the Bayer demosaic, then the
        /// chroma median): for comparison only.
        RafBayer,
    }

    /// The sample layout and the linear render, RGB a pixel, of a
    /// `size`-square plane through `path`.
    fn render(path: Path, plane: &[f32], size: u32) -> Vec<f32> {
        let band = crate::raw::band::Band { y0: 0, y1: size, src_y0: 0, src_y1: size };
        let px = match path {
            Path::DngBayer => {
                let layout = crate::raw::plane::PlaneLayout { width: size, height: size, kind: crate::raw::plane::PlaneKind::Bayer, samples_per_pixel: 1, cfa: [0, 1, 1, 2], orientation: 1 };
                crate::raw::plane::render_linear_band(plane, &layout, band).unwrap()
            }
            Path::RafXTrans => crate::raf::develop::render_linear_band(plane, &raf_params(size, true), band).unwrap(),
            Path::RafBayer => crate::raf::develop::render_linear_band(plane, &raf_params(size, false), band).unwrap(),
        };
        assert_eq!((px.width, px.height), (size, size));
        px.pixels.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect()
    }

    fn path_layout(path: Path, size: u32) -> SampleLayout {
        match path {
            Path::DngBayer => SampleLayout::bayer(size, size, [0, 1, 1, 2]),
            Path::RafXTrans => <crate::raw::raf::Raf as crate::raw::RawFormat>::sample_layout(&raf_params(size, true)),
            Path::RafBayer => <crate::raw::raf::Raf as crate::raw::RawFormat>::sample_layout(&raf_params(size, false)),
        }
    }

    /// One pass of a separable kernel with taps `spacing` apart, edges
    /// clamped, over one channel.
    fn pass(img: &[f64], w: usize, h: usize, taps: &[f64], spacing: usize) -> Vec<f64> {
        let r = (taps.len() / 2) as isize;
        let s = spacing as isize;
        let mut tmp = vec![0.0; w * h];
        for y in 0..h {
            for x in 0..w {
                tmp[y * w + x] = taps.iter().enumerate().map(|(t, k)| k * img[y * w + (x as isize + (t as isize - r) * s).clamp(0, w as isize - 1) as usize]).sum();
            }
        }
        let mut out = vec![0.0; w * h];
        for y in 0..h {
            for x in 0..w {
                out[y * w + x] = taps.iter().enumerate().map(|(t, k)| k * tmp[(y as isize + (t as isize - r) * s).clamp(0, h as isize - 1) as usize * w + x]).sum();
            }
        }
        out
    }

    /// The six stages' covariances (RR, GG, BB, RG, RB, GB) of a rendered
    /// noise field, over the interior (a 64-pixel border left out), divided
    /// by `sigma²`.
    fn stage_covariances(rgb: &[f32], size: usize, sigma: f64) -> [[f64; 6]; STAGES] {
        let n = size * size;
        let channels: Vec<Vec<f64>> = (0..3)
            .map(|c| {
                let v: Vec<f64> = (0..n).map(|i| f64::from(rgb[i * 3 + c])).collect();
                let mean = v.iter().sum::<f64>() / n as f64;
                v.into_iter().map(|x| x - mean).collect()
            })
            .collect();
        let mut out = [[0.0; 6]; STAGES];
        let mut level = channels.clone();
        for (stage, cov) in out.iter_mut().enumerate() {
            let img: Vec<Vec<f64>> = match stage {
                STAGE_PIXEL => channels.clone(),
                STAGE_GUIDE => channels.iter().map(|ch| pass(ch, size, size, &BINOMIAL_3, 1)).collect(),
                _ => {
                    level = level.iter().map(|ch| pass(ch, size, size, &B3, 1 << (stage - STAGE_LEVEL_1))).collect();
                    level.clone()
                }
            };
            let border = 64;
            let idx = || (border..size - border).flat_map(move |y| (border..size - border).map(move |x| y * size + x));
            let count = ((size - 2 * border) * (size - 2 * border)) as f64;
            let means: Vec<f64> = img.iter().map(|ch| idx().map(|i| ch[i]).sum::<f64>() / count).collect();
            for (k, (p, q)) in [(0, 0), (1, 1), (2, 2), (0, 1), (0, 2), (1, 2)].into_iter().enumerate() {
                cov[k] = idx().map(|i| (img[p][i] - means[p]) * (img[q][i] - means[q])).sum::<f64>() / count / (sigma * sigma);
            }
        }
        out
    }

    /// The spread of `path`, measured on a flat field of 0.2 with Gaussian
    /// noise of σ = 0.004 in the samples of one colour at a time.
    fn measure_spread(path: Path, size: u32, seed: u64) -> [[[f64; 6]; 3]; STAGES] {
        const SIGMA: f64 = 0.004;
        let layout = path_layout(path, size);
        let mut out = [[[0.0; 6]; 3]; STAGES];
        for c in 0..3 {
            let mut rng = Rng::new(seed + c as u64);
            let plane: Vec<f32> = (0..size as usize * size as usize)
                .map(|i| {
                    let (x, y) = (i % size as usize, i / size as usize);
                    let noise = if layout.colour(x, y) == c { SIGMA * rng.gauss() } else { 0.0 };
                    (0.2 + noise) as f32
                })
                .collect();
            let covs = stage_covariances(&render(path, &plane, size), size as usize, SIGMA);
            for (entry, cov) in out.iter_mut().zip(covs) {
                entry[c] = cov;
            }
        }
        out
    }

    /// The sample variances of the measurement with every colour noisy at
    /// once, relative to green's: R : G : B as they are on the real files.
    const TOGETHER_RATIO: [f64; 3] = [1.9, 1.0, 1.8];

    /// A table as f64, from the stored one.
    fn stored_table(source: NoiseSource) -> [[[f64; 6]; 3]; STAGES] {
        spread(source).stages.map(|entry| entry.map(|k| k.map(f64::from)))
    }

    /// Each stage's `together` factors of `path` against `table`: a flat
    /// field of 0.2 with Gaussian noise in every colour's samples at once,
    /// green's σ 0.004 and the others' variances in `TOGETHER_RATIO`; per
    /// channel, the measured variance over the sum of `table`'s entries for
    /// that channel weighted by each colour's sample variance.
    fn measure_together(path: Path, table: &[[[f64; 6]; 3]; STAGES], size: u32, seed: u64) -> [[f64; 3]; STAGES] {
        const SIGMA: f64 = 0.004;
        let sv = TOGETHER_RATIO.map(|r| r * SIGMA * SIGMA);
        let layout = path_layout(path, size);
        let mut rng = Rng::new(seed);
        let plane: Vec<f32> = (0..size as usize * size as usize)
            .map(|i| {
                let (x, y) = (i % size as usize, i / size as usize);
                (0.2 + sv[layout.colour(x, y)].sqrt() * rng.gauss()) as f32
            })
            .collect();
        let covs = stage_covariances(&render(path, &plane, size), size as usize, 1.0);
        std::array::from_fn(|stage| std::array::from_fn(|ch| covs[stage][ch] / (0..3).map(|c| sv[c] * table[stage][c][ch]).sum::<f64>()))
    }

    /// The mean of a stage's three factors (X-Trans stores that).
    fn channel_mean(t: [f64; 3]) -> f64 {
        t.iter().sum::<f64>() / 3.0
    }

    /// Seven significant digits, written without trailing zeros.
    fn float_literal(v: f64) -> String {
        if v == 0.0 {
            return "0.0".into();
        }
        let text = format!("{v:.6e}");
        let (mantissa, exponent) = text.split_once('e').unwrap();
        let mantissa = mantissa.trim_end_matches('0');
        let mantissa = if mantissa.ends_with('.') { format!("{mantissa}0") } else { mantissa.to_string() };
        format!("{mantissa}e{exponent}")
    }

    fn literal(name: &str, what: &str, m: &[[[f64; 6]; 3]; STAGES]) -> String {
        let mut s = format!("/// {what}\nstatic {name}: NoiseSpread = NoiseSpread {{\n    stages: [\n");
        let names = ["pixel", "guide", "level 1", "level 2", "level 3", "level 4"];
        for (stage, entry) in m.iter().enumerate() {
            s += &format!("        // {}: from R, G and B samples; RR, GG, BB, RG, RB, GB\n        [\n", names[stage]);
            for k in entry {
                let v: Vec<String> = k.iter().map(|v| float_literal(*v)).collect();
                s += &format!("            [{}],\n", v.join(", "));
            }
            s += "        ],\n";
        }
        s + "    ],\n};\n"
    }

    /// Measures the Bayer and X-Trans tables at 2304 × 2304 and prints them
    /// as the literals above, with their `together` factors; also Bayer RAF's table
    /// (with its chroma median), for comparison. Run with
    /// `cargo test -p lopsy-core --release noise_profile::tests::print_measured_spread_tables -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn print_measured_spread_tables() {
        const SIZE: u32 = 2304;
        let bayer = measure_spread(Path::DngBayer, SIZE, 100);
        let xtrans = measure_spread(Path::RafXTrans, SIZE, 200);
        println!("{}", literal("BAYER_SPREAD", "The Bayer demosaic's spread (`raw::demosaic::demosaic`), measured by\n/// `print_measured_spread_tables`.", &bayer));
        println!("{}", literal("XTRANS_SPREAD", "The X-Trans linear render's spread (Markesteijn, then the chroma median),\n/// measured by `print_measured_spread_tables`.", &xtrans));
        let together = measure_together(Path::RafXTrans, &xtrans, SIZE, 400);
        let values: Vec<String> = together.iter().map(|t| format!("{:.3}", channel_mean(*t))).collect();
        let per_channel: Vec<String> = together.iter().map(|t| format!("[{:.3}, {:.3}, {:.3}]", t[0], t[1], t[2])).collect();
        println!("XTRANS_SPREAD's together, the mean of R, G and B: [{}] (per channel {})", values.join(", "), per_channel.join(", "));
        let bayer_together = measure_together(Path::DngBayer, &bayer, SIZE, 500);
        let values: Vec<String> = bayer_together.iter().map(|t| format!("[{:.3}, {:.3}, {:.3}]", t[0], t[1], t[2])).collect();
        println!("BAYER_SPREAD's together, R, G and B: [{}]", values.join(", "));
        let raf_bayer = measure_spread(Path::RafBayer, SIZE, 300);
        for stage in 0..STAGES {
            let ratio: Vec<String> = (0..3).map(|c| format!("{:.3}", raf_bayer[stage][c][c] / bayer[stage][c][c])).collect();
            let cross: Vec<String> = (0..3).map(|c| format!("{:.4}/{:.4}", raf_bayer[stage][c][(c + 1) % 3], bayer[stage][c][(c + 1) % 3])).collect();
            println!("Bayer RAF / DNG-plane, stage {stage}: own channel {ratio:?}; next channel (RAF/DNG) {cross:?}");
        }
    }

    /// Re-measures the stored tables at 768 × 768: every diagonal entry
    /// within 12 % (or within 2 % of its block's largest, for an entry near
    /// zero, such as a Bayer red sample's noise in green), and the tables
    /// symmetric positive semi-definite enough.
    #[test]
    fn the_stored_spread_tables_match_a_fresh_measurement() {
        for (path, source) in [(Path::DngBayer, NoiseSource::Bayer), (Path::RafXTrans, NoiseSource::XTrans)] {
            let stored = spread(source);
            let fresh = measure_spread(path, 768, 7);
            for (stage, (kept, measured)) in stored.stages.iter().zip(&fresh).enumerate() {
                for (c, (k, m)) in kept.iter().zip(measured).enumerate() {
                    let largest = k[0].max(k[1]).max(k[2]) as f64;
                    for d in 0..3 {
                        let (s, f) = (k[d] as f64, m[d]);
                        assert!((s - f).abs() <= 0.12 * s + 0.02 * largest, "{source:?} stage {stage} source {c} channel {d}: stored {s}, measured {f}");
                    }
                    // The colour's own channel carries most of its noise.
                    assert_eq!(k.iter().take(3).enumerate().max_by(|a, b| a.1.total_cmp(b.1)).unwrap().0, c, "{source:?} stage {stage} source {c}: {k:?}");
                }
            }
        }
    }

    /// Re-measures the `together` factors at 768 × 768 within 8 % of the
    /// stored ones (both demosaics are adaptive): Bayer's per channel from
    /// the pixel to level 2, where the channels differ; X-Trans's, and
    /// Bayer's at levels 3 and 4 (within 2 % of 1 in every channel, where
    /// one channel alone has too few independent samples at this size to
    /// be measured within 8 %), as the mean of the three.
    #[test]
    fn the_stored_together_factors_match_a_fresh_measurement() {
        for (path, source) in [(Path::RafXTrans, NoiseSource::XTrans), (Path::DngBayer, NoiseSource::Bayer)] {
            let fresh = measure_together(path, &stored_table(source), 768, 11);
            for (stage, (kept, measured)) in spread(source).together.iter().zip(fresh).enumerate() {
                let per_channel = source == NoiseSource::Bayer && stage <= STAGE_LEVEL_2;
                let (kept, measured) = if per_channel { (*kept, measured) } else { ([channel_mean(kept.map(f64::from)) as f32; 3], [channel_mean(measured); 3]) };
                for ch in 0..3 {
                    let k = f64::from(kept[ch]);
                    assert!((k - measured[ch]).abs() <= 0.08 * k, "{source:?} stage {stage} channel {ch}: stored {k}, measured {}", measured[ch]);
                }
            }
        }
        let xtrans = spread(NoiseSource::XTrans).together;
        assert!(xtrans.iter().all(|t| t[0] == t[1] && t[1] == t[2]), "{xtrans:?}");
        assert_eq!(spread(NoiseSource::Linear).together, [[1.0; 3]; STAGES]);
    }

    /// The weights are exactly 1 where a stage's factors are equal, so a
    /// variance is the table's times the factor, bit for bit (X-Trans and
    /// three samples a pixel); where they differ, each channel's noise is
    /// scaled by the root of its own factor.
    #[test]
    fn together_weights_scale_each_channels_noise_by_its_own_factor() {
        for source in [NoiseSource::XTrans, NoiseSource::Linear] {
            let s = spread(source);
            for stage in 0..STAGES {
                let (w, k) = s.together_weights(stage);
                assert_eq!((w, k), ([1.0; 3], s.together[stage][1]), "{source:?} {stage}");
            }
        }
        let bayer = spread(NoiseSource::Bayer);
        let sv = [1.9, 1.0, 1.8];
        for stage in 0..STAGES {
            let (w, k) = bayer.together_weights(stage);
            for ch in 0..3 {
                let unit: [f32; 3] = std::array::from_fn(|i| if i == ch { 1.0 } else { 0.0 });
                let weighted = std::array::from_fn(|i| unit[i] * w[i]);
                let want = bayer.variance(stage, unit, sv) * bayer.together[stage][ch];
                let got = bayer.variance(stage, weighted, sv) * k;
                assert!((got - want).abs() <= 1e-5 * want, "stage {stage} channel {ch}: {got} against {want}");
            }
        }
    }

    #[test]
    fn the_stored_tables_are_symmetric_positive_semi_definite_enough() {
        for source in [NoiseSource::Bayer, NoiseSource::XTrans, NoiseSource::Linear] {
            for (stage, entry) in spread(source).stages.iter().enumerate() {
                for (c, k) in entry.iter().enumerate() {
                    assert!(k[c] > 0.0, "{source:?} {stage} {c}: {k:?}");
                    assert!(k[..3].iter().all(|v| *v >= 0.0), "{source:?} {stage} {c}: {k:?}");
                    for (off, (p, q)) in [(3, (0, 1)), (4, (0, 2)), (5, (1, 2))] {
                        assert!(k[off].abs() <= (k[p] * k[q]).sqrt() * 1.05 + 1e-9, "{source:?} {stage} {c}: {k:?}");
                    }
                }
            }
        }
    }

    #[test]
    fn linear_spread_is_each_stages_white_noise_factor() {
        let lin = spread(NoiseSource::Linear);
        assert_eq!(lin.stages[STAGE_PIXEL][1], [0.0, 1.0, 0.0, 0.0, 0.0, 0.0]);
        assert!((f64::from(lin.stages[STAGE_GUIDE][0][0]) - (6.0f64 / 16.0).powi(2)).abs() < 1e-7);
        assert!((f64::from(lin.stages[STAGE_LEVEL_1][2][2]) - (70.0f64 / 256.0).powi(2)).abs() < 1e-7);
        // Every stage's kernel sums to 1, and its factor is the sum of the
        // squared weights of the 2-D kernel, found here by brute force.
        for stage in 0..STAGES {
            let k = stage_kernel(stage);
            assert!((k.iter().sum::<f64>() - 1.0).abs() < 1e-12);
            let brute: f64 = k.iter().flat_map(|a| k.iter().map(move |b| (a * b) * (a * b))).sum();
            assert!((brute - white_noise_factor(stage)).abs() < 1e-12);
            assert!((f64::from(lin.stages[stage][1][1]) - brute).abs() < 1e-7 * brute.max(1e-3));
        }
        // A direction's variance: the sample variances through the table.
        let v = lin.variance(STAGE_GUIDE, [1.0, -2.0, 0.5], [1.0, 2.0, 4.0]);
        assert!((f64::from(v) - (1.0 + 4.0 * 2.0 + 0.25 * 4.0) * (6.0f64 / 16.0).powi(2)).abs() < 1e-5);
    }

    /// The simulation places each colour's noise by the path's layout, and
    /// the render's own channel of that colour carries it: the layouts
    /// agree with the demosaics.
    #[test]
    fn the_simulation_puts_each_colours_noise_in_its_own_channel() {
        for path in [Path::DngBayer, Path::RafXTrans, Path::RafBayer] {
            let m = measure_spread(path, 384, 9);
            for c in 0..3 {
                // Strictly the largest: on the X-Trans path a green sample's
                // noise reaches red and blue nearly as strongly (they are
                // interpolated through green), but no less strictly.
                let k = &m[STAGE_PIXEL][c];
                assert!(k[c] > k[(c + 1) % 3] && k[c] > k[(c + 2) % 3], "{path:?} {c}: {k:?}");
            }
        }
    }
}
