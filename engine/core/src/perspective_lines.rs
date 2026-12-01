//! Automatic perspective: the straight lines in a photo, sorted into the
//! families that should be upright and level, and where each family's
//! lines meet (its vanishing point). Photonamous' Perspective Auto reads
//! the photo's layer at a small size (`commands::develop::detect_perspective_lines`)
//! and solves the vanishing points into its sliders with the same solver
//! its drawn guides use (`apps/photonamous/src/engine/perspective.ts`).
//!
//! The steps, all on the CPU:
//! 1. [`luminance`]: one channel, scaled so the brightest tones are near 1,
//!    and gamma encoded when the layer holds linear values, so an edge in
//!    the shadows counts about as one in the highlights. Pixels that are not
//!    wholly opaque (the outside of a picture already turned or corrected)
//!    are left out, so the picture's own border is never taken for a line.
//! 2. [`detect_segments`]: line segments grown from the gradient, as the
//!    line segment detector of von Gioi et al. does it: the picture smoothed
//!    a little, pixels whose gradient stands above the picture's own texture
//!    taken strongest first, each region grown over the neighbours whose
//!    level-line angle is within [`ANGLE_TOLERANCE`] of the region's. A
//!    region is kept only when its ridge (the pixels along its strongest
//!    axis) is long and unbroken; the segment is then placed again to a
//!    fraction of a pixel, on the gradient's peak across it at every step.
//! 3. [`family_of`]: within [`FAMILY_TOLERANCE_DEG`] of upright or of level.
//! 4. [`fit_vanishing_point`]: candidates where pairs of segments meet
//!    (RANSAC), each scored by the segments that point at it within an angle
//!    their own length allows, a segment counting its length up to a cap
//!    (MSAC). The best is refined on all the segments together by robust
//!    least squares on their angles, which handles a point at infinity
//!    (parallel lines) as well as a near one, and gives a long line that
//!    leans on its own (a pole, a person) little say. The leans this point
//!    gives at either edge are measured again on resamples of the agreeing
//!    segments (a bootstrap): how precisely the photo fixes them. And the
//!    segments are counted as distinct lines, since a cable in pieces is
//!    one line, and two lines meet somewhere whatever they are. A family
//!    whose lines all lie along one line says nothing about where they
//!    meet: it is reported as parallel, with no spread.
//!
//! Whether to use the result is the host's decision, made from those
//! numbers (Photonamous: `apps/photonamous/src/engine/perspective-auto.ts`).
//! `tests/perspective_lines.rs` measures the whole on randomized synthetic
//! buildings, already upright buildings and pictures without structure,
//! with that decision.
//!
//! Coordinates are centred and normalized as perspective.ts has them: a
//! pixel position p is `u = (p − c) / R`, c the image's centre and R its
//! half-diagonal, so a result does not depend on the size it was measured
//! at. A vanishing point is homogeneous `(x, y, w)`, of unit length with
//! `w ≥ 0`: `(x, y) / w` when w > 0, the direction `(x, y)` at infinity
//! when w = 0.

use std::f64::consts::PI;

/// The long edge the layer is read at.
pub const DETECT_EDGE: u32 = 1024;
/// Floats each family takes in [`detect`]'s result: found (0 or 1), the
/// vanishing point x, y, w, the number of segments that agree with it,
/// their length in half-diagonals (support), that length's share of the
/// family's, their spread across the family's direction in half-diagonals,
/// the family's mean direction x, y (a unit vector), then the lean at
/// either edge ([`VanishingFit::leans`], degrees), how precisely each is
/// known ([`VanishingFit::lean_sigmas`], degrees), and how many distinct
/// lines the agreeing segments lie on ([`VanishingFit::lines`]).
pub const FAMILY_LEN: usize = 15;
/// [`detect`]'s result: the number of segments found, then the upright
/// family and the level family, [`FAMILY_LEN`] each.
pub const RESULT_LEN: usize = 1 + 2 * FAMILY_LEN;

/// The gradient magnitude (luminance per pixel, white ≈ 1) below which a
/// pixel is no part of an edge: LSD's 2/255 over sin(22.5°).
pub const MAG_THRESHOLD: f32 = 0.02;
/// Times the median gradient a pixel's must exceed to be part of an edge.
pub const NOISE_FACTOR: f32 = 3.0;
/// The Gaussian the picture is smoothed with before its gradient, pixels.
const SMOOTH_SIGMA: f32 = 0.8;
/// How far a pixel's level-line angle may be from its region's.
pub const ANGLE_TOLERANCE: f64 = PI / 8.0;
/// Pixels either side of a region's axis that are its edge's ridge.
const RIDGE_HALF_WIDTH: f64 = 1.5;
/// Pixels at each end of a segment left out of its sub-pixel fit.
const END_TRIM: f64 = 2.0;
/// Fewest pixels a region needs to be measured at all.
const MIN_REGION: usize = 8;
/// Shortest segment kept, as a share of the image's diagonal (and at least
/// [`MIN_LENGTH_PX`]): shorter edges give too poor a direction.
const MIN_LENGTH_SHARE: f64 = 0.015;
const MIN_LENGTH_PX: f64 = 10.0;
/// How far from upright or level a segment may lean to belong to that family.
pub const FAMILY_TOLERANCE_DEG: f64 = 30.0;
/// The longest segments of a family the fit looks at.
const MAX_FAMILY_SEGMENTS: usize = 300;
/// Pairs tried at most; fewer segments try every pair.
const MAX_HYPOTHESES: usize = 2000;
/// A family whose agreeing segments spread across less than this (in
/// half-diagonals) lie along one line: reported as parallel.
const DEGENERATE_SPREAD: f64 = 0.02;
/// Where the leans are measured: this share of the way from the centre to
/// either edge, across the family's axis.
pub const LEAN_AT: f64 = 0.8;
/// The most length one segment counts for in a candidate's score, half-diagonals.
const SCORE_CAP: f64 = 0.15;
/// How many of its own precisions a segment may be off before the fit
/// weighs it less (the Cauchy weight's scale).
const ROBUST_SIGMAS: f64 = 2.0;
/// Segments within this angle of a line, degrees, and this far from it
/// (half-diagonals), are pieces of that line.
const SAME_LINE_DEG: f64 = 1.5;
const SAME_LINE_OFFSET: f64 = 0.01;
/// Resamples of the agreeing segments the precision is measured from.
const BOOTSTRAP: usize = 48;

/// A line segment in pixels of the image it was found in.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Segment {
    pub a: [f64; 2],
    pub b: [f64; 2],
}

impl Segment {
    pub fn length(&self) -> f64 {
        (self.b[0] - self.a[0]).hypot(self.b[1] - self.a[1])
    }
}

/// The two families.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Family {
    /// Lines that should be upright.
    Vertical,
    /// Lines that should be level.
    Horizontal,
}

/// One channel to find edges in, `width × height` from RGBA f32, NaN where
/// the pixel is not wholly opaque. `linear` for a layer that holds linear
/// values (a RAW photo's camera RGB), which are gamma encoded after the
/// scaling; any other is taken as it is. Scaled so the 99th percentile is 1.
pub fn luminance(rgba: &[f32], width: usize, height: usize, linear: bool) -> Vec<f32> {
    let n = width * height;
    let mut out = vec![f32::NAN; n];
    for (i, px) in rgba.chunks_exact(4).take(n).enumerate() {
        let [r, g, b, a] = [px[0], px[1], px[2], px[3]];
        if !(a >= 0.995) || ![r, g, b].iter().all(|v| v.is_finite()) {
            continue;
        }
        out[i] = (0.25 * r + 0.5 * g + 0.25 * b).max(0.0);
    }
    let mut sample: Vec<f32> = out.iter().copied().filter(|v| v.is_finite()).collect();
    if sample.is_empty() {
        return out;
    }
    let k = ((sample.len() - 1) as f64 * 0.99).round() as usize;
    let (_, top, _) = sample.select_nth_unstable_by(k, |a, b| a.total_cmp(b));
    let top = *top;
    let scale = if top > 1e-6 { 1.0 / top } else { 1.0 };
    for v in out.iter_mut().filter(|v| v.is_finite()) {
        let s = *v * scale;
        *v = if linear { s.powf(1.0 / 2.2) } else { s };
    }
    out
}

/// The gradient of `lum` (Sobel, per pixel): magnitude, and the level-line
/// angle (along the edge, the gradient turned a quarter), 0 where a pixel
/// of the 3 × 3 is left out or at the border.
fn gradient(lum: &[f32], width: usize, height: usize) -> (Vec<f32>, Vec<f32>) {
    let mut mag = vec![0f32; width * height];
    let mut angle = vec![0f32; width * height];
    if width < 3 || height < 3 {
        return (mag, angle);
    }
    for y in 1..height - 1 {
        for x in 1..width - 1 {
            let at = |dx: isize, dy: isize| lum[(y as isize + dy) as usize * width + (x as isize + dx) as usize];
            let p = [at(-1, -1), at(0, -1), at(1, -1), at(-1, 0), at(1, 0), at(-1, 1), at(0, 1), at(1, 1)];
            if p.iter().any(|v| !v.is_finite()) {
                continue;
            }
            let gx = ((p[2] + 2.0 * p[4] + p[7]) - (p[0] + 2.0 * p[3] + p[5])) / 8.0;
            let gy = ((p[5] + 2.0 * p[6] + p[7]) - (p[0] + 2.0 * p[1] + p[2])) / 8.0;
            let i = y * width + x;
            mag[i] = gx.hypot(gy);
            angle[i] = gx.atan2(-gy);
        }
    }
    (mag, angle)
}

/// `a − b` wrapped to −π..π.
fn angle_diff(a: f64, b: f64) -> f64 {
    let mut d = a - b;
    while d > PI {
        d -= 2.0 * PI;
    }
    while d < -PI {
        d += 2.0 * PI;
    }
    d
}

/// `lum` smoothed by a Gaussian of [`SMOOTH_SIGMA`] pixels, NaN wherever
/// the kernel meets a pixel that is left out.
fn smooth(lum: &[f32], width: usize, height: usize) -> Vec<f32> {
    let k: Vec<f32> = (-2..=2).map(|i: i32| (-((i * i) as f32) / (2.0 * SMOOTH_SIGMA * SMOOTH_SIGMA)).exp()).collect();
    let sum: f32 = k.iter().sum();
    let k: Vec<f32> = k.iter().map(|v| v / sum).collect();
    let pass = |src: &[f32], horizontal: bool| -> Vec<f32> {
        let mut out = vec![f32::NAN; width * height];
        for y in 0..height {
            for x in 0..width {
                let mut acc = 0.0;
                for (j, w) in k.iter().enumerate() {
                    let d = j as isize - 2;
                    let (sx, sy) = if horizontal { (x as isize + d, y as isize) } else { (x as isize, y as isize + d) };
                    let (sx, sy) = (sx.clamp(0, width as isize - 1) as usize, sy.clamp(0, height as isize - 1) as usize);
                    acc += w * src[sy * width + sx];
                }
                out[y * width + x] = acc;
            }
        }
        out
    };
    pass(&pass(lum, true), false)
}

/// The straight edges of `lum` (from [`luminance`]), in its pixels. The
/// picture is smoothed a little first, and the gradient threshold rises
/// with the picture's own texture and noise (a multiple of the median
/// gradient), so a brick wall or a noisy sky does not fill the regions of
/// the edges on it with pixels that point anywhere.
pub fn detect_segments(lum: &[f32], width: usize, height: usize) -> Vec<Segment> {
    let smoothed = smooth(lum, width, height);
    let (mag, angle) = gradient(&smoothed, width, height);
    let max = mag.iter().copied().fold(0f32, f32::max);
    let mut valid: Vec<f32> = mag.iter().copied().filter(|&m| m > 0.0).collect();
    let median = if valid.is_empty() {
        0.0
    } else {
        let k = valid.len() / 2;
        *valid.select_nth_unstable_by(k, |a, b| a.total_cmp(b)).1
    };
    let threshold = MAG_THRESHOLD.max(NOISE_FACTOR * median);
    if !(max > threshold) {
        return Vec::new();
    }
    // Pixels strongest first: binned, as LSD's pseudo-ordering.
    const BINS: usize = 1024;
    let mut bins: Vec<Vec<u32>> = vec![Vec::new(); BINS];
    for (i, &m) in mag.iter().enumerate() {
        if m > threshold {
            let b = (((m / max) * (BINS - 1) as f32) as usize).min(BINS - 1);
            bins[b].push(i as u32);
        }
    }
    let min_length = (MIN_LENGTH_SHARE * (width as f64).hypot(height as f64)).max(MIN_LENGTH_PX);
    let mut used = vec![false; width * height];
    let mut region: Vec<u32> = Vec::new();
    let mut segments = Vec::new();
    for bin in bins.iter().rev() {
        for &seed in bin {
            if used[seed as usize] {
                continue;
            }
            grow(seed, &mag, &angle, threshold, width, height, &mut used, &mut region);
            if let Some(s) = region_segment(&region, &mag, &angle, width, min_length) {
                segments.push(s);
            }
        }
    }
    segments
}

/// The region grown from `seed` into `region`: neighbours (8-connected) not
/// yet used, above the threshold, whose angle is within the tolerance of
/// the region's mean angle as it grows.
#[allow(clippy::too_many_arguments)]
fn grow(seed: u32, mag: &[f32], angle: &[f32], threshold: f32, width: usize, height: usize, used: &mut [bool], region: &mut Vec<u32>) {
    region.clear();
    region.push(seed);
    used[seed as usize] = true;
    let a0 = angle[seed as usize] as f64;
    let (mut sx, mut sy) = (a0.cos(), a0.sin());
    let mut mean = a0;
    let mut i = 0;
    while i < region.len() {
        let p = region[i] as usize;
        i += 1;
        let (px, py) = ((p % width) as isize, (p / width) as isize);
        for dy in -1..=1isize {
            for dx in -1..=1isize {
                let (nx, ny) = (px + dx, py + dy);
                if nx < 0 || ny < 0 || nx >= width as isize || ny >= height as isize {
                    continue;
                }
                let q = ny as usize * width + nx as usize;
                if used[q] || !(mag[q] > threshold) {
                    continue;
                }
                let a = angle[q] as f64;
                if angle_diff(a, mean).abs() > ANGLE_TOLERANCE {
                    continue;
                }
                used[q] = true;
                region.push(q as u32);
                sx += a.cos();
                sy += a.sin();
                mean = sy.atan2(sx);
            }
        }
    }
}

/// The line through `pixels`, weighted by squared magnitude (so the edge's
/// ridge, not what grew round it, decides): its centre and direction.
fn weighted_axis(pixels: &[u32], mag: &[f32], width: usize) -> Option<([f64; 2], [f64; 2])> {
    let pos = |p: u32| ((p as usize % width) as f64 + 0.5, (p as usize / width) as f64 + 0.5);
    let (mut sw, mut cx, mut cy) = (0.0, 0.0, 0.0);
    for &p in pixels {
        let m = mag[p as usize] as f64;
        let w = m * m;
        let (x, y) = pos(p);
        sw += w;
        cx += w * x;
        cy += w * y;
    }
    if !(sw > 0.0) {
        return None;
    }
    cx /= sw;
    cy /= sw;
    let (mut ixx, mut iyy, mut ixy) = (0.0, 0.0, 0.0);
    for &p in pixels {
        let m = mag[p as usize] as f64;
        let w = m * m;
        let (x, y) = pos(p);
        ixx += w * (x - cx) * (x - cx);
        iyy += w * (y - cy) * (y - cy);
        ixy += w * (x - cx) * (y - cy);
    }
    let theta = 0.5 * (2.0 * ixy).atan2(ixx - iyy);
    Some(([cx, cy], [theta.cos(), theta.sin()]))
}

/// A region as a segment, or None when it is not a straight edge. Its axis
/// (`weighted_axis`) must run along the region's level-line angle; the
/// pixels within [`RIDGE_HALF_WIDTH`] of it are the edge's ridge, which
/// gives the segment again, and must be at least `min_length` long and
/// continuous along it (a texture that grew round an edge, or a curve that
/// leaves the band, falls away here).
fn region_segment(region: &[u32], mag: &[f32], angle: &[f32], width: usize, min_length: f64) -> Option<Segment> {
    if region.len() < MIN_REGION {
        return None;
    }
    let pos = |p: u32| ((p as usize % width) as f64 + 0.5, (p as usize / width) as f64 + 0.5);
    let (ax, ay) = region.iter().fold((0.0, 0.0), |(x, y), &p| {
        let a = angle[p as usize] as f64;
        (x + a.cos(), y + a.sin())
    });
    let ([cx, cy], [dx, dy]) = weighted_axis(region, mag, width)?;
    let along = ax.hypot(ay);
    if !(along > 0.0) || (dx * ax + dy * ay).abs() / along < ANGLE_TOLERANCE.cos() {
        return None;
    }
    let ridge: Vec<u32> = region
        .iter()
        .copied()
        .filter(|&p| {
            let (x, y) = pos(p);
            (-(x - cx) * dy + (y - cy) * dx).abs() <= RIDGE_HALF_WIDTH
        })
        .collect();
    if ridge.len() < MIN_REGION {
        return None;
    }
    let ([cx, cy], [dx, dy]) = weighted_axis(&ridge, mag, width)?;
    let (mut lmin, mut lmax) = (f64::MAX, f64::MIN);
    let mut steps: Vec<i64> = Vec::with_capacity(ridge.len());
    for &p in &ridge {
        let (x, y) = pos(p);
        let l = (x - cx) * dx + (y - cy) * dy;
        lmin = lmin.min(l);
        lmax = lmax.max(l);
        steps.push(l.floor() as i64);
    }
    let length = lmax - lmin;
    if length < min_length {
        return None;
    }
    // Continuous: the ridge covers nearly every pixel step along its length.
    steps.sort_unstable();
    steps.dedup();
    if (steps.len() as f64) < 0.8 * length {
        return None;
    }
    let rough = Segment { a: [cx + dx * lmin, cy + dy * lmin], b: [cx + dx * lmax, cy + dy * lmax] };
    Some(subpixel(&rough, mag, width, mag.len() / width).unwrap_or(rough))
}

/// `mag` at a continuous position (pixel i's centre is i + 0.5), bilinear, 0 outside.
fn sample(mag: &[f32], width: usize, height: usize, x: f64, y: f64) -> f64 {
    let (fx, fy) = (x - 0.5, y - 0.5);
    if fx < 0.0 || fy < 0.0 || fx >= (width - 1) as f64 || fy >= (height - 1) as f64 {
        return 0.0;
    }
    let (ix, iy) = (fx as usize, fy as usize);
    let (tx, ty) = (fx - ix as f64, fy - iy as f64);
    let at = |x: usize, y: usize| mag[y * width + x] as f64;
    let top = at(ix, iy) * (1.0 - tx) + at(ix + 1, iy) * tx;
    let bottom = at(ix, iy + 1) * (1.0 - tx) + at(ix + 1, iy + 1) * tx;
    top * (1.0 - ty) + bottom * ty
}

/// The segment again from its edge's sub-pixel position: at each pixel
/// step along it (leaving [`END_TRIM`] pixels at each end, where a corner
/// turns the gradient), the gradient magnitude's peak across it, found
/// among five samples and placed between them by a parabola, then the line
/// through those peaks by weighted total least squares. None when too few
/// steps have a clear peak.
fn subpixel(rough: &Segment, mag: &[f32], width: usize, height: usize) -> Option<Segment> {
    let length = rough.length();
    let (dx, dy) = ((rough.b[0] - rough.a[0]) / length, (rough.b[1] - rough.a[1]) / length);
    let (nx, ny) = (-dy, dx);
    let mut points: Vec<(f64, f64, f64)> = Vec::new();
    let mut t = END_TRIM;
    while t <= length - END_TRIM {
        let (px, py) = (rough.a[0] + dx * t, rough.a[1] + dy * t);
        let m: Vec<f64> = (-2..=2).map(|o| sample(mag, width, height, px + nx * o as f64, py + ny * o as f64)).collect();
        let k = (0..5).max_by(|&i, &j| m[i].total_cmp(&m[j])).unwrap_or(2);
        if (1..4).contains(&k) {
            let den = m[k - 1] - 2.0 * m[k] + m[k + 1];
            let delta = if den < 0.0 { (0.5 * (m[k - 1] - m[k + 1]) / den).clamp(-0.5, 0.5) } else { 0.0 };
            let off = k as f64 - 2.0 + delta;
            points.push((px + nx * off, py + ny * off, m[k]));
        }
        t += 1.0;
    }
    if (points.len() as f64) < 0.6 * (length - 2.0 * END_TRIM) || points.len() < 4 {
        return None;
    }
    let sw: f64 = points.iter().map(|p| p.2).sum();
    let cx = points.iter().map(|p| p.2 * p.0).sum::<f64>() / sw;
    let cy = points.iter().map(|p| p.2 * p.1).sum::<f64>() / sw;
    let (mut ixx, mut iyy, mut ixy) = (0.0, 0.0, 0.0);
    for &(x, y, w) in &points {
        ixx += w * (x - cx) * (x - cx);
        iyy += w * (y - cy) * (y - cy);
        ixy += w * (x - cx) * (y - cy);
    }
    let theta = 0.5 * (2.0 * ixy).atan2(ixx - iyy);
    let (mut ex, mut ey) = (theta.cos(), theta.sin());
    if ex * dx + ey * dy < 0.0 {
        ex = -ex;
        ey = -ey;
    }
    // The ends where the rough segment's were, on the refined line.
    let along = |p: [f64; 2]| (p[0] - cx) * ex + (p[1] - cy) * ey;
    let (ta, tb) = (along(rough.a), along(rough.b));
    Some(Segment { a: [cx + ex * ta, cy + ey * ta], b: [cx + ex * tb, cy + ey * tb] })
}

/// The family a segment belongs to, if any.
pub fn family_of(s: &Segment) -> Option<Family> {
    let len = s.length();
    if !(len > 0.0) {
        return None;
    }
    let limit = FAMILY_TOLERANCE_DEG.to_radians().cos();
    if (s.b[1] - s.a[1]).abs() / len >= limit {
        Some(Family::Vertical)
    } else if (s.b[0] - s.a[0]).abs() / len >= limit {
        Some(Family::Horizontal)
    } else {
        None
    }
}

/// Where a family's lines meet, and how well that is known.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VanishingFit {
    /// Homogeneous, centred and normalized, of unit length, w ≥ 0.
    pub point: [f64; 3],
    /// Segments that agree with it.
    pub count: usize,
    /// Their length, in half-diagonals.
    pub support: f64,
    /// Their length's share of the family's.
    pub share: f64,
    /// How far apart they lie across the family's direction, in
    /// half-diagonals (the 10th to the 90th percentile by length): near 0
    /// when they lie along one line, which fixes their direction but not
    /// where they meet.
    pub spread: f64,
    /// Their mean direction (unit), length weighted.
    pub direction: [f64; 2],
    /// How far a line of the family leans from its axis (upright or level)
    /// at [`LEAN_AT`] of the way to either edge across it (left then right
    /// for the upright family, top then bottom for the level one), degrees,
    /// clockwise on screen: what a correction would have to undo there.
    pub leans: [f64; 2],
    /// The standard deviation of each lean over resamples of the agreeing
    /// segments (a bootstrap), degrees: how precisely the photo fixes it.
    pub lean_sigmas: [f64; 2],
    /// How many distinct lines the agreeing segments lie on: a long line
    /// broken into pieces (a cable, a pole) is one. Two lines spanning the
    /// frame meet somewhere whatever they are; a building has many.
    pub lines: usize,
}

#[derive(Clone, Copy)]
struct Item {
    mid: [f64; 2],
    dir: [f64; 2],
    /// Length, half-diagonals.
    len: f64,
    /// The line through it, with (x, y) a unit normal.
    line: [f64; 3],
    /// The angle it may be off a candidate and still agree, radians.
    tol: f64,
    /// How precisely its own direction is known, radians: half a pixel at either end.
    sigma: f64,
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

fn unit3(v: [f64; 3]) -> Option<[f64; 3]> {
    let n = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if !(n > 1e-12) || !n.is_finite() {
        return None;
    }
    Some([v[0] / n, v[1] / n, v[2] / n])
}

/// The angle between a segment and the line from its middle to `v`, 0..π/2.
fn angle_off(item: &Item, v: [f64; 3]) -> f64 {
    let tx = v[0] - v[2] * item.mid[0];
    let ty = v[1] - v[2] * item.mid[1];
    let t = tx.hypot(ty);
    if !(t > 1e-12) {
        return PI / 2.0;
    }
    ((item.dir[0] * ty - item.dir[1] * tx).abs() / t).min(1.0).asin()
}

/// How well a candidate agrees with the segments: each that points at it
/// within its tolerance counts its length, up to [`SCORE_CAP`], less the
/// square of how far off it is (MSAC). The cap keeps one long line (a pole,
/// a cable) from outvoting many short edges that agree with each other.
fn score(items: &[Item], v: [f64; 3]) -> f64 {
    items
        .iter()
        .map(|it| {
            let e = angle_off(it, v) / it.tol;
            if e < 1.0 { it.len.min(SCORE_CAP) * (1.0 - e * e) } else { 0.0 }
        })
        .sum()
}

/// The eigenvector of the smallest eigenvalue of a symmetric 3 × 3 (Jacobi).
fn smallest_eigenvector(m: [[f64; 3]; 3]) -> [f64; 3] {
    let mut a = m;
    let mut v = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    for _ in 0..50 {
        let off = a[0][1].abs() + a[0][2].abs() + a[1][2].abs();
        if off < 1e-15 {
            break;
        }
        for (p, q) in [(0, 1), (0, 2), (1, 2)] {
            if a[p][q].abs() < 1e-300 {
                continue;
            }
            let theta = (a[q][q] - a[p][p]) / (2.0 * a[p][q]);
            let t = theta.signum() / (theta.abs() + (theta * theta + 1.0).sqrt());
            let t = if theta == 0.0 { 1.0 } else { t };
            let c = 1.0 / (t * t + 1.0).sqrt();
            let s = t * c;
            for k in 0..3 {
                let (akp, akq) = (a[k][p], a[k][q]);
                a[k][p] = c * akp - s * akq;
                a[k][q] = s * akp + c * akq;
            }
            for k in 0..3 {
                let (apk, aqk) = (a[p][k], a[q][k]);
                a[p][k] = c * apk - s * aqk;
                a[q][k] = s * apk + c * aqk;
            }
            for row in v.iter_mut() {
                let (vp, vq) = (row[p], row[q]);
                row[p] = c * vp - s * vq;
                row[q] = s * vp + c * vq;
            }
        }
    }
    let k = (0..3).min_by(|&i, &j| a[i][i].total_cmp(&a[j][j])).unwrap_or(2);
    [v[0][k], v[1][k], v[2][k]]
}

/// The candidate refined by robust least squares on the agreeing segments'
/// angles: each line's algebraic distance to the point, divided by the
/// point's distance from the segment's middle (so it is the sine of the
/// angle off), minimized over unit points as the smallest eigenvector, over
/// and over with the weights renewed (IRLS). A segment's weight is its
/// length up to [`SCORE_CAP`], less the more it disagrees by many times
/// its own precision (Cauchy): a long line that leans a little, as a pole
/// or a person does, is precise, so its disagreement with the many short
/// edges of a facade shows, and it stops pulling the point to itself.
fn refine(items: &[Item], start: [f64; 3]) -> [f64; 3] {
    let mut v = start;
    for _ in 0..10 {
        let mut m = [[0.0; 3]; 3];
        let mut n = 0;
        for it in items {
            if angle_off(it, v) >= it.tol {
                continue;
            }
            let tx = v[0] - v[2] * it.mid[0];
            let ty = v[1] - v[2] * it.mid[1];
            let r = angle_off(it, v) / (ROBUST_SIGMAS * it.sigma);
            let w = it.len.min(SCORE_CAP) / (1.0 + r * r) / (tx * tx + ty * ty).max(1e-12);
            for (r, row) in m.iter_mut().enumerate() {
                for (c, cell) in row.iter_mut().enumerate() {
                    *cell += w * it.line[r] * it.line[c];
                }
            }
            n += 1;
        }
        if n < 2 {
            return v;
        }
        let next = smallest_eigenvector(m);
        let Some(next) = unit3(next) else { return v };
        // Keep the sign, so the score compares like with like.
        let dot = next[0] * v[0] + next[1] * v[1] + next[2] * v[2];
        v = if dot < 0.0 { [-next[0], -next[1], -next[2]] } else { next };
    }
    v
}

/// A small deterministic generator, so the same photo always gives the same answer.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// The length-weighted quantile `q` of `values` (value, weight).
fn weighted_quantile(values: &mut [(f64, f64)], q: f64) -> f64 {
    values.sort_by(|a, b| a.0.total_cmp(&b.0));
    let total: f64 = values.iter().map(|v| v.1).sum();
    let mut acc = 0.0;
    for &(v, w) in values.iter() {
        acc += w;
        if acc >= q * total {
            return v;
        }
    }
    values.last().map_or(0.0, |v| v.0)
}

/// The places, centred and normalized, where a family's leans are measured.
pub fn lean_places(family: Family, width: f64, height: f64) -> [[f64; 2]; 2] {
    let r = width.hypot(height) / 2.0;
    match family {
        Family::Vertical => {
            let x = LEAN_AT * width / (2.0 * r);
            [[-x, 0.0], [x, 0.0]]
        }
        Family::Horizontal => {
            let y = LEAN_AT * height / (2.0 * r);
            [[0.0, -y], [0.0, y]]
        }
    }
}

/// The lean, degrees clockwise on screen, from the family's axis of the
/// line through `place` toward the vanishing point `v`, in −90..90.
pub fn lean_of(v: [f64; 3], place: [f64; 2], family: Family) -> f64 {
    let tx = v[0] - v[2] * place[0];
    let ty = v[1] - v[2] * place[1];
    let axis = match family {
        Family::Vertical => 90.0,
        Family::Horizontal => 0.0,
    };
    let mut deg = ty.atan2(tx).to_degrees() - axis;
    while deg > 90.0 {
        deg -= 180.0;
    }
    while deg <= -90.0 {
        deg += 180.0;
    }
    deg
}

/// Where one family's segments meet (pixels of a `width × height` image),
/// or None for fewer than two segments.
pub fn fit_vanishing_point(segments: &[Segment], width: f64, height: f64, family: Family) -> Option<VanishingFit> {
    let r = width.hypot(height) / 2.0;
    if !(r > 0.0) {
        return None;
    }
    let (cx, cy) = (width / 2.0, height / 2.0);
    let mut items: Vec<Item> = segments
        .iter()
        .filter_map(|s| {
            let len_px = s.length();
            if !(len_px > 0.0) {
                return None;
            }
            let a = [(s.a[0] - cx) / r, (s.a[1] - cy) / r, 1.0];
            let b = [(s.b[0] - cx) / r, (s.b[1] - cy) / r, 1.0];
            let l = cross(a, b);
            let n = l[0].hypot(l[1]);
            let len = len_px / r;
            Some(Item {
                mid: [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0],
                dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
                len,
                line: [l[0] / n, l[1] / n, l[2] / n],
                tol: 1.5f64.atan2(len_px).clamp(0.4f64.to_radians(), 3f64.to_radians()),
                sigma: 0.5f64.atan2(len_px).max(0.05f64.to_radians()),
            })
        })
        .collect();
    if items.len() < 2 {
        return None;
    }
    items.sort_by(|a, b| b.len.total_cmp(&a.len));
    items.truncate(MAX_FAMILY_SEGMENTS);
    let family_length: f64 = items.iter().map(|it| it.len).sum();

    // The length-weighted mean direction, every segment turned to agree with the longest.
    let mean_dir = |set: &mut dyn Iterator<Item = &Item>| {
        let first = items[0].dir;
        let (mut sx, mut sy) = (0.0, 0.0);
        for it in set {
            let s = if it.dir[0] * first[0] + it.dir[1] * first[1] < 0.0 { -1.0 } else { 1.0 };
            sx += s * it.dir[0] * it.len;
            sy += s * it.dir[1] * it.len;
        }
        let n = sx.hypot(sy);
        if n > 0.0 { [sx / n, sy / n] } else { first }
    };

    let mut candidates: Vec<[f64; 3]> = Vec::new();
    let all = mean_dir(&mut items.iter());
    candidates.push([all[0], all[1], 0.0]);
    let n = items.len();
    if n * (n - 1) / 2 <= MAX_HYPOTHESES {
        for i in 0..n {
            for j in i + 1..n {
                if let Some(v) = unit3(cross(items[i].line, items[j].line)) {
                    candidates.push(v);
                }
            }
        }
    } else {
        // Pairs drawn by length, longer segments more often.
        let mut cumulative = Vec::with_capacity(n);
        let mut acc = 0.0;
        for it in &items {
            acc += it.len;
            cumulative.push(acc);
        }
        let mut rng = Rng(0x9E37_79B9_7F4A_7C15);
        let pick = |rng: &mut Rng| {
            let t = rng.next() * acc;
            cumulative.partition_point(|&c| c < t).min(n - 1)
        };
        for _ in 0..MAX_HYPOTHESES {
            let i = pick(&mut rng);
            let j = pick(&mut rng);
            if i == j {
                continue;
            }
            if let Some(v) = unit3(cross(items[i].line, items[j].line)) {
                candidates.push(v);
            }
        }
    }
    let mut best = candidates[0];
    let mut best_score = f64::MIN;
    for v in candidates {
        let s = score(&items, v);
        if s > best_score {
            best_score = s;
            best = v;
        }
    }
    let refined = refine(&items, best);
    // The refined point is the better estimate even where its score is a little lower: the score
    // rewards a pair that happens to meet where many edges' wide tolerances overlap. Only a refinement
    // that lost the candidate's support (it ran off to another family) is refused.
    let point = if score(&items, refined) >= 0.8 * best_score { refined } else { best };

    let inliers: Vec<&Item> = items.iter().filter(|it| angle_off(it, point) < it.tol).collect();
    if inliers.len() < 2 {
        return None;
    }
    let direction = mean_dir(&mut inliers.iter().copied());
    let normal = [-direction[1], direction[0]];
    let mut across: Vec<(f64, f64)> = inliers.iter().map(|it| (it.mid[0] * normal[0] + it.mid[1] * normal[1], it.len)).collect();
    let spread = weighted_quantile(&mut across, 0.9) - weighted_quantile(&mut across, 0.1);
    let support: f64 = inliers.iter().map(|it| it.len).sum();
    let is_degenerate = spread < DEGENERATE_SPREAD;
    let mut point = if is_degenerate { [direction[0], direction[1], 0.0] } else { point };
    if point[2] < 0.0 {
        point = [-point[0], -point[1], -point[2]];
    }
    let places = lean_places(family, width, height);
    let leans = places.map(|p| lean_of(point, p, family));

    // The precision: the fit again on resamples of the agreeing segments.
    let kept: Vec<Item> = inliers.iter().map(|it| **it).collect();
    let mut rng = Rng(0xD1B5_4A32_D192_ED03);
    let mut sums = [[0.0f64; 2]; 2];
    for _ in 0..BOOTSTRAP {
        let sample: Vec<Item> = (0..kept.len()).map(|_| kept[((rng.next() * kept.len() as f64) as usize).min(kept.len() - 1)]).collect();
        let v = if is_degenerate {
            let mut sx = 0.0;
            let mut sy = 0.0;
            for it in &sample {
                let s = if it.dir[0] * direction[0] + it.dir[1] * direction[1] < 0.0 { -1.0 } else { 1.0 };
                sx += s * it.dir[0] * it.len;
                sy += s * it.dir[1] * it.len;
            }
            [sx, sy, 0.0]
        } else {
            refine(&sample, point)
        };
        for (k, p) in places.iter().enumerate() {
            let d = lean_of(v, *p, family) - leans[k];
            sums[k][0] += d;
            sums[k][1] += d * d;
        }
    }
    let n = BOOTSTRAP as f64;
    let lean_sigmas = sums.map(|[s, s2]| (s2 / n - (s / n) * (s / n)).max(0.0).sqrt());
    Some(VanishingFit { point, count: inliers.len(), support, share: support / family_length, spread, direction, leans, lean_sigmas, lines: distinct_lines(&inliers) })
}

/// The number of distinct lines `items` lie on: longest first, each joins
/// the first line it continues (within [`SAME_LINE_DEG`] of its direction
/// and [`SAME_LINE_OFFSET`] of it), or starts one.
fn distinct_lines(items: &[&Item]) -> usize {
    let mut sorted: Vec<&Item> = items.to_vec();
    sorted.sort_by(|a, b| b.len.total_cmp(&a.len));
    let mut lines: Vec<&Item> = Vec::new();
    let cos = SAME_LINE_DEG.to_radians().cos();
    for it in sorted {
        let joins = lines.iter().any(|l| {
            let aligned = (l.dir[0] * it.dir[0] + l.dir[1] * it.dir[1]).abs() >= cos;
            let off = (l.line[0] * it.mid[0] + l.line[1] * it.mid[1] + l.line[2]).abs();
            aligned && off <= SAME_LINE_OFFSET
        });
        if !joins {
            lines.push(it);
        }
    }
    lines.len()
}

/// The whole detection on a layer read as RGBA f32 (`width × height`),
/// packed as [`RESULT_LEN`] floats: the number of segments found, then for
/// the upright family and the level family [`FAMILY_LEN`] floats each, all
/// zeros for a family with no fit (see [`FAMILY_LEN`] for the layout).
pub fn detect(rgba: &[f32], width: usize, height: usize, linear: bool) -> Vec<f32> {
    let mut out = vec![0f32; RESULT_LEN];
    if width < 16 || height < 16 || rgba.len() < width * height * 4 {
        return out;
    }
    let lum = luminance(rgba, width, height, linear);
    let segments = detect_segments(&lum, width, height);
    out[0] = segments.len() as f32;
    for (slot, family) in [Family::Vertical, Family::Horizontal].into_iter().enumerate() {
        let mine: Vec<Segment> = segments.iter().copied().filter(|s| family_of(s) == Some(family)).collect();
        let Some(fit) = fit_vanishing_point(&mine, width as f64, height as f64, family) else { continue };
        let at = 1 + slot * FAMILY_LEN;
        let values = [
            1.0,
            fit.point[0],
            fit.point[1],
            fit.point[2],
            fit.count as f64,
            fit.support,
            fit.share,
            fit.spread,
            fit.direction[0],
            fit.direction[1],
            fit.leans[0],
            fit.leans[1],
            fit.lean_sigmas[0],
            fit.lean_sigmas[1],
            fit.lines as f64,
        ];
        for (k, v) in values.into_iter().enumerate() {
            out[at + k] = v as f32;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_smallest_eigenvector_of_a_diagonal_matrix_is_its_axis() {
        let v = smallest_eigenvector([[3.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 2.0]]);
        assert!((v[1].abs() - 1.0).abs() < 1e-12, "{v:?}");
    }

    #[test]
    fn the_smallest_eigenvector_is_found_when_the_matrix_is_full() {
        // Lines through (0.2, −3): every one's algebraic distance to it is 0.
        let p = [0.2, -3.0, 1.0];
        let mut m = [[0.0; 3]; 3];
        for (dx, dy) in [(0.1, 1.0), (-0.3, 1.0), (0.5, 1.0)] {
            let l = cross(p, [p[0] + dx, p[1] + dy, 1.0]);
            for r in 0..3 {
                for c in 0..3 {
                    m[r][c] += l[r] * l[c];
                }
            }
        }
        let v = smallest_eigenvector(m);
        assert!((v[0] / v[2] - 0.2).abs() < 1e-9 && (v[1] / v[2] + 3.0).abs() < 1e-9, "{v:?}");
    }

    #[test]
    fn families_are_within_thirty_degrees_of_upright_or_level() {
        let seg = |deg: f64| {
            let t = deg.to_radians();
            Segment { a: [0.0, 0.0], b: [10.0 * t.cos(), 10.0 * t.sin()] }
        };
        assert_eq!(family_of(&seg(90.0)), Some(Family::Vertical));
        assert_eq!(family_of(&seg(-65.0)), Some(Family::Vertical));
        assert_eq!(family_of(&seg(0.0)), Some(Family::Horizontal));
        assert_eq!(family_of(&seg(170.0)), Some(Family::Horizontal));
        assert_eq!(family_of(&seg(45.0)), None);
    }

    #[test]
    fn exact_segments_meeting_at_a_point_give_that_point() {
        // Five segments pointing at (0.1, −2.5) in normalized coordinates of a 300 × 200 image.
        let (w, h) = (300.0, 200.0);
        let r = (w as f64).hypot(h) / 2.0;
        let vp = [0.1, -2.5];
        let segs: Vec<Segment> = [-0.6, -0.3, 0.0, 0.25, 0.55]
            .iter()
            .map(|&x0| {
                let a = [x0, 0.4];
                let t = 0.25;
                let b = [a[0] + t * (vp[0] - a[0]), a[1] + t * (vp[1] - a[1])];
                Segment { a: [a[0] * r + w / 2.0, a[1] * r + h / 2.0], b: [b[0] * r + w / 2.0, b[1] * r + h / 2.0] }
            })
            .collect();
        let fit = fit_vanishing_point(&segs, w, h, Family::Vertical).expect("a fit");
        assert_eq!(fit.count, 5);
        let p = fit.point;
        assert!((p[0] / p[2] - 0.1).abs() < 1e-6 && (p[1] / p[2] + 2.5).abs() < 1e-6, "{p:?}");
        assert!((fit.share - 1.0).abs() < 1e-12);
    }

    #[test]
    fn segments_along_one_line_are_parallel_with_no_spread() {
        let segs = [
            Segment { a: [10.0, 50.0], b: [60.0, 51.0] },
            Segment { a: [80.0, 51.4], b: [140.0, 52.6] },
            Segment { a: [150.0, 52.8], b: [190.0, 53.6] },
        ];
        let fit = fit_vanishing_point(&segs, 200.0, 100.0, Family::Horizontal).expect("a fit");
        assert_eq!(fit.point[2], 0.0);
        assert!(fit.spread < DEGENERATE_SPREAD);
        assert!((fit.point[1] / fit.point[0] - 0.02).abs() < 1e-3, "{:?}", fit.point);
    }
}
