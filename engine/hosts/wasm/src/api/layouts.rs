//! The bridge's contract as data: the float layouts the develop setters
//! take, the limits they hold the app to, the codes they read and the
//! colour constants the app mirrors. Photonamous builds its arrays by hand
//! in TypeScript; its unit test (`apps/photonamous/src/engine/develop-layouts.test.ts`)
//! checks every number it mirrors against this, so a reorder or a new
//! limit on one side fails a test rather than rendering wrongly. Change a
//! layout here and `ENGINE_ABI` (lib.rs) with it.

use lopsy_core::{areas, bw_mix, color_mixer, defringe, finish, frame, lens, look, mask, scene_tone, spots};
use lopsy_engine::commands::develop::AREA_LOOK_LEN;
use serde_json::json;
use wasm_bindgen::prelude::*;

/// A few sRGB colours (0..255) and their OkLab as the engine computes it
/// (`color_mixer::linear_to_oklab`): the app's own OkLab (the range and
/// targeted pickers) is checked against these, which holds its matrices
/// to the engine's without exporting them.
fn oklab_probes() -> Vec<serde_json::Value> {
    let decode = |v: u8| {
        let c = f32::from(v) / 255.0;
        if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
    };
    [[255u8, 0, 0], [0, 255, 0], [0, 0, 255], [200, 120, 40], [30, 160, 170], [128, 128, 128], [250, 240, 230]]
        .iter()
        .map(|srgb| {
            let lab = color_mixer::linear_to_oklab(srgb.map(decode));
            json!({ "srgb8": srgb, "lab": lab })
        })
        .collect()
}

/// The develop setters' layouts, limits and codes as JSON (see the module
/// notes). Lengths are in floats.
#[wasm_bindgen(js_name = "developLayouts")]
pub fn develop_layouts() -> String {
    json!({
        "lengths": {
            "tone": scene_tone::TONE_LEN,
            "mixer": color_mixer::VALUES_LEN,
            "grade": look::GRADING_LEN,
            "look": look::LOOK_LEN,
            "areaLook": AREA_LOOK_LEN,
            "monochrome": bw_mix::MONO_LEN,
            "curveEntries": look::CURVE_ENTRIES,
            "curves": look::CURVES_LEN,
            "allCurves": look::ALL_CURVES_LEN,
            "finish": finish::VALUES_LEN,
            "frame": frame::VALUES_LEN,
            "defringe": defringe::VALUES_LEN,
            "lensCurveSamples": lens::CURVE_SAMPLES,
            "areaStride": areas::STRIDE,
            "maskComponentStride": mask::COMPONENT_STRIDE,
            "spotHeader": spots::HEADER,
        },
        "limits": {
            "areas": areas::MAX_AREAS,
            "maskComponents": mask::MAX_COMPONENTS,
            "maskBrushes": mask::MAX_BRUSHES,
            "maskStrokes": mask::MAX_STROKES,
            "maskSmoothSigma": mask::MAX_SMOOTH_SIGMA,
            "maskSmoothTaps": mask::MAX_SMOOTH_TAPS,
            "spots": spots::MAX_SPOTS,
            "spotPoints": spots::MAX_POINTS,
            "defringePurpleHues": [defringe::PURPLE_HUES.0, defringe::PURPLE_HUES.1],
            "defringeGreenHues": [defringe::GREEN_HUES.0, defringe::GREEN_HUES.1],
            "defringeWidths": [defringe::WIDTHS.0, defringe::WIDTHS.1],
        },
        "codes": {
            // `bw_mix::MonoMix::parse`'s first float.
            "monochromeBase": { "lightness": 0, "luminance": 1 },
            // `lopsy_core::output::OutputTarget::from_code`.
            "colorSpace": { "srgb": 0, "displayP3": 1, "rec2020": 2, "adobeRgb": 3, "romm": 4 },
        },
        "hueBands": color_mixer::BAND_HUES,
        "hueShiftMaxDeg": color_mixer::HUE_SHIFT_MAX_DEG,
        "oklabProbes": oklab_probes(),
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The codes written out above are the ones the engine parses.
    #[test]
    fn the_listed_codes_are_the_engine_s() {
        use lopsy_core::output::OutputTarget;
        let layouts: serde_json::Value = serde_json::from_str(&develop_layouts()).unwrap();
        let spaces = &layouts["codes"]["colorSpace"];
        for (name, target) in [("srgb", OutputTarget::Srgb), ("displayP3", OutputTarget::DisplayP3), ("rec2020", OutputTarget::Rec2020), ("adobeRgb", OutputTarget::AdobeRgb), ("romm", OutputTarget::Romm)] {
            assert_eq!(OutputTarget::from_code(spaces[name].as_u64().unwrap() as u8), Ok(target), "{name}");
        }
        let base = &layouts["codes"]["monochromeBase"];
        let mix = |code: f32| bw_mix::MonoMix::parse(&[code, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]).map(|m| m.base);
        assert_eq!(mix(base["lightness"].as_f64().unwrap() as f32), Ok(bw_mix::MonoBase::Lightness));
        assert_eq!(mix(base["luminance"].as_f64().unwrap() as f32), Ok(bw_mix::MonoBase::Luminance));
    }
}
