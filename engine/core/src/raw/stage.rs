//! The GPU's RAW step on the CPU, for every format: the references the
//! shader tests compare against (`develop_reference` for the 8-bit chain,
//! `scene_reference` with the working space on) and the matrices and tone
//! settings the step is given. The shaders are the implementation.

use crate::dng::color;
use crate::raw::settings::RawDevelopSettings;

/// The GPU develop stage on the CPU: straight-alpha RGBA in linear camera
/// RGB to gamma-encoded sRGB RGBA, alpha untouched, negatives clamped to 0,
/// values above 1 kept. For tests; the shader is the implementation.
pub fn develop_reference(linear_rgba: &[f32], settings: &RawDevelopSettings) -> Vec<f32> {
    let mut rgb: Vec<f32> = Vec::with_capacity(linear_rgba.len() / 4 * 3);
    for px in linear_rgba.chunks_exact(4) {
        rgb.extend_from_slice(&[
            px[0] * settings.wb_ratio[0],
            px[1] * settings.wb_ratio[1],
            px[2] * settings.wb_ratio[2],
        ]);
    }
    color::apply_matrix(&mut rgb, &settings.cam_to_rgb);
    let gain = settings.exposure_ev.exp2();
    for v in rgb.iter_mut() {
        *v *= gain;
    }
    apply_saturation(&mut rgb, settings.saturation);
    if settings.highlight_desaturation {
        desaturate_highlights(&mut rgb);
    }
    apply_base_curve_or_look(&mut rgb, settings.base_curve.as_deref().filter(|l| l.len() >= 2), settings.look.as_ref());
    color::apply_srgb_gamma(&mut rgb);

    let mut out = Vec::with_capacity(linear_rgba.len());
    for (c, px) in rgb.chunks_exact(3).zip(linear_rgba.chunks_exact(4)) {
        out.extend_from_slice(&[c[0], c[1], c[2], px[3]]);
    }
    out
}

/// The camera matrix of the working space: `cam_to_rgb` (camera RGB to
/// linear sRGB) followed by sRGB to Rec. 2020, row-major, so the RAW step
/// lands in linear Rec. 2020 and colours outside sRGB are kept.
pub fn cam_to_working(settings: &RawDevelopSettings) -> [f32; 9] {
    use crate::working_space::{conversion, Gamut};
    let s = conversion(Gamut::Srgb, Gamut::Rec2020);
    let m = &settings.cam_to_rgb;
    std::array::from_fn(|i| {
        let (r, c) = (i / 3, i % 3);
        (0..3).map(|k| f64::from(s[r * 3 + k]) * f64::from(m[k * 3 + c])).sum::<f64>() as f32
    })
}

/// The RAW step with the working space on (`crate::working_space`), on the
/// CPU: straight-alpha RGBA in linear camera RGB to scene linear Rec. 2020,
/// through white balance, [`cam_to_working`] and exposure only. Nothing is
/// clamped and alpha is untouched; saturation, highlight desaturation and
/// the base curve are the tone step's (`crate::tone`).
pub fn scene_reference(linear_rgba: &[f32], settings: &RawDevelopSettings) -> Vec<f32> {
    let m = cam_to_working(settings);
    let gain = settings.exposure_ev.exp2();
    crate::working_space::map_rgb(linear_rgba, |c| {
        let balanced = [c[0] * settings.wb_ratio[0], c[1] * settings.wb_ratio[1], c[2] * settings.wb_ratio[2]];
        crate::working_space::apply(&m, balanced).map(|v| v * gain)
    })
}

/// The settings of the tone step that follows [`scene_reference`].
pub fn tone_settings(settings: &RawDevelopSettings) -> crate::tone::ToneSettings<'_> {
    crate::tone::ToneSettings {
        saturation: settings.saturation,
        // Clipped channels are reconstructed in the decode, so highlights
        // keep their hue and the curve's shoulder and the output step's
        // roll-off take them to white; greying them out would undo that.
        highlight_desaturation: false,
        curve: settings.base_curve.as_deref().filter(|c| c.len() >= 2),
        look: settings.look.as_ref(),
        amount: 1.0,
        look_table: None,
    }
}

/// [`tone_settings`] with the profile's Amount from `controls`.
pub fn tone_settings_with<'a>(settings: &'a RawDevelopSettings, controls: &crate::camera_calibration::ProfileControls) -> crate::tone::ToneSettings<'a> {
    crate::tone::ToneSettings { amount: controls.profile_amount, ..tone_settings(settings) }
}

/// [`cam_to_working`] with the calibration's matrix after it, when it moves
/// the primaries (`crate::camera_calibration`).
pub fn cam_to_working_with(settings: &RawDevelopSettings, controls: &crate::camera_calibration::ProfileControls) -> [f32; 9] {
    let m = cam_to_working(settings);
    match controls.active_calibration().filter(|c| c.moves_primaries()) {
        Some(c) => crate::camera_calibration::compose(&c.matrix(), &m),
        None => m,
    }
}

/// [`scene_reference`] with the calibration: its matrix after the camera
/// matrix, and its shadows tint after the exposure.
pub fn scene_reference_with(linear_rgba: &[f32], settings: &RawDevelopSettings, controls: &crate::camera_calibration::ProfileControls) -> Vec<f32> {
    let m = cam_to_working_with(settings, controls);
    let gain = settings.exposure_ev.exp2();
    let tint = controls.active_calibration().filter(|c| c.shadow_tint != 0.0).map(|c| c.shadow_gains());
    crate::working_space::map_rgb(linear_rgba, |c| {
        let balanced = [c[0] * settings.wb_ratio[0], c[1] * settings.wb_ratio[1], c[2] * settings.wb_ratio[2]];
        let scene = crate::working_space::apply(&m, balanced).map(|v| v * gain);
        match tint {
            Some(g) => crate::camera_calibration::tint_shadows(scene, g),
            None => scene,
        }
    })
}

/// Boost chroma to approximate the Fujifilm film-simulation look, which is
/// more saturated than a plain colorimetric matrix render. Luma-preserving
/// (Rec.709): each channel is pushed away from the pixel's luma by `factor`,
/// so grays stay neutral and only colored pixels gain saturation.
pub(crate) fn apply_saturation(rgb: &mut [f32], factor: f32) {
    if (factor - 1.0).abs() < 1e-4 { return; }
    let n = rgb.len() / 3;
    for i in 0..n {
        let o = i * 3;
        let luma = 0.2126 * rgb[o] + 0.7152 * rgb[o + 1] + 0.0722 * rgb[o + 2];
        rgb[o]     = luma + factor * (rgb[o]     - luma);
        rgb[o + 1] = luma + factor * (rgb[o + 1] - luma);
        rgb[o + 2] = luma + factor * (rgb[o + 2] - luma);
    }
    // (final RGBA conversion already clamps to [0,1])
}

/// The last tone step of the display-referred renders (`render_rgb` and
/// [`develop_reference`]), on interleaved linear sRGB: without a
/// look, `curve` on luminance with negatives clamped to 0
/// (`dng::color::apply_lut`); with one, the look (`crate::film_look`) in linear
/// Rec. 2020, back to sRGB and negatives clamped to 0 the same way.
pub(crate) fn apply_base_curve_or_look(rgb: &mut [f32], curve: Option<&[f32]>, look: Option<&crate::film_look::FilmLook>) {
    let Some(look) = look else {
        if let Some(curve) = curve {
            crate::dng::color::apply_lut(rgb, curve);
        }
        return;
    };
    use crate::working_space::{apply, conversion, Gamut};
    let space = crate::film_look::LookSpace::new();
    let to_2020 = conversion(Gamut::Srgb, Gamut::Rec2020);
    let to_srgb = conversion(Gamut::Rec2020, Gamut::Srgb);
    for px in rgb.chunks_exact_mut(3) {
        let c = apply(&to_2020, [px[0], px[1], px[2]]);
        let out = apply(&to_srgb, crate::film_look::render(&space, look, curve, c));
        for k in 0..3 {
            px[k] = out[k].max(0.0);
        }
    }
}

/// Blend over-exposed pixels toward neutral gray so that blown highlights
/// render white instead of pink. The as-shot WB boost makes R and B clip
/// before G; without this step, areas just above 1.0 show a pink fringe
/// because R/B are at 1.0 while G still has headroom. Values remain
/// unclamped here — the final RGBA conversion clamps to [0,1].
pub(crate) fn desaturate_highlights(rgb: &mut [f32]) {
    let n = rgb.len() / 3;
    for i in 0..n {
        let r = rgb[i * 3];
        let g = rgb[i * 3 + 1];
        let b = rgb[i * 3 + 2];
        let m = r.max(g).max(b);
        if m > 1.0 {
            let t = ((m - 1.0) / 0.5).min(1.0);
            rgb[i * 3]     = r + t * (m - r);
            rgb[i * 3 + 1] = g + t * (m - g);
            rgb[i * 3 + 2] = b + t * (m - b);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apply_saturation_neutral_gray_unchanged() {
        // A neutral gray pixel (R==G==B) has zero chroma, so boosting
        // saturation must leave it unchanged.
        let mut rgb = vec![0.5f32, 0.5, 0.5];
        apply_saturation(&mut rgb, 1.35);
        assert!((rgb[0] - 0.5).abs() < 1e-5 && (rgb[1] - 0.5).abs() < 1e-5 && (rgb[2] - 0.5).abs() < 1e-5,
            "gray should be unchanged: {:?}", rgb);
    }

    #[test]
    fn apply_saturation_colored_pixel_gains_chroma() {
        // A colored pixel should have a wider channel spread after saturation boost.
        let mut rgb = vec![0.8f32, 0.4, 0.3];
        let before_spread = rgb[0] - rgb[2];
        apply_saturation(&mut rgb, 1.35);
        let after_spread = rgb[0] - rgb[2];
        assert!(after_spread > before_spread,
            "channel spread should increase: before={before_spread} after={after_spread}");
    }
}
