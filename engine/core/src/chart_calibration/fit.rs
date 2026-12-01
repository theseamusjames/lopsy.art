//! The camera matrix fitted to a chart: white balance from the grey
//! patches, a linear least-squares start, then the matrix that minimises
//! the colour difference (CIEDE2000 or ΔE*ab) to the reference values.
//!
//! **The model.** `raw` is a patch's camera RGB before any white balance
//! (black subtracted, over the white level). The camera's response to the
//! light itself, its neutral `n` (green 1), comes from the grey patches,
//! which reflect the light's colour unchanged; dividing by it white-balances
//! a patch, `w = raw / n`. The fitted matrix `F` (balanced camera RGB → CIE
//! XYZ relative to D50) is held to `F · (1, 1, 1) = D50`: whatever the
//! camera calls neutral under that light is exactly neutral, so the grey
//! axis cannot pick up a cast however the other patches pull. (The chart's
//! greys are themselves a little off neutral; `super::calibrate` measures
//! the neutral again against their reference colours once a matrix is
//! fitted, [`neutral_against`].) A patch's prediction is `s · F · w`, `s`
//! the exposure (one number for the chart), times the light's gain at the
//! patch when the fit is asked to find how the light falls across the
//! chart ([`ForwardFit::light`]). `F` is what the DNG specification calls
//! a forward matrix.
//!
//! **The parameters.** `P = s · F` has columns `p1`, `p2` and
//! `p3 = s · D50 − p1 − p2`, so the constraint holds by construction and
//! the prediction `p1 · (w1 − w3) + p2 · (w2 − w3) + s · w3 · D50` is
//! linear in the seven numbers (`p1`, `p2`, `s`). The start is their
//! weighted least-squares solution in XYZ (each patch weighted by
//! `Y^(−4/3)`, about how a lightness difference grows as Y falls); the
//! refinement is Levenberg–Marquardt on the colour difference of every
//! patch, from that start, with the light's three numbers added when they
//! are fitted.
//!
//! Everything a body's entry in `camera_colour` needs follows from `F`: the
//! matrix to linear sRGB is `xyz_d50_to_linear_srgb · F`, whose rows sum to
//! one because `F` takes (1, 1, 1) to D50 and the Bradford adaptation takes
//! D50 to D65, sRGB's white.

use super::delta_e::{de2000, de2000_terms, de76, lab_to_xyz, xyz_to_lab, De2000Weights};
use crate::colorimetry::{self, Mat3};
use crate::dng::camera_color::xyz_d50_to_linear_srgb;

/// The difference the refinement minimises.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Metric {
    /// CIEDE2000 with lightness weight `kl` (1 for the reference
    /// conditions; 2 halves the weight of lightness errors, which uneven
    /// light on the chart causes and no matrix can fix).
    De2000 { kl: f64 },
    /// CIE ΔE*ab (1976).
    De76,
}

impl Default for Metric {
    fn default() -> Self {
        Metric::De2000 { kl: 1.0 }
    }
}

/// The reference white of the Lab values: the ICC D50 white.
pub const WHITE: [f64; 3] = colorimetry::PCS_D50;

/// A matrix, the chart's exposure and how the light falls across it: patch
/// XYZ (D50) = `scale · light(position) · forward · balanced camera RGB`,
/// `forward · (1, 1, 1) = D50`, and `light(p) = 1 + gradient · p`, a
/// patch's position being its column and row across the chart and its
/// squared distance from the frame's centre (`super::light_position`).
/// `light` is the gain that undoes uneven light: above 1 where the chart
/// was lit less (or the lens darkened it).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ForwardFit {
    pub forward: Mat3,
    pub scale: f64,
    /// How the light changes with a patch's [`FitPatch::position`]: all
    /// 0 unless the fit was asked to find it.
    pub gradient: [f64; 3],
}

impl ForwardFit {
    pub fn new(forward: Mat3, scale: f64) -> Self {
        ForwardFit { forward, scale, gradient: [0.0; 3] }
    }

    /// The gain that undoes the light's unevenness at a position.
    pub fn light(&self, position: [f64; 3]) -> f64 {
        1.0 + (0..3).map(|k| self.gradient[k] * position[k]).sum::<f64>()
    }

    pub fn predict_xyz(&self, w: [f64; 3], position: [f64; 3]) -> [f64; 3] {
        let k = self.scale * self.light(position);
        colorimetry::mat_vec(&self.forward, &w).map(|v| v * k)
    }

    pub fn predict_lab(&self, w: [f64; 3], position: [f64; 3]) -> [f64; 3] {
        xyz_to_lab(self.predict_xyz(w, position), WHITE)
    }

    /// `p1`, `p2` and `s` (see the module notes), and the gradient when
    /// it is fitted.
    fn params(&self, with_light: bool) -> Vec<f64> {
        let p = |r: usize, c: usize| self.forward[r][c] * self.scale;
        let mut t = vec![p(0, 0), p(1, 0), p(2, 0), p(0, 1), p(1, 1), p(2, 1), self.scale];
        if with_light {
            t.extend_from_slice(&self.gradient);
        }
        t
    }

    fn from_params(t: &[f64]) -> ForwardFit {
        let s = t[6];
        let mut forward = [[0.0; 3]; 3];
        for r in 0..3 {
            let (c1, c2) = (t[r], t[3 + r]);
            forward[r] = [c1 / s, c2 / s, WHITE[r] - (c1 + c2) / s];
        }
        let gradient = if t.len() >= 10 { [t[7], t[8], t[9]] } else { [0.0; 3] };
        ForwardFit { forward, scale: s, gradient }
    }
}

/// A patch for the fit: its white-balanced camera RGB, its reference
/// L*a*b* (D50), its weight (0 leaves it out) and where it is on the chart
/// and in the frame (`super::light_position`; only the light's gradient
/// reads it).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FitPatch {
    pub balanced: [f64; 3],
    pub lab: [f64; 3],
    pub weight: f64,
    pub position: [f64; 3],
}

/// The camera's neutral (green 1) from grey patches: per channel, the
/// least-squares slope through the origin of camera value against the
/// patch's reference luminance Y. `None` when the greys give no light.
pub fn neutral_from_greys(raw: &[[f64; 3]], reference_y: &[f64]) -> Option<[f64; 3]> {
    let mut slope = [0.0; 3];
    let yy: f64 = reference_y.iter().map(|y| y * y).sum();
    for (rgb, y) in raw.iter().zip(reference_y) {
        for c in 0..3 {
            slope[c] += rgb[c] * y / yy;
        }
    }
    (slope.iter().all(|v| v.is_finite() && *v > 0.0)).then(|| slope.map(|v| v / slope[1]))
}

/// The camera's neutral (green 1) from grey patches whose balanced camera
/// RGB under a fitted matrix is `expected` (the matrix's inverse applied to
/// their reference XYZ): per channel, the least-squares slope through the
/// origin of camera value against expected value. With `expected` all
/// grey this is [`neutral_from_greys`].
pub fn neutral_against(raw: &[[f64; 3]], expected: &[[f64; 3]]) -> Option<[f64; 3]> {
    let mut slope = [0.0; 3];
    for c in 0..3 {
        let (num, den) = raw.iter().zip(expected).fold((0.0, 0.0), |(n, d), (r, e)| (n + r[c] * e[c], d + e[c] * e[c]));
        slope[c] = num / den;
    }
    (slope.iter().all(|v| v.is_finite() && *v > 0.0)).then(|| slope.map(|v| v / slope[1]))
}

/// The weighted linear least-squares start (see the module notes).
pub fn fit_linear(patches: &[FitPatch]) -> Result<ForwardFit, String> {
    let mut ata = vec![vec![0.0; 7]; 7];
    let mut atb = vec![0.0; 7];
    let mut used = 0;
    for p in patches.iter().filter(|p| p.weight > 0.0) {
        let xyz = lab_to_xyz(p.lab, WHITE);
        let omega = p.weight / xyz[1].max(0.01).powf(4.0 / 3.0);
        let [w1, w2, w3] = p.balanced;
        for r in 0..3 {
            let mut row = [0.0; 7];
            row[r] = w1 - w3;
            row[3 + r] = w2 - w3;
            row[6] = w3 * WHITE[r];
            for i in 0..7 {
                atb[i] += omega * row[i] * xyz[r];
                for j in 0..7 {
                    ata[i][j] += omega * row[i] * row[j];
                }
            }
        }
        used += 1;
    }
    if used < 4 {
        return Err(format!("{used} usable patches: a matrix needs at least 4"));
    }
    let t = solve(ata, atb).ok_or("the patches do not determine a matrix (their colours are too alike)")?;
    if !(t[6] > 0.0) {
        return Err("the fitted exposure is not positive: are the patches in the right order?".into());
    }
    Ok(ForwardFit::from_params(&t))
}

/// The residuals of every weighted patch: three numbers each whose length
/// is the patch's colour difference, times the square root of its weight.
fn residuals(fit: &ForwardFit, patches: &[FitPatch], metric: Metric, out: &mut Vec<f64>) {
    out.clear();
    for p in patches.iter().filter(|p| p.weight > 0.0) {
        let lab = fit.predict_lab(p.balanced, p.position);
        let k = p.weight.sqrt();
        let r = match metric {
            Metric::De2000 { kl } => de2000_terms(p.lab, lab, De2000Weights { kl, ..Default::default() }),
            Metric::De76 => [lab[0] - p.lab[0], lab[1] - p.lab[1], lab[2] - p.lab[2]],
        };
        out.extend(r.iter().map(|v| v * k));
    }
}

fn cost(r: &[f64]) -> f64 {
    r.iter().map(|v| v * v).sum()
}

/// Levenberg–Marquardt from `start` on the colour difference of every
/// weighted patch, the neutral constraint kept (see the module notes).
/// With `fit_light` the light's gradient is fitted too: three more
/// numbers (across the chart, down it, and with the square of the distance
/// from the frame's centre, as a lens darkens toward its corners), for a
/// chart lit unevenly, which would otherwise pull the matrix.
pub fn refine(start: ForwardFit, patches: &[FitPatch], metric: Metric, fit_light: bool) -> ForwardFit {
    let mut t = start.params(fit_light);
    let k = t.len();
    let mut r = Vec::new();
    residuals(&ForwardFit::from_params(&t), patches, metric, &mut r);
    let mut c = cost(&r);
    let mut lambda = 1e-3;
    let (mut plus, mut minus) = (Vec::new(), Vec::new());
    for _ in 0..200 {
        // Central-difference Jacobian.
        let m = r.len();
        let mut jac = vec![vec![0.0; k]; m];
        for j in 0..k {
            let h = 1e-6 * t[j].abs().max(1e-3);
            let (mut tp, mut tm) = (t.clone(), t.clone());
            tp[j] += h;
            tm[j] -= h;
            residuals(&ForwardFit::from_params(&tp), patches, metric, &mut plus);
            residuals(&ForwardFit::from_params(&tm), patches, metric, &mut minus);
            for i in 0..m {
                jac[i][j] = (plus[i] - minus[i]) / (2.0 * h);
            }
        }
        let mut jtj = vec![vec![0.0; k]; k];
        let mut jtr = vec![0.0; k];
        for (row, ri) in jac.iter().zip(&r) {
            for a in 0..k {
                jtr[a] -= row[a] * ri;
                for b in 0..k {
                    jtj[a][b] += row[a] * row[b];
                }
            }
        }
        let mut improved = false;
        for _ in 0..12 {
            let mut damped = jtj.clone();
            for (a, row) in damped.iter_mut().enumerate() {
                row[a] += lambda * jtj[a][a].max(1e-12);
            }
            let Some(step) = solve(damped, jtr.clone()) else {
                lambda *= 10.0;
                continue;
            };
            let mut next = t.clone();
            for a in 0..k {
                next[a] += step[a];
            }
            if !(next[6] > 0.0) {
                lambda *= 10.0;
                continue;
            }
            residuals(&ForwardFit::from_params(&next), patches, metric, &mut plus);
            let next_cost = cost(&plus);
            if next_cost.is_finite() && next_cost < c {
                let gain = c - next_cost;
                t = next;
                std::mem::swap(&mut r, &mut plus);
                c = next_cost;
                lambda = (lambda / 3.0).max(1e-12);
                improved = gain > 1e-14 * c.max(1e-30);
                break;
            }
            lambda *= 10.0;
        }
        if !improved {
            break;
        }
    }
    ForwardFit::from_params(&t)
}

/// The exposure that minimises the summed squared colour difference of
/// `forward` over the weighted patches, under the light `gradient`: a
/// golden-section search on log scale around the exposure that matches the
/// patches' luminance.
pub fn best_scale(forward: &Mat3, gradient: [f64; 3], patches: &[FitPatch], metric: Metric) -> f64 {
    let (mut num, mut den) = (0.0, 0.0);
    for p in patches.iter().filter(|p| p.weight > 0.0) {
        let y = colorimetry::mat_vec(forward, &p.balanced)[1];
        num += y * lab_to_xyz(p.lab, WHITE)[1];
        den += y * y;
    }
    let start = if den > 0.0 && num > 0.0 { num / den } else { 1.0 };
    let total = |log_s: f64| {
        let fit = ForwardFit { forward: *forward, scale: log_s.exp(), gradient };
        let mut r = Vec::new();
        residuals(&fit, patches, metric, &mut r);
        cost(&r)
    };
    let (mut a, mut b) = (start.ln() - 1.5, start.ln() + 1.5);
    let g = (5f64.sqrt() - 1.0) / 2.0;
    let (mut x1, mut x2) = (b - g * (b - a), a + g * (b - a));
    let (mut f1, mut f2) = (total(x1), total(x2));
    for _ in 0..80 {
        if f1 < f2 {
            b = x2;
            x2 = x1;
            f2 = f1;
            x1 = b - g * (b - a);
            f1 = total(x1);
        } else {
            a = x1;
            x1 = x2;
            f1 = f2;
            x2 = a + g * (b - a);
            f2 = total(x2);
        }
    }
    ((a + b) / 2.0).exp()
}

/// A patch's colour differences under a fit: (ΔE00, ΔE*ab), and the
/// predicted L*a*b*.
pub fn patch_error(fit: &ForwardFit, p: &FitPatch) -> (f64, f64, [f64; 3]) {
    let lab = fit.predict_lab(p.balanced, p.position);
    (de2000(p.lab, lab), de76(p.lab, lab), lab)
}

/// Balanced camera RGB → linear sRGB (D65), the form `camera_colour`
/// stores: rows sum to one.
pub fn cam_to_srgb(forward: &Mat3) -> Mat3 {
    colorimetry::mat_mul(&xyz_d50_to_linear_srgb(), forward)
}

/// The forward matrix a `camera_colour` matrix (or any develop
/// `camToRgb`, rows summing to one) stands for.
pub fn forward_from_cam_to_srgb(m: &[f32; 9]) -> Mat3 {
    let m: Mat3 = std::array::from_fn(|r| std::array::from_fn(|c| f64::from(m[r * 3 + c])));
    colorimetry::mat_mul(&colorimetry::mat_inverse(&xyz_d50_to_linear_srgb()), &m)
}

/// A DNG ColorMatrix (XYZ → the camera's own RGB, unbalanced) for the
/// calibration illuminant `illuminant_xy`, from the forward matrix and the
/// camera's neutral under that light: `diag(neutral) · F⁻¹ · Bradford(light
/// → D50)`, so the light's XYZ (Y = 1) maps to `neutral` (green 1).
pub fn color_matrix(forward: &Mat3, neutral: [f64; 3], illuminant_xy: (f64, f64)) -> Mat3 {
    let light = colorimetry::xy_to_xyz(illuminant_xy.0, illuminant_xy.1);
    let cat = colorimetry::bradford_adaptation(&light, &WHITE);
    let inv = colorimetry::mat_mul(&colorimetry::mat_inverse(forward), &cat);
    std::array::from_fn(|r| inv[r].map(|v| v * neutral[r] / neutral[1]))
}

/// `m` rounded to four places with each row summing to exactly one: the
/// diagonal takes what rounding left over, as the entries of
/// `camera_colour` do.
pub fn rows_summing_to_one(m: &Mat3) -> [f64; 9] {
    let round = |v: f64| (v * 1e4).round() / 1e4;
    let mut out = [0.0; 9];
    for r in 0..3 {
        let mut off = 0.0;
        for c in 0..3 {
            if c != r {
                out[r * 3 + c] = round(m[r][c]);
                off += out[r * 3 + c];
            }
        }
        out[r * 3 + r] = round(1.0 - off);
    }
    out
}

/// Solve `a · x = b` (n × n) by Gaussian elimination with partial pivoting.
pub(crate) fn solve(mut a: Vec<Vec<f64>>, mut b: Vec<f64>) -> Option<Vec<f64>> {
    let n = b.len();
    let scale = a.iter().flatten().fold(0.0f64, |m, v| m.max(v.abs()));
    if !(scale > 0.0) {
        return None;
    }
    for col in 0..n {
        let pivot = (col..n).max_by(|&i, &j| a[i][col].abs().total_cmp(&a[j][col].abs()))?;
        if a[pivot][col].abs() < 1e-13 * scale {
            return None;
        }
        a.swap(col, pivot);
        b.swap(col, pivot);
        for row in col + 1..n {
            let f = a[row][col] / a[col][col];
            if f != 0.0 {
                for k in col..n {
                    a[row][k] -= f * a[col][k];
                }
                b[row] -= f * b[col];
            }
        }
    }
    let mut x = vec![0.0; n];
    for row in (0..n).rev() {
        let s: f64 = (row + 1..n).map(|k| a[row][k] * x[k]).sum();
        x[row] = (b[row] - s) / a[row][row];
    }
    x.iter().all(|v| v.is_finite()).then_some(x)
}

#[cfg(test)]
mod tests {
    use super::super::reference::COLORCHECKER_2014;
    use super::*;

    /// A camera that is not sRGB: the Sony ILCE-6000's matrix in
    /// `camera_colour`, as a forward matrix, its rows made to sum to one
    /// exactly (they do to f32's precision).
    fn truth() -> Mat3 {
        let m = crate::camera_colour::sony("ILCE-6000").unwrap();
        let exact: [f64; 9] = std::array::from_fn(|i| f64::from(m[i]) / (0..3).map(|c| f64::from(m[i / 3 * 3 + c])).sum::<f64>());
        let f: Mat3 = std::array::from_fn(|r| std::array::from_fn(|c| exact[r * 3 + c]));
        colorimetry::mat_mul(&colorimetry::mat_inverse(&xyz_d50_to_linear_srgb()), &f)
    }

    /// The chart through `forward` at exposure `scale`: each patch's
    /// balanced camera RGB.
    fn chart(forward: &Mat3, scale: f64) -> Vec<FitPatch> {
        let inv = colorimetry::mat_inverse(forward);
        COLORCHECKER_2014
            .lab
            .iter()
            .map(|lab| {
                let xyz = lab_to_xyz(*lab, WHITE);
                FitPatch { balanced: colorimetry::mat_vec(&inv, &xyz).map(|v| v / scale), lab: *lab, weight: 1.0, position: [0.0; 3] }
            })
            .collect()
    }

    fn max_diff(a: &Mat3, b: &Mat3) -> f64 {
        (0..9).map(|i| (a[i / 3][i % 3] - b[i / 3][i % 3]).abs()).fold(0.0, f64::max)
    }

    #[test]
    fn a_forward_matrix_keeps_white_white() {
        let f = truth();
        let white = colorimetry::mat_vec(&f, &[1.0, 1.0, 1.0]);
        for c in 0..3 {
            assert!((white[c] - WHITE[c]).abs() < 1e-4, "{white:?}");
        }
        let m = cam_to_srgb(&f);
        for row in m {
            assert!((row.iter().sum::<f64>() - 1.0).abs() < 1e-4, "{m:?}");
        }
    }

    #[test]
    fn exact_patches_give_back_the_matrix_and_the_exposure() {
        let f = truth();
        let patches = chart(&f, 0.8);
        let linear = fit_linear(&patches).unwrap();
        assert!(max_diff(&linear.forward, &f) < 1e-6, "{:?}", linear.forward);
        assert!((linear.scale - 0.8).abs() < 1e-6);
        let fitted = refine(linear, &patches, Metric::default(), false);
        assert!(max_diff(&fitted.forward, &f) < 1e-6);
        for p in &patches {
            assert!(patch_error(&fitted, p).0 < 1e-6);
        }
    }

    #[test]
    fn the_refinement_lowers_the_colour_difference_from_a_poor_start() {
        let f = truth();
        let mut patches = chart(&f, 1.0);
        // Disturb the camera values the way a real camera departs from a
        // matrix: each patch a little off.
        for (i, p) in patches.iter_mut().enumerate() {
            let k = [1.0 + 0.03 * ((i * 7 % 5) as f64 - 2.0) / 2.0, 1.0, 1.0 + 0.03 * ((i * 3 % 4) as f64 - 1.5) / 1.5];
            p.balanced = std::array::from_fn(|c| p.balanced[c] * k[c]);
        }
        let linear = fit_linear(&patches).unwrap();
        let fitted = refine(linear, &patches, Metric::default(), false);
        let total = |fit: &ForwardFit| patches.iter().map(|p| patch_error(fit, p).0.powi(2)).sum::<f64>();
        assert!(total(&fitted) < total(&linear), "{} ≥ {}", total(&fitted), total(&linear));
        // The constraint survives the refinement.
        let white = colorimetry::mat_vec(&fitted.forward, &[1.0, 1.0, 1.0]);
        assert!((0..3).all(|c| (white[c] - WHITE[c]).abs() < 1e-12), "{white:?}");
    }

    #[test]
    fn the_best_exposure_of_a_fixed_matrix_is_found() {
        let f = truth();
        let patches = chart(&f, 1.7);
        let s = best_scale(&f, [0.0; 3], &patches, Metric::default());
        assert!((s - 1.7).abs() < 1e-6, "{s}");
    }

    #[test]
    fn greys_give_the_neutral() {
        let n = [0.45, 1.0, 0.71];
        let raw: Vec<[f64; 3]> = [0.6, 0.35, 0.19, 0.09].iter().map(|y| n.map(|v| v * y * 0.9)).collect();
        let got = neutral_from_greys(&raw, &[0.6, 0.35, 0.19, 0.09]).unwrap();
        assert!((0..3).all(|c| (got[c] - n[c]).abs() < 1e-12), "{got:?}");
        assert!(neutral_from_greys(&[[0.0, 0.0, 0.0]], &[0.5]).is_none());
    }

    #[test]
    fn rounding_keeps_rows_at_one() {
        let m = rows_summing_to_one(&cam_to_srgb(&truth()));
        for row in m.chunks_exact(3) {
            assert!((row.iter().sum::<f64>() - 1.0).abs() < 1e-9, "{m:?}");
        }
        let expected = crate::camera_colour::sony("ILCE-6000").unwrap();
        for i in 0..9 {
            assert!((m[i] - f64::from(expected[i])).abs() < 2e-4, "{m:?}");
        }
    }

    /// The ColorMatrix maps the light to the camera's neutral, and the
    /// engine's own DNG method turns the pair back into the same camera →
    /// XYZ (D50).
    #[test]
    fn the_color_matrix_and_forward_matrix_agree_with_the_dng_method() {
        use crate::dng::camera_color::{standard_illuminant_xy, Calibration, DngCalibration};
        let f = truth();
        let neutral = [0.52, 1.0, 0.68];
        let xy = standard_illuminant_xy(20).unwrap();
        let cm = color_matrix(&f, neutral, xy);
        let back = colorimetry::mat_vec(&cm, &colorimetry::xy_to_xyz(xy.0, xy.1));
        assert!((0..3).all(|c| (back[c] - neutral[c]).abs() < 1e-9), "{back:?}");
        let flat = |m: &Mat3| std::array::from_fn::<f64, 9, _>(|i| m[i / 3][i % 3]);
        for forward_matrix in [Some(flat(&f)), None] {
            let cal = DngCalibration {
                first: Calibration { illuminant: 20, color_matrix: flat(&cm), forward_matrix, camera_calibration: None },
                second: None,
                analog_balance: [1.0, 1.0, 1.0],
                as_shot_neutral: Some(neutral),
                as_shot_white_xy: None,
                baseline_exposure: 0.0,
            };
            let (white, n) = cal.as_shot().unwrap();
            assert!((white.0 - xy.0).abs() < 1e-6 && (white.1 - xy.1).abs() < 1e-6, "{white:?}");
            let cam_to_xyz = cal.camera_to_xyz_d50(white, n).unwrap();
            // Camera → XYZ of the unbalanced camera RGB is F · diag(1 / n).
            for r in 0..3 {
                for c in 0..3 {
                    let expected = f[r][c] / neutral[c];
                    assert!((cam_to_xyz[r][c] - expected).abs() < 1e-6, "[{r}][{c}] {} ≠ {expected}", cam_to_xyz[r][c]);
                }
            }
        }
    }
}
