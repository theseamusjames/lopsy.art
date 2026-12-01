//! The chart calibration (`lopsy_core::chart_calibration`) against a real
//! camera's measured spectral sensitivities, where no 3×3 matrix is exact
//! (the camera is not colorimetric): does a 24-patch chart give a matrix
//! as good, on 190 other surfaces, as a fit to all 190 would?
//!
//! The data are the vendored `rawtoaces-data` subset (`data/rawtoaces/`,
//! see its README; the generator of the Sony colour table reads the same):
//! Sony cameras' spectral sensitivities, the CIE 1931 observer and 190
//! training reflectances. No ColorChecker spectra are in the repository,
//! so the "chart" is 18 of the 190 surfaces, picked to spread across
//! colour (farthest-point sampling in L*a*b*, from the most chromatic),
//! and six spectrally flat greys standing in for the chart's grey row.
//! Its reference values are computed from the same spectra, as X-Rite's
//! are measured from a real chart's. The light is a Planckian radiator at
//! 5003 K (D50's correlated colour temperature; the dataset holds no CIE
//! daylight spectrum), and the reference L*a*b* are adapted from that
//! light's white to D50 with Bradford.
//!
//! `cargo test -p lopsy-core --release --test chart_calibration_spectral -- --nocapture`
//! prints each camera's numbers.

use std::collections::BTreeMap;

use lopsy_core::chart_calibration::delta_e::{de2000, xyz_to_lab};
use lopsy_core::chart_calibration::fit::{Metric, WHITE};
use lopsy_core::chart_calibration::{calibrate, CalibrationInput, Summary, Which};
use lopsy_core::colorimetry::{bradford_adaptation, mat_vec};
use serde_json::Value;

const DATA: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/data/rawtoaces/data");

fn wavelengths() -> Vec<u32> {
    (380..=780).step_by(5).collect()
}

fn read_spectra(path: &str) -> BTreeMap<u32, Vec<f64>> {
    let text = std::fs::read_to_string(format!("{DATA}/{path}")).unwrap_or_else(|e| panic!("{path}: {e}"));
    let v: Value = serde_json::from_str(&text).unwrap();
    let main = v["spectral_data"]["data"]["main"].as_object().unwrap_or_else(|| panic!("{path}: no main data"));
    main.iter()
        .map(|(k, vals)| (k.parse::<u32>().unwrap(), vals.as_array().unwrap().iter().map(|x| x.as_f64().unwrap()).collect()))
        .collect()
}

fn sampled(path: &str, count: usize) -> Vec<Vec<f64>> {
    let table = read_spectra(path);
    wavelengths()
        .iter()
        .map(|w| {
            let row = table.get(w).unwrap_or_else(|| panic!("{path}: no data at {w} nm"));
            assert_eq!(row.len(), count, "{path} at {w} nm");
            row.clone()
        })
        .collect()
}

fn three(rows: Vec<Vec<f64>>) -> Vec<[f64; 3]> {
    rows.into_iter().map(|r| [r[0], r[1], r[2]]).collect()
}

/// A Planckian radiator at `kelvin` (c2 = 1.4388e-2 m·K), relative to 1 at
/// 560 nm.
fn planck(kelvin: f64, nm: f64) -> f64 {
    let c = 1.4388e7 / kelvin;
    (560.0 / nm).powi(5) * ((c / 560.0).exp() - 1.0) / ((c / nm).exp() - 1.0)
}

/// A surface seen under the light: the camera's raw RGB and the XYZ, both
/// relative to the light itself (a perfect white has Y = 1).
struct Scene {
    light: Vec<f64>,
    camera: Vec<[f64; 3]>,
    cmf: Vec<[f64; 3]>,
    white_xyz: [f64; 3],
    white_camera_green: f64,
}

impl Scene {
    fn new(camera: Vec<[f64; 3]>, kelvin: f64) -> Self {
        let cmf = three(sampled("cmf/cmf_1931.json", 3));
        let light: Vec<f64> = wavelengths().iter().map(|&w| planck(kelvin, f64::from(w))).collect();
        let mut s = Scene { light, camera, cmf, white_xyz: [1.0; 3], white_camera_green: 1.0 };
        let (cam, xyz) = s.respond(&|_| 1.0);
        s.white_xyz = xyz.map(|v| v / xyz[1]);
        s.white_camera_green = cam[1];
        s
    }

    fn respond(&self, reflectance: &dyn Fn(usize) -> f64) -> ([f64; 3], [f64; 3]) {
        let (mut cam, mut xyz) = ([0.0; 3], [0.0; 3]);
        for (j, l) in self.light.iter().enumerate() {
            let e = reflectance(j) * l;
            for c in 0..3 {
                cam[c] += e * self.camera[j][c];
                xyz[c] += e * self.cmf[j][c];
            }
        }
        (cam, xyz)
    }

    /// The camera's raw RGB (the perfect white's green 1) and the
    /// reference L*a*b* (D50) of a surface.
    fn surface(&self, reflectance: &dyn Fn(usize) -> f64) -> ([f64; 3], [f64; 3]) {
        let (cam, xyz) = self.respond(reflectance);
        let (_, white) = self.respond(&|_| 1.0);
        let xyz = xyz.map(|v| v / white[1]);
        let adapted = mat_vec(&bradford_adaptation(&self.white_xyz, &WHITE), &xyz);
        (cam.map(|v| v / self.white_camera_green), xyz_to_lab(adapted, WHITE))
    }
}

/// `count` of the surfaces spread across colour: farthest-point sampling
/// in L*a*b*, from the most chromatic.
fn spread(labs: &[[f64; 3]], count: usize) -> Vec<usize> {
    let chroma = |l: &[f64; 3]| l[1].hypot(l[2]);
    let first = (0..labs.len()).max_by(|&a, &b| chroma(&labs[a]).total_cmp(&chroma(&labs[b]))).unwrap();
    let mut chosen = vec![first];
    while chosen.len() < count {
        let next = (0..labs.len())
            .filter(|i| !chosen.contains(i))
            .max_by(|&a, &b| {
                let d = |i: usize| chosen.iter().map(|&c| de2000(labs[i], labs[c])).fold(f64::INFINITY, f64::min);
                d(a).total_cmp(&d(b))
            })
            .unwrap();
        chosen.push(next);
    }
    chosen
}

const GREYS: [f64; 6] = [0.88, 0.58, 0.36, 0.19, 0.09, 0.031];

struct Outcome {
    chart: Summary,
    all_190: Summary,
}

/// Fit to the given surfaces (plus the six greys), and measure the fitted
/// matrix on all 190.
fn fit_and_test(raw: &[[f64; 3]], labs: &[[f64; 3]], grey_raw: &[[f64; 3]], grey_lab: &[[f64; 3]], chosen: &[usize], fit_light: bool) -> Outcome {
    let mut camera_rgb: Vec<Option<[f64; 3]>> = chosen.iter().map(|&i| Some(raw[i])).collect();
    let mut reference: Vec<[f64; 3]> = chosen.iter().map(|&i| labs[i]).collect();
    let neutral_patches: Vec<usize> = (camera_rgb.len() + 1..camera_rgb.len() + 5).collect();
    camera_rgb.extend(grey_raw.iter().map(|g| Some(*g)));
    reference.extend_from_slice(grey_lab);
    let n = reference.len();
    // Positions as a chart's, in reading order, when the light is fitted.
    let positions = (0..n).map(|i| if fit_light && n == 24 { let [u, v] = lopsy_core::chart_calibration::reference::chart_position(i); [u, v, 0.0] } else { [0.0; 3] }).collect();
    let input = CalibrationInput { camera_rgb, reference: &reference, neutral_patches: &neutral_patches, weights: vec![1.0; n], positions, fit_light, current_cam_to_srgb: None, metric: Metric::default() };
    let cal = calibrate(&input).unwrap();
    let all = Summary::of(raw.iter().zip(labs).map(|(r, lab)| {
        let w: [f64; 3] = std::array::from_fn(|c| r[c] / cal.neutral[c]);
        de2000(*lab, cal.fitted.predict_lab(w, [0.0; 3]))
    }))
    .unwrap();
    Outcome { chart: cal.summary(Which::Fitted).unwrap(), all_190: all }
}

#[test]
fn a_24_patch_chart_does_about_as_well_as_190_surfaces() {
    let training = sampled("training/training_spectral.json", 190);
    for model in ["ILCE-7M3", "ILCE-6400", "ILCE-7SM2"] {
        let scene = Scene::new(three(sampled(&format!("camera/Sony_{model}_380_780_5.json"), 3)), 5003.0);
        let (raw, labs): (Vec<[f64; 3]>, Vec<[f64; 3]>) = (0..190).map(|i| scene.surface(&|j| training[j][i])).unzip();
        let (grey_raw, grey_lab): (Vec<[f64; 3]>, Vec<[f64; 3]>) = GREYS.iter().map(|&g| scene.surface(&|_| g)).unzip();
        let chart = spread(&labs, 18);
        let everything: Vec<usize> = (0..190).collect();
        let from_chart = fit_and_test(&raw, &labs, &grey_raw, &grey_lab, &chart, false);
        let from_all = fit_and_test(&raw, &labs, &grey_raw, &grey_lab, &everything, false);
        let with_light = fit_and_test(&raw, &labs, &grey_raw, &grey_lab, &chart, true);
        println!(
            "{model}: 24-patch fit: on its chart mean {:.2} max {:.2}, on the 190 mean {:.2} max {:.2}; 190-surface fit on the 190 mean {:.2} max {:.2}; 24-patch fit with the light fitted (even light), on the 190 mean {:.2} max {:.2}",
            from_chart.chart.mean, from_chart.chart.max, from_chart.all_190.mean, from_chart.all_190.max, from_all.all_190.mean, from_all.all_190.max, with_light.all_190.mean, with_light.all_190.max
        );
        // The chart's matrix generalises: on surfaces it never saw it is
        // within half a ΔE00 (on average) of the best a 3×3 can do on them.
        assert!(from_chart.all_190.mean < from_all.all_190.mean + 0.5, "{model}");
        // Fitting the light when it is even costs little.
        assert!(with_light.all_190.mean < from_chart.all_190.mean + 0.3, "{model}");
    }
}
