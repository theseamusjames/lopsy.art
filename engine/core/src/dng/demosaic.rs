//! Bayer demosaicing: every format with a 2 × 2 colour filter (DNG, Sony
//! ARW, Canon CR2, Nikon NEF, a Bayer RAF) goes through [`demosaic`].
//!
//! CFA pattern is 4 bytes: [top-left, top-right, bottom-left, bottom-right]
//! where 0=Red, 1=Green, 2=Blue.
//! Common patterns: RGGB=[0,1,1,2], BGGR=[2,1,1,0], GRBG=[1,0,2,1], GBRG=[1,2,0,1]
//!
//! # The method
//!
//! Green comes first, by the gradient-based threshold-free method (GBTF;
//! I. Pekkucuksen and Y. Altunbasak, "Gradient based threshold free color
//! filter array interpolation", IEEE ICIP 2010):
//!
//! 1. Along every row and every column, Hamilton and Adams' estimate of the
//!    missing colour at each sample (the two neighbours' mean plus a
//!    quarter of the sample's own second difference; J. F. Hamilton and
//!    J. E. Adams, US patent 5,629,734, 1997), which gives a row and a
//!    column estimate of green minus the other colour at every pixel.
//! 2. At a red or blue sample, the four directions (north, south, east,
//!    west) are combined, each weighted by 1 / (its difference's gradient
//!    summed over the 5 × 5 pixels on that side)², each direction's
//!    difference itself a one-sided filter (0.56, 0.35, 0.08, 0.01) along
//!    it. Green is the sample plus that difference.
//! 3. Not in GBTF: where the colour difference is rougher than green
//!    itself (its smoothest side's summed gradient against green's, over
//!    the same windows: `DOMAIN_RAMP`), green comes from its own four
//!    neighbours in the same weights instead, smoothly. That is a saturated
//!    edge between colours whose channels go opposite ways (red lettering
//!    on cyan): there the difference jumps by more than any channel does,
//!    and interpolating through it left black and white beads along thin
//!    lines that bilinear does not. Neutral detail has a smooth colour
//!    difference and keeps step 2's green.
//!
//! Red and blue then come by minimized-Laplacian residual interpolation
//! (MLRI; D. Kiku, Y. Monno, M. Tanaka and M. Okutomi, "Minimized-
//! Laplacian residual interpolation for color image demosaicking", SPIE
//! Electronic Imaging 2014, and "Beyond color difference: residual
//! interpolation for color image demosaicking", IEEE TIP 25(3), 2016),
//! guided by the complete green:
//!
//! 4. In a 7 × 7 window round every pixel, a linear fit `a·G + b` to the
//!    colour's samples, its slope `a` the one that makes the Laplacian of
//!    the residual smallest at the samples (on the colour's own lattice,
//!    steps of 2) and its offset `b` the mean residual. Here the slope is
//!    kept within 0..=1 (not in the paper): where the window aliases, an
//!    unbounded slope made fine neutral lines worse than bilinear did
//!    (measured, `tests/bayer_demosaic.rs`).
//! 5. Each fit averaged over the windows that hold the pixel and applied to
//!    its green, as a guided filter does; the residual of that estimate at
//!    the colour's samples interpolated bilinearly on their lattice and
//!    added.
//!
//! Why this over the alternatives, measured on mosaics of known images
//! (`tests/bayer_demosaic.rs`, which says how; CPSNR, mean of the eight
//! photographs at 512 pixels square, bilinear 37.1 dB):
//!
//! - GBTF alone 42.3 dB; with MLRI red and blue 42.9 dB, and better on
//!   saturated colour edges, where every colour-difference method loses
//!   to bilinear.
//! - Step 3 brings those edges level with bilinear or better (24.1 dB
//!   against 21.4 without it and bilinear's 23.7, on the anti-aliased
//!   pattern) and leaves the photographs and the zone plate as they were,
//!   with or without noise added to the mosaic, at the cost of some of the
//!   gain on one-pixel neutral lines (22.9 dB against 26.0 without it;
//!   bilinear 16.6). Limiting the Laplacian term where the colours
//!   anticorrelate instead barely helped the edges.
//! - A residual-interpolated green (MLRI's own, as read from the papers)
//!   was no better than GBTF's on the photographs, four times slower and
//!   much worse on a neutral zone plate; a green kept inside its
//!   neighbours' range gained 0.4 dB on the photographs and lost 7 dB on
//!   the zone plate.
//!
//! # Reach, tiles and bands
//!
//! Each output pixel depends only on the mosaic within [`REACH`] pixels of
//! it, and is computed by the same arithmetic wherever it is, so the frame
//! is processed in tiles (the working set stays in cache and its memory is
//! bounded) and a band of rows with `REACH` rows of context each side is
//! bit-identical to the same rows of the whole frame. Beyond the frame's
//! edges the mosaic is reflected about the edge samples (`-1 → 1`), which
//! keeps each sample's colour.

/// Steps along a line that a directional estimate reaches.
const LINE_REACH: usize = 2;

/// How far the direction weights reach past the directional differences.
const FUSION_REACH: usize = 5;

/// Half the side of the red and blue fits' window (7 × 7).
const WINDOW: usize = 3;

/// How far the red and blue step reaches past green: the Laplacian 2, the
/// fit's window, the fits' average and the residual's interpolation 1.
const RED_BLUE_REACH: usize = 2 + 2 * WINDOW + 1;

const GREEN_REACH: usize = LINE_REACH + FUSION_REACH;

/// How far (in rows or columns) a [`demosaic`] output pixel reaches into
/// the mosaic.
pub const REACH: u32 = (GREEN_REACH + RED_BLUE_REACH) as u32;

const R: usize = REACH as usize;

/// Side of the square tiles the frame is processed in.
const TILE: usize = 256;

/// The weights of a direction's differences, nearest first (GBTF's).
const FUSION_TAPS: [f32; 4] = [0.56, 0.35, 0.08, 0.01];

/// Where green stops being interpolated through the colour difference: the
/// ratio of the colour difference's roughness to green's own over which
/// the estimate moves from the colour difference's (at or below the first)
/// to green's alone (at or above the second), smoothly. Chosen on the
/// measures of `tests/bayer_demosaic.rs`: lower lets more neutral fine
/// detail go soft, higher leaves saturated colour edges beaded.
const DOMAIN_RAMP: (f32, f32) = (0.75, 1.5);

/// Keeps the roughness ratio finite where green is flat.
const ROUGHNESS_EPS: f32 = 1e-4;

/// Keeps a direction weight finite on a perfectly flat area.
const FUSION_EPS: f32 = 1e-10;

/// Pulls a fit's slope towards 1 (the colour difference) where green has
/// no texture: a squared Laplacian of this order is noise, not detail.
const MLRI_EPS: f32 = 1e-6;

/// Demosaic a Bayer mosaic of `width × height` to interleaved RGB. A
/// pattern that is not a Bayer pattern, or a frame under 2 pixels on a
/// side, is demosaiced bilinearly.
pub fn demosaic(raw: &[f32], width: u32, height: u32, pattern: &[u8]) -> Vec<f32> {
    let mut rgb = vec![0.0f32; width as usize * height as usize * 3];
    demosaic_into(raw, width, height, pattern, &mut rgb);
    rgb
}

/// [`demosaic`], or `None` when its output cannot be allocated (a band
/// render returns a sentence then instead of aborting the worker).
pub fn try_demosaic(raw: &[f32], width: u32, height: u32, pattern: &[u8]) -> Option<Vec<f32>> {
    let n = (width as usize).checked_mul(height as usize)?.checked_mul(3)?;
    let mut rgb: Vec<f32> = Vec::new();
    rgb.try_reserve_exact(n).ok()?;
    rgb.resize(n, 0.0);
    demosaic_into(raw, width, height, pattern, &mut rgb);
    Some(rgb)
}

/// Where green sits in a 2 × 2 Bayer pattern: the column parity of green on
/// even rows (odd rows have it on the other parity), and the colour of the
/// other sample on even and odd rows. `None` for a pattern that is not a
/// Bayer pattern.
fn bayer_layout(pattern: &[u8]) -> Option<(usize, [usize; 2])> {
    let p: [u8; 4] = pattern.get(..4)?.try_into().ok()?;
    let g0 = match (p[0], p[1]) {
        (1, x) if x != 1 => 0,
        (x, 1) if x != 1 => 1,
        _ => return None,
    };
    if p[2 + (1 - g0)] != 1 || p[2 + g0] == 1 {
        return None;
    }
    let (even, odd) = (p[1 - g0] as usize, p[2 + g0] as usize);
    if even == odd || even > 2 || odd > 2 {
        return None;
    }
    Some((g0, [even, odd]))
}

/// Index `i` reflected into `0..n` about the edge samples (`-1 → 1`), which
/// keeps its parity and so its CFA colour.
#[inline]
fn reflect(i: isize, n: usize) -> usize {
    if n == 1 {
        return 0;
    }
    let period = 2 * (n as isize - 1);
    let m = i.rem_euclid(period);
    (if m >= n as isize { period - m } else { m }) as usize
}

fn demosaic_into(raw: &[f32], width: u32, height: u32, pattern: &[u8], rgb: &mut [f32]) {
    let (w, h) = (width as usize, height as usize);
    let Some((g0, other)) = bayer_layout(pattern).filter(|_| w >= 2 && h >= 2) else {
        bilinear_into(raw, width, height, pattern, rgb);
        return;
    };
    let mut tile = Tile::default();
    for ty in (0..h).step_by(TILE) {
        for tx in (0..w).step_by(TILE) {
            let area = Area { ty, tx, th: TILE.min(h - ty), tw: TILE.min(w - tx) };
            tile.run(raw, w, h, area, g0, other, rgb);
        }
    }
}

/// A tile: frame rows `ty..ty + th`, columns `tx..tx + tw`.
#[derive(Clone, Copy)]
struct Area {
    ty: usize,
    tx: usize,
    th: usize,
    tw: usize,
}

/// The working planes of one tile with its margin of `R` each side,
/// reused tile to tile.
#[derive(Default)]
struct Tile {
    /// The mosaic, and transposed.
    m: Vec<f32>,
    mt: Vec<f32>,
    /// Green minus the other colour along rows, and along columns
    /// (transposed).
    dh: Vec<f32>,
    dvt: Vec<f32>,
    /// The differences' gradients summed across 5 pixels (`gvs`
    /// transposed).
    ghs: Vec<f32>,
    gvs: Vec<f32>,
    /// One direction's gradients before they are summed.
    grad: Vec<f32>,
    /// Green's own gradients summed the same way.
    ggs_h: Vec<f32>,
    ggs_v: Vec<f32>,
    g: Vec<f32>,
    red: Vec<f32>,
    blue: Vec<f32>,
    fit: FitScratch,
}

/// The planes of a red or blue fit.
#[derive(Default)]
struct FitScratch {
    /// At the colour's samples: Laplacian products, the sample, green.
    q: [Vec<f32>; 4],
    /// Their window sums.
    t: [Vec<f32>; 4],
    a: Vec<f32>,
    b: Vec<f32>,
    abar: Vec<f32>,
    bbar: Vec<f32>,
    tmp: Vec<f32>,
    res: Vec<f32>,
}

/// `v` cleared to `n` zeros, for a plane written only in places.
fn reset(v: &mut Vec<f32>, n: usize) {
    v.clear();
    v.resize(n, 0.0);
}

/// `v` at `n` values, whatever they were: for a plane every value of which
/// that is read is written first.
fn size(v: &mut Vec<f32>, n: usize) {
    v.resize(n, 0.0);
}

/// Where the colours are in a tile: green at (i, j) when `i + j + parity`
/// is even, and otherwise `other[(i + row_parity) & 1]`.
#[derive(Clone, Copy)]
struct Layout {
    parity: usize,
    row_parity: usize,
    other: [usize; 2],
}

impl Layout {
    #[inline]
    fn is_green(&self, i: usize, j: usize) -> bool {
        (i + j + self.parity) & 1 == 0
    }

    #[inline]
    fn colour(&self, i: usize, j: usize) -> usize {
        if self.is_green(i, j) {
            1
        } else {
            self.other[(i + self.row_parity) & 1]
        }
    }
}

impl Tile {
    #[allow(clippy::too_many_arguments)]
    fn run(&mut self, raw: &[f32], w: usize, h: usize, area: Area, g0: usize, other: [usize; 2], rgb: &mut [f32]) {
        let Area { ty, tx, th, tw } = area;
        let (by, bx) = (th + 2 * R, tw + 2 * R);
        let n = by * bx;
        for v in [&mut self.m, &mut self.mt, &mut self.dh, &mut self.dvt, &mut self.ghs, &mut self.gvs, &mut self.g, &mut self.red, &mut self.blue] {
            size(v, n);
        }
        // The tile and its margin, the frame reflected about its edges.
        let cols: Vec<usize> = (0..bx).map(|j| reflect(tx as isize + j as isize - R as isize, w)).collect();
        for i in 0..by {
            let src = reflect(ty as isize + i as isize - R as isize, h) * w;
            for (v, &c) in self.m[i * bx..(i + 1) * bx].iter_mut().zip(&cols) {
                *v = raw[src + c];
            }
        }
        for i in 0..by {
            for j in 0..bx {
                self.mt[j * by + i] = self.m[i * bx + j];
            }
        }
        // Parities of the margin's first row and column in the frame.
        let py = (ty as isize - R as isize).rem_euclid(2) as usize;
        let px = (tx as isize - R as isize).rem_euclid(2) as usize;
        let layout = Layout { parity: g0 + py + px, row_parity: py, other };
        // Green at line position `k` when `k & 1` is this.
        let green_at = |line: usize| (g0 + line + py + px) & 1;
        for i in 0..by {
            line_difference(&self.m[i * bx..(i + 1) * bx], green_at(i), &mut self.dh[i * bx..(i + 1) * bx]);
        }
        for j in 0..bx {
            line_difference(&self.mt[j * by..(j + 1) * by], green_at(j), &mut self.dvt[j * by..(j + 1) * by]);
        }
        for v in [&mut self.ggs_h, &mut self.ggs_v] {
            size(v, n);
        }
        green_roughness(&self.m, by, bx, &green_at, &mut self.grad, &mut self.ggs_h);
        green_roughness(&self.mt, bx, by, &green_at, &mut self.grad, &mut self.ggs_v);
        self.fuse_green(by, bx, layout);
        fit_colour(&self.m, &self.g, by, bx, 0, layout, &mut self.fit, &mut self.red);
        fit_colour(&self.m, &self.g, by, bx, 2, layout, &mut self.fit, &mut self.blue);
        for i in R..R + th {
            let out_row = (ty + i - R) * w + tx;
            for j in R..R + tw {
                let o = (out_row + j - R) * 3;
                let s = i * bx + j;
                rgb[o] = self.red[s];
                rgb[o + 1] = self.g[s];
                rgb[o + 2] = self.blue[s];
            }
        }
    }

    /// Green at every position `GREEN_REACH..n - GREEN_REACH` of the tile:
    /// the sample at a green site; elsewhere the sample plus the four
    /// directions' differences, weighted (GBTF, step 2), or green alone where
    /// the difference is the rougher (step 3).
    fn fuse_green(&mut self, by: usize, bx: usize, layout: Layout) {
        let (dh, dvt, m, g) = (&self.dh, &self.dvt, &self.m, &mut self.g);
        let lr = LINE_REACH;
        // |d(k + 1) - d(k - 1)| along each direction, summed over the 5
        // pixels across it (rows for the row differences; the column ones
        // transposed).
        let grad = &mut self.grad;
        size(grad, by * bx);
        for i in 0..by {
            for j in lr + 1..bx - lr - 1 {
                grad[i * bx + j] = (dh[i * bx + j + 1] - dh[i * bx + j - 1]).abs();
            }
        }
        for i in 2..by - 2 {
            for j in lr + 1..bx - lr - 1 {
                let k = i * bx + j;
                self.ghs[k] = grad[k - 2 * bx] + grad[k - bx] + grad[k] + grad[k + bx] + grad[k + 2 * bx];
            }
        }
        for j in 0..bx {
            for i in lr + 1..by - lr - 1 {
                grad[j * by + i] = (dvt[j * by + i + 1] - dvt[j * by + i - 1]).abs();
            }
        }
        for j in 2..bx - 2 {
            for i in lr + 1..by - lr - 1 {
                let k = j * by + i;
                self.gvs[k] = grad[k - 2 * by] + grad[k - by] + grad[k] + grad[k + by] + grad[k + 2 * by];
            }
        }
        let t = FUSION_TAPS;
        let weight = |v: f32| 1.0 / (v * v + FUSION_EPS);
        for i in GREEN_REACH..by - GREEN_REACH {
            for j in GREEN_REACH..bx - GREEN_REACH {
                let s = i * bx + j;
                if layout.is_green(i, j) {
                    g[s] = m[s];
                    continue;
                }
                let row = &self.ghs[i * bx..(i + 1) * bx];
                let col = &self.gvs[j * by..(j + 1) * by];
                let (sw, se) = (row[j - 4] + row[j - 3] + row[j - 2] + row[j - 1] + row[j], row[j] + row[j + 1] + row[j + 2] + row[j + 3] + row[j + 4]);
                let (sn, ss) = (col[i - 4] + col[i - 3] + col[i - 2] + col[i - 1] + col[i], col[i] + col[i + 1] + col[i + 2] + col[i + 3] + col[i + 4]);
                let (ww, we, wn, ws) = (weight(sw), weight(se), weight(sn), weight(ss));
                let drow = &dh[i * bx..(i + 1) * bx];
                let dcol = &dvt[j * by..(j + 1) * by];
                let vw = t[0] * drow[j] + t[1] * drow[j - 1] + t[2] * drow[j - 2] + t[3] * drow[j - 3];
                let ve = t[0] * drow[j] + t[1] * drow[j + 1] + t[2] * drow[j + 2] + t[3] * drow[j + 3];
                let vn = t[0] * dcol[i] + t[1] * dcol[i - 1] + t[2] * dcol[i - 2] + t[3] * dcol[i - 3];
                let vs = t[0] * dcol[i] + t[1] * dcol[i + 1] + t[2] * dcol[i + 2] + t[3] * dcol[i + 3];
                let sum = ww + we + wn + ws;
                let through_difference = m[s] + (ww * vw + we * ve + wn * vn + ws * vs) / sum;
                // Step 3: the colour difference's roughness (its smoothest
                // side's) against green's own (likewise), and green alone,
                // its four neighbours in the same weights, where the
                // difference is the rougher.
                let grow = &self.ggs_h[i * bx..(i + 1) * bx];
                let gcol = &self.ggs_v[j * by..(j + 1) * by];
                let green_rough = (grow[j - 4] + grow[j - 3] + grow[j - 2] + grow[j - 1] + grow[j])
                    .min(grow[j] + grow[j + 1] + grow[j + 2] + grow[j + 3] + grow[j + 4])
                    .min(gcol[i - 4] + gcol[i - 3] + gcol[i - 2] + gcol[i - 1] + gcol[i])
                    .min(gcol[i] + gcol[i + 1] + gcol[i + 2] + gcol[i + 3] + gcol[i + 4]);
                let ratio = sw.min(se).min(sn).min(ss) / (green_rough + ROUGHNESS_EPS);
                let (lo, hi) = DOMAIN_RAMP;
                let t = ((ratio - lo) / (hi - lo)).clamp(0.0, 1.0);
                let t = t * t * (3.0 - 2.0 * t);
                let alone = (ww * m[s - 1] + we * m[s + 1] + wn * m[s - bx] + ws * m[s + bx]) / sum;
                g[s] = through_difference + t * (alone - through_difference);
            }
        }
    }
}

/// Green minus the other colour along one line (a row, or a column), at
/// every position `LINE_REACH..n - LINE_REACH`, by Hamilton and Adams'
/// estimate of the missing one. Green is at the positions of parity `gp`.
fn line_difference(l: &[f32], gp: usize, d: &mut [f32]) {
    let n = l.len();
    for x in LINE_REACH..n.saturating_sub(LINE_REACH) {
        let est = 0.5 * (l[x - 1] + l[x + 1]) + 0.25 * (2.0 * l[x] - l[x - 2] - l[x + 2]);
        d[x] = if x & 1 == gp { l[x] - est } else { est - l[x] };
    }
}

/// Green's gradient along each line (across two pixels, from green samples
/// only), summed over the 5 lines across it, as `fuse_green` sums the
/// differences'.
fn green_roughness(m: &[f32], lines: usize, len: usize, green_at: &impl Fn(usize) -> usize, grad: &mut Vec<f32>, out: &mut [f32]) {
    size(grad, lines * len);
    for i in 0..lines {
        let l = &m[i * len..(i + 1) * len];
        let gp = green_at(i);
        for x in 2..len - 2 {
            grad[i * len + x] = if x & 1 == gp { 0.5 * (l[x + 2] - l[x - 2]).abs() } else { (l[x + 1] - l[x - 1]).abs() };
        }
    }
    for i in 2..lines - 2 {
        for x in 2..len - 2 {
            let k = i * len + x;
            out[k] = grad[k - 2 * len] + grad[k - len] + grad[k] + grad[k + len] + grad[k + 2 * len];
        }
    }
}

/// Samples of one colour of a Bayer pattern in `2 · WINDOW + 1`
/// consecutive rows (or columns) centred on one whose parity is (`true`)
/// or is not that colour's.
const fn lines_holding(centre_holds: bool) -> usize {
    // Lines at even offsets from the centre: WINDOW / 2 · 2 + 1 of them.
    let even = WINDOW / 2 * 2 + 1;
    if centre_holds {
        even
    } else {
        2 * WINDOW + 1 - even
    }
}

/// Colour `c` (0 red, 2 blue) at every position `R..n - R`, by MLRI guided
/// by green (steps 4 and 5 of the module notes). Green must be valid from
/// `GREEN_REACH` in.
#[allow(clippy::too_many_arguments)]
fn fit_colour(m: &[f32], g: &[f32], by: usize, bx: usize, c: usize, layout: Layout, s: &mut FitScratch, out: &mut [f32]) {
    let n = by * bx;
    for v in s.q.iter_mut().chain([&mut s.res]) {
        reset(v, n);
    }
    for v in s.t.iter_mut().chain([&mut s.a, &mut s.b, &mut s.abar, &mut s.bbar, &mut s.tmp]) {
        size(v, n);
    }
    // The colour's sites: rows of one parity and columns of one parity.
    let (ri, cj) = (0..2).flat_map(|i| (0..2).map(move |j| (i, j))).find(|&(i, j)| layout.colour(i, j) == c).unwrap_or((0, 0));
    // At each sample: the product of its Laplacian and green's, green's
    // squared, the sample and green, all on the colour's lattice.
    let r0 = GREEN_REACH + 2;
    for i in (r0..by - r0).filter(|i| i & 1 == ri) {
        for j in (r0..bx - r0).filter(|j| j & 1 == cj) {
            let k = i * bx + j;
            let lp = 4.0 * m[k] - m[k - 2] - m[k + 2] - m[k - 2 * bx] - m[k + 2 * bx];
            let lg = 4.0 * g[k] - g[k - 2] - g[k + 2] - g[k - 2 * bx] - g[k + 2 * bx];
            s.q[0][k] = lp * lg;
            s.q[1][k] = lg * lg;
            s.q[2][k] = m[k];
            s.q[3][k] = g[k];
        }
    }
    // Window sums, across rows then down columns: positions from `lo` in.
    // Each sum is taken in the same order at every position (no running
    // sums), so a pixel's result does not depend on where the tile is; the
    // loops run along rows so that they vectorize.
    let box_sum = |src: &[f32], dst: &mut [f32], tmp: &mut [f32], lo: usize| {
        let span = lo..bx - lo;
        for i in lo - WINDOW..by - lo + WINDOW {
            let row = &mut tmp[i * bx..(i + 1) * bx][span.clone()];
            row.fill(0.0);
            for t in 0..=2 * WINDOW {
                let from = &src[i * bx + lo + t - WINDOW..];
                for (v, &x) in row.iter_mut().zip(from) {
                    *v += x;
                }
            }
        }
        for i in lo..by - lo {
            let row = &mut dst[i * bx..(i + 1) * bx][span.clone()];
            row.fill(0.0);
            for k in i - WINDOW..=i + WINDOW {
                for (v, &x) in row.iter_mut().zip(&tmp[k * bx + lo..]) {
                    *v += x;
                }
            }
        }
    };
    // The same over the colour's samples only: they sit on rows of parity
    // `ri` and columns of parity `cj`, and every other value is 0.
    let lattice_sum = |src: &[f32], dst: &mut [f32], tmp: &mut [f32], lo: usize| {
        for i in (lo - WINDOW..by - lo + WINDOW).filter(|i| i & 1 == ri) {
            for j in lo..bx - lo {
                let first = j - WINDOW + ((j - WINDOW + cj) & 1);
                let mut acc = 0.0f32;
                for k in (first..=j + WINDOW).step_by(2) {
                    acc += src[i * bx + k];
                }
                tmp[i * bx + j] = acc;
            }
        }
        for i in lo..by - lo {
            let first = i - WINDOW + ((i - WINDOW + ri) & 1);
            let row = &mut dst[i * bx..(i + 1) * bx][lo..bx - lo];
            row.fill(0.0);
            for k in (first..=i + WINDOW).step_by(2) {
                for (v, &x) in row.iter_mut().zip(&tmp[k * bx + lo..]) {
                    *v += x;
                }
            }
        }
    };
    let lo = r0 + WINDOW;
    for q in 0..4 {
        lattice_sum(&s.q[q], &mut s.t[q], &mut s.tmp, lo);
    }
    // The fit in each window: the slope that makes the residual's Laplacian
    // smallest, kept within 0..=1, and the offset that makes its mean 0.
    for i in lo..by - lo {
        let rows = lines_holding(i & 1 == ri) as f32;
        for j in lo..bx - lo {
            let k = i * bx + j;
            let count = rows * lines_holding(j & 1 == cj) as f32;
            let a = ((s.t[0][k] + MLRI_EPS) / (s.t[1][k] + MLRI_EPS)).clamp(0.0, 1.0);
            s.a[k] = a;
            s.b[k] = (s.t[2][k] - a * s.t[3][k]) / count;
        }
    }
    // Each fit averaged over the windows that hold the position.
    let lo2 = lo + WINDOW;
    box_sum(&s.a, &mut s.abar, &mut s.tmp, lo2);
    box_sum(&s.b, &mut s.bbar, &mut s.tmp, lo2);
    let inv = 1.0 / ((2 * WINDOW + 1) * (2 * WINDOW + 1)) as f32;
    let estimate = |k: usize| s.abar[k] * inv * g[k] + s.bbar[k] * inv;
    for i in (lo2..by - lo2).filter(|i| i & 1 == ri) {
        for j in (lo2..bx - lo2).filter(|j| j & 1 == cj) {
            let k = i * bx + j;
            s.res[k] = m[k] - estimate(k);
        }
    }
    // The estimate plus the residual interpolated bilinearly on the
    // colour's lattice; the sample itself where there is one.
    let lo3 = lo2 + 1;
    for i in lo3..by - lo3 {
        for j in lo3..bx - lo3 {
            let k = i * bx + j;
            let res = &s.res;
            out[k] = match (i & 1 == ri, j & 1 == cj) {
                (true, true) => m[k],
                (true, false) => estimate(k) + 0.5 * (res[k - 1] + res[k + 1]),
                (false, true) => estimate(k) + 0.5 * (res[k - bx] + res[k + bx]),
                (false, false) => estimate(k) + 0.25 * (res[k - bx - 1] + res[k - bx + 1] + res[k + bx - 1] + res[k + bx + 1]),
            };
        }
    }
}

/// Bilinear Bayer demosaicing: the engine's Bayer demosaic before
/// [`demosaic`], kept for comparison (`tests/bayer_demosaic.rs`) and for a
/// pattern [`demosaic`] does not take.
pub fn bilinear(raw: &[f32], width: u32, height: u32, pattern: &[u8]) -> Vec<f32> {
    let mut rgb = vec![0.0f32; width as usize * height as usize * 3];
    bilinear_into(raw, width, height, pattern, &mut rgb);
    rgb
}

fn bilinear_into(raw: &[f32], width: u32, height: u32, pattern: &[u8], rgb: &mut [f32]) {
    let w = width as usize;
    let h = height as usize;

    // Map CFA pattern to per-pixel color channel
    let cfa = |row: usize, col: usize| -> usize {
        let pr = row & 1;
        let pc = col & 1;
        pattern[pr * 2 + pc] as usize
    };

    for row in 0..h {
        for col in 0..w {
            let idx = row * w + col;
            let color = cfa(row, col);
            let out = idx * 3;

            // Set the known channel
            rgb[out + color] = raw[idx];

            // Interpolate missing channels
            match color {
                0 => {
                    // Red pixel: interpolate G and B
                    rgb[out + 1] = avg_cross(raw, w, h, row, col);
                    rgb[out + 2] = avg_diag(raw, w, h, row, col);
                }
                2 => {
                    // Blue pixel: interpolate R and G
                    rgb[out] = avg_diag(raw, w, h, row, col);
                    rgb[out + 1] = avg_cross(raw, w, h, row, col);
                }
                1 => {
                    // Green pixel: interpolate R and B
                    // Need to figure out which neighbors are R and which are B
                    let row_color = cfa(row, (col + 1) % 2);
                    let col_color = cfa((row + 1) % 2, col);
                    rgb[out + row_color] = avg_horiz(raw, w, row, col);
                    rgb[out + col_color] = avg_vert(raw, w, h, row, col);
                }
                _ => {}
            }
        }
    }
}

fn avg_cross(raw: &[f32], w: usize, h: usize, row: usize, col: usize) -> f32 {
    let mut sum = 0.0f32;
    let mut count = 0u32;
    if row > 0     { sum += raw[(row - 1) * w + col]; count += 1; }
    if row < h - 1 { sum += raw[(row + 1) * w + col]; count += 1; }
    if col > 0     { sum += raw[row * w + col - 1]; count += 1; }
    if col < w - 1 { sum += raw[row * w + col + 1]; count += 1; }
    if count > 0 { sum / count as f32 } else { 0.0 }
}

fn avg_diag(raw: &[f32], w: usize, h: usize, row: usize, col: usize) -> f32 {
    let mut sum = 0.0f32;
    let mut count = 0u32;
    if row > 0 && col > 0         { sum += raw[(row - 1) * w + col - 1]; count += 1; }
    if row > 0 && col < w - 1     { sum += raw[(row - 1) * w + col + 1]; count += 1; }
    if row < h - 1 && col > 0     { sum += raw[(row + 1) * w + col - 1]; count += 1; }
    if row < h - 1 && col < w - 1 { sum += raw[(row + 1) * w + col + 1]; count += 1; }
    if count > 0 { sum / count as f32 } else { 0.0 }
}

fn avg_horiz(raw: &[f32], w: usize, row: usize, col: usize) -> f32 {
    let mut sum = 0.0f32;
    let mut count = 0u32;
    if col > 0     { sum += raw[row * w + col - 1]; count += 1; }
    if col < w - 1 { sum += raw[row * w + col + 1]; count += 1; }
    if count > 0 { sum / count as f32 } else { 0.0 }
}

fn avg_vert(raw: &[f32], w: usize, h: usize, row: usize, col: usize) -> f32 {
    let mut sum = 0.0f32;
    let mut count = 0u32;
    if row > 0     { sum += raw[(row - 1) * w + col]; count += 1; }
    if row < h - 1 { sum += raw[(row + 1) * w + col]; count += 1; }
    if count > 0 { sum / count as f32 } else { 0.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PATTERNS: [[u8; 4]; 4] = [[0, 1, 1, 2], [2, 1, 1, 0], [1, 0, 2, 1], [1, 2, 0, 1]];

    /// A deterministic mosaic with detail at every scale.
    fn noise(w: usize, h: usize, seed: u64) -> Vec<f32> {
        let mut s = seed;
        (0..w * h)
            .map(|i| {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                let (x, y) = ((i % w) as f32, (i / w) as f32);
                0.3 + 0.2 * (x * 0.31).sin() * (y * 0.17).cos() + 0.1 * ((s >> 40) as f32 / (1u64 << 24) as f32)
            })
            .collect()
    }

    #[test]
    fn the_fallible_demosaic_refuses_a_size_it_cannot_allocate() {
        assert!(try_demosaic(&[], u32::MAX, u32::MAX, &[0, 1, 1, 2]).is_none());
    }

    #[test]
    fn the_fallible_demosaic_is_the_same_demosaic() {
        let raw = noise(36, 30, 1);
        let want = demosaic(&raw, 36, 30, &[1, 0, 2, 1]);
        assert_eq!(try_demosaic(&raw, 36, 30, &[1, 0, 2, 1]), Some(want));
    }

    #[test]
    fn the_patterns_are_read() {
        assert_eq!(bayer_layout(&[0, 1, 1, 2]), Some((1, [0, 2])));
        assert_eq!(bayer_layout(&[2, 1, 1, 0]), Some((1, [2, 0])));
        assert_eq!(bayer_layout(&[1, 0, 2, 1]), Some((0, [0, 2])));
        assert_eq!(bayer_layout(&[1, 2, 0, 1]), Some((0, [2, 0])));
        assert_eq!(bayer_layout(&[1, 1, 0, 2]), None);
        assert_eq!(bayer_layout(&[0, 1, 1, 0]), None);
        assert_eq!(bayer_layout(&[0, 1]), None);
    }

    #[test]
    fn reflection_keeps_parity() {
        for n in 2..9usize {
            for i in -40isize..40 {
                let r = reflect(i, n);
                assert!(r < n);
                assert_eq!(r as isize & 1, i & 1, "{i} in {n} went to {r}");
            }
        }
        assert_eq!(reflect(-1, 5), 1);
        assert_eq!(reflect(5, 5), 3);
    }

    #[test]
    fn every_sample_is_kept_and_a_flat_field_stays_flat() {
        for p in PATTERNS {
            let raw = noise(40, 34, 7);
            let rgb = demosaic(&raw, 40, 34, &p);
            for (i, v) in raw.iter().enumerate() {
                let c = p[(i / 40 & 1) * 2 + (i % 40 & 1)] as usize;
                assert_eq!(rgb[i * 3 + c], *v, "{p:?} sample {i}");
            }
            // A grey field, and one of a colour (as a white-balanced plane
            // of a coloured light is): each channel exactly flat.
            let colour = [0.42f32, 0.25, 0.61];
            let flat: Vec<f32> = (0..40 * 34).map(|i| colour[p[(i / 40 & 1) * 2 + (i % 40 & 1)] as usize]).collect();
            for px in demosaic(&flat, 40, 34, &p).chunks_exact(3) {
                for c in 0..3 {
                    assert!((px[c] - colour[c]).abs() < 1e-6, "{p:?}: {px:?}");
                }
            }
        }
    }

    /// Changing one sample changes nothing further than `REACH` away, and
    /// something at `REACH` on some pattern: the constant is the reach.
    #[test]
    fn reach_is_the_reach() {
        let (w, h) = (2 * R + 41, 2 * R + 39);
        let (cx, cy) = (w / 2, h / 2);
        let mut furthest = 0usize;
        for p in PATTERNS {
            for (dx, dy) in [(0, 0), (1, 0), (0, 1), (1, 1)] {
                let raw = noise(w, h, 3);
                let mut moved = raw.clone();
                moved[(cy + dy) * w + cx + dx] += 0.25;
                let (a, b) = (demosaic(&raw, w as u32, h as u32, &p), demosaic(&moved, w as u32, h as u32, &p));
                for i in 0..w * h {
                    if (0..3).any(|c| a[i * 3 + c] != b[i * 3 + c]) {
                        let (x, y) = (i % w, i / w);
                        let d = x.abs_diff(cx + dx).max(y.abs_diff(cy + dy));
                        assert!(d <= R, "{p:?}: a change reached {d} > {R}");
                        furthest = furthest.max(y.abs_diff(cy + dy));
                    }
                }
            }
        }
        assert_eq!(furthest, R, "the reach is smaller than REACH");
    }

    /// Rows of a frame demosaiced from a slice with `REACH` rows of context
    /// each side (an even number of rows in, as bands are) are bit-identical
    /// to the same rows of the whole frame, and tiling does not show.
    #[test]
    fn a_band_with_its_context_is_the_whole_frame() {
        let (w, h) = (TILE + 77, 2 * TILE + 51);
        for p in PATTERNS {
            let raw = noise(w, h, 11);
            let whole = demosaic(&raw, w as u32, h as u32, &p);
            for (y0, y1) in [(0, 40), (2 * R, 2 * R + 6), (130, 301), (h - 61, h), (R + 1, h - R - 3)] {
                let s0 = y0.saturating_sub(R) / 2 * 2;
                let s1 = (y1 + R).min(h);
                let band = demosaic(&raw[s0 * w..s1 * w], w as u32, (s1 - s0) as u32, &p);
                let skip = (y0 - s0) * w * 3;
                assert!(band[skip..skip + (y1 - y0) * w * 3].iter().zip(&whole[y0 * w * 3..y1 * w * 3]).all(|(a, b)| a.to_bits() == b.to_bits()), "{p:?} rows {y0}..{y1}");
            }
        }
    }

    #[test]
    fn small_frames_and_other_patterns_still_demosaic() {
        for (w, h) in [(2, 2), (3, 5), (17, 4), (5, 40)] {
            let raw = noise(w, h, 5);
            let rgb = demosaic(&raw, w as u32, h as u32, &[0, 1, 1, 2]);
            assert_eq!(rgb.len(), w * h * 3);
            assert!(rgb.iter().all(|v| v.is_finite()));
        }
        // Not a Bayer pattern: bilinear, as before.
        let raw = noise(8, 8, 9);
        assert_eq!(demosaic(&raw, 8, 8, &[0, 1, 1, 0]), bilinear(&raw, 8, 8, &[0, 1, 1, 0]));
        assert_eq!(demosaic(&raw[..8], 8, 1, &[0, 1, 1, 2]), bilinear(&raw[..8], 8, 1, &[0, 1, 1, 2]));
    }
}
