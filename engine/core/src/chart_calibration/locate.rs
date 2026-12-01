//! Finding a ColorChecker in a picture without being told where it is.
//!
//! The search runs over a reduced picture (the RAW interface's binned
//! view), for a chart that faces the camera, upright or turned a quarter,
//! a half or three quarters: every patch pitch from `MIN_PITCH` pixels up
//! to what fits, in steps of 6 %, and every position a third of a pitch
//! apart.
//! Summed-area tables make each patch's mean and spread a few lookups, so
//! the whole search is millions of placements in about a second.
//!
//! A placement counts as the chart only if it looks like one in three ways,
//! cheapest first:
//!
//! 1. **The grey row** darkens from white to black, each step by at least
//!    15 % (8 % for the last, which flare lifts), white at least four times
//!    black: what the chart's greys do (their luminances are about 0.88,
//!    0.58, 0.36, 0.19, 0.09 and 0.03).
//! 2. **The greys agree on the light**: neutral 8 to 3.5 have the same
//!    colour, to 12 %.
//! 3. **The colours are the chart's**: white-balanced by those greys, the
//!    18 colour patches' log chromaticities, ln(R/G) and ln(B/G), correlate
//!    with the reference patches' seen through sRGB primaries (a stand-in
//!    for a camera's, whose RGB is like enough for a correlation).
//!
//! The score is that correlation less the patches' mean relative spread.
//! The best placement is then snapped (`snap`) in the reduced picture. The
//! answer carries the best score anywhere else (more than two pitches
//! away), so a caller can tell a clear find from a doubtful one.
//!
//! This was tested on synthetic scenes only (busy backgrounds, coloured
//! rectangles and a decoy grid with the chart's grey row and its colours in
//! the wrong order): the corners it finds must be checked on the preview.

use std::collections::HashMap;

use super::delta_e::lab_to_xyz;
use super::fit::WHITE;
use super::reference::{ChartReference, COLUMNS};
use super::snap::{snap, Picture};
use crate::colorimetry::mat_vec;
use crate::dng::camera_color::xyz_d50_to_linear_srgb;

/// The smallest patch pitch searched, in the picture's pixels.
pub const MIN_PITCH: f64 = 10.0;

/// Summed-area tables of R, G, B and (R + G + B)².
struct Integral {
    w: usize,
    sums: Vec<[f64; 4]>,
}

impl Integral {
    fn new(p: &Picture) -> Self {
        let (w, h) = (p.width as usize, p.height as usize);
        let mut sums = vec![[0.0; 4]; (w + 1) * (h + 1)];
        for y in 0..h {
            let mut row = [0.0; 4];
            for x in 0..w {
                let px = &p.rgba[(y * w + x) * 4..];
                let v = [0, 1, 2].map(|c| if px[c].is_finite() { f64::from(px[c]) } else { 0.0 });
                let l = v[0] + v[1] + v[2];
                for (k, add) in [v[0], v[1], v[2], l * l].into_iter().enumerate() {
                    row[k] += add;
                }
                let above = sums[y * (w + 1) + x + 1];
                sums[(y + 1) * (w + 1) + x + 1] = std::array::from_fn(|k| above[k] + row[k]);
            }
        }
        Integral { w: w + 1, sums }
    }

    /// Mean RGB and the variance of R + G + B over pixels `[x0, x1) × [y0, y1)`.
    fn stats(&self, x0: usize, y0: usize, x1: usize, y1: usize) -> ([f64; 3], f64) {
        let at = |x: usize, y: usize| self.sums[y * self.w + x];
        let (a, b, c, d) = (at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1));
        let n = ((x1 - x0) * (y1 - y0)) as f64;
        let s: [f64; 4] = std::array::from_fn(|k| (d[k] - b[k] - c[k] + a[k]) / n);
        let l = s[0] + s[1] + s[2];
        ([s[0], s[1], s[2]], (s[3] - l * l).max(0.0))
    }
}

/// The chart's directions in the picture for each quarter turn: a step
/// along a row (column + 1) and down a column (row + 1).
const TURNS: [([f64; 2], [f64; 2]); 4] = [([1.0, 0.0], [0.0, 1.0]), ([0.0, 1.0], [-1.0, 0.0]), ([-1.0, 0.0], [0.0, -1.0]), ([0.0, -1.0], [1.0, 0.0])];

/// A chart found.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Found {
    /// The corner patches' centres in the frame: dark skin, bluish green,
    /// black, white.
    pub corners: [[f64; 2]; 4],
    /// The best placement's score (see the module notes; at most 1).
    pub score: f64,
    /// The best score more than two pitches from it; `None` when nothing
    /// else looked like a chart at all.
    pub runner_up: Option<f64>,
}

struct Signature {
    /// ln(R/G), ln(B/G) of the 18 colour patches through sRGB primaries.
    colours: Vec<f64>,
}

impl Signature {
    fn new(chart: &ChartReference) -> Self {
        let to_srgb = xyz_d50_to_linear_srgb();
        let colours = chart.lab[..18]
            .iter()
            .flat_map(|lab| {
                let rgb = mat_vec(&to_srgb, &lab_to_xyz(*lab, WHITE)).map(|v| v.max(1e-3));
                [(rgb[0] / rgb[1]).ln(), (rgb[2] / rgb[1]).ln()]
            })
            .collect();
        Signature { colours }
    }
}

fn correlation(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len() as f64;
    let (ma, mb) = (a.iter().sum::<f64>() / n, b.iter().sum::<f64>() / n);
    let (mut sab, mut saa, mut sbb) = (0.0, 0.0, 0.0);
    for (x, y) in a.iter().zip(b) {
        sab += (x - ma) * (y - mb);
        saa += (x - ma) * (x - ma);
        sbb += (y - mb) * (y - mb);
    }
    if saa > 0.0 && sbb > 0.0 {
        sab / (saa * sbb).sqrt()
    } else {
        0.0
    }
}

/// The score of the chart with dark skin's centre at `origin` (picture
/// coordinates, pixel edges at whole numbers), pitch `p` and quarter turn
/// `turn`; `None` when it does not look like the chart.
fn score(integral: &Integral, size: (usize, usize), sig: &Signature, origin: [f64; 2], p: f64, turn: usize) -> Option<f64> {
    let (along, down) = TURNS[turn];
    let half = (0.25 * p).max(1.5);
    let stats = |i: usize| {
        let (col, row) = ((i % COLUMNS) as f64, (i / COLUMNS) as f64);
        let cx = origin[0] + p * (col * along[0] + row * down[0]);
        let cy = origin[1] + p * (col * along[1] + row * down[1]);
        let (x0, y0) = ((cx - half).round(), (cy - half).round());
        let (x1, y1) = ((cx + half).round(), (cy + half).round());
        if x0 < 0.0 || y0 < 0.0 || x1 > size.0 as f64 || y1 > size.1 as f64 || x1 <= x0 || y1 <= y0 {
            return None;
        }
        Some(integral.stats(x0 as usize, y0 as usize, x1 as usize, y1 as usize))
    };
    // 1. The grey row darkens in order.
    let mut greys = [([0.0; 3], 0.0); 6];
    for (k, g) in greys.iter_mut().enumerate() {
        *g = stats(18 + k)?;
    }
    let lum: [f64; 6] = greys.map(|g| g.0[0] + g.0[1] + g.0[2]);
    if !(lum[5] > 0.0 && lum[0] >= 4.0 * lum[5]) {
        return None;
    }
    for k in 0..5 {
        if lum[k] < lum[k + 1] * if k == 4 { 1.08 } else { 1.15 } {
            return None;
        }
    }
    // 2. The greys agree on the light.
    let ratios: Vec<[f64; 2]> = greys[1..5].iter().map(|g| [g.0[0] / g.0[1], g.0[2] / g.0[1]]).collect();
    let mean = [ratios.iter().map(|r| r[0]).sum::<f64>() / 4.0, ratios.iter().map(|r| r[1]).sum::<f64>() / 4.0];
    if !(mean[0] > 0.0 && mean[1] > 0.0) || ratios.iter().any(|r| (r[0] / mean[0] - 1.0).abs() > 0.12 || (r[1] / mean[1] - 1.0).abs() > 0.12) {
        return None;
    }
    // 3. The colours are the chart's.
    let floor = 1e-4 * lum[0];
    let mut colours = Vec::with_capacity(36);
    let mut spread = 0.0;
    for i in 0..18 {
        let (m, var) = stats(i)?;
        let l = m[0] + m[1] + m[2];
        spread += var.sqrt() / (l + 0.02 * lum[0]);
        let g = m[1].max(floor);
        colours.push((m[0].max(floor) / g / mean[0]).ln());
        colours.push((m[2].max(floor) / g / mean[1]).ln());
    }
    for (g, l) in greys.iter().zip(lum) {
        spread += g.1.sqrt() / (l + 0.02 * lum[0]);
    }
    Some(correlation(&colours, &sig.colours) - spread / 24.0)
}

/// Find the chart in `picture` (see the module notes); `None` when no
/// placement looks like it.
pub fn locate(picture: &Picture, chart: &ChartReference) -> Option<Found> {
    let integral = Integral::new(picture);
    let size = (picture.width as usize, picture.height as usize);
    let sig = Signature::new(chart);
    // The best placement in each 32-pixel cell of the chart's centre.
    let mut best_by_cell: HashMap<(i64, i64), (f64, [f64; 2], f64, usize)> = HashMap::new();
    let mut p = MIN_PITCH;
    let largest = (size.0.max(size.1) as f64 / 6.2).min(size.0.min(size.1) as f64 / 4.2);
    while p <= largest {
        let step = (p / 3.0).max(1.0);
        for turn in 0..4 {
            let (along, down) = TURNS[turn];
            // The chart's centre relative to dark skin's.
            let centre = [p * (2.5 * along[0] + 1.5 * down[0]), p * (2.5 * along[1] + 1.5 * down[1])];
            let mut y = 0.0;
            while y < size.1 as f64 {
                let mut x = 0.0;
                while x < size.0 as f64 {
                    if let Some(s) = score(&integral, size, &sig, [x, y], p, turn) {
                        let c = [x + centre[0], y + centre[1]];
                        let cell = ((c[0] / 32.0) as i64, (c[1] / 32.0) as i64);
                        let entry = best_by_cell.entry(cell).or_insert((f64::NEG_INFINITY, [x, y], p, turn));
                        if s > entry.0 {
                            *entry = (s, [x, y], p, turn);
                        }
                    }
                    x += step;
                }
                y += step;
            }
        }
        p *= 1.06;
    }
    let &(score_best, origin, p, turn) = best_by_cell.values().max_by(|a, b| a.0.total_cmp(&b.0))?;
    let (along, down) = TURNS[turn];
    let centre_of = |o: [f64; 2], p: f64, t: usize| {
        let (a, d) = TURNS[t];
        [o[0] + p * (2.5 * a[0] + 1.5 * d[0]), o[1] + p * (2.5 * a[1] + 1.5 * d[1])]
    };
    let best_centre = centre_of(origin, p, turn);
    let runner_up = best_by_cell
        .values()
        .filter(|(_, o, q, t)| {
            let c = centre_of(*o, *q, *t);
            (c[0] - best_centre[0]).hypot(c[1] - best_centre[1]) > 2.0 * p
        })
        .map(|v| v.0)
        .fold(None, |m: Option<f64>, s| Some(m.map_or(s, |m| m.max(s))));
    let at = |col: f64, row: f64| {
        let x = origin[0] + p * (col * along[0] + row * down[0]);
        let y = origin[1] + p * (col * along[1] + row * down[1]);
        [picture.origin[0] + x / picture.scale, picture.origin[1] + y / picture.scale]
    };
    let rough = [at(0.0, 0.0), at(5.0, 0.0), at(5.0, 3.0), at(0.0, 3.0)];
    let corners = snap(rough, picture).map_or(rough, |s| s.corners);
    Some(Found { corners, score: score_best, runner_up })
}
