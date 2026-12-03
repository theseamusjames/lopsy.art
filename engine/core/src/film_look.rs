//! A film look: the part of a camera profile that a tone curve on luminance
//! and one saturation factor cannot say. It belongs to the tone step
//! (`crate::tone`; the GPU side is `engine/src/gpu/shaders/include/film_look.wgsl`,
//! used by `develop/tone.wgsl` and `develop/raw_develop.wgsl`), runs on
//! linear Rec. 2020 after the profile's saturation, and replaces the step's
//! curve on luminance with:
//!
//! 1. **The curve two ways.** The profile's curve on luminance, as the tone
//!    step applies it without a look (the three channels scaled together,
//!    with the shoulder above the table), and the same curve on each channel
//!    in sRGB primaries, mixed by [`FilmLook::per_channel`]: 0 is the curve
//!    on luminance alone, 1 on each channel alone. On one channel the curve
//!    is the table and its shoulder above the table's first step, and below
//!    it the straight line through 0 and that step, so a negative channel
//!    (a colour outside sRGB) continues along it instead of being clamped.
//! 2. **Colour by hue, in OkLab** (`crate::look::to_oklab`): a table of
//!    [`HUE_NODES`] nodes, evenly spaced in OkLab hue from 0°, each holding a
//!    natural-log chroma gain, a hue shift in degrees and a lightness shift,
//!    read between nodes with a periodic Catmull-Rom spline. The hue and
//!    lightness shifts are weighted by `min(C / FULL_CHROMA, 1)`, so a grey
//!    stays grey and a muted colour moves less; the chroma gain multiplies
//!    chroma, so it does nothing to a grey either. To the log gain is added
//!    `a·(L − LIGHTNESS_PIVOT) + b·(L − LIGHTNESS_PIVOT)²`
//!    ([`FilmLook::lightness_chroma`]), with L held to 0..1 there: above
//!    white (HDR headroom) and below black the gain stays what it is at
//!    white and at black instead of following the polynomial out.
//!
//! A profile without a look takes the tone step's old path, unchanged.
//! Nothing here clamps: the output step brings colours into its gamut.

use serde::{Deserialize, Serialize};

use crate::look::{from_oklab, oklab_matrices, to_oklab, OkLabMatrices};
use crate::tone::curve_at;
use crate::working_space::{apply, conversion, luma, Gamut};

/// Nodes of the hue table, evenly spaced in OkLab hue from 0°.
pub const HUE_NODES: usize = 12;
/// OkLab chroma at and above which the hue and lightness shifts are whole.
pub const FULL_CHROMA: f32 = 0.08;
/// The OkLab lightness the chroma gain by lightness is centred on.
pub const LIGHTNESS_PIVOT: f32 = 0.6;
/// Chroma at or below which a colour is taken as grey and left alone.
pub const GREY_CHROMA: f32 = 1e-6;
/// Floats of the hue table as the shader takes it: the 12 gains, the 12
/// hue shifts, then the 12 lightness shifts.
pub const TABLE_FLOATS: usize = 3 * HUE_NODES;

/// A film look's numbers, in the JSON shape `setRawDevelop` takes under
/// `look`.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilmLook {
    /// How much of the curve is applied per channel (sRGB primaries)
    /// rather than on luminance: 0 to 1.
    pub per_channel: f32,
    /// Per hue node (0°, 30°, … 330°): natural-log chroma gain, hue shift
    /// in degrees, lightness shift in OkLab L.
    pub hue_table: [[f32; 3]; HUE_NODES],
    /// `[a, b]` of the chroma gain by lightness (see the module notes).
    pub lightness_chroma: [f32; 2],
}

impl FilmLook {
    /// Whether the look can be rendered: every number finite, `per_channel`
    /// within 0..1.
    pub fn check(&self) -> Result<(), String> {
        let finite = self.per_channel.is_finite()
            && self.hue_table.iter().flatten().all(|v| v.is_finite())
            && self.lightness_chroma.iter().all(|v| v.is_finite());
        if !finite {
            return Err("A film look's numbers must be finite".to_string());
        }
        if !(0.0..=1.0).contains(&self.per_channel) {
            return Err(format!("A film look's perChannel must be within 0..1, got {}", self.per_channel));
        }
        Ok(())
    }

    /// The hue table at OkLab hue `h` in degrees: gain, hue shift, lightness
    /// shift, through a periodic Catmull-Rom spline over the nodes.
    pub fn table_at(&self, h: f32) -> [f32; 3] {
        let t = h.rem_euclid(360.0) / (360.0 / HUE_NODES as f32);
        let i = t.floor() as usize % HUE_NODES;
        let f = t - t.floor();
        let node = |k: isize| self.hue_table[(i as isize + k).rem_euclid(HUE_NODES as isize) as usize];
        let (p0, p1, p2, p3) = (node(-1), node(0), node(1), node(2));
        std::array::from_fn(|c| {
            let (a, b, cc, d) = (p0[c], p1[c], p2[c], p3[c]);
            0.5 * ((2.0 * b) + (-a + cc) * f + (2.0 * a - 5.0 * b + 4.0 * cc - d) * f * f + (-a + 3.0 * b - 3.0 * cc + d) * f * f * f)
        })
    }

    /// Step 2 of the module notes on one OkLab colour.
    pub fn adjust_lab(&self, lab: [f32; 3]) -> [f32; 3] {
        self.adjust_lab_at(lab, 1.0)
    }

    /// [`Self::adjust_lab`] at the profile's Amount `amount`
    /// (`crate::camera_calibration`): the chroma gain's exponent and the
    /// hue and lightness shifts scaled by it, so 0 changes nothing, 1 is
    /// the look, and 2 twice as far without a gain ever turning negative.
    pub fn adjust_lab_at(&self, lab: [f32; 3], amount: f32) -> [f32; 3] {
        let c = lab[1].hypot(lab[2]);
        if c <= GREY_CHROMA {
            return lab;
        }
        let h = lab[2].atan2(lab[1]).to_degrees();
        let t = self.table_at(h).map(|v| v * amount);
        let dl = lab[0].clamp(0.0, 1.0) - LIGHTNESS_PIVOT;
        let [a, b] = self.lightness_chroma.map(|v| v * amount);
        let gain = (t[0] + a * dl + b * dl * dl).exp();
        let w = (c / FULL_CHROMA).min(1.0);
        let h2 = (h + t[1] * w).to_radians();
        let c2 = c * gain;
        [lab[0] + t[2] * w, c2 * h2.cos(), c2 * h2.sin()]
    }

    /// The hue table as the shader's uniform takes it ([`TABLE_FLOATS`]).
    pub fn shader_table(&self) -> [f32; TABLE_FLOATS] {
        std::array::from_fn(|i| self.hue_table[i % HUE_NODES][i / HUE_NODES])
    }
}

/// The matrices a look is rendered with, made once.
#[derive(Clone, Debug)]
pub struct LookSpace {
    to_srgb: [f32; 9],
    from_srgb: [f32; 9],
    luma: [f32; 3],
    oklab: OkLabMatrices,
}

impl Default for LookSpace {
    fn default() -> Self {
        Self::new()
    }
}

impl LookSpace {
    pub fn new() -> LookSpace {
        LookSpace {
            to_srgb: conversion(Gamut::Rec2020, Gamut::Srgb),
            from_srgb: conversion(Gamut::Srgb, Gamut::Rec2020),
            luma: luma(Gamut::Rec2020),
            oklab: oklab_matrices(),
        }
    }
}

/// The curve on one channel: the table (and its shoulder) above the
/// table's first step, the straight line through 0 and that step below it.
pub fn channel_curve(curve: &[f32], v: f32) -> f32 {
    let x0 = 1.0 / (curve.len() - 1) as f32;
    if v <= x0 {
        v * (curve_at(curve, x0) / x0)
    } else {
        curve_at(curve, v)
    }
}

/// The look on one colour of linear Rec. 2020, after the profile's
/// saturation: the curve both ways, mixed, then colour by hue. `curve` is
/// the profile's table over 0..1 (at least 2 entries); without one the
/// colour goes to the hue table as it is.
pub fn render(space: &LookSpace, look: &FilmLook, curve: Option<&[f32]>, c: [f32; 3]) -> [f32; 3] {
    render_at(space, look, curve, c, 1.0)
}

/// [`render`] at the profile's Amount `amount`: colour by hue through
/// [`FilmLook::adjust_lab_at`]. `curve` is the curve at that Amount
/// (`crate::tone::curve_at_amount`).
pub fn render_at(space: &LookSpace, look: &FilmLook, curve: Option<&[f32]>, c: [f32; 3], amount: f32) -> [f32; 3] {
    let toned = match curve.filter(|c| c.len() >= 2) {
        Some(curve) => {
            let w = space.luma;
            let l = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
            let on_luminance = if l <= 0.0 { [curve_at(curve, 0.0); 3] } else { c.map(|v| v * (curve_at(curve, l) / l)) };
            let m = look.per_channel;
            if m <= 0.0 {
                on_luminance
            } else {
                let s = apply(&space.to_srgb, c).map(|v| channel_curve(curve, v));
                let per_channel = apply(&space.from_srgb, s);
                std::array::from_fn(|k| m * per_channel[k] + (1.0 - m) * on_luminance[k])
            }
        }
        None => c,
    };
    from_oklab(&space.oklab, look.adjust_lab_at(to_oklab(&space.oklab, toned), amount))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::raf::base_curves;
    use crate::raf::film_looks;

    fn provia() -> Vec<f32> {
        base_curves::curve_lut(&base_curves::FUJI_PROVIA).to_vec()
    }

    /// Every look that ships, with its curve.
    fn shipped() -> Vec<(FilmLook, Vec<f32>)> {
        film_looks::LOOKS.iter().map(|f| (f.look, f.curve_lut())).collect()
    }

    fn quiet() -> FilmLook {
        FilmLook { per_channel: 0.0, hue_table: [[0.0; 3]; HUE_NODES], lightness_chroma: [0.0; 2] }
    }

    fn dist(a: [f32; 3], b: [f32; 3]) -> f32 {
        (0..3).map(|k| (a[k] - b[k]).abs()).fold(0.0, f32::max)
    }

    #[test]
    fn a_quiet_look_is_the_curve_on_luminance() {
        let space = LookSpace::new();
        let curve = provia();
        for c in [[0.2f32, 0.1, 0.05], [0.5, 0.5, 0.5], [1.4, 0.9, 0.3], [0.05, -0.02, 0.3]] {
            let l = 0.2627 * c[0] + 0.678 * c[1] + 0.0593 * c[2];
            let want = c.map(|v| v * (curve_at(&curve, l) / l));
            let got = render(&space, &quiet(), Some(&curve), c);
            assert!(dist(got, want) < 2e-5, "{c:?}: {got:?} against {want:?}");
        }
    }

    #[test]
    fn the_channel_curve_is_linear_below_its_first_step_and_continuous() {
        let curve = provia();
        let x0 = 1.0 / (curve.len() - 1) as f32;
        let below = channel_curve(&curve, x0 * (1.0 - 1e-4));
        let above = channel_curve(&curve, x0 * (1.0 + 1e-4));
        assert!((below - above).abs() < 1e-6, "{below} {above}");
        assert_eq!(channel_curve(&curve, 0.0), 0.0);
        let slope = channel_curve(&curve, x0) / x0;
        assert!((channel_curve(&curve, -0.1) + 0.1 * slope).abs() < 1e-6);
        // Above the table, the shoulder.
        assert_eq!(channel_curve(&curve, 2.5), curve_at(&curve, 2.5));
    }

    #[test]
    fn the_table_is_periodic_and_passes_through_its_nodes() {
        for (look, _) in shipped() {
            for (k, node) in look.hue_table.iter().enumerate() {
                let at = look.table_at(k as f32 * 30.0);
                assert!(dist(at, *node) < 1e-5, "node {k}: {at:?} against {node:?}");
            }
            assert!(dist(look.table_at(-0.001), look.table_at(359.999)) < 1e-6);
            assert!(dist(look.table_at(0.0), look.table_at(360.0)) < 1e-6);
            assert!(dist(look.table_at(-30.0), look.table_at(330.0)) < 1e-5);
        }
    }

    #[test]
    fn a_grey_stays_grey() {
        let space = LookSpace::new();
        for (look, curve) in shipped() {
            for v in [0.0f32, 1e-4, 0.01, 0.18, 0.5, 1.0, 2.0, 16.0, 1000.0] {
                let r = render(&space, &look, Some(&curve), [v; 3]);
                assert!((r[0] - r[1]).abs() < 1e-4 * r[1].abs().max(1.0) && (r[1] - r[2]).abs() < 1e-4 * r[1].abs().max(1.0), "{v}: {r:?}");
            }
        }
    }

    /// A spread of colours: in sRGB, wide-gamut, out of gamut (negative
    /// channels), dark and far above white.
    fn probes() -> Vec<[f32; 3]> {
        let mut out = Vec::new();
        for scale in [1e-4f32, 0.01, 0.1, 0.5, 1.0, 2.0, 4.0, 16.0, 100.0, 1e4] {
            for base in [[1.0f32, 0.2, 0.1], [0.1, 1.0, 0.2], [0.1, 0.2, 1.0], [1.0, 1.0, 0.1], [0.9, 0.1, 0.9], [1.2, -0.3, -0.1], [-0.2, 0.6, 1.4], [0.5, 0.5, -0.4], [-0.5, -0.2, 0.1]] {
                out.push(base.map(|v| v * scale));
            }
        }
        out
    }

    #[test]
    fn every_look_is_finite_everywhere() {
        let space = LookSpace::new();
        for (look, curve) in shipped() {
            for c in probes() {
                let r = render(&space, &look, Some(&curve), c);
                assert!(r.iter().all(|v| v.is_finite()), "{c:?}: {r:?}");
            }
        }
    }

    #[test]
    fn every_look_is_continuous() {
        let space = LookSpace::new();
        for (look, curve) in shipped() {
            for c in probes() {
                let r = render(&space, &look, Some(&curve), c);
                let size = r.iter().map(|v| v.abs()).fold(1.0, f32::max);
                for k in 0..3 {
                    let mut d = c;
                    d[k] += c[k].abs().max(1e-3) * 1e-4;
                    let rd = render(&space, &look, Some(&curve), d);
                    assert!(dist(r, rd) < 2e-2 * size, "{c:?} step {k}: {r:?} against {rd:?}");
                }
            }
            // Across the grey cut, the first step of the curve and white.
            for c in [[0.3f32, 0.3, 0.3 + 2e-6], [1.0 / 4095.0, 0.5 / 4095.0, 0.2 / 4095.0], [1.0, 0.98, 0.97]] {
                let r = render(&space, &look, Some(&curve), c);
                let rd = render(&space, &look, Some(&curve), c.map(|v| v * (1.0 + 1e-4)));
                assert!(dist(r, rd) < 1e-3, "{c:?}: {r:?} against {rd:?}");
            }
        }
    }

    #[test]
    fn above_white_brighter_scenes_render_brighter_and_stay_bounded() {
        let space = LookSpace::new();
        let w = luma(Gamut::Rec2020);
        let lum = |c: [f32; 3]| w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
        for (look, curve) in shipped() {
            for base in [[1.0f32, 1.0, 1.0], [1.0, 0.5, 0.3], [0.3, 0.6, 1.0], [0.4, 1.0, 0.3]] {
                let mut last = f32::NEG_INFINITY;
                for i in 0..200 {
                    let s = 0.5 * 1.05f32.powi(i);
                    let r = render(&space, &look, Some(&curve), base.map(|v| v * s));
                    let y = lum(r);
                    assert!(y >= last - 1e-4, "{base:?} at {s}: luminance falls ({y} after {last})");
                    // The shoulder's ceiling, a little over for colour.
                    assert!(r.iter().all(|v| v.abs() < 8.0), "{base:?} at {s}: {r:?}");
                    last = y;
                }
            }
        }
    }

    #[test]
    fn the_hue_table_moves_hue_where_it_says() {
        let space = LookSpace::new();
        let m = oklab_matrices();
        let mut look = quiet();
        look.hue_table = [[0.0, 10.0, 0.0]; HUE_NODES];
        let c = [0.1f32, 0.3, 0.6];
        let before = to_oklab(&m, c);
        let after = to_oklab(&m, render(&space, &look, None, c));
        let hue = |l: [f32; 3]| l[2].atan2(l[1]).to_degrees();
        assert!((hue(after) - hue(before) - 10.0).abs() < 0.01, "{} {}", hue(before), hue(after));
        assert!((after[0] - before[0]).abs() < 1e-5);
    }

    #[test]
    fn check_refuses_what_cannot_render() {
        for (look, _) in shipped() {
            assert!(look.check().is_ok());
        }
        let mut bad = quiet();
        bad.per_channel = 1.5;
        assert!(bad.check().is_err());
        bad.per_channel = 0.5;
        bad.hue_table[3][1] = f32::NAN;
        assert!(bad.check().is_err());
    }

    #[test]
    fn the_json_names_its_fields() {
        let look = shipped()[0].0;
        let json = serde_json::to_value(look).unwrap();
        for key in ["perChannel", "hueTable", "lightnessChroma"] {
            assert!(json.get(key).is_some(), "{key}");
        }
        let back: FilmLook = serde_json::from_value(json).unwrap();
        assert_eq!(back, look);
        let table = look.shader_table();
        assert_eq!(table[1], look.hue_table[1][0]);
        assert_eq!(table[HUE_NODES + 2], look.hue_table[2][1]);
        assert_eq!(table[2 * HUE_NODES + 11], look.hue_table[11][2]);
    }
}
