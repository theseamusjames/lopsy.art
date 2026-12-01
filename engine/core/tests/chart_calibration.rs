//! The chart calibration (`lopsy_core::chart_calibration`) on synthetic
//! charts with a known camera: a ColorChecker rendered through a known
//! camera matrix, under a light the camera sees as a known neutral, with
//! the as-shot white balance a RAW decode applies, lens fall-off, sensor
//! noise and a chart seen at an angle. The fit must give the camera's
//! matrix back.
//!
//! Two pictures: one built in memory in the RAW renders' units (sampling and
//! fit), and one written as an X-Trans RAF and read back through the RAW
//! interface (`raw::prepare`, the window renders, the demosaic), which is
//! the path `lopsy-calibrate` takes with a real file.
//!
//! `cargo test -p lopsy-core --test chart_calibration -- --nocapture`
//! prints each case's numbers.

#[path = "support/synthetic_raf.rs"]
#[allow(dead_code)]
mod synthetic_raf;

use lopsy_core::chart_calibration::delta_e::lab_to_xyz;
use lopsy_core::chart_calibration::fit::{self, Metric, WHITE};
use lopsy_core::chart_calibration::measure::{measure_raw, measure_rgba, SampleOptions};
use lopsy_core::chart_calibration::reference::{COLORCHECKER_2014, NEUTRAL_PATCHES};
use lopsy_core::chart_calibration::sample::{ChartGeometry, PatchStats};
use lopsy_core::chart_calibration::{calibrate, light_position, Calibration, CalibrationInput, Which};
use lopsy_core::colorimetry::{mat_inverse, mat_vec, Mat3};
use synthetic_raf::SyntheticRaf;

/// The camera: the Sony ILCE-6000's matrix in `camera_colour` (rows made
/// to sum to one exactly), as balanced camera RGB → linear sRGB.
fn true_cam_to_srgb() -> [f64; 9] {
    let m = lopsy_core::camera_colour::sony("ILCE-6000").unwrap();
    std::array::from_fn(|i| f64::from(m[i]) / (0..3).map(|c| f64::from(m[i / 3 * 3 + c])).sum::<f64>())
}

fn true_forward() -> Mat3 {
    let m = true_cam_to_srgb().map(|v| v as f32);
    fit::forward_from_cam_to_srgb(&m)
}

/// The camera's RGB for the light (green 1): a daylight seen by a sensor
/// whose red and blue are less sensitive than its green.
const NEUTRAL: [f64; 3] = [0.47, 1.0, 0.66];

/// The camera's own RGB of each patch at exposure `scale` (the white
/// patch's green near `scale`).
fn patch_raw(scale: f64) -> Vec<[f64; 3]> {
    let inv = mat_inverse(&true_forward());
    COLORCHECKER_2014
        .lab
        .iter()
        .map(|lab| {
            let w = mat_vec(&inv, &lab_to_xyz(*lab, WHITE));
            std::array::from_fn(|c| scale * w[c] * NEUTRAL[c])
        })
        .collect()
}

/// A deterministic Gaussian source (xorshift and Box–Muller).
struct Noise(u64);

impl Noise {
    fn uniform(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        ((self.0 >> 11) as f64 + 0.5) / (1u64 << 53) as f64
    }

    fn gaussian(&mut self) -> f64 {
        let (u, v) = (self.uniform(), self.uniform());
        (-2.0 * u.ln()).sqrt() * (std::f64::consts::TAU * v).cos()
    }
}

/// How the synthetic picture departs from the ideal.
#[derive(Clone, Copy)]
struct Conditions {
    /// Fall-off at the frame's corner: brightness `1 − vignette · r²`, `r`
    /// the distance from the centre over the half-diagonal.
    vignette: f64,
    /// Light falling across the frame from left to right: brightness
    /// `1 + tilt · (x / width − 0.5)`.
    tilt: f64,
    /// Sensor noise: variance `shot · v + read²` in the camera's own units.
    shot: f64,
    read: f64,
}

const CLEAN: Conditions = Conditions { vignette: 0.0, tilt: 0.0, shot: 0.0, read: 0.0 };
/// A lens that loses 30 % toward the frame's corners (about 10 % across
/// the chart), and noise.
const REALISTIC: Conditions = Conditions { vignette: 0.3, tilt: 0.0, shot: 2e-4, read: 2e-3 };

/// The scene's camera RGB at frame pixel (x, y): a patch, the chart's
/// black surround, or a mid-grey background; with fall-off but no noise.
fn scene(geometry: &ChartGeometry, raw: &[[f64; 3]], size: (u32, u32), c: Conditions, x: f64, y: f64) -> [f64; 3] {
    let (w, h) = (f64::from(size.0), f64::from(size.1));
    let r2 = ((x - w / 2.0).powi(2) + (y - h / 2.0).powi(2)) / ((w / 2.0).powi(2) + (h / 2.0).powi(2));
    let fall = (1.0 - c.vignette * r2) * (1.0 + c.tilt * (x / w - 0.5));
    let [u, v] = geometry.to_chart(x, y).unwrap_or([-9.0, -9.0]);
    let (col, row) = (u.round(), v.round());
    let base = if (0.0..=5.0).contains(&col) && (0.0..=3.0).contains(&row) && (u - col).abs() < 0.42 && (v - row).abs() < 0.42 {
        raw[(row as usize) * 6 + col as usize]
    } else if (-0.65..=5.65).contains(&u) && (-0.65..=3.65).contains(&v) {
        NEUTRAL.map(|n| 0.012 * n)
    } else {
        NEUTRAL.map(|n| 0.15 * n)
    };
    base.map(|v| v * fall)
}

fn noisy(v: f64, c: Conditions, noise: &mut Noise) -> f64 {
    v + (c.shot * v.max(0.0) + c.read * c.read).sqrt() * noise.gaussian()
}

/// The patches' camera RGB from the measures, over the clip levels.
fn camera_rgb(stats: &[Option<PatchStats>], clip: [f64; 3]) -> Vec<Option<[f64; 3]>> {
    stats.iter().map(|s| s.filter(|s| s.count > 0).map(|s| std::array::from_fn(|c| s.mean[c] / clip[c]))).collect()
}

/// The fit, with the X-T5's matrix as the "current" one to compare with.
fn calibrate_patches(rgb: Vec<Option<[f64; 3]>>, metric: Metric, fit_light: bool, chart: (&ChartGeometry, (u32, u32))) -> Calibration {
    let current = lopsy_core::camera_colour::fujifilm("X-T5").unwrap();
    let input = CalibrationInput {
        camera_rgb: rgb,
        reference: &COLORCHECKER_2014.lab,
        neutral_patches: &NEUTRAL_PATCHES,
        weights: vec![1.0; 24],
        positions: (0..24).map(|i| light_position(i, Some(chart))).collect(),
        fit_light,
        current_cam_to_srgb: Some(current),
        metric,
    };
    calibrate(&input).unwrap()
}

/// The largest difference of the fitted `camera_colour` matrix from the
/// camera's.
fn matrix_error(cal: &Calibration) -> f64 {
    let m = cal.cam_to_srgb();
    let t = true_cam_to_srgb();
    (0..9).map(|i| (m[i / 3][i % 3] - t[i]).abs()).fold(0.0, f64::max)
}

fn neutral_error(cal: &Calibration) -> f64 {
    (0..3).map(|c| (cal.neutral[c] / NEUTRAL[c] - 1.0).abs()).fold(0.0, f64::max)
}

fn report(name: &str, cal: &Calibration) {
    let s = |w| cal.summary(w).map_or("-".into(), |s: lopsy_core::chart_calibration::Summary| format!("mean {:.3} max {:.3}", s.mean, s.max));
    println!("{name}: matrix off by at most {:.4}, neutral by {:.3}%; ΔE00 linear {}, fitted {}, X-T5's matrix {}", matrix_error(cal), neutral_error(cal) * 100.0, s(Which::Linear), s(Which::Fitted), s(Which::Current));
    println!("    fitted {:?}", fit::rows_summing_to_one(&cal.cam_to_srgb()));
}

/// The chart seen at an angle in a `w`×`h` frame: the corner patches'
/// centres.
fn corners(w: f64, h: f64) -> [[f64; 2]; 4] {
    [[0.22 * w, 0.24 * h], [0.79 * w, 0.21 * h], [0.81 * w, 0.76 * h], [0.20 * w, 0.78 * h]]
}

/// An RGBA picture in the RAW renders' units: the camera's own RGB times
/// the as-shot gains, which are also the clip levels.
fn picture(w: u32, h: u32, geometry: &ChartGeometry, raw: &[[f64; 3]], c: Conditions, gain: [f64; 3]) -> Vec<f32> {
    let mut noise = Noise(0x9e37_79b9_7f4a_7c15);
    let mut out = Vec::with_capacity((w * h * 4) as usize);
    for y in 0..h {
        for x in 0..w {
            let v = scene(geometry, raw, (w, h), c, f64::from(x) + 0.5, f64::from(y) + 0.5);
            for ch in 0..3 {
                out.push((noisy(v[ch], c, &mut noise).min(1.0) * gain[ch]) as f32);
            }
            out.push(1.0);
        }
    }
    out
}

#[test]
fn an_exact_chart_gives_back_the_camera() {
    let (w, h) = (900, 600);
    let geometry = ChartGeometry::from_corner_centres(corners(900.0, 600.0)).unwrap();
    let gain = [2.05, 1.0, 1.52];
    let rgba = picture(w, h, &geometry, &patch_raw(0.7), CLEAN, gain);
    let stats = measure_rgba(&rgba, w, h, &geometry, SampleOptions::default(), Some(gain.map(|g| g as f32)));
    let cal = calibrate_patches(camera_rgb(&stats, gain), Metric::default(), false, (&geometry, (w, h)));
    report("exact chart", &cal);
    assert!(matrix_error(&cal) < 1e-4, "{}", matrix_error(&cal));
    assert!(neutral_error(&cal) < 1e-5);
    assert!(cal.summary(Which::Fitted).unwrap().max < 1e-3);
    // Every patch measured from at least a few hundred pixels.
    assert!(stats.iter().all(|s| s.unwrap().count > 300), "{:?}", stats.iter().map(|s| s.unwrap().count).collect::<Vec<_>>());
}

#[test]
fn noise_white_balance_and_fall_off_still_give_the_camera() {
    let (w, h) = (900, 600);
    let geometry = ChartGeometry::from_corner_centres(corners(900.0, 600.0)).unwrap();
    let gain = [2.05, 1.0, 1.52];
    let rgba = picture(w, h, &geometry, &patch_raw(0.7), REALISTIC, gain);
    let stats = measure_rgba(&rgba, w, h, &geometry, SampleOptions::default(), Some(gain.map(|g| g as f32)));
    let rgb = camera_rgb(&stats, gain);
    let chart = (&geometry, (w, h));
    let cal = calibrate_patches(rgb.clone(), Metric::default(), false, chart);
    report("noise, white balance, 30% fall-off", &cal);
    // The fall-off darkens the chart's edge patches by up to about 10 %
    // against its middle. No matrix makes up for that: it shows as
    // lightness error, and pulls the matrix a little.
    assert!(matrix_error(&cal) < 0.05, "{}", matrix_error(&cal));
    assert!(neutral_error(&cal) < 0.01, "{}", neutral_error(&cal));
    let fitted = cal.summary(Which::Fitted).unwrap();
    let current = cal.summary(Which::Current).unwrap();
    assert!(fitted.mean < 1.0 && fitted.mean < current.mean / 2.0, "{fitted:?} vs {current:?}");
    // The refinement does at least as well as the start, by its own measure.
    let sq = |w| cal.patches.iter().filter_map(|p| cal.error(p, w)).map(|e| e.de2000 * e.de2000).sum::<f64>();
    assert!(sq(Which::Fitted) <= sq(Which::Linear) + 1e-9);
    // Weighing lightness half (kL = 2) leans less on the fall-off.
    let half = calibrate_patches(rgb.clone(), Metric::De2000 { kl: 2.0 }, false, chart);
    report("    the same with kL = 2", &half);
    assert!(matrix_error(&half) < matrix_error(&cal), "{}", matrix_error(&half));
    // Fitting the light takes the fall-off out (the lens's is the model's
    // shape here), and the matrix comes back to within noise.
    let lit = calibrate_patches(rgb, Metric::default(), true, chart);
    report("    the same with the light fitted", &lit);
    assert!(matrix_error(&lit) < 0.01, "{}", matrix_error(&lit));
    // The gain that undoes the fall-off: about 1 / (1 − 0.3 r²).
    assert!((0.28..0.4).contains(&lit.fitted.gradient[2]), "{:?}", lit.fitted.gradient);
}

#[test]
fn light_falling_across_the_chart_is_fitted_away() {
    let (w, h) = (900, 600);
    let geometry = ChartGeometry::from_corner_centres(corners(900.0, 600.0)).unwrap();
    let gain = [2.05, 1.0, 1.52];
    // 20 % brighter on the right of the frame than on its left, no lens fall-off.
    let tilted = Conditions { vignette: 0.0, tilt: 0.2, ..REALISTIC };
    let rgba = picture(w, h, &geometry, &patch_raw(0.7), tilted, gain);
    let stats = measure_rgba(&rgba, w, h, &geometry, SampleOptions::default(), Some(gain.map(|g| g as f32)));
    let rgb = camera_rgb(&stats, gain);
    let chart = (&geometry, (w, h));
    let plain = calibrate_patches(rgb.clone(), Metric::default(), false, chart);
    report("light falling 20% across the frame", &plain);
    let lit = calibrate_patches(rgb, Metric::default(), true, chart);
    report("    the same with the light fitted", &lit);
    assert!(matrix_error(&lit) < 0.01, "{}", matrix_error(&lit));
    assert!(matrix_error(&lit) < matrix_error(&plain));
    assert!(lit.summary(Which::Fitted).unwrap().mean < 0.3, "{:?}", lit.summary(Which::Fitted));
}

#[test]
fn a_clipped_white_is_left_out_and_the_rest_still_fit() {
    let (w, h) = (900, 600);
    let geometry = ChartGeometry::from_corner_centres(corners(900.0, 600.0)).unwrap();
    let gain = [2.05, 1.0, 1.52];
    // Overexposed: the white patch's green is past the white level.
    let rgba = picture(w, h, &geometry, &patch_raw(1.4), REALISTIC, gain);
    let stats = measure_rgba(&rgba, w, h, &geometry, SampleOptions::default(), Some(gain.map(|g| g as f32)));
    let white = stats[18].map_or(0, |s| s.clipped);
    assert!(white > 100, "the white patch's clipped samples: {white}");
    let mut weights = vec![1.0; 24];
    for (i, s) in stats.iter().enumerate() {
        let s = s.unwrap_or_else(|| panic!("patch {} has no samples", i + 1));
        if s.clipped as f64 > 0.01 * (s.count + s.clipped) as f64 {
            weights[i] = 0.0;
        }
    }
    assert_eq!(weights[18], 0.0);
    let input = CalibrationInput {
        camera_rgb: camera_rgb(&stats, gain),
        reference: &COLORCHECKER_2014.lab,
        neutral_patches: &NEUTRAL_PATCHES,
        weights,
        positions: (0..24).map(|i| light_position(i, Some((&geometry, (w, h))))).collect(),
        fit_light: false,
        current_cam_to_srgb: None,
        metric: Metric::default(),
    };
    let cal = calibrate(&input).unwrap();
    report("clipped white left out", &cal);
    assert!(!cal.patches[18].used);
    assert!(matrix_error(&cal) < 0.03, "{}", matrix_error(&cal));
}

/// Through a real decode: the chart written as a Fujifilm X-Trans RAF,
/// prepared by the RAW interface (as-shot white balance, clip levels,
/// demosaic, chroma noise filter) and measured from its window renders.
#[test]
fn a_chart_in_a_raf_gives_back_the_camera() {
    let (w, h) = (600u16, 420u16);
    let mut cfg = SyntheticRaf::small(w, h);
    cfg.model = "X-T5";
    let geometry = ChartGeometry::from_corner_centres(corners(f64::from(w), f64::from(h))).unwrap();
    let raw = patch_raw(0.62);
    let mut noise = Noise(0x2545_f491_4f6c_dd1d);
    // Noise per sample, drawn in raster order.
    let mut field = vec![[0f32; 3]; w as usize * h as usize];
    for y in 0..h as usize {
        for x in 0..w as usize {
            let v = scene(&geometry, &raw, (u32::from(w), u32::from(h)), REALISTIC, x as f64 + 0.5, y as f64 + 0.5);
            field[y * w as usize + x] = v.map(|v| noisy(v, REALISTIC, &mut noise) as f32);
        }
    }
    let data = cfg.build_scene(|x, y| field[y.min(h as usize - 1) * w as usize + x.min(w as usize - 1)]);
    let prepared = lopsy_core::raw::prepare(&data).unwrap();
    assert_eq!((prepared.description.width, prepared.description.height), (u32::from(w), u32::from(h)));
    let m = measure_raw(&prepared, &geometry, SampleOptions::default()).unwrap();
    assert!(m.clip_levels_known);
    let cal = calibrate_patches((0..24).map(|i| m.camera_rgb(i)).collect(), Metric::default(), false, (&geometry, (u32::from(w), u32::from(h))));
    report("X-Trans RAF through the RAW interface", &cal);
    assert!(matrix_error(&cal) < 0.03, "{}", matrix_error(&cal));
    assert!(neutral_error(&cal) < 0.01, "{}", neutral_error(&cal));
    let fitted = cal.summary(Which::Fitted).unwrap();
    assert!(fitted.mean < 1.5, "{fitted:?}");
}
