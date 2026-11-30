//! Lens corrections from a real RAF's own tables (`raf::lens`, as the lens
//! pass's radial curves in `lopsy_core::lens`), checked against the picture
//! the camera itself made: the JPEG embedded in the file, which the camera
//! rendered with its lens corrected. What the tables mean was derived
//! internally from publicly available sources.
//!
//! For every RAF in `LOPSY_RAF_SAMPLES` (a clone of
//! `theseamusjames/sample-raf-images`) and, when it is set, every RAF in
//! `LOPSY_RAF_LENS_SAMPLES` (a larger folder of many bodies and lenses):
//!
//! - **Description.** When the file offers lens data, it is radial curves
//!   that the lens pass accepts, about the oriented frame's centre with the
//!   half-diagonal as radius.
//! - **Geometry.** The frame is rendered reduced (`render_binned_linear`)
//!   and resampled by `lens::lens_reference` onto the embedded JPEG's grid,
//!   reduced to about 1440 pixels on the long edge, once corrected with the
//!   file's whole model and once uncorrected. Each is block matched
//!   (normalized cross-correlation of luminance, to a fraction of a pixel)
//!   against the JPEG at a grid of points away from the centre, where the
//!   block has detail both ways and the match holds both ways.
//! - **Fall-off.** The extra gain the JPEG has over each render, by radius,
//!   fitted jointly with the JPEG's tone over blocks of the whole frame:
//!   `log2(render) = P(log2(jpeg)) − g(ρ)`, `P` a cubic and `g` even in ρ
//!   to the sixth power. Uncorrected, `g` is the fall-off the camera took
//!   out; corrected, it should be near 0.
//! - **Fringes.** Where the red and blue planes are against the green,
//!   radially, near the frame's edge, at full size, before and after the
//!   correction. The planes are made from the mosaic one colour at a time
//!   (a normalized Gaussian over that colour's samples), since a demosaiced
//!   render mixes green's detail into red and blue. Each colour is matched
//!   against green along the radius alone, before at the place in the frame
//!   that holds the detail the corrected picture shows. Printed, and
//!   asserted only not to get worse: a real lens's fringes vary from the
//!   camera's table.
//!
//! Every check fails the test for the public samples. For the larger
//! folder only the description and the geometry do; the fall-off and the
//! fringes are printed, with OUTSIDE and the amount where a public sample
//! would fail, and listed again at the end. A lens's real fringes and a
//! camera's own rendering vary more between bodies and lenses than the
//! public samples show, and that folder is for measuring them.
//!
//! Each file ends with one summary line, named by its camera model and its
//! place in the sorted folder. A file the decoder refuses is noted and
//! skipped. The files are not in this repository; without the variables
//! the test notes that and passes. Full-size files: `--release`.

use std::path::PathBuf;
use std::time::Instant;

use lopsy_core::area_resample::{fit_within, AreaScale, PixelRect};
use lopsy_core::lens::{self, LensCurves, LensDescription, LensPass, LensSettings};
use lopsy_core::raf::{self, RafRenderParams};
use lopsy_core::raw::{self, Prepared};

/// The comparison grid's long edge: the JPEG reduced to about this.
const COMPARISON_LONG_EDGE: u32 = 1440;

// Thresholds, measured on the public samples (seven frames from one 40 MP
// body with a 23 mm prime, one from a fixed-lens body) with a margin of
// about two.
/// The largest mean geometric offset, corrected, in full-size pixels. The
/// public samples: 0.18 to 0.46 on sharp frames, 1.03 and 1.21 on the two
/// shot wide open (much of each out of focus, where a match is soft).
const GEOMETRY_MEAN: f64 = 2.5;
/// With no distortion to correct, the largest mean offset is the larger of
/// [`GEOMETRY_MEAN`] and this many JPEG pixels (in full-size pixels): a
/// small JPEG cannot place a block more finely. Judged with at least
/// [`GEOMETRY_SAME_POINTS`] points.
const GEOMETRY_JPEG_PIXELS: f64 = 0.6;
const GEOMETRY_SAME_POINTS: usize = 40;
/// How far the corrected and uncorrected renders' mean offsets may differ
/// for a file that corrects no distortion, full-size pixels (0.13 on the
/// public sample).
const GEOMETRY_SAME: f64 = 0.5;
/// How many times smaller correcting must make the mean offset, when the
/// uncorrected one is above [`GEOMETRY_FLOOR`] (at least 13 on the public
/// samples).
const GEOMETRY_GAIN: f64 = 4.0;
const GEOMETRY_FLOOR: f64 = 3.0;
/// The largest extra gain, either way, the camera's picture may have over
/// the corrected render at radius 0.85 (the joint fit's `g_cor`), EV. The
/// public samples judged: 0.003 to 0.065, and 0.147 on one whose top is a
/// sky gradient.
const FALLOFF_LEFT: f64 = 0.3;
/// What share of the uncorrected render's extra gain (`g_unc`) at 0.85 the
/// correction may leave.
const FALLOFF_SHARE: f64 = 0.5;
/// The blocks the fall-off fit needs, in all and past radius 0.7.
const FALLOFF_BLOCKS: usize = 300;
const FALLOFF_OUTER_BLOCKS: usize = 60;
/// The fall-off the gain curve must correct at radius 0.85 to be judged, EV.
const FALLOFF_JUDGED: f64 = 0.2;
/// How much worse the fringes' mean absolute offset may get, in full-size
/// pixels.
const FRINGES_WORSE: f64 = 0.25;
/// The spread (standard deviation) of the uncorrected offsets past which a
/// frame's fringes are not judged, full-size pixels: colour fringes in out
/// of focus highlights (longitudinal, which no lateral table corrects)
/// scatter the points either way by pixels. 0.2 to 0.5 on the sharp public
/// samples, 1.5 on one shot wide open.
const FRINGES_SPREAD: f64 = 1.0;

fn files(var: &str, ext: &str) -> Option<Vec<PathBuf>> {
    let Some(dir) = std::env::var_os(var) else {
        println!("{var} is not set: skipped");
        return None;
    };
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    v.retain(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)));
    v.sort();
    Some(v)
}

fn srgb_to_linear(v: u8) -> f32 {
    let e = f32::from(v) / 255.0;
    if e <= 0.04045 {
        e / 12.92
    } else {
        ((e + 0.055) / 1.055).powf(2.4)
    }
}

/// Luminance of linear RGB (any white), for matching only.
fn luma(r: f32, g: f32, b: f32) -> f32 {
    0.25 * r + 0.5 * g + 0.25 * b
}

// ---- The frame's geometry: oriented points, affine maps, lens settings.

/// The stored image's point of a point of the image turned by
/// `orientation` (`ow × oh`, the turned size): the inverse of
/// `lens::orient_point`.
fn unorient(orientation: u16, ow: f64, oh: f64, p: [f64; 2]) -> [f64; 2] {
    let inverse = match orientation {
        6 => 8,
        8 => 6,
        o => o,
    };
    lens::orient_point(inverse, ow, oh, p)
}

/// Row-major 2 × 3 affine maps.
fn affine(m: &[f64; 6], p: [f64; 2]) -> [f64; 2] {
    [m[0] * p[0] + m[1] * p[1] + m[2], m[3] * p[0] + m[4] * p[1] + m[5]]
}

fn invert(m: &[f64; 6]) -> [f64; 6] {
    let det = m[0] * m[4] - m[1] * m[3];
    let (a, b, c, d) = (m[4] / det, -m[1] / det, -m[3] / det, m[0] / det);
    [a, b, -(a * m[2] + b * m[5]), c, d, -(c * m[2] + d * m[5])]
}

/// `a` after `b`.
fn compose(a: &[f64; 6], b: &[f64; 6]) -> [f64; 6] {
    [
        a[0] * b[0] + a[1] * b[3],
        a[0] * b[1] + a[1] * b[4],
        a[0] * b[2] + a[1] * b[5] + a[2],
        a[3] * b[0] + a[4] * b[3],
        a[3] * b[1] + a[4] * b[4],
        a[3] * b[2] + a[4] * b[5] + a[5],
    ]
}

/// A binned render's pixel (oriented, continuous) to the full-size
/// oriented frame's: binned pixel `i` of the stored frame covers full-size
/// pixels `[i·f, (i + 1)·f)`, and the rows and columns past the last whole
/// block are dropped before the turn, so the map is not a plain scale for
/// every orientation.
fn binned_to_full(p: &RafRenderParams, (obw, obh): (u32, u32), f: u32) -> [f64; 6] {
    let o = p.orientation;
    let (w, h) = (f64::from(p.width), f64::from(p.height));
    let at = |q: [f64; 2]| {
        let u = unorient(o, f64::from(obw), f64::from(obh), q);
        lens::orient_point(o, w, h, [u[0] * f64::from(f), u[1] * f64::from(f)])
    };
    let (o0, ox, oy) = (at([0.0, 0.0]), at([1.0, 0.0]), at([0.0, 1.0]));
    [ox[0] - o0[0], oy[0] - o0[0], o0[0], ox[1] - o0[1], oy[1] - o0[1], o0[1]]
}

/// The lens pass's settings for a source image of `size` whose pixel maps
/// to the full-size oriented frame by `to_full`, seen on a destination grid
/// whose pixel maps to the full-size frame by `dst_to_full`, with `curves`.
fn settings(lens: &LensDescription, to_full: &[f64; 6], size: (u32, u32), dst_to_full: &[f64; 6], curves: Option<LensCurves>) -> LensSettings {
    let (a, c, r) = (lens.axes, lens.centre, lens.radius);
    // Δ = axes · (full − centre) / radius.
    let full_to_lens = [a[0] / r, a[1] / r, -(a[0] * c[0] + a[1] * c[1]) / r, a[2] / r, a[3] / r, -(a[2] * c[0] + a[3] * c[1]) / r];
    let to_lens = compose(&full_to_lens, to_full);
    let t = compose(&invert(to_full), dst_to_full);
    LensSettings {
        to_source: [t[0], t[1], t[2], t[3], t[4], t[5], 0.0, 0.0, 1.0],
        to_lens,
        from_lens: invert(&to_lens),
        source_size: [f64::from(size.0), f64::from(size.1)],
        warp: None,
        falloff: None,
        gain_map: None,
        curves,
        distortion: 0.0,
        vignetting: 0.0,
        fringes: 0.0,
        encoded: false,
    }
}

const IDENTITY: [f64; 6] = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0];

// ---- Block matching.

/// Where the block of `a` (side `2·half + 1`) centred on pixel `at` is in
/// `b`, searched within `search` pixels of `at + guess`, to a fraction of a
/// pixel (a parabola through the peak each way): the offset and its
/// correlation, or `None` for a block with no texture or a peak on the
/// search's edge.
#[allow(clippy::too_many_arguments)]
fn find(a: &[f32], b: &[f32], w: i32, h: i32, at: [i32; 2], half: i32, search: i32, guess: [i32; 2]) -> Option<([f64; 2], f64)> {
    if at[0] - half < 0 || at[1] - half < 0 || at[0] + half >= w || at[1] + half >= h {
        return None;
    }
    let n = ((2 * half + 1) * (2 * half + 1)) as f64;
    let block: Vec<f64> = (-half..=half).flat_map(|dy| (-half..=half).map(move |dx| (dx, dy))).map(|(dx, dy)| f64::from(a[((at[1] + dy) * w + at[0] + dx) as usize])).collect();
    let mean = block.iter().sum::<f64>() / n;
    let var = block.iter().map(|v| (v - mean) * (v - mean)).sum::<f64>();
    if var / n < 1e-4 {
        return None;
    }
    let side = 2 * search + 1;
    let mut score = vec![f64::NEG_INFINITY; (side * side) as usize];
    for oy in -search..=search {
        for ox in -search..=search {
            let (cx, cy) = (at[0] + guess[0] + ox, at[1] + guess[1] + oy);
            if cx - half < 0 || cy - half < 0 || cx + half >= w || cy + half >= h {
                continue;
            }
            let (mut sb, mut sbb, mut sab) = (0.0, 0.0, 0.0);
            let mut k = 0;
            for dy in -half..=half {
                let row = ((cy + dy) * w + cx - half) as usize;
                for v in &b[row..row + (2 * half + 1) as usize] {
                    let v = f64::from(*v);
                    sb += v;
                    sbb += v * v;
                    sab += (block[k] - mean) * v;
                    k += 1;
                }
            }
            let vb = sbb - sb * sb / n;
            if vb > 0.0 {
                score[((oy + search) * side + ox + search) as usize] = sab / (var * vb).sqrt();
            }
        }
    }
    let best = (0..score.len()).max_by(|&i, &j| score[i].total_cmp(&score[j]))?;
    let (bx, by) = ((best as i32 % side), (best as i32 / side));
    if !score[best].is_finite() || bx == 0 || by == 0 || bx == side - 1 || by == side - 1 {
        return None;
    }
    let s = |x: i32, y: i32| score[(y * side + x) as usize];
    let peak = |m: f64, c: f64, p: f64| {
        let d = m - 2.0 * c + p;
        if d.is_finite() && d < 0.0 {
            (0.5 * (m - p) / d).clamp(-0.5, 0.5)
        } else {
            0.0
        }
    };
    let fx = peak(s(bx - 1, by), s(bx, by), s(bx + 1, by));
    let fy = peak(s(bx, by - 1), s(bx, by), s(bx, by + 1));
    Some(([f64::from(guess[0] + bx - search) + fx, f64::from(guess[1] + by - search) + fy], score[best]))
}

/// The correlation a block match needs to count.
const MATCH_SCORE: f64 = 0.85;

/// Whether the match of `a`'s block at `at` found at `at + offset` in `b`
/// holds the other way: `b`'s block there, found in `a`, comes back to
/// within half a pixel of `at`. A block with two places it could be (out of
/// focus, a repeated pattern) fails it.
fn mutual(a: &[f32], b: &[f32], w: i32, h: i32, at: [i32; 2], half: i32, offset: [f64; 2]) -> bool {
    let near = [offset[0].round() as i32, offset[1].round() as i32];
    let Some((back, _)) = find(b, a, w, h, [at[0] + near[0], at[1] + near[1]], half, 3, [-near[0], -near[1]]) else { return false };
    (back[0] + offset[0]).hypot(back[1] + offset[1]) < 0.5
}

/// Whether the block of `img` (side `2·half + 1`) centred on `at` has
/// detail both ways: the smaller eigenvalue of its gradients' structure
/// tensor at least [`TEXTURE_RATIO`] of the larger. A straight edge or a
/// smooth gradient matches equally well anywhere along itself, so its
/// offset along it means nothing.
fn two_way_texture(img: &[f32], w: i32, at: [i32; 2], half: i32) -> bool {
    let (mut xx, mut yy, mut xy) = (0.0f64, 0.0f64, 0.0f64);
    let v = |x: i32, y: i32| f64::from(img[(y * w + x) as usize]);
    for y in at[1] - half + 1..at[1] + half {
        for x in at[0] - half + 1..at[0] + half {
            let (gx, gy) = ((v(x + 1, y) - v(x - 1, y)) / 2.0, (v(x, y + 1) - v(x, y - 1)) / 2.0);
            xx += gx * gx;
            yy += gy * gy;
            xy += gx * gy;
        }
    }
    let (m, d) = ((xx + yy) / 2.0, ((xx - yy) * (xx - yy) / 4.0 + xy * xy).sqrt());
    m + d > 0.0 && (m - d) / (m + d) >= TEXTURE_RATIO
}

/// The structure tensor's smaller eigenvalue over its larger that a block
/// needs to be matched ([`two_way_texture`]).
const TEXTURE_RATIO: f64 = 0.2;

/// Mean and largest length of offsets.
fn stats(v: &[[f64; 2]]) -> (f64, f64) {
    let len: Vec<f64> = v.iter().map(|d| d[0].hypot(d[1])).collect();
    (len.iter().sum::<f64>() / len.len().max(1) as f64, len.iter().copied().fold(0.0, f64::max))
}

fn mean(v: &[f64]) -> f64 {
    v.iter().sum::<f64>() / v.len().max(1) as f64
}

// ---- Fall-off: the camera's tone and its extra gain, fitted jointly.

/// The radii at which the fitted gain is reported, frame half-diagonals.
/// Few blocks lie past 0.9, where the fit extrapolates.
const FALLOFF_RADII: [f64; 3] = [0.5, 0.7, 0.85];

/// One block of the comparison grid: the JPEG's and a render's mean linear
/// luminance, and the block's radius in frame half-diagonals.
struct Block {
    jpeg: f64,
    render: f64,
    radius: f64,
}

/// Linear luminance of linear sRGB.
fn luminance(p: [f32; 3]) -> f64 {
    0.2126 * f64::from(p[0]) + 0.7152 * f64::from(p[1]) + 0.0722 * f64::from(p[2])
}

/// The grid in `b × b` blocks, each with the JPEG's and the render's mean
/// luminance and its radius, leaving out a block with a clipped or near
/// black JPEG pixel or a near black render. `to_full` scales a grid pixel
/// to full-size frame pixels (x, y); the frame's half-diagonal is `half`.
fn luminance_blocks(jpeg: &[[f32; 3]], render: &[[f32; 3]], w: u32, h: u32, b: u32, to_full: [f64; 2], half: f64) -> Vec<Block> {
    let mut out = Vec::new();
    for by in 0..h / b {
        for bx in 0..w / b {
            let (mut sj, mut sr, mut ok) = (0.0, 0.0, true);
            for y in by * b..(by + 1) * b {
                for x in bx * b..(bx + 1) * b {
                    let (j, r) = (jpeg[(y * w + x) as usize], render[(y * w + x) as usize]);
                    if j.iter().any(|&v| v > 0.85) || luminance(j) < 0.002 {
                        ok = false;
                    }
                    sj += luminance(j);
                    sr += luminance(r);
                }
            }
            let n = f64::from(b * b);
            let (sj, sr) = (sj / n, sr / n);
            if !ok || sr < 1e-4 {
                continue;
            }
            let (x, y) = ((f64::from(bx * b) + f64::from(b) / 2.0 - f64::from(w) / 2.0) * to_full[0], (f64::from(by * b) + f64::from(b) / 2.0 - f64::from(h) / 2.0) * to_full[1]);
            out.push(Block { jpeg: sj, render: sr, radius: x.hypot(y) / half });
        }
    }
    out
}

/// Solve `a·x = b` (n × n, row-major) by Gaussian elimination with partial
/// pivoting.
fn solve(mut a: Vec<f64>, mut b: Vec<f64>) -> Option<Vec<f64>> {
    let n = b.len();
    for c in 0..n {
        let p = (c..n).max_by(|&i, &j| a[i * n + c].abs().total_cmp(&a[j * n + c].abs()))?;
        if a[p * n + c].abs() < 1e-300 {
            return None;
        }
        for k in 0..n {
            a.swap(c * n + k, p * n + k);
        }
        b.swap(c, p);
        for r in c + 1..n {
            let f = a[r * n + c] / a[c * n + c];
            for k in c..n {
                a[r * n + k] -= f * a[c * n + k];
            }
            b[r] -= f * b[c];
        }
    }
    let mut x = vec![0.0; n];
    for c in (0..n).rev() {
        x[c] = (b[c] - (c + 1..n).map(|k| a[c * n + k] * x[k]).sum::<f64>()) / a[c * n + c];
    }
    Some(x)
}

/// The camera's extra gain over a render, jointly with its tone: least
/// squares on `log2(render) = P(log2(jpeg)) − g(ρ)`, `P` a cubic in
/// `log2(jpeg)` less its mean and `g(ρ) = g1·ρ² + g2·ρ⁴ + g3·ρ⁶`, fitted
/// once, then again without the blocks more than three standard deviations
/// off. Returns `[g1, g2, g3]` (EV) and the residual's standard deviation.
fn gain_fit(blocks: &[Block]) -> Option<([f64; 3], f64)> {
    let mean_x = blocks.iter().map(|b| b.jpeg.log2()).sum::<f64>() / blocks.len() as f64;
    let row = |b: &Block| {
        let x = b.jpeg.log2() - mean_x;
        let r2 = b.radius * b.radius;
        [1.0, x, x * x, x * x * x, -r2, -r2 * r2, -r2 * r2 * r2]
    };
    let fit = |keep: &dyn Fn(usize) -> bool| -> Option<Vec<f64>> {
        let (mut ata, mut aty) = (vec![0.0; 49], vec![0.0; 7]);
        for (_, b) in blocks.iter().enumerate().filter(|(i, _)| keep(*i)) {
            let (r, y) = (row(b), b.render.log2());
            for p in 0..7 {
                aty[p] += r[p] * y;
                for q in 0..7 {
                    ata[p * 7 + q] += r[p] * r[q];
                }
            }
        }
        solve(ata, aty)
    };
    let residual = |c: &[f64], b: &Block| b.render.log2() - row(b).iter().zip(c).map(|(r, c)| r * c).sum::<f64>();
    let first = fit(&|_| true)?;
    let res: Vec<f64> = blocks.iter().map(|b| residual(&first, b)).collect();
    let sd = (res.iter().map(|r| r * r).sum::<f64>() / res.len() as f64).sqrt();
    let c = fit(&|i| res[i].abs() <= 3.0 * sd)?;
    let kept: Vec<f64> = blocks.iter().map(|b| residual(&c, b)).filter(|r| r.abs() <= 3.0 * sd).collect();
    Some(([c[4], c[5], c[6]], (kept.iter().map(|r| r * r).sum::<f64>() / kept.len().max(1) as f64).sqrt()))
}

/// `g(ρ)` of a fit.
fn gain_at(g: &[f64; 3], rho: f64) -> f64 {
    let r2 = rho * rho;
    g[0] * r2 + g[1] * r2 * r2 + g[2] * r2 * r2 * r2
}

// ---- Colour planes from the mosaic.

/// Gaussian radius and sigma of the planes' normalized convolution.
const PLANE_RADIUS: i64 = 4;
const PLANE_SIGMA: f64 = 1.6;

/// The colour filter's period and pattern, as the binned render reads it.
fn cfa_pattern(p: &RafRenderParams) -> (usize, Vec<u8>) {
    if p.is_xtrans && p.cfa.len() == 36 {
        (6, p.cfa.clone())
    } else {
        (2, p.cfa.iter().take(4).copied().collect())
    }
}

/// The red, green and blue planes of the oriented frame's rectangle
/// `[x0, y0, x1, y1)` (inside the frame), as RGBA (alpha 1): each colour
/// from that colour's mosaic samples alone, by a normalized Gaussian.
fn colour_planes(mosaic: &[f32], p: &RafRenderParams, rect: [i64; 4]) -> Vec<f32> {
    let o = p.orientation;
    let (w, h) = (i64::from(p.width), i64::from(p.height));
    let (ow, oh) = if (5..=8).contains(&o) { (h, w) } else { (w, h) };
    let a = unorient(o, ow as f64, oh as f64, [rect[0] as f64, rect[1] as f64]);
    let b = unorient(o, ow as f64, oh as f64, [rect[2] as f64, rect[3] as f64]);
    let (u0, v0, u1, v1) = (a[0].min(b[0]) as i64, a[1].min(b[1]) as i64, a[0].max(b[0]) as i64, a[1].max(b[1]) as i64);
    let (iw, ih) = ((u1 - u0) as usize, (v1 - v0) as usize);
    // The source, expanded by the radius and clipped to the frame.
    let (ey0, ey1) = ((v0 - PLANE_RADIUS).max(0), (v1 + PLANE_RADIUS).min(h));
    let eh = (ey1 - ey0) as usize;
    let (period, cfa) = cfa_pattern(p);
    let kernel: Vec<f64> = (-PLANE_RADIUS..=PLANE_RADIUS).map(|d| (-(d * d) as f64 / (2.0 * PLANE_SIGMA * PLANE_SIGMA)).exp()).collect();
    let mut out = vec![1.0f32; iw * ih * 4];
    for c in 0..3u8 {
        // Across: sums of value and of weight over this colour's samples.
        let mut across = vec![(0.0f64, 0.0f64); eh * iw];
        for y in 0..eh {
            let sy = ey0 + y as i64;
            for x in 0..iw {
                let cx = u0 + x as i64;
                let (mut num, mut den) = (0.0, 0.0);
                for (k, &g) in kernel.iter().enumerate() {
                    let sx = cx + k as i64 - PLANE_RADIUS;
                    if sx < 0 || sx >= w {
                        continue;
                    }
                    if cfa[(sy as usize % period) * period + sx as usize % period] % 3 == c {
                        num += g * f64::from(mosaic[(sy * w + sx) as usize]);
                        den += g;
                    }
                }
                across[y * iw + x] = (num, den);
            }
        }
        // Down.
        for y in 0..ih {
            let cy = v0 + y as i64;
            for x in 0..iw {
                let (mut num, mut den) = (0.0, 0.0);
                for (k, &g) in kernel.iter().enumerate() {
                    let sy = cy + k as i64 - PLANE_RADIUS;
                    if sy < ey0 || sy >= ey1 {
                        continue;
                    }
                    let (n, d) = across[(sy - ey0) as usize * iw + x];
                    num += g * n;
                    den += g * d;
                }
                out[(y * iw + x) * 4 + c as usize] = (num / den.max(1e-12)) as f32;
            }
        }
    }
    let (tw, th, turned) = lopsy_core::orientation::apply_exif_orientation(iw as u32, ih as u32, &out, o);
    assert_eq!((i64::from(tw), i64::from(th)), (rect[2] - rect[0], rect[3] - rect[1]), "the planes' rectangle did not turn onto the one asked for");
    turned
}

/// One channel of an RGBA image, encoded with a 1/2.2 power.
fn channel(rgba: &[f32], c: usize) -> Vec<f32> {
    rgba.chunks_exact(4).map(|p| p[c].max(0.0).powf(1.0 / 2.2)).collect()
}

/// The share of a block's gradient energy that lies along `u` (from its
/// structure tensor): 1 for an edge across the radius, 0 for one along it,
/// whose radial position a match cannot tell.
fn radial_share(img: &[f32], w: i32, at: [i32; 2], half: i32, u: [f64; 2]) -> f64 {
    let (mut along, mut all) = (0.0f64, 0.0f64);
    let v = |x: i32, y: i32| f64::from(img[(y * w + x) as usize]);
    for y in at[1] - half + 1..at[1] + half {
        for x in at[0] - half + 1..at[0] + half {
            let (gx, gy) = ((v(x + 1, y) - v(x - 1, y)) / 2.0, (v(x, y + 1) - v(x, y - 1)) / 2.0);
            let g = gx * u[0] + gy * u[1];
            along += g * g;
            all += gx * gx + gy * gy;
        }
    }
    if all > 0.0 { along / all } else { 0.0 }
}

/// The share of gradient energy across the radius a fringe point needs.
const RADIAL_SHARE: f64 = 0.4;

/// Bilinear sample of a `w`-wide plane at continuous pixel `(x, y)`, pixel
/// `i`'s centre at `i` (the caller keeps it inside).
fn bilinear(img: &[f32], w: i32, x: f64, y: f64) -> f64 {
    let (fx, fy) = (x.floor(), y.floor());
    let (tx, ty) = (x - fx, y - fy);
    let (ix, iy) = (fx as i32, fy as i32);
    let v = |x: i32, y: i32| f64::from(img[(y * w + x) as usize]);
    (v(ix, iy) * (1.0 - tx) + v(ix + 1, iy) * tx) * (1.0 - ty) + (v(ix, iy + 1) * (1.0 - tx) + v(ix + 1, iy + 1) * tx) * ty
}

/// Where the block of `a` centred on `at` (a square `w` a side) is in `b`
/// along the direction `u` alone, searched in whole pixels within `search`
/// and refined by a parabola through the peak: the offset along `u` and its
/// correlation, or `None` for a block with no texture or a peak on the
/// search's edge. A one-way search, so an edge measures its own offset
/// across itself and not a slide along it.
fn find_radial(a: &[f32], b: &[f32], w: i32, at: [i32; 2], half: i32, search: i32, u: [f64; 2]) -> Option<(f64, f64)> {
    let n = ((2 * half + 1) * (2 * half + 1)) as f64;
    let block: Vec<f64> = (-half..=half).flat_map(|dy| (-half..=half).map(move |dx| (dx, dy))).map(|(dx, dy)| f64::from(a[((at[1] + dy) * w + at[0] + dx) as usize])).collect();
    let mean = block.iter().sum::<f64>() / n;
    let var = block.iter().map(|v| (v - mean) * (v - mean)).sum::<f64>();
    if var / n < 1e-4 {
        return None;
    }
    let score: Vec<f64> = (-search..=search)
        .map(|t| {
            let (ox, oy) = (f64::from(t) * u[0], f64::from(t) * u[1]);
            let (mut sb, mut sbb, mut sab) = (0.0, 0.0, 0.0);
            let mut k = 0;
            for dy in -half..=half {
                for dx in -half..=half {
                    let v = bilinear(b, w, f64::from(at[0] + dx) + ox, f64::from(at[1] + dy) + oy);
                    sb += v;
                    sbb += v * v;
                    sab += (block[k] - mean) * v;
                    k += 1;
                }
            }
            let vb = sbb - sb * sb / n;
            if vb > 0.0 { sab / (var * vb).sqrt() } else { f64::NEG_INFINITY }
        })
        .collect();
    let best = (0..score.len()).max_by(|&i, &j| score[i].total_cmp(&score[j]))?;
    if best == 0 || best == score.len() - 1 || !score[best].is_finite() {
        return None;
    }
    let (m, c, p) = (score[best - 1], score[best], score[best + 1]);
    let d = m - 2.0 * c + p;
    let f = if d.is_finite() && d < 0.0 { (0.5 * (m - p) / d).clamp(-0.5, 0.5) } else { 0.0 };
    Some((best as f64 - f64::from(search) + f, c))
}

/// The fringes' measure: mean radial offsets of red and blue against
/// green, full-size pixels, before and after, what the curves predict, and
/// the mean absolute offsets before and after.
struct Fringes {
    points: [usize; 2],
    before: [f64; 2],
    after: [f64; 2],
    predicted: [f64; 2],
    abs_before: [f64; 2],
    abs_after: [f64; 2],
    /// The standard deviation of the uncorrected offsets.
    spread: [f64; 2],
}

fn fringes(mosaic: &[f32], p: &RafRenderParams, lens: &LensDescription) -> Fringes {
    let (ow, oh) = p.oriented_size();
    let curves = lens.curves.as_ref().map(|c| LensCurves { step: c.step, warp: c.warp.clone(), gain: None }).filter(|c| c.warp.is_some());
    let s = settings(lens, &IDENTITY, (ow, oh), &IDENTITY, curves);
    let pass = lens::resolve(&s).unwrap();
    let (half, search) = (32i64, 5i64);
    // One more pixel for the bilinear sample's neighbour.
    let crop = half + search + 1;
    let side = 2 * crop + 1;
    let (w, h) = (i64::from(ow), i64::from(oh));
    let half_diagonal = (w as f64).hypot(h as f64) / 2.0;
    let mut before = [Vec::new(), Vec::new()];
    let mut after = [Vec::new(), Vec::new()];
    let mut predicted = [Vec::new(), Vec::new()];
    for j in 1..12 {
        for i in 1..16 {
            let at = [w * i / 16, h * j / 12];
            let (dx, dy) = (at[0] as f64 + 0.5 - w as f64 / 2.0, at[1] as f64 + 0.5 - h as f64 / 2.0);
            if dx.hypot(dy) / half_diagonal < 0.5 || at[0] - crop < 0 || at[1] - crop < 0 || at[0] + crop >= w || at[1] + crop >= h {
                continue;
            }
            let (ux, uy) = (dx / dx.hypot(dy), dy / dx.hypot(dy));
            let dst = [at[0] - crop, at[1] - crop, at[0] + crop + 1, at[1] + crop + 1];
            // Before, measured where the frame holds what the corrected
            // picture shows at `at` (the green plane's source pixel): a
            // block's colour offset depends on the detail in it, so before
            // and after must look at the same detail.
            let q = lens::sample_positions(&pass, [at[0] as f32 + 0.5, at[1] as f32 + 0.5]).unwrap().q;
            let from = [f64::from(q[1][0]).floor() as i64, f64::from(q[1][1]).floor() as i64];
            if from[0] - crop < 0 || from[1] - crop < 0 || from[0] + crop >= w || from[1] + crop >= h {
                continue;
            }
            let raw_window = colour_planes(mosaic, p, [from[0] - crop, from[1] - crop, from[0] + crop + 1, from[1] + crop + 1]);
            let corrected = if pass.geometry {
                let win = lens::source_window(&s, [dst[0] as i32, dst[1] as i32, side as i32, side as i32]).unwrap();
                let src = [i64::from(win[0]).max(0), i64::from(win[1]).max(0), i64::from(win[2]).min(w), i64::from(win[3]).min(h)];
                let planes = colour_planes(mosaic, p, src);
                lens::lens_reference(&planes, (src[2] - src[0]) as u32, (src[3] - src[1]) as u32, [src[0] as i32, src[1] as i32], &pass, &[], [dst[0] as i32, dst[1] as i32, side as i32, side as i32])
            } else {
                raw_window.clone()
            };
            let centre = [crop as i32, crop as i32];
            let green = channel(&raw_window, 1);
            if radial_share(&green, side as i32, centre, half as i32, [ux, uy]) < RADIAL_SHARE {
                continue;
            }
            for (k, c) in [0usize, 2].into_iter().enumerate() {
                // Where the colour's block is against green's, radially: its
                // position less green's.
                let offset = |img: &[f32]| find_radial(&channel(img, 1), &channel(img, c), side as i32, centre, half as i32, search as i32, [ux, uy]);
                let (Some((b, sb)), Some((a, sa))) = (offset(&raw_window), offset(&corrected)) else { continue };
                if sb < 0.8 || sa < 0.8 {
                    continue;
                }
                before[k].push(b);
                after[k].push(a);
                predicted[k].push(f64::from(q[c][0] - q[1][0]) * ux + f64::from(q[c][1] - q[1][1]) * uy);
            }
        }
    }
    let abs = |v: &[f64]| mean(&v.iter().map(|x| x.abs()).collect::<Vec<_>>());
    let spread = |v: &[f64]| (mean(&v.iter().map(|x| (x - mean(v)).powi(2)).collect::<Vec<_>>())).sqrt();
    Fringes {
        points: [before[0].len(), before[1].len()],
        before: [mean(&before[0]), mean(&before[1])],
        after: [mean(&after[0]), mean(&after[1])],
        predicted: [mean(&predicted[0]), mean(&predicted[1])],
        abs_before: [abs(&before[0]), abs(&before[1])],
        abs_after: [abs(&after[0]), abs(&after[1])],
        spread: [spread(&before[0]), spread(&before[1])],
    }
}

// ---- One file.

/// What a file's curves hold, for the log: the green scale's range out to
/// the corner, red and blue against green, and the gain's range.
fn curves_summary(c: &LensCurves) -> String {
    let inside = |i: usize| i as f64 * c.step <= 1.0 + 1e-9;
    let range = |v: &mut dyn Iterator<Item = f64>| v.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), x| (lo.min(x), hi.max(x)));
    let mut out = Vec::new();
    if let Some(w) = &c.warp {
        let n = (0..w[1].len()).filter(|&i| inside(i)).count();
        let g = range(&mut w[1][..n].iter().copied());
        let r = range(&mut (0..n).map(|i| w[0][i] / w[1][i] - 1.0));
        let b = range(&mut (0..n).map(|i| w[2][i] / w[1][i] - 1.0));
        out.push(format!("green scale {:.5}..{:.5} (centre {:.5}, corner {:.5}); red/green − 1 {:+.5}..{:+.5}; blue/green − 1 {:+.5}..{:+.5}", g.0, g.1, w[1][0], w[1][n - 1], r.0, r.1, b.0, b.1));
    }
    if let Some(g) = &c.gain {
        let n = (0..g.len()).filter(|&i| inside(i)).count();
        out.push(format!("gain 1..{:.4} ({:+.3} EV at the corner)", g[..n].iter().copied().fold(1.0, f64::max), g[n - 1].log2()));
    }
    out.join("; ")
}

fn corrects_word(c: lens::LensCorrects) -> String {
    let mut v = Vec::new();
    if c.distortion {
        v.push("distortion");
    }
    if c.fringes {
        v.push("fringes");
    }
    if c.falloff {
        v.push("fall-off");
    }
    if v.is_empty() {
        "nothing".into()
    } else {
        v.join("+")
    }
}

/// The JPEG embedded in the file, decoded, in linear light, turned upright
/// as the frame is: `(width, height, RGBA)`.
fn embedded_jpeg(data: &[u8], p: &RafRenderParams, label: &str) -> Option<(u32, u32, Vec<f32>)> {
    let bytes = raf::extract_jpeg_preview(data).map_err(|e| println!("{label}: no embedded JPEG: {e}")).ok()?;
    let mut dec = jpeg_decoder::Decoder::new(&bytes[..]);
    let px = dec.decode().map_err(|e| println!("{label}: the embedded JPEG does not decode: {e}")).ok()?;
    let info = dec.info()?;
    if info.pixel_format != jpeg_decoder::PixelFormat::RGB24 {
        println!("{label}: the embedded JPEG is {:?}, not RGB", info.pixel_format);
        return None;
    }
    let lut: Vec<f32> = (0..=255u8).map(srgb_to_linear).collect();
    let rgba: Vec<f32> = px.chunks_exact(3).flat_map(|c| [lut[c[0] as usize], lut[c[1] as usize], lut[c[2] as usize], 1.0]).collect();
    let (w, h) = (u32::from(info.width), u32::from(info.height));
    let exif = raf::parse_raf_exif(&bytes).orientation;
    if exif != p.orientation {
        println!("{label}: the JPEG's orientation {exif} is not the frame's {}", p.orientation);
    }
    let (ow, oh) = p.oriented_size();
    let upright = (5..=8).contains(&p.orientation) && (f64::from(w) / f64::from(h) / (f64::from(ow) / f64::from(oh)) - 1.0).abs() < 0.01;
    Some(if upright { (w, h, rgba) } else { lopsy_core::orientation::apply_exif_orientation(w, h, &rgba, p.orientation) })
}

struct Summary {
    line: String,
}

/// `strict`: the fall-off and fringe judgements fail the test (the public
/// samples); otherwise they go to `outside`.
fn check(label: &str, data: &[u8], strict: bool, failures: &mut Vec<String>, outside: &mut Vec<String>) -> Option<Summary> {
    let started = Instant::now();
    let prep = match raw::prepare(data) {
        Ok(p) => p,
        Err(e) => {
            println!("{label}: the decoder refuses it: {e}");
            return None;
        }
    };
    let Prepared::Raf(plane) = &prep.prepared else {
        println!("{label}: not a RAF");
        return None;
    };
    let p = &plane.params;
    let d = &prep.description;
    let label = format!("{} {label}", d.camera_model);
    let (ow, oh) = (d.width, d.height);
    let mp = f64::from(ow) * f64::from(oh) / 1e6;
    println!("{label}: {ow} × {oh} ({mp:.0} MP), {}, orientation {}", if p.is_xtrans { "X-Trans" } else { "Bayer" }, p.orientation);
    let Some(lens) = d.lens.clone() else {
        let why: Vec<&String> = prep.debug_log().iter().filter(|l| l.starts_with("[RAF lens]")).collect();
        println!("{label}: no lens data: {why:?}");
        return Some(Summary { line: format!("{label} | no lens data") });
    };
    for l in prep.debug_log().iter().filter(|l| l.starts_with("[RAF lens]")) {
        println!("{label}: {l}");
    }
    let fail = |failures: &mut Vec<String>, what: String| {
        println!("{label}: FAILS: {what}");
        failures.push(format!("{label}: {what}"));
    };
    // A fall-off or fringe judgement: a failure for the public samples,
    // OUTSIDE for the larger folder.
    let judge = |failures: &mut Vec<String>, outside: &mut Vec<String>, what: String| {
        if strict {
            fail(failures, what);
        } else {
            println!("{label}: OUTSIDE: {what}");
            outside.push(format!("{label}: {what}"));
        }
    };

    // The description.
    let Some(curves) = lens.curves.clone() else {
        fail(failures, "lens data without curves".into());
        return None;
    };
    let corrects = corrects_word(lens.corrects);
    println!("{label}: corrects {corrects}; {}", curves_summary(&curves));
    let (cx, cy) = (f64::from(ow) / 2.0, f64::from(oh) / 2.0);
    if lens.centre != [cx, cy] || (lens.radius - cx.hypot(cy)).abs() > 1e-9 || lens.axes != [1.0, 0.0, 0.0, 1.0] {
        fail(failures, format!("centre {:?}, radius {}, axes {:?} in a {ow} × {oh} frame", lens.centre, lens.radius, lens.axes));
    }
    let full = settings(&lens, &IDENTITY, (ow, oh), &IDENTITY, Some(curves.clone()));
    let pass_full = match lens::resolve(&full) {
        Ok(pass) => pass,
        Err(e) => {
            fail(failures, format!("the lens pass refuses the curves: {e}"));
            return None;
        }
    };
    if lens.corrects != lens::LensCorrects::of_curves(&curves) {
        fail(failures, format!("corrects {:?}, the curves {:?}", lens.corrects, lens::LensCorrects::of_curves(&curves)));
    }
    let corner_moves = |pass: &LensPass| lens::sample_positions(pass, [0.5, 0.5]).unwrap().q[1];
    println!("{label}: the corrected corner pixel reads the frame at {:?}", corner_moves(&pass_full));

    // The JPEG, reduced to the comparison grid.
    let mut line = format!("{label} | {corrects}");
    if let Some((jw, jh, jpeg)) = embedded_jpeg(data, p, &label) {
        let aspect = (f64::from(jw) / f64::from(jh)) / (f64::from(ow) / f64::from(oh)) - 1.0;
        if aspect.abs() > 0.005 {
            println!("{label}: the JPEG ({jw} × {jh}) is not the frame's shape ({:+.2} %): geometry and fall-off are not measured", aspect * 100.0);
            line += " | JPEG not the frame's shape";
        } else {
            let (cw, ch) = fit_within(jw, jh, COMPARISON_LONG_EDGE);
            let reference = AreaScale::new(jw, jh, cw, ch).unwrap().reduce(&jpeg, PixelRect::new(0, 0, jw, jh), PixelRect::new(0, 0, cw, ch)).unwrap();
            drop(jpeg);
            let (sx, sy) = (f64::from(ow) / f64::from(cw), f64::from(oh) / f64::from(ch));
            let grid_to_full = [sx, 0.0, 0.0, 0.0, sy, 0.0];
            let (bw, bh, binned) = raw::render_binned_linear(prep.format, prep.plane(), &prep.params_json, cw.max(ch) * 13 / 10).unwrap();
            let f = p.width.max(p.height) / bw.max(bh);
            let to_full = binned_to_full(p, (bw, bh), f);
            println!(
                "{label}: JPEG {jw} × {jh} ({:.3} frame pixels a JPEG pixel), compared at {cw} × {ch} ({sx:.3} × {sy:.3} frame pixels a pixel); render reduced by {f} to {bw} × {bh}",
                f64::from(ow) / f64::from(jw)
            );
            let render = |curves: Option<LensCurves>| {
                let pass = lens::resolve(&settings(&lens, &to_full, (bw, bh), &grid_to_full, curves)).unwrap();
                (lens::lens_reference(&binned, bw, bh, [0, 0], &pass, &[], [0, 0, cw as i32, ch as i32]), pass)
            };
            let ((corrected, pass_a), (uncorrected, _)) = (render(Some(curves.clone())), render(None));
            let (wb, m) = (d.develop_defaults.wb_ratio, d.develop_defaults.cam_to_rgb);
            let to_srgb = |v: &[f32]| -> Vec<[f32; 3]> {
                v.chunks_exact(4)
                    .map(|p| {
                        let c = [p[0] * wb[0], p[1] * wb[1], p[2] * wb[2]];
                        [0, 1, 2].map(|r| m[3 * r] * c[0] + m[3 * r + 1] * c[1] + m[3 * r + 2] * c[2])
                    })
                    .collect()
            };
            let (lin_a, lin_b) = (to_srgb(&corrected), to_srgb(&uncorrected));
            let lin_j: Vec<[f32; 3]> = reference.chunks_exact(4).map(|p| [p[0], p[1], p[2]]).collect();

            // Geometry.
            let luma_of = |v: &[[f32; 3]]| v.iter().map(|p| luma(p[0], p[1], p[2]).max(0.0).powf(1.0 / 2.2)).collect::<Vec<f32>>();
            let (lj, la, lb) = (luma_of(&lin_j), luma_of(&lin_a), luma_of(&lin_b));
            let (w, h) = (cw as i32, ch as i32);
            let half_diagonal = f64::from(w).hypot(f64::from(h)) / 2.0;
            let (half, search) = (16, 24);
            let full_to_grid = invert(&grid_to_full);
            let (mut on, mut off, mut places) = (Vec::new(), Vec::new(), Vec::new());
            let (mut lost, mut ambiguous) = (0, 0);
            // A grid of 23 × 15 points over the frame (across its long edge).
            let (gx, gy) = if w >= h { (24, 16) } else { (16, 24) };
            for j in 1..gy {
                for i in 1..gx {
                    let at = [w * i / gx, h * j / gy];
                    let r = (f64::from(at[0]) + 0.5 - f64::from(w) / 2.0).hypot(f64::from(at[1]) + 0.5 - f64::from(h) / 2.0) / half_diagonal;
                    if r < 0.4 {
                        continue;
                    }
                    if !two_way_texture(&lj, w, at, half) {
                        lost += 1;
                        continue;
                    }
                    // Where the uncorrected render holds what the corrected
                    // one shows at `at`: the search for it starts there.
                    let q = lens::sample_positions(&pass_a, [at[0] as f32 + 0.5, at[1] as f32 + 0.5]).unwrap().q[1];
                    let there = affine(&full_to_grid, affine(&to_full, [f64::from(q[0]), f64::from(q[1])]));
                    let guess = [(f64::from(at[0]) + 0.5 - there[0]).round() as i32, (f64::from(at[1]) + 0.5 - there[1]).round() as i32];
                    let (Some((a, sa)), Some((b, sb))) = (find(&la, &lj, w, h, at, half, search, [0, 0]), find(&lb, &lj, w, h, at, half, search, guess)) else {
                        lost += 1;
                        continue;
                    };
                    if sa < MATCH_SCORE || sb < MATCH_SCORE || !mutual(&la, &lj, w, h, at, half, a) || !mutual(&lb, &lj, w, h, at, half, b) {
                        ambiguous += 1;
                        continue;
                    }
                    on.push(a);
                    off.push(b);
                    places.push(at);
                }
            }
            let to_full_px = |v: &[[f64; 2]]| v.iter().map(|d| [d[0] * sx, d[1] * sy]).collect::<Vec<_>>();
            let ((on_mean, on_max), (off_mean, off_max)) = (stats(&on), stats(&off));
            let ((fon_mean, fon_max), (foff_mean, foff_max)) = (stats(&to_full_px(&on)), stats(&to_full_px(&off)));
            // The offsets' component away from the centre, and its slope
            // against the radius (a scale the JPEG has and the render not).
            let radial = |v: &[[f64; 2]]| -> (f64, f64) {
                let (mut rs, mut rr, mut rd) = (Vec::new(), 0.0, 0.0);
                for (d, at) in v.iter().zip(&places) {
                    let (x, y) = ((f64::from(at[0]) + 0.5 - f64::from(w) / 2.0) * sx, (f64::from(at[1]) + 0.5 - f64::from(h) / 2.0) * sy);
                    let r = x.hypot(y);
                    let comp = (d[0] * sx * x + d[1] * sy * y) / r;
                    rs.push(comp);
                    let u = r / f64::from(ow).hypot(f64::from(oh)) * 2.0;
                    rr += u * u;
                    rd += u * comp;
                }
                (mean(&rs), rd / rr.max(1e-12))
            };
            let ((on_rad, on_slope), (off_rad, off_slope)) = (radial(&on), radial(&off));
            println!(
                "{label}: geometry against the JPEG at {} points ({lost} without texture or a match, {ambiguous} ambiguous), grid pixels: corrected mean {on_mean:.3}, max {on_max:.3}; uncorrected mean {off_mean:.3}, max {off_max:.3}",
                on.len()
            );
            println!(
                "{label}: geometry in full-size pixels: corrected mean {fon_mean:.2}, max {fon_max:.2}, radially {on_rad:+.2} (fitted {on_slope:+.2}·r); uncorrected mean {foff_mean:.2}, max {foff_max:.2}, radially {off_rad:+.2} (fitted {off_slope:+.2}·r)"
            );
            line += &format!(" | geometry px corrected {fon_mean:.2}/{fon_max:.2}, uncorrected {foff_mean:.2}/{foff_max:.2}");
            if on.len() < 10 {
                fail(failures, format!("only {} points matched the JPEG", on.len()));
            } else if lens.corrects.distortion {
                if fon_mean > GEOMETRY_MEAN {
                    fail(failures, format!("the corrected render is {fon_mean:.2} full-size px (max {fon_max:.2}) from the JPEG on average; at most {GEOMETRY_MEAN}"));
                }
                if foff_mean > GEOMETRY_FLOOR && foff_mean < GEOMETRY_GAIN * fon_mean {
                    fail(failures, format!("correcting brings the render only from {foff_mean:.2} to {fon_mean:.2} full-size px of the JPEG, less than {GEOMETRY_GAIN} times closer"));
                }
            } else {
                let limit = GEOMETRY_MEAN.max(GEOMETRY_JPEG_PIXELS * f64::from(ow) / f64::from(jw));
                if on.len() < GEOMETRY_SAME_POINTS {
                    println!("{label}: geometry not judged: {} points, at least {GEOMETRY_SAME_POINTS} wanted", on.len());
                    line += " (not judged)";
                } else if fon_mean > limit || foff_mean > limit || (fon_mean - foff_mean).abs() > GEOMETRY_SAME {
                    fail(failures, format!("no distortion to correct, yet the render is {fon_mean:.2} (corrected) and {foff_mean:.2} (uncorrected) full-size px from the JPEG; at most {limit:.2} and {GEOMETRY_SAME} apart"));
                }
            }

            // Fall-off: the joint fit, uncorrected and corrected.
            let b = (cw.max(ch) / 60).max(4);
            let half_frame = f64::from(ow).hypot(f64::from(oh)) / 2.0;
            let blocks_of = |render: &[[f32; 3]]| luminance_blocks(&lin_j, render, cw, ch, b, [sx, sy], half_frame);
            let (blocks_cor, blocks_unc) = (blocks_of(&lin_a), blocks_of(&lin_b));
            let outer = blocks_cor.iter().filter(|b| b.radius > 0.7).count();
            let curve_ev = |rho: f64| curves.gain.as_ref().map_or(0.0, |g| curve_at(g, curves.step, rho).log2());
            let at = |g: &[f64; 3]| FALLOFF_RADII.map(|r| gain_at(g, r));
            let fits = (gain_fit(&blocks_cor), gain_fit(&blocks_unc));
            let judged_by_count = blocks_cor.len() >= FALLOFF_BLOCKS && outer >= FALLOFF_OUTER_BLOCKS;
            match fits {
                (Some((g_cor, sd_cor)), Some((g_unc, sd_unc))) => {
                    let (c, u, k) = (at(&g_cor), at(&g_unc), FALLOFF_RADII.map(curve_ev));
                    println!(
                        "{label}: fall-off, the JPEG's extra gain over ours at ρ 0.5/0.7/0.85 (EV), fitted jointly with its tone over {} blocks ({outer} past 0.7): corrected {:+.3}/{:+.3}/{:+.3} (residual {sd_cor:.3}), uncorrected {:+.3}/{:+.3}/{:+.3} (residual {sd_unc:.3}); the gain curve {:+.3}/{:+.3}/{:+.3}",
                        blocks_cor.len(), c[0], c[1], c[2], u[0], u[1], u[2], k[0], k[1], k[2]
                    );
                    line += &format!(" | fall-off EV at 0.85 corrected {:+.3}, uncorrected {:+.3} (curve {:+.3})", c[2], u[2], k[2]);
                    if k[2] > FALLOFF_JUDGED {
                        if !judged_by_count {
                            println!("{label}: fall-off not judged: {} blocks ({outer} past 0.7), at least {FALLOFF_BLOCKS} ({FALLOFF_OUTER_BLOCKS}) wanted", blocks_cor.len());
                            line += " (not judged)";
                        } else if c[2].abs() > FALLOFF_LEFT || c[2].abs() > FALLOFF_SHARE * u[2].abs() {
                            let over = (c[2].abs() - FALLOFF_LEFT).max(c[2].abs() - FALLOFF_SHARE * u[2].abs());
                            judge(failures, outside, format!("fall-off ({:+.3} EV at 0.85 in the curve): the JPEG has {:+.3} EV over the corrected render there, {:+.3} over the uncorrected; at most {FALLOFF_LEFT} and {FALLOFF_SHARE} of it ({over:.3} EV over)", k[2], c[2], u[2]));
                        }
                    }
                }
                _ => {
                    println!("{label}: fall-off not judged: the fit has no solution ({} blocks)", blocks_cor.len());
                    line += " | fall-off not judged";
                }
            }
        }
    } else {
        line += " | no JPEG";
    }

    // Fringes, at full size, from the mosaic.
    let t = Instant::now();
    let fr = fringes(prep.plane(), p, &lens);
    println!(
        "{label}: fringes at {:?} points, radially, full-size pixels, colour less green: red before {:+.3}, after {:+.3}, the curves predict {:+.3}; blue before {:+.3}, after {:+.3}, the curves predict {:+.3}; mean |offset| red {:.3} → {:.3}, blue {:.3} → {:.3}; spread before red {:.2}, blue {:.2} ({:.1} s)",
        fr.points,
        fr.before[0],
        fr.after[0],
        fr.predicted[0],
        fr.before[1],
        fr.after[1],
        fr.predicted[1],
        fr.abs_before[0],
        fr.abs_after[0],
        fr.abs_before[1],
        fr.abs_after[1],
        fr.spread[0],
        fr.spread[1],
        t.elapsed().as_secs_f64()
    );
    line += &format!(" | fringes px red {:+.2}→{:+.2} (table {:+.2}), blue {:+.2}→{:+.2} (table {:+.2})", fr.before[0], fr.after[0], fr.predicted[0], fr.before[1], fr.after[1], fr.predicted[1]);
    for (k, name) in ["red", "blue"].into_iter().enumerate() {
        if fr.points[k] < 10 || fr.spread[k] > FRINGES_SPREAD {
            println!("{label}: the {name} fringes are not judged: {} points, spread {:.2} px", fr.points[k], fr.spread[k]);
            line += &format!(" ({name} not judged)");
        } else if fr.abs_after[k] > fr.abs_before[k] + FRINGES_WORSE {
            judge(failures, outside, format!("correcting makes the {name} fringes worse: mean |offset| {:.3} → {:.3} px ({:.3} px over)", fr.abs_before[k], fr.abs_after[k], fr.abs_after[k] - fr.abs_before[k] - FRINGES_WORSE));
        }
    }
    println!("{label}: {:.1} s", started.elapsed().as_secs_f64());
    Some(Summary { line })
}

/// A curve's value at `r`, linear between samples.
fn curve_at(v: &[f64], step: f64, r: f64) -> f64 {
    let x = (r / step).min((v.len() - 1) as f64);
    let i = (x.floor() as usize).min(v.len() - 2);
    v[i] + (v[i + 1] - v[i]) * (x - i as f64)
}

#[test]
fn a_rafs_lens_tables_agree_with_its_own_jpeg() {
    let (mut failures, mut outside) = (Vec::new(), Vec::new());
    for (var, strict) in [("LOPSY_RAF_SAMPLES", true), ("LOPSY_RAF_LENS_SAMPLES", false)] {
        let Some(paths) = files(var, "raf") else { continue };
        let started = Instant::now();
        let mut lines = Vec::new();
        for (i, path) in paths.iter().enumerate() {
            let data = std::fs::read(path).unwrap();
            if let Some(s) = check(&format!("#{}", i + 1), &data, strict, &mut failures, &mut outside) {
                lines.push(s.line);
            }
        }
        println!("\n{var}: {} files in {:.0} s", paths.len(), started.elapsed().as_secs_f64());
        for l in &lines {
            println!("SUMMARY | {l}");
        }
        println!();
    }
    if !outside.is_empty() {
        println!("OUTSIDE what a public sample may do ({}), measured, not failed:", outside.len());
        for o in &outside {
            println!("OUTSIDE | {o}");
        }
    }
    assert!(failures.is_empty(), "{} failures:\n{}", failures.len(), failures.join("\n"));
}
