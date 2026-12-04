//! Real camera profile files (`.dcp`) through the reader (`lopsy_core::dcp`):
//! every file in `LOPSY_DCP_SAMPLES` either parses or is refused with a
//! sentence, never a panic, and a parsed one's parts hold together:
//!
//! - its colour finds a daylight white again: the camera's neutral for D65
//!   by the profile's own matrix, given back as the photo's as-shot gain,
//!   reads within [`KELVIN_SLACK`] of 6504 K, and the white-balanced matrix
//!   takes that white to white;
//! - its tables give finite colours over a grid of the working space, keep
//!   a grey grey, and fit the texture the tone pass reads them from;
//! - its tone curve is a rising base curve from black to white.
//!
//! One line a file is printed (`--nocapture`): what it is for, its embed
//! policy (which decides the photos it may be used on,
//! `CameraProfile::allows_format`) and what it carries.
//!
//! A second test pairs each profile with the photos of its camera in
//! `LOPSY_ARW_SAMPLES`, `LOPSY_NEF_SAMPLES` and `LOPSY_CR2_SAMPLES`: where
//! the photo's opening exposure was matched to the camera's preview, the
//! exposure the profile's curve takes (`raw::look::exposure_for_curve`, a
//! calculation on the two curves) is the one the match itself finds
//! through that curve, within [`EXPOSURE_SLACK`] stops.
//!
//! The files are not in the repository; without the variables the tests
//! note that and pass.
//!
//! ```bash
//! cd engine
//! LOPSY_DCP_SAMPLES=/path/to/dcp cargo test -p lopsy-core --release --test dcp_real -- --nocapture
//! ```

#[path = "support/samples.rs"]
mod samples;

use lopsy_core::dcp::{apply_table, describe_json, prophoto_matrices, table_texels, tone_curve_lut, white_json, CameraProfile, HsvTable, TONE_LUT_SIZE};

/// How far the calculated exposure of a profile's curve may be from the
/// one matched through it, in stops.
const EXPOSURE_SLACK: f32 = 0.03;
/// How far the white found again may read from D65's 6504 K.
const KELVIN_SLACK: f64 = 150.0;
/// CIE XYZ of D65, Y = 1.
const D65: [f64; 3] = [0.95047, 1.0, 1.08883];

fn samples() -> Vec<std::path::PathBuf> {
    let Ok(dir) = samples::var("LOPSY_DCP_SAMPLES") else {
        eprintln!("LOPSY_DCP_SAMPLES is not set: skipping");
        return Vec::new();
    };
    let mut files: Vec<_> = std::fs::read_dir(dir)
        .map(|d| d.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("dcp"))).collect())
        .unwrap_or_default();
    files.sort();
    files
}

fn dims(t: &HsvTable) -> String {
    format!("{}x{}x{}{}", t.hue_divisions, t.saturation_divisions, t.value_divisions, if t.srgb_value { " sRGB" } else { "" })
}

/// A table over a grid of the working space: every colour finite, and a
/// grey still a grey.
fn check_table(name: &str, what: &str, table: &HsvTable, problems: &mut Vec<String>) {
    let (to, from) = prophoto_matrices();
    let steps = [0.0f32, 0.02, 0.18, 0.5, 1.0, 4.0];
    for &r in &steps {
        for &g in &steps {
            for &b in &steps {
                let out = apply_table([r, g, b], table, &to, &from);
                if out.iter().any(|v| !v.is_finite()) {
                    problems.push(format!("{name}: the {what} gives {out:?} for [{r}, {g}, {b}]"));
                    return;
                }
                if r == g && g == b && r > 0.0 {
                    let spread = (out[0] - out[1]).abs().max((out[1] - out[2]).abs());
                    if spread > 1e-3 * out[1].abs().max(1e-3) {
                        problems.push(format!("{name}: the {what} tints grey {r}: {out:?}"));
                        return;
                    }
                }
            }
        }
    }
}

#[test]
fn every_real_profile_parses_or_says_why_and_holds_together() {
    let files = samples();
    let (mut parsed, mut refused, mut problems) = (0usize, 0usize, Vec::new());
    let mut policies = [0usize; 4];
    for path in &files {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let data = std::fs::read(path).expect("read");
        let profile = match std::panic::catch_unwind(|| CameraProfile::parse(&data)) {
            Err(_) => {
                problems.push(format!("{name}: the reader panicked"));
                continue;
            }
            Ok(Err(why)) => {
                refused += 1;
                println!("REFUSED | {name} | {why}");
                if why.trim().is_empty() || why.contains("panicked") {
                    problems.push(format!("{name}: refused without a sentence: {why:?}"));
                }
                continue;
            }
            Ok(Ok(p)) => p,
        };
        parsed += 1;
        policies[profile.embed_policy.min(3) as usize] += 1;

        // The colour: D65's neutral by the profile's own matrix, as the photo's as-shot gain.
        let cm = profile.second.as_ref().map_or(profile.color_matrix1, |s| s.1);
        let neutral: Vec<f64> = (0..3).map(|r| (0..3).map(|c| cm[r * 3 + c] * D65[c]).sum()).collect();
        let gain = [(neutral[1] / neutral[0]) as f32, 1.0, (neutral[1] / neutral[2]) as f32];
        let described: serde_json::Value = match describe_json(&data).map(|j| serde_json::from_str(&j).expect("the description is JSON")) {
            Ok(v) => v,
            Err(e) => {
                problems.push(format!("{name}: parsed but not described: {e}"));
                continue;
            }
        };
        let mut kelvin = f64::NAN;
        match white_json(&described["calibration"].to_string(), gain, 0.0, 0.0) {
            Err(e) => problems.push(format!("{name}: no white balance for a D65 neutral ({gain:?}): {e}")),
            Ok(json) => {
                let white: serde_json::Value = serde_json::from_str(&json).expect("the white is JSON");
                kelvin = white["kelvin"].as_f64().unwrap_or(f64::NAN);
                if (kelvin - 6504.0).abs() > KELVIN_SLACK {
                    problems.push(format!("{name}: a D65 neutral reads {kelvin} K"));
                }
                let m: Vec<f64> = white["camToRgb"].as_array().map(|a| a.iter().filter_map(serde_json::Value::as_f64).collect()).unwrap_or_default();
                let rows: Vec<f64> = m.chunks(3).map(|r| r.iter().sum()).collect();
                if m.len() != 9 || rows.iter().any(|s| (s - 1.0).abs() > 2e-3) {
                    problems.push(format!("{name}: white does not go to white, rows sum to {rows:?}"));
                }
                let w = white["weight"].as_f64().unwrap_or(f64::NAN);
                if !(0.0..=1.0).contains(&w) {
                    problems.push(format!("{name}: the first illuminant's weight is {w}"));
                }
            }
        }

        // The tables, as the tone pass takes them, at each end and the middle of the mix.
        for weight in [0.0f32, 0.5, 1.0] {
            let tables = profile.tables(weight);
            if let Some(t) = &tables.hue_sat {
                check_table(&name, "hue/saturation map", t, &mut problems);
            }
            if let Some(t) = &tables.look {
                check_table(&name, "look table", t, &mut problems);
            }
            if let Err(e) = table_texels(&tables) {
                problems.push(format!("{name}: the tables do not fit the tone pass's texture: {e}"));
            }
        }

        // The tone curve as a base curve.
        if let Some(points) = &profile.tone_curve {
            let lut = tone_curve_lut(points, TONE_LUT_SIZE);
            let rises = lut.windows(2).all(|w| w[1] >= w[0] - 1e-6);
            let ends = lut[0].abs() < 1e-3 && (lut[TONE_LUT_SIZE - 1] - 1.0).abs() < 1e-3;
            if lut.len() != TONE_LUT_SIZE || lut.iter().any(|v| !v.is_finite()) || !rises || !ends {
                problems.push(format!("{name}: the tone curve is not a rising curve from 0 to 1 ({} points, {}..{}, rises {rises})", points.len(), lut[0], lut[lut.len() - 1]));
            }
        }

        let map = profile.hue_sat_map.as_ref().map_or("none".to_string(), |(a, b)| format!("{}{}", dims(a), if b.is_some() { " ×2" } else { "" }));
        println!(
            "PROFILE | {name} | for {} | \"{}\" | policy {} | illuminants {}{} | forward {} | map {map} | look {} | curve {} | offset {:+.2} | D65 reads {kelvin:.0} K | {}",
            profile.camera_model,
            profile.name,
            profile.embed_policy,
            profile.illuminant1,
            profile.second.as_ref().map_or(String::new(), |s| format!(", {}", s.0)),
            if profile.forward_matrix1.is_some() { "yes" } else { "no" },
            profile.look_table.as_ref().map_or("none".to_string(), dims),
            profile.tone_curve.as_ref().map_or("none".to_string(), |c| format!("{} points", c.len())),
            profile.baseline_exposure_offset,
            profile.copyright,
        );
    }
    if !files.is_empty() {
        println!("\nLOPSY_DCP_SAMPLES: {} files, {parsed} parsed, {refused} refused; embed policy 0: {}, 1: {}, 2: {}, 3: {}", files.len(), policies[0], policies[1], policies[2], policies[3]);
    }
    assert!(problems.is_empty(), "{} problems:\n{}", problems.len(), problems.join("\n"));
}

/// The exposure matched to the camera's preview through `settings`, by
/// the format's own match; `None` for a format without one here, or a
/// file without a usable preview.
fn matched_through(data: &[u8], prepared: &lopsy_core::raw::Prepared, settings: &lopsy_core::raw::settings::RawDevelopSettings) -> Option<f32> {
    use lopsy_core::raw::Prepared;
    match prepared {
        Prepared::Arw(p) => lopsy_core::raw::bayer::match_develop_exposure::<lopsy_core::raw::arw::Arw>(data, &p.params, &p.plane, settings),
        Prepared::Nef(p) => lopsy_core::raw::bayer::match_develop_exposure::<lopsy_core::raw::nef::Nef>(data, &p.params, &p.plane, settings),
        Prepared::Cr2(p) => lopsy_core::raw::bayer::match_develop_exposure::<lopsy_core::raw::cr2::Cr2>(data, &p.params, &p.plane, settings),
        _ => None,
    }
    .map(|m| m.ev)
}

#[test]
fn a_profiles_curve_takes_the_exposure_its_own_match_finds_on_real_photos() {
    use lopsy_core::raw::preview::{MAX_EV, MIN_EV};
    use lopsy_core::raw::settings::RawDevelopSettings;
    use lopsy_core::raw::look::exposure_for_curve;

    let profiles: Vec<CameraProfile> = samples().iter().filter_map(|f| std::fs::read(f).ok().and_then(|b| CameraProfile::parse(&b).ok())).filter(|p| p.tone_curve.is_some()).collect();
    let mut photos: Vec<std::path::PathBuf> = ["LOPSY_ARW_SAMPLES", "LOPSY_NEF_SAMPLES", "LOPSY_CR2_SAMPLES"]
        .iter()
        .filter_map(|v| samples::var_os(v))
        .flat_map(|dir| std::fs::read_dir(dir).map(|d| d.filter_map(|e| e.ok().map(|e| e.path())).collect::<Vec<_>>()).unwrap_or_default())
        .filter(|p| p.extension().and_then(|x| x.to_str()).is_some_and(|x| ["arw", "nef", "cr2"].contains(&x.to_ascii_lowercase().as_str())))
        .collect();
    photos.sort();
    if profiles.is_empty() || photos.is_empty() {
        eprintln!("no profiles with a curve, or no photos (LOPSY_ARW_SAMPLES, LOPSY_NEF_SAMPLES, LOPSY_CR2_SAMPLES): skipping");
        return;
    }
    let inside = |ev: f32| ev > MIN_EV + 0.01 && ev < MAX_EV - 0.01;
    let mut problems = Vec::new();
    let mut compared = 0;
    for photo in &photos {
        let name = photo.file_name().unwrap().to_string_lossy().into_owned();
        let data = std::fs::read(photo).unwrap();
        // A file the interface refuses (an sRAW, a High Efficiency NEF) has nothing to compare.
        let Ok(prepared) = lopsy_core::raw::prepare(&data) else { continue };
        let description = &prepared.description;
        let defaults = &description.develop_defaults;
        let (Some(median), Some(opening_curve)) = (description.matched_median, defaults.base_curve.as_deref()) else { continue };
        for profile in profiles.iter().filter(|p| p.matches_camera(&description.camera_model)) {
            let curve = tone_curve_lut(profile.tone_curve.as_deref().unwrap(), TONE_LUT_SIZE);
            let computed = exposure_for_curve(opening_curve, defaults.exposure_ev, median, &curve);
            let settings = RawDevelopSettings { base_curve: Some(curve), saturation: 1.0, ..defaults.clone() };
            let Some(matched) = matched_through(&data, &prepared.prepared, &settings) else { continue };
            println!("EXPOSURE | {name} | \"{}\" | opens {:+.3} | its curve: calculated {computed:+.3}, matched {matched:+.3} | median {median:.3}", profile.name, defaults.exposure_ev);
            // A match at a bound says only that the answer is beyond it.
            if !inside(defaults.exposure_ev) || !inside(matched) {
                continue;
            }
            compared += 1;
            if (computed - matched).abs() > EXPOSURE_SLACK {
                problems.push(format!("{name} with \"{}\": calculated {computed:+.3}, matched {matched:+.3}", profile.name));
            }
        }
    }
    println!("\n{compared} photo and profile pairs compared");
    assert!(problems.is_empty(), "{} problems:\n{}", problems.len(), problems.join("\n"));
}
