//! Camera profiles the user adds, against real RAF files: each file's
//! description records the as-shot gain a profile needs (green 1), a
//! profile written for its camera (with the maker's name in front, as
//! profiles name cameras) fits it and one for another camera does not, and
//! the profile's colour gives a white-balanced matrix that keeps white
//! white at the as-shot balance and moves with Temperature. The RAF files
//! are not in the repository: point `LOPSY_RAF_SAMPLES` at a clone of
//! `theseamusjames/sample-raf-images`; without it the test notes that and
//! passes. Run with `--release`.

#[path = "support/samples.rs"]
mod samples;

use lopsy_core::dcp::test_writer::{Value, Writer};
use lopsy_core::dcp::{camera_matches, describe_json, white_json};

fn samples() -> Vec<std::path::PathBuf> {
    let Ok(dir) = samples::var("LOPSY_RAF_SAMPLES") else {
        eprintln!("LOPSY_RAF_SAMPLES is not set: skipping");
        return Vec::new();
    };
    let mut files: Vec<_> = std::fs::read_dir(dir)
        .map(|d| d.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("raf"))).collect())
        .unwrap_or_default();
    files.sort();
    files
}

/// XYZ to an sRGB-like camera, for illuminants A and D65.
fn profile_for(camera: &str) -> Vec<u8> {
    let m = vec![3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057];
    Writer::new()
        .tag(50708, Value::Ascii(camera.into()))
        .tag(50936, Value::Ascii("Test".into()))
        .tag(50778, Value::Short(17))
        .tag(50779, Value::Short(21))
        .tag(50721, Value::SRational(m.clone()))
        .tag(50722, Value::SRational(m))
        .bytes()
}

#[test]
fn a_profile_for_the_camera_fits_each_raf_and_gives_a_white_balanced_matrix() {
    for path in samples().into_iter().take(3) {
        let data = std::fs::read(&path).expect("read");
        let prepared = lopsy_core::raw::prepare(&data).expect("prepare");
        let d = &prepared.description;
        let gain = d.as_shot_gain.unwrap_or_else(|| panic!("{}: no as-shot gain", path.display()));
        assert!((gain[1] - 1.0).abs() < 1e-6 && gain.iter().all(|g| *g > 0.0), "{}: {gain:?}", path.display());
        assert!(camera_matches(&format!("Fujifilm {}", d.camera_model), &d.camera_model), "{}", d.camera_model);
        assert!(!camera_matches("Canon EOS R5", &d.camera_model));
        let described: serde_json::Value = serde_json::from_str(&describe_json(&profile_for(&format!("Fujifilm {}", d.camera_model))).unwrap()).unwrap();
        let cal = described["calibration"].to_string();
        let at = |t: f32| -> serde_json::Value { serde_json::from_str(&white_json(&cal, gain, t, 0.0).unwrap()).unwrap() };
        let as_shot = at(0.0);
        // At the as-shot balance the gains are 1 and white goes to white.
        let m: Vec<f64> = as_shot["camToRgb"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
        for r in 0..3 {
            let sum: f64 = m[r * 3..r * 3 + 3].iter().sum();
            assert!((sum - 1.0).abs() < 1e-3, "{}: row {r} sums to {sum}", path.display());
        }
        let warm = at(80.0);
        assert_ne!(warm["camToRgb"], as_shot["camToRgb"], "{}: the matrix follows the white", path.display());
        let w = as_shot["weight"].as_f64().unwrap();
        assert!((0.0..=1.0).contains(&w));
        println!("{}: {} gain {gain:?}, as-shot {} K, weight {w:.3}", path.display(), d.camera_model, as_shot["kelvin"]);
    }
}
