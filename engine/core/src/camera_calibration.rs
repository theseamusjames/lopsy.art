//! Camera calibration and the profile's Amount: the controls that correct
//! a camera's colour before any creative edit, and say how strongly the
//! chosen profile's look applies. Both arrive with the RAW develop
//! settings (`setRawDevelop`'s JSON, beside them: [`ProfileControls`]) and
//! act only with the working space (the linear path).
//!
//! **Calibration** moves the three primaries of the camera-to-working
//! transform, then adds a tint in the shadows:
//!
//! - Each primary of linear Rec. 2020 (the unit vectors R, G, B) is split
//!   into its mean, a grey, and its chroma `d` (the rest, at right angles
//!   to the grey axis). Hue turns `d` about the grey axis by
//!   `hue / 100 · MAX_HUE_DEG` degrees, positive toward the next primary
//!   (red toward yellow, green toward cyan, blue toward magenta), and
//!   Saturation scales it by `2^(saturation / 100)` (half to twice). The
//!   moved primaries are the columns of a matrix `P`, each scaled so that
//!   white stays white (`P · s = 1`, the usual way a matrix is built from
//!   primaries and a white point). Within these ranges the three never
//!   leave white outside their triangle: the largest angle between two
//!   neighbours is 120° + 2 · 25° = 170°, under 180°, so every scale is
//!   positive.
//! - That matrix `C` (Rec. 2020 to Rec. 2020) is applied after the camera
//!   matrix: the RAW step's `camToRgb` to the working space becomes
//!   `C · M`, so every later stage sees the corrected colour. It is the
//!   identity at all zeros, and the composition is then skipped, so a
//!   recipe without calibration renders exactly as before.
//! - **Shadows tint** multiplies green by `2^(−SHADOW_TINT_STOPS · t / 100)`
//!   (positive is magenta, negative green), the gains divided by their
//!   luminance so brightness stays, weighted by how deep in the shadows a
//!   pixel's scene luminance is: all of it at `SHADOW_FULL_STOPS` below
//!   middle grey and darker, none from `SHADOW_NONE_STOPS` below it up, a
//!   smoothstep in stops between. Applied in the RAW step right after the
//!   exposure, on scene data.
//!
//! How this compares with another editor's calibration sliders of the same
//! names (the XMP mapping in photos-core): the ranges (−100..100), the
//! directions and what each slider moves match; the size of a shift at a
//! given value is this engine's own.
//!
//! **Amount** (0..2, the recipe's 0..200 over 100) blends between the
//! neutral rendering and the profile's in the tone step (`crate::tone`):
//! the neutral rendering is the photo after tone on scene data with none
//! of the profile's look (no saturation, no highlight desaturation, no
//! base curve or film look: scene luminance passes through); the profile's
//! is the tone step as it always was. The Amount goes into each part
//! rather than into the result (`crate::tone::ToneSettings::amount`): the
//! colour changes blend as `neutral + amount · (changed − neutral)`, the
//! base curve becomes `identity + amount · (curve − identity)` held
//! non-decreasing (`crate::tone::curve_at_amount`), and a film look's
//! colour by hue is scaled. Blending the result instead made brighter
//! tones render darker above 1, wherever the curve is flat (every
//! shoulder). At 1 nothing changes; at 0 luminance passes through below
//! white and the identity's shoulder takes what is above.

use serde::{Deserialize, Serialize};

use crate::working_space::luma;
use crate::working_space::Gamut;

/// The hue turn of a primary at ±100, in degrees.
pub const MAX_HUE_DEG: f64 = 25.0;
/// The stops of green the shadows tint moves at ±100.
pub const SHADOW_TINT_STOPS: f32 = 0.5;
/// Below middle grey by this many stops and darker, the shadows tint
/// applies in full.
pub const SHADOW_FULL_STOPS: f32 = -5.0;
/// Below middle grey by this many stops and brighter, it does not apply.
pub const SHADOW_NONE_STOPS: f32 = -1.0;
/// Scene middle grey, which the shadows' stops are counted from.
pub const MIDDLE_GREY: f32 = 0.18;
/// The darkest luminance the weight reads (a log of 0 is not a number).
pub const SHADOW_FLOOR: f32 = 1e-6;

/// The calibration in the recipe's units, each −100..100, 0 changing
/// nothing.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Calibration {
    pub red_hue: f32,
    pub red_saturation: f32,
    pub green_hue: f32,
    pub green_saturation: f32,
    pub blue_hue: f32,
    pub blue_saturation: f32,
    pub shadow_tint: f32,
}

/// What `setRawDevelop`'s JSON may carry beside the settings for the
/// profile and the calibration. Both absent: the stage as it always was.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProfileControls {
    /// How strongly the profile's look applies, 0..2; 1 is the profile.
    pub profile_amount: f32,
    pub calibration: Option<Calibration>,
    /// With a camera profile the user added (`crate::dcp`): the weight of
    /// its first illuminant for the white balance, 0..1, which mixes its
    /// two hue/saturation maps. Absent: as it was.
    pub profile_weight: Option<f32>,
}

impl Default for ProfileControls {
    fn default() -> Self {
        Self { profile_amount: 1.0, calibration: None, profile_weight: None }
    }
}

impl ProfileControls {
    /// Refuses values that are not numbers or lie outside the ranges.
    pub fn check(&self) -> Result<(), String> {
        if !(self.profile_amount.is_finite() && (0.0..=2.0).contains(&self.profile_amount)) {
            return Err(format!("Profile amount must be 0 to 2, got {}", self.profile_amount));
        }
        if let Some(c) = &self.calibration {
            c.check()?;
        }
        if self.profile_weight.is_some_and(|w| !(w.is_finite() && (0.0..=1.0).contains(&w))) {
            return Err("Profile weight must be 0 to 1".to_string());
        }
        Ok(())
    }

    /// Whether the Amount blend runs (anything but 1).
    pub fn blends(&self) -> bool {
        (self.profile_amount - 1.0).abs() >= 1e-6
    }

    /// The calibration when it changes anything.
    pub fn active_calibration(&self) -> Option<&Calibration> {
        self.calibration.as_ref().filter(|c| !c.is_identity())
    }
}

impl Calibration {
    fn values(&self) -> [f32; 7] {
        [self.red_hue, self.red_saturation, self.green_hue, self.green_saturation, self.blue_hue, self.blue_saturation, self.shadow_tint]
    }

    pub fn check(&self) -> Result<(), String> {
        if self.values().iter().all(|v| v.is_finite() && (-100.0..=100.0).contains(v)) {
            Ok(())
        } else {
            Err("Calibration values must be −100 to 100".to_string())
        }
    }

    pub fn is_identity(&self) -> bool {
        self.values().iter().all(|&v| v == 0.0)
    }

    /// Whether the primaries move (the matrix is not the identity).
    pub fn moves_primaries(&self) -> bool {
        self.values()[..6].iter().any(|&v| v != 0.0)
    }

    /// The matrix `C`, linear Rec. 2020 to linear Rec. 2020, row-major:
    /// see the module notes. Exactly the identity when the primaries do
    /// not move.
    pub fn matrix(&self) -> [f32; 9] {
        if !self.moves_primaries() {
            return [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
        }
        let shifts = [(self.red_hue, self.red_saturation), (self.green_hue, self.green_saturation), (self.blue_hue, self.blue_saturation)];
        let third = 1.0 / 3.0;
        // Columns: each moved primary.
        let mut p = [[0.0f64; 3]; 3];
        for (i, &(hue, sat)) in shifts.iter().enumerate() {
            let mut d = [-third; 3];
            d[i] += 1.0;
            let theta = (f64::from(hue) / 100.0 * MAX_HUE_DEG).to_radians();
            let scale = (f64::from(sat) / 100.0).exp2();
            // Rodrigues about k = (1,1,1)/√3, with d ⟂ k: d cos θ + (k × d) sin θ.
            let k = 1.0 / 3f64.sqrt();
            let cross = [k * (d[2] - d[1]), k * (d[0] - d[2]), k * (d[1] - d[0])];
            for r in 0..3 {
                p[r][i] = third + scale * (d[r] * theta.cos() + cross[r] * theta.sin());
            }
        }
        let inv = crate::colorimetry::mat_inverse(&p);
        let s: [f64; 3] = std::array::from_fn(|r| inv[r].iter().sum());
        std::array::from_fn(|i| (p[i / 3][i % 3] * s[i % 3]) as f32)
    }

    /// The shadows tint's channel gains at full weight, luminance kept:
    /// `[1, 1, 1]` at 0.
    pub fn shadow_gains(&self) -> [f32; 3] {
        let g = [1.0, (-SHADOW_TINT_STOPS * self.shadow_tint / 100.0).exp2(), 1.0];
        let w = luma(Gamut::Rec2020);
        let l = w[0] * g[0] + w[1] * g[1] + w[2] * g[2];
        g.map(|v| v / l)
    }
}

/// How much of the shadows tint a pixel of scene luminance `l` takes, 0..1.
pub fn shadow_weight(l: f32) -> f32 {
    let stops = (l.max(SHADOW_FLOOR) / MIDDLE_GREY).log2();
    let t = ((stops - SHADOW_FULL_STOPS) / (SHADOW_NONE_STOPS - SHADOW_FULL_STOPS)).clamp(0.0, 1.0);
    1.0 - t * t * (3.0 - 2.0 * t)
}

/// The shadows tint on one scene pixel (linear Rec. 2020).
pub fn tint_shadows(c: [f32; 3], gains: [f32; 3]) -> [f32; 3] {
    let w = luma(Gamut::Rec2020);
    let l = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
    let k = shadow_weight(l);
    std::array::from_fn(|i| c[i] * (1.0 + k * (gains[i] - 1.0)))
}

/// `c` composed after the row-major `m`: `c · m`.
pub fn compose(c: &[f32; 9], m: &[f32; 9]) -> [f32; 9] {
    std::array::from_fn(|i| {
        let (r, col) = (i / 3, i % 3);
        (0..3).map(|k| f64::from(c[r * 3 + k]) * f64::from(m[k * 3 + col])).sum::<f64>() as f32
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::working_space::apply;

    fn cal(f: impl FnOnce(&mut Calibration)) -> Calibration {
        let mut c = Calibration::default();
        f(&mut c);
        c
    }

    fn hue_deg(c: [f32; 3]) -> f32 {
        // The angle in the plane at right angles to grey, from red's direction toward green's.
        let m = (c[0] + c[1] + c[2]) / 3.0;
        let d = c.map(|v| v - m);
        let x = d[0] - 0.5 * (d[1] + d[2]);
        let y = 3f32.sqrt() / 2.0 * (d[1] - d[2]);
        y.atan2(x).to_degrees()
    }

    #[test]
    fn zero_is_the_identity_exactly() {
        assert_eq!(Calibration::default().matrix(), [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
        assert!(Calibration::default().is_identity());
        assert_eq!(Calibration::default().shadow_gains(), [1.0, 1.0, 1.0]);
    }

    #[test]
    fn white_stays_white_at_every_extreme() {
        for rh in [-100.0, 0.0, 100.0] {
            for gs in [-100.0, 0.0, 100.0] {
                for bh in [-100.0, 100.0] {
                    let c = cal(|c| {
                        c.red_hue = rh;
                        c.green_saturation = gs;
                        c.blue_hue = bh;
                        c.green_hue = -rh;
                        c.red_saturation = -gs;
                    });
                    let w = apply(&c.matrix(), [1.0, 1.0, 1.0]);
                    for v in w {
                        assert!((v - 1.0).abs() < 1e-5, "{rh} {gs} {bh}: {w:?}");
                    }
                }
            }
        }
    }

    #[test]
    fn red_hue_turns_red_toward_yellow_and_leaves_greens_hue() {
        let m = cal(|c| c.red_hue = 100.0).matrix();
        let red = apply(&m, [1.0, 0.0, 0.0]);
        assert!((hue_deg(red) - 25.0).abs() < 0.01, "{}", hue_deg(red));
        // Green and blue keep their hue (only their scale changes).
        assert!((hue_deg(apply(&m, [0.0, 1.0, 0.0])) - 120.0).abs() < 0.01);
        assert!((hue_deg(apply(&m, [0.0, 0.0, 1.0])) + 120.0).abs() < 0.01);
        let back = apply(&cal(|c| c.red_hue = -100.0).matrix(), [1.0, 0.0, 0.0]);
        assert!((hue_deg(back) + 25.0).abs() < 0.01);
    }

    #[test]
    fn saturation_scales_a_primary_s_chroma() {
        let more = apply(&cal(|c| c.blue_saturation = 100.0).matrix(), [0.0, 0.0, 1.0]);
        let less = apply(&cal(|c| c.blue_saturation = -100.0).matrix(), [0.0, 0.0, 1.0]);
        let chroma = |c: [f32; 3]| {
            let m = (c[0] + c[1] + c[2]) / 3.0;
            let d = c.map(|v| v - m);
            (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt() / (c[0] + c[1] + c[2])
        };
        let base = chroma([0.0, 0.0, 1.0]);
        assert!(chroma(more) > base * 1.5, "{} {}", chroma(more), base);
        assert!(chroma(less) < base * 0.75, "{} {}", chroma(less), base);
        assert!((hue_deg(more) + 120.0).abs() < 0.01);
    }

    #[test]
    fn the_shadows_tint_is_magenta_in_the_shadows_only() {
        let c = cal(|c| c.shadow_tint = 100.0);
        let g = c.shadow_gains();
        assert!(g[1] < 1.0 && g[0] > 1.0 && g[2] > 1.0);
        let w = luma(Gamut::Rec2020);
        assert!((w[0] * g[0] + w[1] * g[1] + w[2] * g[2] - 1.0).abs() < 1e-6);
        let deep = tint_shadows([0.001, 0.001, 0.001], g);
        assert!(deep[1] < deep[0]);
        assert_eq!(tint_shadows([0.5, 0.5, 0.5], g), [0.5, 0.5, 0.5]);
        assert_eq!(shadow_weight(0.0), 1.0);
        assert_eq!(shadow_weight(MIDDLE_GREY), 0.0);
        let mid = shadow_weight(MIDDLE_GREY * 2f32.powf(-3.0));
        assert!((mid - 0.5).abs() < 1e-5, "{mid}");
    }

    #[test]
    fn controls_read_from_json_with_defaults_and_are_checked() {
        let none: ProfileControls = serde_json::from_str(r#"{"wbRatio":[1,1,1]}"#).unwrap();
        assert_eq!(none, ProfileControls::default());
        assert!(!none.blends());
        let some: ProfileControls = serde_json::from_str(r#"{"profileAmount":0.5,"calibration":{"redHue":10}}"#).unwrap();
        assert!(some.blends());
        assert_eq!(some.calibration.unwrap().red_hue, 10.0);
        assert!(some.check().is_ok());
        assert!(ProfileControls { profile_amount: 2.5, ..Default::default() }.check().is_err());
        assert!(ProfileControls { calibration: Some(cal(|c| c.blue_hue = 101.0)), ..Default::default() }.check().is_err());
        assert!(ProfileControls { profile_amount: f32::NAN, ..Default::default() }.check().is_err());
    }
}
