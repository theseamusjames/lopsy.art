//! Where the chart's patches are in a picture, and a robust mean of each
//! patch's centre.
//!
//! The chart is placed by the centres of its four corner patches, in the
//! picture's pixels (x right, y down): dark skin (patch 1), bluish green
//! (6), black (24) and white (19), the chart's corners in reading order
//! clockwise from the top left as it is printed, whichever way it lies in
//! the picture. A projective map (`homography`) takes chart coordinates,
//! column and row in patch pitches with patch centres at whole numbers
//! (0..=5, 0..=3), to the picture, so a chart seen at an angle is sampled
//! where its patches are. Each patch is sampled over a square about its
//! centre, `half` a pitch to each side in chart coordinates: a patch fills
//! about 85 % of its pitch on a ColorChecker Classic, so a `half` of 0.25
//! (the default) leaves room for corners placed a fifth of a pitch out.
//!
//! The mean is robust: samples near a channel's clip level and
//! samples that are not numbers are left out and counted, and each
//! channel's highest and lowest `trim` of what is left are dropped before
//! the mean (dust, a speck of specular glare, a hot pixel). The patch's
//! four quadrants are compared to catch a square that strays onto a
//! patch's edge or light that falls off across it.

use super::reference::{COLUMNS, ROWS};
use crate::homography::{self, Homography};

/// A sample at or above this fraction of its channel's clip level counts
/// as clipped: where the decoders' highlight reconstruction starts to
/// blend a channel toward its neighbours' colour
/// (`raf::highlights::RAMP_START`), so a value above it may not be the
/// sensor's own.
pub const CLIP_FRACTION: f32 = crate::raf::highlights::RAMP_START;

/// The chart's place in a picture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ChartGeometry {
    /// Unit square → picture: (0, 0) the dark skin patch's centre, (1, 0)
    /// bluish green's, (1, 1) black's, (0, 1) white's.
    to_picture: Homography,
    to_chart: Homography,
}

impl ChartGeometry {
    /// From the centres of the corner patches, in the picture's pixels:
    /// dark skin, bluish green, black, white.
    pub fn from_corner_centres(c: [[f64; 2]; 4]) -> Result<Self, String> {
        if c.iter().flatten().any(|v| !v.is_finite()) {
            return Err("a corner is not a number".into());
        }
        // The four corners must make a convex quadrilateral, all turning the
        // same way (either way: the chart may be seen mirrored in a mirror
        // shot, which nobody calibrates from, but the order still holds).
        let cross = |o: [f64; 2], a: [f64; 2], b: [f64; 2]| (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
        let turns: Vec<f64> = (0..4).map(|i| cross(c[i], c[(i + 1) % 4], c[(i + 2) % 4])).collect();
        if !(turns.iter().all(|t| *t > 0.0) || turns.iter().all(|t| *t < 0.0)) {
            return Err("the four corners do not make a convex quadrilateral in the order dark skin, bluish green, black, white".into());
        }
        let to_picture = homography::square_to_quad(c[0], c[1], c[2], c[3]);
        let to_chart = homography::invert(&to_picture).ok_or("the four corners do not span an area")?;
        let g = ChartGeometry { to_picture, to_chart };
        if g.pitch() < 6.0 {
            return Err(format!("the patches are {:.1} pixels apart: too small to sample", g.pitch()));
        }
        Ok(g)
    }

    /// A point in chart coordinates (column, row in pitches; patch
    /// centres at whole numbers) → the picture.
    pub fn to_picture(&self, col: f64, row: f64) -> [f64; 2] {
        let s = [col / (COLUMNS - 1) as f64, row / (ROWS - 1) as f64];
        homography::apply(&self.to_picture, s[0], s[1]).unwrap_or([f64::NAN, f64::NAN])
    }

    /// A picture point → chart coordinates, `None` beyond the horizon.
    pub fn to_chart(&self, x: f64, y: f64) -> Option<[f64; 2]> {
        let s = homography::apply(&self.to_chart, x, y)?;
        Some([s[0] * (COLUMNS - 1) as f64, s[1] * (ROWS - 1) as f64])
    }

    /// The centre of patch `i` (0..24) in the picture.
    pub fn patch_centre(&self, i: usize) -> [f64; 2] {
        self.to_picture((i % COLUMNS) as f64, (i / COLUMNS) as f64)
    }

    /// The mean distance between neighbouring patch centres, in pixels.
    pub fn pitch(&self) -> f64 {
        let d = |a: [f64; 2], b: [f64; 2]| (a[0] - b[0]).hypot(a[1] - b[1]);
        let across = d(self.to_picture(0.0, 0.0), self.to_picture(5.0, 0.0)) + d(self.to_picture(0.0, 3.0), self.to_picture(5.0, 3.0));
        let down = d(self.to_picture(0.0, 0.0), self.to_picture(0.0, 3.0)) + d(self.to_picture(5.0, 0.0), self.to_picture(5.0, 3.0));
        (across / 10.0 + down / 6.0) / 2.0
    }

    /// The patch whose sampling square (`half` a pitch about its centre)
    /// holds the picture point, and the point's offset from that centre in
    /// pitches.
    pub fn patch_at(&self, x: f64, y: f64, half: f64) -> Option<(usize, [f64; 2])> {
        let [u, v] = self.to_chart(x, y)?;
        let (col, row) = (u.round(), v.round());
        if !(0.0..COLUMNS as f64).contains(&col) || !(0.0..ROWS as f64).contains(&row) {
            return None;
        }
        let (du, dv) = (u - col, v - row);
        (du.abs() <= half && dv.abs() <= half).then_some((row as usize * COLUMNS + col as usize, [du, dv]))
    }

    /// The picture corners of patch `i`'s sampling square, clockwise from
    /// the chart's top left.
    pub fn sampling_square(&self, i: usize, half: f64) -> [[f64; 2]; 4] {
        let (c, r) = ((i % COLUMNS) as f64, (i / COLUMNS) as f64);
        [self.to_picture(c - half, r - half), self.to_picture(c + half, r - half), self.to_picture(c + half, r + half), self.to_picture(c - half, r + half)]
    }

    /// The pixel rectangle (x, y, width, height) that holds every sampling
    /// square, inside a `width`×`height` picture; `None` when it misses
    /// the picture.
    pub fn sampling_bounds(&self, half: f64, width: u32, height: u32) -> Option<(u32, u32, u32, u32)> {
        let corners = [
            self.to_picture(-half, -half),
            self.to_picture(COLUMNS as f64 - 1.0 + half, -half),
            self.to_picture(COLUMNS as f64 - 1.0 + half, ROWS as f64 - 1.0 + half),
            self.to_picture(-half, ROWS as f64 - 1.0 + half),
        ];
        let min = |k: usize| corners.iter().map(|c| c[k]).fold(f64::INFINITY, f64::min);
        let max = |k: usize| corners.iter().map(|c| c[k]).fold(f64::NEG_INFINITY, f64::max);
        let x0 = min(0).floor().max(0.0);
        let y0 = min(1).floor().max(0.0);
        let x1 = max(0).ceil().min(f64::from(width));
        let y1 = max(1).ceil().min(f64::from(height));
        (x1 > x0 && y1 > y0).then(|| (x0 as u32, y0 as u32, (x1 - x0) as u32, (y1 - y0) as u32))
    }
}

/// What one patch's square gathered.
#[derive(Clone, Debug, Default)]
pub struct PatchPixels {
    values: [Vec<f32>; 3],
    clipped: usize,
    not_numbers: usize,
    /// R + G + B of each sample, by quadrant of the square.
    quadrants: [Vec<f32>; 4],
}

/// A patch's robust measure.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PatchStats {
    /// The trimmed mean of each channel (not a number when `count` is 0).
    pub mean: [f64; 3],
    /// The standard deviation of each channel's kept samples, over its mean.
    pub relative_spread: [f64; 3],
    /// Samples used, and samples left out as clipped or not a number.
    pub count: usize,
    pub clipped: usize,
    pub not_numbers: usize,
    /// The largest difference of a quadrant's median (R + G + B) from the
    /// square's, over the square's.
    pub unevenness: f64,
}

impl PatchPixels {
    /// One sample at `offset` (pitches) from the patch centre. `clip` is
    /// each channel's clip level, when known.
    pub fn add(&mut self, rgb: [f32; 3], offset: [f64; 2], clip: Option<[f32; 3]>) {
        if rgb.iter().any(|v| !v.is_finite()) {
            self.not_numbers += 1;
            return;
        }
        if let Some(clip) = clip {
            if (0..3).any(|c| rgb[c] >= CLIP_FRACTION * clip[c]) {
                self.clipped += 1;
                return;
            }
        }
        for c in 0..3 {
            self.values[c].push(rgb[c]);
        }
        let q = usize::from(offset[0] >= 0.0) + 2 * usize::from(offset[1] >= 0.0);
        self.quadrants[q].push(rgb[0] + rgb[1] + rgb[2]);
    }

    /// The robust measure, dropping each channel's highest and lowest
    /// `trim` (0..0.5) of samples; `None` when the square held no pixel.
    /// When every pixel was left out (all clipped, say) the counts are kept
    /// and the mean is not a number.
    pub fn stats(&self, trim: f64) -> Option<PatchStats> {
        let n = self.values[0].len();
        if n == 0 {
            return (self.clipped + self.not_numbers > 0).then_some(PatchStats {
                mean: [f64::NAN; 3],
                relative_spread: [f64::NAN; 3],
                count: 0,
                clipped: self.clipped,
                not_numbers: self.not_numbers,
                unevenness: 0.0,
            });
        }
        let drop = ((n as f64) * trim.clamp(0.0, 0.49)).floor() as usize;
        let mut mean = [0.0; 3];
        let mut spread = [0.0; 3];
        for c in 0..3 {
            let mut v = self.values[c].clone();
            v.sort_unstable_by(f32::total_cmp);
            let kept = &v[drop..n - drop];
            let m = kept.iter().map(|&x| f64::from(x)).sum::<f64>() / kept.len() as f64;
            let var = kept.iter().map(|&x| (f64::from(x) - m).powi(2)).sum::<f64>() / kept.len() as f64;
            mean[c] = m;
            spread[c] = if m.abs() > 1e-12 { var.sqrt() / m.abs() } else { f64::INFINITY };
        }
        let median = |v: &mut Vec<f32>| {
            v.sort_unstable_by(f32::total_cmp);
            f64::from(v[v.len() / 2])
        };
        let total = median(&mut self.quadrants.iter().flatten().copied().collect());
        let unevenness = self
            .quadrants
            .iter()
            .filter(|q| !q.is_empty())
            .map(|q| (median(&mut q.clone()) - total).abs() / total.abs().max(1e-12))
            .fold(0.0, f64::max);
        Some(PatchStats { mean, relative_spread: spread, count: n, clipped: self.clipped, not_numbers: self.not_numbers, unevenness })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square_chart() -> ChartGeometry {
        // Patch centres 100 px apart, dark skin's at (150, 120).
        ChartGeometry::from_corner_centres([[150.0, 120.0], [650.0, 120.0], [650.0, 420.0], [150.0, 420.0]]).unwrap()
    }

    #[test]
    fn patches_are_found_where_they_are() {
        let g = square_chart();
        assert!((g.pitch() - 100.0).abs() < 1e-9);
        let c = g.patch_centre(7); // purplish blue: column 1, row 1
        assert!((c[0] - 250.0).abs() < 1e-9 && (c[1] - 220.0).abs() < 1e-9, "{c:?}");
        assert_eq!(g.patch_at(255.0, 210.0, 0.25).map(|p| p.0), Some(7));
        // Between patches, and off the chart.
        assert_eq!(g.patch_at(300.0, 220.0, 0.25), None);
        assert_eq!(g.patch_at(20.0, 20.0, 0.25), None);
        assert_eq!(g.sampling_bounds(0.25, 2000, 2000), Some((125, 95, 550, 350)));
        assert_eq!(g.sampling_bounds(0.25, 400, 300), Some((125, 95, 275, 205)));
    }

    #[test]
    fn a_turned_chart_is_read_in_its_own_order() {
        // The chart turned a quarter clockwise: dark skin at the top right.
        let g = ChartGeometry::from_corner_centres([[420.0, 150.0], [420.0, 650.0], [120.0, 650.0], [120.0, 150.0]]).unwrap();
        let white = g.patch_centre(18);
        assert!((white[0] - 120.0).abs() < 1e-9 && (white[1] - 150.0).abs() < 1e-9, "{white:?}");
        assert_eq!(g.patch_at(320.0, 250.0, 0.25).map(|p| p.0), Some(7));
    }

    #[test]
    fn corners_out_of_order_are_refused() {
        assert!(ChartGeometry::from_corner_centres([[150.0, 120.0], [650.0, 420.0], [650.0, 120.0], [150.0, 420.0]]).is_err());
        assert!(ChartGeometry::from_corner_centres([[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0]]).is_err());
    }

    #[test]
    fn the_mean_leaves_out_clipped_samples_and_outliers() {
        let mut p = PatchPixels::default();
        for i in 0..100 {
            let o = [if i % 2 == 0 { -0.1 } else { 0.1 }, if i % 4 < 2 { -0.1 } else { 0.1 }];
            p.add([0.2, 0.4, 0.3], o, Some([1.0, 1.0, 1.0]));
        }
        // A hot pixel, a clipped one and one that is not a number.
        p.add([5.0, 0.4, 0.3], [0.0, 0.0], None);
        p.add([0.2, 0.99, 0.3], [0.0, 0.0], Some([1.0, 1.0, 1.0]));
        p.add([f32::NAN, 0.4, 0.3], [0.0, 0.0], None);
        let s = p.stats(0.1).unwrap();
        assert!((s.mean[0] - 0.2).abs() < 1e-6 && (s.mean[1] - 0.4).abs() < 1e-6, "{s:?}");
        assert_eq!((s.count, s.clipped, s.not_numbers), (101, 1, 1));
        assert!(s.unevenness < 0.05, "{s:?}");
    }
}
