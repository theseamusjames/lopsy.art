//! What a file without a maker's film look opens with: the base curve and
//! saturation of its develop defaults and, for a DNG, whether its opening
//! exposure is matched to the camera's own preview. The default
//! ([`OpeningLook::default`]) is the Standard look: the gentle Standard
//! curve (`raf::standard_curve::STANDARD`), [`STANDARD_SATURATION`], and a
//! gain-mapped DNG's exposure matched to its preview (`dng::preview`). A DNG
//! whose gain map is applied and which has its own `ProfileToneCurve`
//! opens with that curve instead, at the BaselineExposure
//! (`dng::linear::develop_defaults_with`); the Standard look is then one of
//! its profiles.
//!
//! **Saturation.** The tone step mixes each channel away from luminance by
//! this factor (`tone::tone_reference`, as a RAF film look does with its
//! own factor): greys stay grey, luminance is kept, and the curve, applied
//! to luminance with the ratios kept, leaves Oklab saturation (C / L)
//! exactly as it finds it. Camera pictures are rendered more colourful
//! than a colorimetric conversion on purpose; measured against the
//! camera-made previews of the samples with measured colour (two Sony
//! bodies and a ProRAW, `tests/saturation_gap.rs`), our colorimetric
//! rendering holds 0.81 to 0.95 of their chroma, and the factor that would
//! meet each is 1.05 to 1.21. [`STANDARD_SATURATION`] is one value for
//! every camera between them, chosen so that none of the three ends more
//! than a tenth from its preview either way; it sits at the soft end of
//! the RAF film looks' factors (1.10 to 1.40), since Standard is the
//! starting point to grade from, not a vivid look. `OpeningLook::parse("neutral")` is the
//! look these formats opened with before: the `NEUTRAL` curve and every
//! DNG at its BaselineExposure. RAF never reads it: its defaults are the
//! film simulation's.
//!
//! [`prepare_with`](super::prepare_with) takes one; [`prepare`](super::prepare)
//! uses the default. The ARW exposure match always runs through whichever
//! curve is chosen (`arw::exposure::match_develop_exposure_with`), so a
//! curve that lifts the midtones opens at a lower exposure rather than
//! counting the lift twice.
//!
//! **Another curve on a matched exposure.** A curve that arrives after the
//! file is prepared (a camera profile the user adds, `crate::dcp`) cannot
//! run that match: the plane is gone. It does not need to. Every step
//! between the exposure and the output keeps a pixel's luminance or maps
//! it by a rising function (the curve scales the three channels together,
//! so the rendered luminance is the curve of the scene's), and a median
//! goes through a rising function unchanged, so the rendered median is
//! the curve at the scene median. The description carries the median the
//! match reached (`matched_median`), and [`exposure_for_curve`] gives the
//! exposure at which the other curve reaches it too: the same answer as
//! the match through that curve, within a hundredth of a stop on the
//! samples. Without this the lift of a brighter curve is counted twice:
//! a profile whose curve puts grey 0.8 stops above Standard's opened a
//! Sony file that much brighter than the camera's own picture.

use crate::raf::base_curves;
use crate::raf::standard_curve::{StandardCurve, CANDIDATES, STANDARD};

/// The base curve a DNG or ARW opens with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum OpeningCurve {
    /// `base_curves::NEUTRAL`: near-linear, the look before Standard.
    Neutral,
    Standard(StandardCurve),
}

impl Default for OpeningCurve {
    fn default() -> Self {
        OpeningCurve::Standard(STANDARD)
    }
}

impl OpeningCurve {
    /// The table the develop settings carry.
    pub fn lut(&self) -> Vec<f32> {
        match self {
            OpeningCurve::Neutral => base_curves::curve_lut(&base_curves::NEUTRAL).to_vec(),
            OpeningCurve::Standard(c) => c.lut(),
        }
    }

    pub fn name(&self) -> &'static str {
        match self {
            OpeningCurve::Neutral => "Neutral",
            OpeningCurve::Standard(c) => c.name,
        }
    }
}

/// The Standard look's saturation: the tone step's mix away from
/// luminance (see the module notes).
pub const STANDARD_SATURATION: f32 = 1.15;

/// The opening look of a file without a film look.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OpeningLook {
    pub curve: OpeningCurve,
    /// The develop defaults' saturation: 1 adds none.
    pub saturation: f32,
    /// Match a DNG's opening exposure to its preview when the preview was
    /// made by the camera and the file carries a gain map (`dng::preview`
    /// says why); otherwise BaselineExposure. A file that opens with its
    /// own curve keeps its BaselineExposure, and the match goes to its
    /// Standard profile entry.
    pub dng_preview_exposure: bool,
}

impl Default for OpeningLook {
    fn default() -> Self {
        OpeningLook { curve: OpeningCurve::default(), saturation: STANDARD_SATURATION, dng_preview_exposure: true }
    }
}

impl OpeningLook {
    /// A look by name: `neutral` (the near-linear curve, saturation 1), `a`,
    /// `b` or `c` (the Standard candidates, gentle to punchy, with the
    /// Standard saturation), each optionally followed by `+preview` for
    /// the DNG preview match. `None` for anything else.
    pub fn parse(name: &str) -> Option<Self> {
        let (curve, preview) = match name.strip_suffix("+preview") {
            Some(c) => (c, true),
            None => (name, false),
        };
        let curve = match curve {
            "neutral" => OpeningCurve::Neutral,
            "a" => OpeningCurve::Standard(CANDIDATES[0]),
            "b" => OpeningCurve::Standard(CANDIDATES[1]),
            "c" => OpeningCurve::Standard(CANDIDATES[2]),
            _ => return None,
        };
        let saturation = if curve == OpeningCurve::Neutral { 1.0 } else { STANDARD_SATURATION };
        Some(OpeningLook { curve, saturation, dng_preview_exposure: preview })
    }
}

/// The most stops [`exposure_for_curve`] moves the exposure either way: a
/// curve that is nearly flat at the median asks for more, and gets this.
pub const MAX_CURVE_SHIFT_EV: f32 = 3.0;
/// The scene luminance the search for a curve's median stops at.
const SCENE_SEARCH_MAX: f32 = 64.0;

/// The scene luminance `curve` renders to `target` (linear), by bisection
/// on the tone step's own lookup (`tone::curve_at`, shoulder included);
/// `None` when the curve does not pass through it.
fn scene_at(curve: &[f32], target: f32) -> Option<f32> {
    use crate::tone::curve_at;
    if curve.len() < 2 || curve.iter().any(|v| !v.is_finite()) || curve_at(curve, 0.0) >= target || curve_at(curve, SCENE_SEARCH_MAX) <= target {
        return None;
    }
    let (mut lo, mut hi) = (0.0f32, SCENE_SEARCH_MAX);
    for _ in 0..40 {
        let mid = (lo + hi) / 2.0;
        if curve_at(curve, mid) < target {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    Some((lo + hi) / 2.0)
}

/// The exposure, in stops, at which `curve` renders a photo's median
/// where the opening look does (the module notes say why that is a
/// calculation on the two curves alone): `opening_ev` is the exposure
/// matched through `opening_curve` to a camera preview whose median is
/// `matched_median` (encoded luminance). Never more than
/// [`MAX_CURVE_SHIFT_EV`] from `opening_ev`, and `opening_ev` itself when
/// either curve does not pass through the median.
pub fn exposure_for_curve(opening_curve: &[f32], opening_ev: f32, matched_median: f32, curve: &[f32]) -> f32 {
    if !opening_ev.is_finite() || !matched_median.is_finite() || matched_median <= 0.0 || matched_median >= 1.0 {
        return opening_ev;
    }
    let target = crate::working_space::srgb_decode(matched_median);
    match (scene_at(opening_curve, target), scene_at(curve, target)) {
        (Some(opening), Some(other)) if opening > 0.0 && other > 0.0 => opening_ev + (other / opening).log2().clamp(-MAX_CURVE_SHIFT_EV, MAX_CURVE_SHIFT_EV),
        _ => opening_ev,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn another_curve_takes_the_exposure_its_own_match_would_give() {
        use crate::arw::exposure::match_rendered_median;
        use crate::raf::develop::RawDevelopSettings;
        // A picture with a spread of greys and colours, in linear camera RGB.
        let (w, h) = (48usize, 32usize);
        let rgba: Vec<f32> = (0..w * h)
            .flat_map(|i| {
                let t = ((i * 37) % (w * h)) as f32 / (w * h) as f32;
                let l = 0.004 + 0.5 * t * t;
                [l * (0.8 + 0.4 * ((i % 7) as f32 / 6.0)), l, l * (1.2 - 0.4 * ((i % 5) as f32 / 4.0)), 1.0]
            })
            .collect();
        let identity = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
        let with = |curve: Vec<f32>| RawDevelopSettings {
            wb_ratio: [1.0; 3],
            cam_to_rgb: identity,
            exposure_ev: 0.0,
            saturation: STANDARD_SATURATION,
            highlight_desaturation: true,
            base_curve: Some(curve),
            look: None,
            clip_levels: None,
            noise: None,
        };
        let standard = OpeningCurve::default().lut();
        // A curve that lifts the midtones far more, one that is a straight line, and the near-linear one.
        let lifted: Vec<f32> = (0..4096).map(|i| (i as f32 / 4095.0).powf(0.55)).collect();
        let line = vec![0.0, 1.0];
        let neutral = OpeningCurve::Neutral.lut();
        for target in [0.3f32, 0.5, 0.7] {
            let opening_ev = match_rendered_median(&rgba, w, h, &with(standard.clone()), target, (-4.0, 6.0));
            for (name, curve) in [("lifted", &lifted), ("line", &line), ("neutral", &neutral)] {
                let matched = match_rendered_median(&rgba, w, h, &with(curve.clone()), target, (-4.0, 6.0));
                let computed = exposure_for_curve(&standard, opening_ev, target, curve);
                assert!((computed - matched).abs() < 0.01, "{name} at {target}: computed {computed}, matched {matched}");
            }
            // The brighter curve opens lower, and the same curve where it was.
            assert!(exposure_for_curve(&standard, opening_ev, target, &lifted) < opening_ev - 0.3);
            assert!((exposure_for_curve(&standard, opening_ev, target, &standard) - opening_ev).abs() < 1e-4);
        }
    }

    #[test]
    fn a_curve_that_cannot_reach_the_median_keeps_the_opening_exposure() {
        let standard = OpeningCurve::default().lut();
        // Flat, not a curve, not finite, and a median that says nothing.
        assert_eq!(exposure_for_curve(&standard, 0.7, 0.5, &[0.1, 0.1, 0.1]), 0.7);
        assert_eq!(exposure_for_curve(&standard, 0.7, 0.5, &[0.5]), 0.7);
        assert_eq!(exposure_for_curve(&standard, 0.7, 0.5, &[0.0, f32::NAN, 1.0]), 0.7);
        assert_eq!(exposure_for_curve(&standard, 0.7, 0.0, &[0.0, 1.0]), 0.7);
        assert_eq!(exposure_for_curve(&standard, 0.7, f32::NAN, &[0.0, 1.0]), 0.7);
        // A curve that only reaches a dark median far up moves the exposure no further than the bound.
        let late: Vec<f32> = (0..4096).map(|i| (i as f32 / 4095.0).powi(12)).collect();
        assert_eq!(exposure_for_curve(&standard, 0.7, 0.1, &late), 0.7 + MAX_CURVE_SHIFT_EV);
    }

    #[test]
    fn the_default_is_the_standard_look_with_the_preview_match() {
        let d = OpeningLook::default();
        assert_eq!(d.curve, OpeningCurve::Standard(STANDARD));
        assert!(d.dng_preview_exposure);
        assert_eq!(d.saturation, STANDARD_SATURATION);
        assert_eq!(OpeningLook::parse("a+preview"), Some(d));
        // The look before: the neutral curve, no added saturation, every
        // DNG at its baseline.
        let before = OpeningLook::parse("neutral").unwrap();
        assert!(!before.dng_preview_exposure);
        assert_eq!(before.saturation, 1.0);
        assert_eq!(before.curve.lut(), base_curves::curve_lut(&base_curves::NEUTRAL).to_vec());
    }

    #[test]
    fn the_standard_saturation_keeps_greys_and_luminance() {
        use crate::tone::{tone_reference, ToneSettings};
        use crate::working_space::{luma, Gamut};
        let settings = ToneSettings { saturation: STANDARD_SATURATION, highlight_desaturation: false, curve: None, look: None, amount: 1.0, look_table: None };
        let w = luma(Gamut::Rec2020);
        let px = [0.18f32, 0.18, 0.18, 1.0, 0.4, 0.2, 0.1, 1.0, 0.05, 0.3, 0.6, 1.0];
        let out = tone_reference(&px, &settings);
        assert!(out[..3].iter().all(|&v| (v - 0.18).abs() < 1e-6), "a grey moved: {:?}", &out[..3]);
        for i in [4, 8] {
            let y = |p: &[f32]| w[0] * p[0] + w[1] * p[1] + w[2] * p[2];
            assert!((y(&out[i..]) - y(&px[i..])).abs() < 1e-6);
            // Further from grey than it was, by the factor.
            let spread = |p: &[f32]| (p[0] - y(p)).abs() + (p[2] - y(p)).abs();
            assert!((spread(&out[i..]) / spread(&px[i..]) - STANDARD_SATURATION).abs() < 1e-4);
        }
    }

    #[test]
    fn looks_parse_by_name() {
        assert_eq!(OpeningLook::parse("b+preview"), Some(OpeningLook { curve: OpeningCurve::Standard(CANDIDATES[1]), saturation: STANDARD_SATURATION, dng_preview_exposure: true }));
        assert_eq!(OpeningLook::parse("c").map(|l| l.curve), Some(OpeningCurve::Standard(CANDIDATES[2])));
        assert_eq!(OpeningLook::parse("provia"), None);
    }
}
