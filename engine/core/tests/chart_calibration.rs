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
use lopsy_core::chart_calibration::reference::{COLORCHECKER_2014, GREY_ROW, NEUTRAL_PATCHES};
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
/// the chart), and a base-ISO sensor's noise: about 50,000 electrons at the
/// white level, and a read noise of 8 of 16,383 levels.
const REALISTIC: Conditions = Conditions { vignette: 0.3, tilt: 0.0, shot: 2e-5, read: 5e-4 };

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
    assert!(cal.warnings(&GREY_ROW).is_empty(), "{:?}", cal.warnings(&GREY_ROW));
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
    assert!(matrix_error(&cal) < 0.05, "{}", matrix_error(&cal));
}

/// The chart written as a Fujifilm X-Trans RAF (model X-T5, 600×420),
/// under `conditions`: the file's bytes.
fn chart_raf(conditions: Conditions) -> Vec<u8> {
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
            let v = scene(&geometry, &raw, (u32::from(w), u32::from(h)), conditions, x as f64 + 0.5, y as f64 + 0.5);
            field[y * w as usize + x] = v.map(|v| noisy(v, conditions, &mut noise) as f32);
        }
    }
    cfg.build_scene(|x, y| field[y.min(h as usize - 1) * w as usize + x.min(w as usize - 1)])
}

/// Through a real decode: the chart written as an X-Trans RAF, prepared by
/// the RAW interface (as-shot white balance, clip levels, demosaic, chroma
/// noise filter) and measured from its window renders.
#[test]
fn a_chart_in_a_raf_gives_back_the_camera() {
    let (w, h) = (600, 420);
    let geometry = ChartGeometry::from_corner_centres(corners(f64::from(w), f64::from(h))).unwrap();
    let measure = |conditions| {
        let prepared = lopsy_core::raw::prepare(&chart_raf(conditions)).unwrap();
        assert_eq!((prepared.description.width, prepared.description.height), (w, h));
        let m = measure_raw(&prepared, &geometry, SampleOptions::default()).unwrap();
        assert!(m.clip_levels_known);
        (0..24).map(|i| m.camera_rgb(i)).collect::<Vec<Option<[f64; 3]>>>()
    };
    // An exact chart: what the decode itself (14-bit samples, the
    // demosaic, the chroma filter) leaves.
    let exact = calibrate_patches(measure(CLEAN), Metric::default(), false, (&geometry, (w, h)));
    report("exact chart in an X-Trans RAF", &exact);
    assert!(matrix_error(&exact) < 0.01, "{}", matrix_error(&exact));
    let rgb = measure(REALISTIC);
    let cal = calibrate_patches(rgb.clone(), Metric::default(), false, (&geometry, (w, h)));
    report("X-Trans RAF through the RAW interface", &cal);
    assert!(matrix_error(&cal) < 0.05, "{}", matrix_error(&cal));
    assert!(neutral_error(&cal) < 0.01, "{}", neutral_error(&cal));
    let fitted = cal.summary(Which::Fitted).unwrap();
    assert!(fitted.mean < 1.0, "{fitted:?}");
    let lit = calibrate_patches(rgb, Metric::default(), true, (&geometry, (w, h)));
    report("    the same with the light fitted", &lit);
    assert!(matrix_error(&lit) < 0.015, "{}", matrix_error(&lit));
}

/// The command-line tool on that RAF: its `camera_colour` line is the
/// camera's matrix, from exact corners, from rough ones snapped, and from
/// none (`--find`).
#[test]
fn the_command_line_tool_writes_the_cameras_matrix() {
    let dir = std::env::temp_dir().join(format!("lopsy-calibrate-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("chart.RAF");
    std::fs::write(&file, chart_raf(REALISTIC)).unwrap();
    let exact = corners(600.0, 420.0);
    let pitch = ChartGeometry::from_corner_centres(exact).unwrap().pitch();
    let offsets = [[-0.1, 0.1], [0.1, 0.1], [-0.08, -0.12], [0.12, -0.06]];
    let rough: [[f64; 2]; 4] = std::array::from_fn(|k| [exact[k][0] + offsets[k][0] * pitch, exact[k][1] + offsets[k][1] * pitch]);
    for (c, snap) in [(Some(exact), false), (Some(rough), true), (None, false)] {
        let mut command = std::process::Command::new(env!("CARGO_BIN_EXE_lopsy-calibrate"));
        command.arg(&file).arg("--json").arg(dir.join("chart.json")).arg("--preview").arg(dir.join("chart.png")).arg("--dcp").arg(dir.join("chart.dcp"));
        match c {
            Some(c) => {
                let corner_text = c.iter().map(|p| format!("{:.1},{:.1}", p[0], p[1])).collect::<Vec<_>>().join(" ");
                command.args(["--corners", &corner_text]);
            }
            None => {
                command.arg("--find");
            }
        }
        if snap {
            command.arg("--snap");
        }
        let out = command.output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(out.status.success(), "{}\n{}", text, String::from_utf8_lossy(&out.stderr));
        println!("{text}");
        let line = text.lines().find(|l| l.trim_start().starts_with("(\"X-T5\", [")).expect("a camera_colour line");
        let numbers: Vec<f64> = line.split('[').nth(1).unwrap().trim_end_matches("]),").split(", ").map(|v| v.parse().unwrap()).collect();
        let t = true_cam_to_srgb();
        for i in 0..9 {
            assert!((numbers[i] - t[i]).abs() < 0.015, "snap {snap}: {line}");
        }
        let json: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.join("chart.json")).unwrap()).unwrap();
        assert_eq!(json["patches"].as_array().unwrap().len(), 24);
        assert!(json["notes"].as_array().unwrap().iter().all(|n| !n.as_str().unwrap().starts_with("WARNING")), "{}", json["notes"]);
        assert!(dir.join("chart.png").exists());
        assert!(std::fs::read(dir.join("chart.dcp")).unwrap().starts_with(b"IIRC"));
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

/// Corners given in the wrong order (the chart read upside down) measure
/// the patches in the wrong places, and the calibration says so.
#[test]
fn a_chart_read_the_wrong_way_round_is_flagged() {
    let (w, h) = (900, 600);
    let geometry = ChartGeometry::from_corner_centres(corners(900.0, 600.0)).unwrap();
    let gain = [2.05, 1.0, 1.52];
    let rgba = picture(w, h, &geometry, &patch_raw(0.7), REALISTIC, gain);
    let c = corners(900.0, 600.0);
    let turned = ChartGeometry::from_corner_centres([c[2], c[3], c[0], c[1]]).unwrap();
    let stats = measure_rgba(&rgba, w, h, &turned, SampleOptions::default(), Some(gain.map(|g| g as f32)));
    let cal = calibrate_patches(camera_rgb(&stats, gain), Metric::default(), false, (&turned, (w, h)));
    let warnings = cal.warnings(&GREY_ROW);
    println!("{warnings:#?}");
    assert!(warnings.iter().any(|w| w.contains("grey")), "{warnings:?}");
}

/// Corners read roughly (each up to a fifth of a pitch out) snap back to
/// the patches.
#[test]
fn rough_corners_snap_to_the_patches() {
    use lopsy_core::chart_calibration::snap::{snap, Picture};
    let (w, h) = (900, 600);
    let truth = corners(900.0, 600.0);
    let geometry = ChartGeometry::from_corner_centres(truth).unwrap();
    let pitch = geometry.pitch();
    let gain = [2.05, 1.0, 1.52];
    let rgba = picture(w, h, &geometry, &patch_raw(0.7), REALISTIC, gain);
    let picture = Picture { rgba: &rgba, width: w, height: h, origin: [0.0; 2], scale: 1.0 };
    let offsets = [[0.2, -0.1], [-0.15, 0.2], [0.1, 0.18], [-0.2, -0.15]];
    let rough: [[f64; 2]; 4] = std::array::from_fn(|k| [truth[k][0] + offsets[k][0] * pitch, truth[k][1] + offsets[k][1] * pitch]);
    let snapped = snap(rough, &picture).unwrap();
    let off = (0..4).map(|k| (snapped.corners[k][0] - truth[k][0]).hypot(snapped.corners[k][1] - truth[k][1])).fold(0.0, f64::max) / pitch;
    println!("snapped: squares of half {:.2} pitch, spread {:.4} → {:.4}, moved up to {:.2} pitch, now {:.3} pitch from the truth", snapped.half, snapped.before, snapped.after, snapped.moved, off);
    assert!(off < 0.03, "{off}");
    assert!(snapped.after < snapped.before);
    // And exact corners stay where they are.
    let still = snap(truth, &picture).unwrap();
    assert!(still.moved < 0.03, "{}", still.moved);
}

/// The corner patches' centres of a chart centred at `centre`, `pitch`
/// pixels a patch, turned `degrees` clockwise (dark skin at the top left
/// at 0).
fn placed(centre: [f64; 2], pitch: f64, degrees: f64) -> [[f64; 2]; 4] {
    let (s, c) = degrees.to_radians().sin_cos();
    [[-2.5, -1.5], [2.5, -1.5], [2.5, 1.5], [-2.5, 1.5]].map(|[u, v]: [f64; 2]| [centre[0] + pitch * (u * c - v * s), centre[1] + pitch * (u * s + v * c)])
}

/// A chart's camera RGB at a frame point, when the point is on the chart
/// (a patch, or the black card round the patches).
fn on_chart(geometry: &ChartGeometry, raw: &[[f64; 3]], x: f64, y: f64) -> Option<[f64; 3]> {
    let [u, v] = geometry.to_chart(x, y)?;
    if !((-0.65..=5.65).contains(&u) && (-0.65..=3.65).contains(&v)) {
        return None;
    }
    let (col, row) = (u.round(), v.round());
    let in_patch = (0.0..=5.0).contains(&col) && (0.0..=3.0).contains(&row) && (u - col).abs() < 0.42 && (v - row).abs() < 0.42;
    Some(if in_patch { raw[(row as usize) * 6 + col as usize] } else { NEUTRAL.map(|n| 0.012 * n) })
}

/// A busy scene: a patterned background, coloured cards, a decoy grid with
/// the chart's grey row and its colours in the wrong order, and the chart.
fn busy_scene(w: u32, h: u32, chart: &ChartGeometry, decoy: &ChartGeometry, seed: u64) -> Vec<f32> {
    let mut rng = Noise(seed);
    let raw = patch_raw(0.65);
    let mut decoy_raw = raw.clone();
    decoy_raw[..18].reverse();
    let cards: Vec<([f64; 4], [f64; 3])> = (0..40)
        .map(|_| {
            let (x, y) = (rng.uniform() * f64::from(w), rng.uniform() * f64::from(h));
            let (cw, ch) = (15.0 + rng.uniform() * 140.0, 15.0 + rng.uniform() * 140.0);
            ([x, y, x + cw, y + ch], [0.02 + 0.6 * rng.uniform(), 0.02 + 0.6 * rng.uniform(), 0.02 + 0.6 * rng.uniform()])
        })
        .collect();
    let mut out = Vec::with_capacity((w * h * 4) as usize);
    for y in 0..h {
        for x in 0..w {
            let (fx, fy) = (f64::from(x) + 0.5, f64::from(y) + 0.5);
            let mut v = [0.2 + 0.1 * (fx / 37.0).sin() * (fy / 23.0).cos(), 0.22 + 0.12 * (fx / 61.0).cos(), 0.15 + 0.1 * ((fx + fy) / 45.0).sin()];
            for (r, c) in &cards {
                if fx >= r[0] && fx < r[2] && fy >= r[1] && fy < r[3] {
                    v = *c;
                }
            }
            if let Some(d) = on_chart(decoy, &decoy_raw, fx, fy) {
                v = d;
            }
            if let Some(c) = on_chart(chart, &raw, fx, fy) {
                v = c;
            }
            for c in v {
                out.push(noisy(c, REALISTIC, &mut rng) as f32);
            }
            out.push(1.0);
        }
    }
    out
}

/// The chart is found in busy scenes, at four turns and several sizes, and
/// not mistaken for a decoy with its grey row.
#[test]
fn the_chart_is_found_in_a_busy_scene() {
    use lopsy_core::chart_calibration::locate::locate;
    use lopsy_core::chart_calibration::snap::Picture;
    let (w, h) = (640u32, 430u32);
    let cases = [([170.0, 140.0], 34.0, 0.0), ([470.0, 260.0], 22.0, 92.0), ([200.0, 300.0], 15.0, 181.5), ([450.0, 150.0], 26.0, 268.0)];
    for (n, (centre, pitch, degrees)) in cases.into_iter().enumerate() {
        let truth = placed(centre, pitch, degrees);
        let chart = ChartGeometry::from_corner_centres(truth).unwrap();
        let decoy_centre = [f64::from(w) - centre[0], f64::from(h) - centre[1]];
        let decoy = ChartGeometry::from_corner_centres(placed(decoy_centre, 20.0, 0.0)).unwrap();
        let rgba = busy_scene(w, h, &chart, &decoy, 0x5eed + n as u64);
        let picture = Picture { rgba: &rgba, width: w, height: h, origin: [0.0; 2], scale: 1.0 };
        let started = std::time::Instant::now();
        let found = locate(&picture, &COLORCHECKER_2014).unwrap_or_else(|| panic!("case {n}: no chart found"));
        println!("case {n}: found in {:.2} s", started.elapsed().as_secs_f64());
        let off = (0..4).map(|k| (found.corners[k][0] - truth[k][0]).hypot(found.corners[k][1] - truth[k][1])).fold(0.0, f64::max) / pitch;
        println!("case {n}: pitch {pitch}, turned {degrees}°: score {:.3}, runner-up {:?}, corners {off:.3} of a pitch from the truth", found.score, found.runner_up);
        assert!(off < 0.05, "case {n}: {off}");
        assert!(found.runner_up.is_none_or(|r| r < found.score - 0.3), "case {n}: {found:?}");
    }
}

/// A scene with no chart (only the decoy) is not given one.
#[test]
fn no_chart_is_found_where_there_is_none() {
    use lopsy_core::chart_calibration::locate::locate;
    use lopsy_core::chart_calibration::snap::Picture;
    let (w, h) = (640u32, 430u32);
    // The "chart" lies outside the frame.
    let away = ChartGeometry::from_corner_centres(placed([5000.0, 5000.0], 30.0, 0.0)).unwrap();
    let decoy = ChartGeometry::from_corner_centres(placed([320.0, 200.0], 30.0, 0.0)).unwrap();
    let rgba = busy_scene(w, h, &away, &decoy, 0xfeed);
    let picture = Picture { rgba: &rgba, width: w, height: h, origin: [0.0; 2], scale: 1.0 };
    let found = locate(&picture, &COLORCHECKER_2014);
    println!("{found:?}");
    assert!(found.is_none_or(|f| f.score < 0.6), "{found:?}");
}

