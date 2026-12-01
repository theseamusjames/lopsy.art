//! Rough corners made exact: the chart placement whose patch squares are
//! largest while still uniform.
//!
//! Each patch of a ColorChecker is one flat colour, about 85 % of its pitch
//! across, with black gaps between. A square about each patch centre is
//! nearly uniform while it lies inside its patch, and its spread jumps once
//! it takes in gap or a neighbour. A square smaller than the patch is
//! equally uniform anywhere inside, so it cannot say where the middle is;
//! but the larger it is, the less room it has, and the only place the
//! largest uniform square fits is the middle. So the snap grows the
//! squares: at each size it finds the corners that make the 24 squares'
//! summed spread least (a pattern search over each corner coordinate, and
//! the whole chart moved, scaled and turned, in steps that halve from a
//! tenth of a pitch to a two-hundredth), from where the last size left
//! them, and stops at the first size whose best spread is more than twice
//! the smallest size's: the squares no longer fit. It needs corners within
//! about a quarter of a pitch of right; further out it can settle on the
//! wrong patches, so the report says how far it moved them.

use super::sample::ChartGeometry;

/// The squares' half sides tried, in pitches, smallest first.
const SIZES: [f64; 7] = [0.28, 0.32, 0.35, 0.38, 0.40, 0.42, 0.44];
/// Sample points along each side of a square.
const GRID: usize = 15;
/// How much the best spread may grow over the smallest size's before a
/// size counts as too large.
const GROWTH: f64 = 2.0;

/// Linear RGBA pixels and where they are in the frame: picture pixel
/// (i, j) covers frame points `origin + (i, j) / scale` to `origin + (i +
/// 1, j + 1) / scale`.
pub struct Picture<'a> {
    pub rgba: &'a [f32],
    pub width: u32,
    pub height: u32,
    pub origin: [f64; 2],
    pub scale: f64,
}

impl Picture<'_> {
    /// Bilinear RGB at a frame point, `None` outside the picture.
    fn at(&self, x: f64, y: f64) -> Option<[f64; 3]> {
        let px = (x - self.origin[0]) * self.scale - 0.5;
        let py = (y - self.origin[1]) * self.scale - 0.5;
        if !(px >= 0.0 && py >= 0.0 && px < f64::from(self.width) - 1.0 && py < f64::from(self.height) - 1.0) {
            return None;
        }
        let (x0, y0) = (px.floor() as usize, py.floor() as usize);
        let (fx, fy) = (px - x0 as f64, py - y0 as f64);
        let w = self.width as usize;
        let get = |i: usize, j: usize, c: usize| f64::from(self.rgba[(j * w + i) * 4 + c]);
        Some(std::array::from_fn(|c| {
            let top = get(x0, y0, c) * (1.0 - fx) + get(x0 + 1, y0, c) * fx;
            let bottom = get(x0, y0 + 1, c) * (1.0 - fx) + get(x0 + 1, y0 + 1, c) * fx;
            top * (1.0 - fy) + bottom * fy
        }))
    }
}

/// The summed spread (variance of each channel) of the 24 squares of half
/// side `half` for corners `c`, over the chart's mean brightness squared;
/// `None` where a square leaves the picture or the corners make no chart.
pub fn spread(c: &[[f64; 2]; 4], half: f64, picture: &Picture) -> Option<f64> {
    let g = ChartGeometry::from_corner_centres(*c).ok()?;
    let mut total = 0.0;
    let mut brightness = 0.0;
    for i in 0..24 {
        let (col, row) = ((i % 6) as f64, (i / 6) as f64);
        let (mut sum, mut sq) = ([0.0; 3], [0.0; 3]);
        for a in 0..GRID {
            for b in 0..GRID {
                let u = col - half + 2.0 * half * a as f64 / (GRID - 1) as f64;
                let v = row - half + 2.0 * half * b as f64 / (GRID - 1) as f64;
                let p = g.to_picture(u, v);
                let rgb = picture.at(p[0], p[1])?;
                for k in 0..3 {
                    sum[k] += rgb[k];
                    sq[k] += rgb[k] * rgb[k];
                }
            }
        }
        let n = (GRID * GRID) as f64;
        for k in 0..3 {
            let mean = sum[k] / n;
            total += (sq[k] / n - mean * mean).max(0.0);
            brightness += mean;
        }
    }
    let mean = brightness / 72.0;
    (mean > 0.0).then(|| total / (mean * mean))
}

/// What the snap did.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Snapped {
    pub corners: [[f64; 2]; 4],
    /// The largest square (half side, in pitches) that still fitted.
    pub half: f64,
    /// The spread of squares of that size before and after.
    pub before: f64,
    pub after: f64,
    /// The furthest a corner moved, in pitches.
    pub moved: f64,
}

/// The corners near `c` with the least spread of squares of half side
/// `half` (a pattern search; see the module notes).
fn search(c: [[f64; 2]; 4], half: f64, pitch: f64, picture: &Picture) -> Option<([[f64; 2]; 4], f64)> {
    let mut best = (c, spread(&c, half, picture)?);
    // Moves of the whole chart: shift, scale and turn about its centre.
    let whole = |c: &[[f64; 2]; 4], kind: usize, step: f64| -> [[f64; 2]; 4] {
        let centre = [c.iter().map(|p| p[0]).sum::<f64>() / 4.0, c.iter().map(|p| p[1]).sum::<f64>() / 4.0];
        c.map(|p| {
            let (dx, dy) = (p[0] - centre[0], p[1] - centre[1]);
            match kind {
                0 => [p[0] + step, p[1]],
                1 => [p[0], p[1] + step],
                2 => {
                    let k = 1.0 + step / pitch / 4.0;
                    [centre[0] + dx * k, centre[1] + dy * k]
                }
                _ => {
                    let a = step / pitch / 4.0;
                    [centre[0] + dx * a.cos() - dy * a.sin(), centre[1] + dx * a.sin() + dy * a.cos()]
                }
            }
        })
    };
    let mut step = pitch / 10.0;
    while step > pitch / 200.0 {
        let mut improved = false;
        for sign in [1.0, -1.0] {
            let mut candidates: Vec<[[f64; 2]; 4]> = (0..4).map(|kind| whole(&best.0, kind, sign * step)).collect();
            for corner in 0..4 {
                for axis in 0..2 {
                    let mut moved = best.0;
                    moved[corner][axis] += sign * step;
                    candidates.push(moved);
                }
            }
            for candidate in candidates {
                if let Some(s) = spread(&candidate, half, picture) {
                    if s < best.1 {
                        best = (candidate, s);
                        improved = true;
                    }
                }
            }
        }
        if !improved {
            step /= 2.0;
        }
    }
    Some(best)
}

/// The corners near `start` that centre the patches (see the module
/// notes).
pub fn snap(start: [[f64; 2]; 4], picture: &Picture) -> Result<Snapped, String> {
    let pitch = ChartGeometry::from_corner_centres(start)?.pitch();
    let outside = "the chart reaches outside the picture to snap in";
    let (mut corners, base) = search(start, SIZES[0], pitch, picture).ok_or(outside)?;
    let mut fitted = (SIZES[0], spread(&start, SIZES[0], picture).ok_or(outside)?, base);
    for &half in &SIZES[1..] {
        let before = spread(&start, half, picture).ok_or(outside)?;
        let Some((next, after)) = search(corners, half, pitch, picture) else { break };
        if after > GROWTH * base {
            break;
        }
        corners = next;
        fitted = (half, before, after);
    }
    let moved = (0..4).map(|k| (corners[k][0] - start[k][0]).hypot(corners[k][1] - start[k][1])).fold(0.0, f64::max) / pitch;
    Ok(Snapped { corners, half: fitted.0, before: fitted.1, after: fitted.2, moved })
}
