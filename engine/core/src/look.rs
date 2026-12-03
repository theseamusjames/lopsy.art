//! Colour, colour grading and curves on rendered linear data, on the CPU:
//! the develop chain's look pass (`engine/src/gpu/shaders/develop/look.wgsl`),
//! after the tone pass and the display-encoded detail stages. Change the
//! two together.
//!
//! The image is rendered linear Rec. 2020: 1.0 is white, above it is HDR
//! headroom, and nothing here clamps. Per pixel, in this order:
//!
//! 1. **Colour, in OkLab.** OkLab is reached from linear Rec. 2020 through
//!    OkLab's own matrices composed with `working_space::conversion`
//!    ([`OkLabMatrices`]). Saturation scales chroma by `1 + s/100` (grey at
//!    −100, exactly: the colour is replaced by the grey of the same OkLab
//!    lightness; ×2.5 at its top, 150), Vibrance by `1 + v/100 · VIBRANCE_STRENGTH · (1 −
//!    smoothstep(0, VIBRANCE_CHROMA, C))`, so it moves muted colours most
//!    (−100 takes a grey's chroma to 0; its top is 150).
//!    Each area adds its built-in Saturation and its layer's Vibrance through
//!    its mask, as the tone pass does (`crate::scene_tone`). Then Color by
//!    hue: the eight bands of `crate::color_mixer` (its centres, weights
//!    and strengths, its 24-value layout), on OkLab hue, without its sRGB
//!    gamut limit and without clamping; the output step maps the gamut. Its
//!    hue and luminance run ±150 and its saturation −100..150 here
//!    ([`MIXER_LIMITS`]); the old pass keeps ±100.
//!    **Black and white with a mix** (`LookSettings::mono`) replaces this
//!    step while it is set: each pixel becomes its grey by `crate::bw_mix`,
//!    and Saturation, Vibrance, Color by hue and the areas' Saturation and
//!    Vibrance do nothing (there is no colour for them to act on).
//! 2. **Colour grading**, the 18 values of `setImageColorGrading` (four
//!    wheels of tint and luminance offsets, the balance exponent and the
//!    crossover width), with its ranges on rendered luminance through the
//!    display-like encoding below. A wheel's offset is added to the encoded
//!    value of each channel; a negative one eases toward 0 the way Lopsy's
//!    does, so it never pushes a channel below black. Nothing caps it at 1.
//! 3. **Curves**: four tables of [`CURVE_ENTRIES`] floats over 0..1
//!    (master, red, green, blue), read with linear interpolation, applied
//!    per channel to the encoded value (master first, then the channel's
//!    own). Below 0 and above 1 each continues along its end segment's
//!    slope. A table equal to the identity is skipped, so an identity curve
//!    is exactly the identity.
//! 4. **Colour curves**, in OkLCh: four more tables of [`CURVE_ENTRIES`]
//!    floats, each 0.5 where it changes nothing (a flat line at the
//!    middle): hue by hue, saturation by hue, lightness by hue and
//!    saturation by lightness ([`color_curves_pixel`]). The three keyed on
//!    hue are periodic, entry `i` at hue `360 · i / CURVE_ENTRIES`, read
//!    with linear interpolation across 360°; saturation by lightness spans
//!    OkLab L 0..1 and holds its end values outside it. A hue curve moves
//!    hue by up to ±[`HUE_CURVE_SHIFT_DEG`], scales chroma from 0 to 2
//!    (0.5 is ×1) and lightness by up to ±[`HUE_CURVE_STOPS`] stops (a gain
//!    on the linear colour, so its hue and saturation stay); each is
//!    weighted by `smoothstep(COLOR_CURVE_GREY_CHROMA,
//!    COLOR_CURVE_FULL_CHROMA, C)`, so greys and near-neutral noise, whose
//!    hue means nothing, are left alone. Saturation by lightness scales
//!    chroma from 0 to 2 by the colour's own lightness (a grey stays grey).
//!    All four read the colour as it comes into the step. The app smooths
//!    the tables it sends, so a steep curve never bands.
//!
//! **The display-like encoding** of steps 2 and 3 is the sRGB curve,
//! extended odd and past 1 (`working_space::srgb_encode`), on Rec. 2020
//! primaries: nothing in gamut is negative, and a curve or a wheel feels
//! as it does on an sRGB image.

use crate::areas::{self, Area};
use crate::bw_mix::{mono_pixel, MonoMix};
use crate::scene_tone::SLIDER_END;
use crate::color_mixer::{band_weights, HUE_SHIFT_MAX_DEG, LUM_FULL_CHROMA, LUM_SHIFT_MAX, VALUES_LEN as MIXER_LEN};
use crate::working_space::{conversion, luma, srgb_decode, srgb_encode, Gamut};

/// Vibrance's chroma factor on a grey at ±100: ×2 and ×0.
pub const VIBRANCE_STRENGTH: f32 = 1.0;
/// OkLab chroma at and above which Vibrance does nothing.
pub const VIBRANCE_CHROMA: f32 = 0.2;
/// Entries in each curve's table.
pub const CURVE_ENTRIES: usize = 4096;
/// Floats in `setDevelopCurves`: master, red, green, blue.
pub const CURVES_LEN: usize = 4 * CURVE_ENTRIES;
/// Floats in `setDevelopCurves` with the colour curves after the point
/// curves: hue by hue, saturation by hue, lightness by hue, saturation by
/// lightness.
pub const ALL_CURVES_LEN: usize = 8 * CURVE_ENTRIES;
/// A colour curve's value where it changes nothing.
pub const COLOR_CURVE_NEUTRAL: f32 = 0.5;
/// Hue by hue's shift at the top (1.0) and bottom (0.0) of the curve, degrees.
pub const HUE_CURVE_SHIFT_DEG: f32 = 90.0;
/// Lightness by hue's gain at the top and bottom of the curve, stops.
pub const HUE_CURVE_STOPS: f32 = 2.0;
/// OkLab chroma at or below which a hue curve leaves a colour alone.
pub const COLOR_CURVE_GREY_CHROMA: f32 = 0.01;
/// OkLab chroma at and above which a hue curve acts fully.
pub const COLOR_CURVE_FULL_CHROMA: f32 = 0.05;
/// Floats of a colour grade (`setImageColorGrading`'s layout).
pub const GRADING_LEN: usize = 18;

/// The smallest balance exponent and crossover width (grading values 16
/// and 17) a grade is given.
pub const MIN_GRADE_SHAPE: f32 = 1e-3;
/// Floats in `setDevelopLook`: vibrance, saturation, Color by hue, grading.
pub const LOOK_LEN: usize = 2 + MIXER_LEN + GRADING_LEN;

/// OkLab's two matrices (Björn Ottosson's definition, from linear sRGB),
/// row-major: linear sRGB to LMS, and cube-rooted LMS to Lab.
const OKLAB_M1: [f32; 9] = [
    0.412_221_47, 0.536_332_55, 0.051_445_995,
    0.211_903_5, 0.680_699_5, 0.107_396_96,
    0.088_302_46, 0.281_718_85, 0.629_978_7,
];
const OKLAB_M2: [f32; 9] = [
    0.210_454_26, 0.793_617_8, -0.004_072_047,
    1.977_998_5, -2.428_592_2, 0.450_593_7,
    0.025_904_037, 0.782_771_77, -0.808_675_77,
];

fn mul(a: &[f32; 9], b: &[f32; 9]) -> [f32; 9] {
    std::array::from_fn(|i| {
        let (r, c) = (i / 3, i % 3);
        (0..3).map(|k| f64::from(a[r * 3 + k]) * f64::from(b[k * 3 + c])).sum::<f64>() as f32
    })
}

fn invert(m: &[f32; 9]) -> [f32; 9] {
    let a: [f64; 9] = m.map(f64::from);
    let c0 = a[4] * a[8] - a[5] * a[7];
    let c1 = a[5] * a[6] - a[3] * a[8];
    let c2 = a[3] * a[7] - a[4] * a[6];
    let det = a[0] * c0 + a[1] * c1 + a[2] * c2;
    let inv = [
        c0, a[2] * a[7] - a[1] * a[8], a[1] * a[5] - a[2] * a[4],
        c1, a[0] * a[8] - a[2] * a[6], a[2] * a[3] - a[0] * a[5],
        c2, a[1] * a[6] - a[0] * a[7], a[0] * a[4] - a[1] * a[3],
    ];
    inv.map(|v| (v / det) as f32)
}

fn apply(m: &[f32; 9], c: [f32; 3]) -> [f32; 3] {
    crate::working_space::apply(m, c)
}

/// OkLab from and to linear Rec. 2020, row-major.
#[derive(Clone, Copy, Debug)]
pub struct OkLabMatrices {
    pub lms_from_rgb: [f32; 9],
    pub rgb_from_lms: [f32; 9],
    pub lab_from_lms: [f32; 9],
    pub lms_from_lab: [f32; 9],
}

pub fn oklab_matrices() -> OkLabMatrices {
    let lms_from_rgb = mul(&OKLAB_M1, &conversion(Gamut::Rec2020, Gamut::Srgb));
    OkLabMatrices {
        lms_from_rgb,
        rgb_from_lms: invert(&lms_from_rgb),
        lab_from_lms: OKLAB_M2,
        lms_from_lab: invert(&OKLAB_M2),
    }
}

/// Linear Rec. 2020 to OkLab. The cube root is odd, so a colour outside
/// the gamut (a negative LMS value) still converts and comes back.
pub fn to_oklab(m: &OkLabMatrices, c: [f32; 3]) -> [f32; 3] {
    apply(&m.lab_from_lms, apply(&m.lms_from_rgb, c).map(f32::cbrt))
}

pub fn from_oklab(m: &OkLabMatrices, lab: [f32; 3]) -> [f32; 3] {
    apply(&m.rgb_from_lms, apply(&m.lms_from_lab, lab).map(|v| v * v * v))
}

/// The lower end of Saturation, Vibrance and a band's saturation: −100
/// scales chroma by 0 (grey), and below it the factor would go negative,
/// which the passes hold at 0, so a lower value could only repeat grey.
pub const CHROMA_FLOOR: f32 = -100.0;

/// Each Color by hue value's range, (hue, saturation, luminance): hue and
/// luminance ±150, saturation from [`CHROMA_FLOOR`] to 150.
pub const MIXER_LIMITS: [(f32, f32); 3] = [(-SLIDER_END, SLIDER_END), (CHROMA_FLOOR, SLIDER_END), (-SLIDER_END, SLIDER_END)];

/// The look's settings: Vibrance and Saturation (−100..150), Color by hue
/// (24 values, `crate::color_mixer`'s layout) and a colour grade, `None`
/// when its wheels are all neutral, and black and white with a mix in place
/// of the colour step (`setDevelopMonochrome`), `None` when the photo keeps
/// its colour.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LookSettings {
    pub vibrance: f32,
    pub saturation: f32,
    pub mixer: [f32; MIXER_LEN],
    pub grading: Option<[f32; GRADING_LEN]>,
    pub mono: Option<MonoMix>,
}

impl Default for LookSettings {
    fn default() -> Self {
        Self { vibrance: 0.0, saturation: 0.0, mixer: [0.0; MIXER_LEN], grading: None, mono: None }
    }
}

impl LookSettings {
    /// Vibrance, saturation, then Color by hue's 24 and the grade's 18, from
    /// `values` (`LOOK_LEN` floats). Vibrance and Saturation are clamped to
    /// −100..150, Color by hue to [`MIXER_LIMITS`].
    pub fn parse(values: &[f32]) -> Result<Self, String> {
        if values.len() != LOOK_LEN {
            return Err(format!("Develop look needs {LOOK_LEN} floats, got {}", values.len()));
        }
        Self::parse_parts(values[0], values[1], &values[2..2 + MIXER_LEN], &values[2 + MIXER_LEN..])
    }

    pub fn parse_parts(vibrance: f32, saturation: f32, mixer: &[f32], grading: &[f32]) -> Result<Self, String> {
        let all = [vibrance, saturation].into_iter().chain(mixer.iter().copied()).chain(grading.iter().copied());
        if !all.into_iter().all(f32::is_finite) {
            return Err("Develop look values must be finite".to_string());
        }
        let mut m = [0.0f32; MIXER_LEN];
        for (i, (d, s)) in m.iter_mut().zip(mixer).enumerate() {
            let (lo, hi) = MIXER_LIMITS[i % 3];
            *d = s.clamp(lo, hi);
        }
        let mut g = [0.0f32; GRADING_LEN];
        g.copy_from_slice(grading);
        // The balance exponent and the crossover width must be positive:
        // `pow(0, e)` for e ≤ 0 is undefined on a GPU, and a width of 0
        // makes the smoothstep divide 0 by 0. Either gives NaN, which the
        // blurs after the look pass then spread. The CPU reference and the
        // uniforms both read these parsed values.
        g[16] = g[16].max(MIN_GRADE_SHAPE);
        g[17] = g[17].max(MIN_GRADE_SHAPE);
        let has_grade = g[..16].iter().any(|&v| v != 0.0);
        Ok(Self {
            vibrance: vibrance.clamp(CHROMA_FLOOR, SLIDER_END),
            saturation: saturation.clamp(CHROMA_FLOOR, SLIDER_END),
            mixer: m,
            grading: has_grade.then_some(g),
            mono: None,
        })
    }

    pub fn has_mixer(&self) -> bool {
        self.mixer.iter().any(|&v| v != 0.0)
    }

    pub fn is_identity(&self) -> bool {
        self.vibrance == 0.0 && self.saturation == 0.0 && !self.has_mixer() && self.grading.is_none() && self.mono.is_none()
    }
}

/// Whether a table is the identity, entry `i` equal to `i / (n − 1)`.
pub fn is_identity_curve(table: &[f32]) -> bool {
    let n = (table.len() - 1) as f32;
    table.iter().enumerate().all(|(i, &v)| (v - i as f32 / n).abs() <= 1e-6)
}

/// `values` (`CURVES_LEN` floats) as four tables, each `None` when it is
/// the identity: master, red, green, blue.
pub fn parse_curves(values: &[f32]) -> Result<[Option<Vec<f32>>; 4], String> {
    if values.len() != CURVES_LEN {
        return Err(format!("Develop curves need {CURVES_LEN} floats, got {}", values.len()));
    }
    if !values.iter().all(|v| v.is_finite()) {
        return Err("Develop curves must be finite".to_string());
    }
    Ok(std::array::from_fn(|k| {
        let t = &values[k * CURVE_ENTRIES..(k + 1) * CURVE_ENTRIES];
        (!is_identity_curve(t)).then(|| t.to_vec())
    }))
}

/// Whether a colour curve's table changes nothing: every entry 0.5.
pub fn is_neutral_color_curve(table: &[f32]) -> bool {
    table.iter().all(|&v| (v - COLOR_CURVE_NEUTRAL).abs() <= 1e-6)
}

/// The point curves and the colour curves in `values`, `CURVES_LEN`
/// floats (the point curves alone, the colour curves all neutral) or
/// `ALL_CURVES_LEN`; each table `None` when it changes nothing.
#[allow(clippy::type_complexity)]
pub fn parse_all_curves(values: &[f32]) -> Result<([Option<Vec<f32>>; 4], [Option<Vec<f32>>; 4]), String> {
    if values.len() != CURVES_LEN && values.len() != ALL_CURVES_LEN {
        return Err(format!("Develop curves need {CURVES_LEN} or {ALL_CURVES_LEN} floats, got {}", values.len()));
    }
    let point = parse_curves(&values[..CURVES_LEN])?;
    if values.len() == CURVES_LEN {
        return Ok((point, [None, None, None, None]));
    }
    let rest = &values[CURVES_LEN..];
    if !rest.iter().all(|v| v.is_finite()) {
        return Err("Develop curves must be finite".to_string());
    }
    let color = std::array::from_fn(|k| {
        let t = &rest[k * CURVE_ENTRIES..(k + 1) * CURVE_ENTRIES];
        (!is_neutral_color_curve(t)).then(|| t.to_vec())
    });
    Ok((point, color))
}

/// A hue curve's table at hue `h` (degrees, any range): linear between
/// entries, entry `CURVE_ENTRIES` being entry 0 again.
pub fn hue_curve_at(t: &[f32], h: f32) -> f32 {
    let n = t.len();
    let x = h / 360.0;
    let x = x - x.floor();
    let idx = x * n as f32;
    let lo = (idx as usize).min(n - 1);
    let frac = idx - lo as f32;
    let hi = if lo + 1 == n { 0 } else { lo + 1 };
    t[lo] * (1.0 - frac) + t[hi] * frac
}

/// A table over 0..1 at `v`, its end values held outside it.
pub fn held_curve_at(t: &[f32], v: f32) -> f32 {
    curve_at(t, v.clamp(0.0, 1.0))
}

/// A table's ends as `curve_at` extends them past 0..1: the value at 0, the
/// slope below 0, the value at 1 and the slope above 1. The GPU takes these
/// from the f32 table as uniforms, since its texture holds the entries as
/// half floats and two half-float neighbours give the end slope far off.
pub fn curve_ends(t: &[f32]) -> [f32; 4] {
    let n = t.len() - 1;
    let max = n as f32;
    [t[0], (t[1] - t[0]) * max, t[n], (t[n] - t[n - 1]) * max]
}

/// A table at `v`: linear between entries over 0..1, the end segments'
/// slopes outside.
pub fn curve_at(t: &[f32], v: f32) -> f32 {
    let n = t.len() - 1;
    let max = n as f32;
    if v <= 0.0 {
        return t[0] + (t[1] - t[0]) * max * v;
    }
    if v >= 1.0 {
        return t[n] + (t[n] - t[n - 1]) * max * (v - 1.0);
    }
    let idx = v * max;
    let lo = (idx as usize).min(n - 1);
    let frac = idx - lo as f32;
    t[lo] * (1.0 - frac) + t[lo + 1] * frac
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Step 1 on one pixel with blended Saturation `sat` and Vibrance `vib`.
pub fn color_pixel(m: &OkLabMatrices, c: [f32; 3], sat: f32, vib: f32, mixer: &[f32; MIXER_LEN]) -> [f32; 3] {
    let lab = to_oklab(m, c);
    let chroma = (lab[1] * lab[1] + lab[2] * lab[2]).sqrt();
    let hue = lab[2].atan2(lab[1]).to_degrees();
    let w = band_weights(hue);
    let (mut dh, mut ds, mut dl) = (0.0f32, 0.0f32, 0.0f32);
    for i in 0..8 {
        dh += w[i] * mixer[i * 3];
        ds += w[i] * mixer[i * 3 + 1];
        dl += w[i] * mixer[i * 3 + 2];
    }
    if sat == 0.0 && vib == 0.0 && dh == 0.0 && ds == 0.0 && dl == 0.0 {
        return c;
    }
    let vib_k = 1.0 + vib / 100.0 * VIBRANCE_STRENGTH * (1.0 - smoothstep(0.0, VIBRANCE_CHROMA, chroma));
    // (100 + s) / 100 is exactly 0 at −100 however the GPU divides, so
    // Saturation −100 is exactly grey there too.
    let k = ((100.0 + sat) / 100.0).max(0.0) * vib_k.max(0.0) * ((100.0 + ds) / 100.0).max(0.0);
    let new_c = chroma * k;
    let new_l = lab[0] + dl / 100.0 * LUM_SHIFT_MAX * (chroma / LUM_FULL_CHROMA).min(1.0);
    if new_c == 0.0 {
        let g = new_l * new_l * new_l;
        return [g, g, g];
    }
    let h = (hue + dh / 100.0 * HUE_SHIFT_MAX_DEG).to_radians();
    from_oklab(m, [new_l, new_c * h.cos(), new_c * h.sin()])
}

/// Step 2 on one pixel.
pub fn grade_pixel(c: [f32; 3], g: &[f32; GRADING_LEN]) -> [f32; 3] {
    let w = luma(Gamut::Rec2020);
    let l = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
    let tone = srgb_encode(l).clamp(0.0, 1.0).powf(g[16]);
    let width = g[17];
    let sw = 1.0 - smoothstep(1.0 / 3.0 - width, 1.0 / 3.0 + width, tone);
    let hw = smoothstep(2.0 / 3.0 - width, 2.0 / 3.0 + width, tone);
    let mw = 1.0 - sw - hw;
    let grade: [f32; 4] = std::array::from_fn(|k| g[12 + k] + g[k] * sw + g[4 + k] * mw + g[8 + k] * hw);
    let o = [grade[0] + grade[3], grade[1] + grade[3], grade[2] + grade[3]];
    if o == [0.0; 3] {
        return c;
    }
    std::array::from_fn(|k| {
        let e = srgb_encode(c[k]);
        let x = e + o[k];
        let e2 = if o[k] < 0.0 {
            let f = 0.25 * -o[k];
            0.5 * (x + (x * x + 4.0 * f * f).sqrt())
        } else {
            x
        };
        srgb_decode(e2)
    })
}

/// Step 3 on one pixel, with each table `None` where it is the identity.
pub fn curves_pixel(c: [f32; 3], curves: &[Option<Vec<f32>>; 4]) -> [f32; 3] {
    if curves.iter().all(Option::is_none) {
        return c;
    }
    std::array::from_fn(|k| {
        let mut e = srgb_encode(c[k]);
        if let Some(master) = &curves[0] {
            e = curve_at(master, e);
        }
        if let Some(own) = &curves[k + 1] {
            e = curve_at(own, e);
        }
        srgb_decode(e)
    })
}

/// Step 4 on one pixel: the colour curves (hue by hue, saturation by
/// hue, lightness by hue, saturation by lightness), each `None` where it
/// changes nothing.
pub fn color_curves_pixel(m: &OkLabMatrices, c: [f32; 3], curves: &[Option<Vec<f32>>; 4]) -> [f32; 3] {
    if curves.iter().all(Option::is_none) {
        return c;
    }
    let lab = to_oklab(m, c);
    let chroma = (lab[1] * lab[1] + lab[2] * lab[2]).sqrt();
    let hue = lab[2].atan2(lab[1]).to_degrees();
    let w = smoothstep(COLOR_CURVE_GREY_CHROMA, COLOR_CURVE_FULL_CHROMA, chroma);
    let centred = |t: &Option<Vec<f32>>| t.as_ref().map_or(0.0, |t| 2.0 * (hue_curve_at(t, hue) - COLOR_CURVE_NEUTRAL));
    let dh = w * centred(&curves[0]) * HUE_CURVE_SHIFT_DEG;
    let mut k = 1.0 + w * centred(&curves[1]);
    let stops = w * centred(&curves[2]) * HUE_CURVE_STOPS;
    if let Some(t) = &curves[3] {
        k *= 2.0 * held_curve_at(t, lab[0]);
    }
    let new_c = chroma * k.max(0.0);
    if dh == 0.0 && stops == 0.0 && new_c == chroma {
        return c;
    }
    // A gain of 2^stops on linear light is 2^(stops/3) on OkLab's L, a and b.
    let g = (stops / 3.0).exp2();
    let h = (hue + dh).to_radians();
    from_oklab(m, [lab[0] * g, new_c * g * h.cos(), new_c * g * h.sin()])
}

/// What the look pass is given: the settings, the curves, and each area's
/// built-in Saturation (from its 16 floats) and its layer's Vibrance.
pub struct LookInputs<'a> {
    pub settings: LookSettings,
    pub curves: &'a [Option<Vec<f32>>; 4],
    /// The colour curves (step 4), each `None` where it changes nothing.
    pub color_curves: &'a [Option<Vec<f32>>; 4],
    pub areas: &'a [Area],
    pub area_vibrance: &'a [f32],
}

/// The look pass over straight-alpha RGBA f32 (`w`×`h`, rendered linear
/// Rec. 2020), alpha untouched, nothing clamped.
pub fn look_reference(rgba: &[f32], w: usize, h: usize, inputs: &LookInputs) -> Vec<f32> {
    look_reference_at(rgba, w, h, inputs, None)
}

/// `look_reference` for a document that is `region` of a larger picture:
/// the masks at each pixel's place in the whole (`tile::whole_point`).
pub fn look_reference_at(rgba: &[f32], w: usize, h: usize, inputs: &LookInputs, region: Option<crate::tile::Region>) -> Vec<f32> {
    look_reference_with(rgba, w, h, inputs, region, &[])
}

/// `look_reference_at` with each composed area's plane of values
/// (`areas::ComposedPlane`, by the area's index), as the GPU reads the
/// masks stage 1m built. Without one a composed area's mask is 0. With
/// black and white on, the areas' Saturation and Vibrance and the colour
/// curves do not apply (the shader skips them too).
pub fn look_reference_with(rgba: &[f32], w: usize, h: usize, inputs: &LookInputs, region: Option<crate::tile::Region>, planes: &[areas::ComposedPlane]) -> Vec<f32> {
    let m = oklab_matrices();
    let s = &inputs.settings;
    let mut out = rgba.to_vec();
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            if let Some(mono) = &s.mono {
                let mut c = mono_pixel(&m, [out[i], out[i + 1], out[i + 2]], mono);
                if let Some(g) = &s.grading {
                    c = grade_pixel(c, g);
                }
                c = curves_pixel(c, inputs.curves);
                out[i..i + 3].copy_from_slice(&c);
                continue;
            }
            let (mut sat, mut vib) = (s.saturation, s.vibrance);
            for (k, a) in inputs.areas.iter().enumerate() {
                let (px, py) = crate::tile::whole_point(region, x, y);
                let mk = areas::mask_with(a, px, py, planes.get(k).copied().flatten(), y * w + x);
                if mk > 0.0 {
                    sat += mk * a.saturation;
                    vib += mk * inputs.area_vibrance.get(k).copied().unwrap_or(0.0);
                }
            }
            let mut c = color_pixel(&m, [out[i], out[i + 1], out[i + 2]], sat, vib, &s.mixer);
            if let Some(g) = &s.grading {
                c = grade_pixel(c, g);
            }
            c = curves_pixel(c, inputs.curves);
            c = color_curves_pixel(&m, c, inputs.color_curves);
            out[i..i + 3].copy_from_slice(&c);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const NO_CURVES: [Option<Vec<f32>>; 4] = [None, None, None, None];

    fn run(px: &[f32], settings: LookSettings, curves: &[Option<Vec<f32>>; 4]) -> Vec<f32> {
        look_reference(px, px.len() / 4, 1, &LookInputs { settings, curves, color_curves: &NO_CURVES, areas: &[], area_vibrance: &[] })
    }

    fn picture() -> Vec<f32> {
        vec![0.5, 0.2, 0.1, 1.0, 2.5, 1.2, 0.3, 0.5, 0.0, 0.0, 0.0, 1.0, 0.18, 0.18, 0.18, 1.0, -0.02, 0.3, 0.6, 1.0]
    }

    #[test]
    fn oklab_round_trips_and_white_is_l_one() {
        let m = oklab_matrices();
        let w = to_oklab(&m, [1.0, 1.0, 1.0]);
        assert!((w[0] - 1.0).abs() < 1e-4 && w[1].abs() < 1e-4 && w[2].abs() < 1e-4, "{w:?}");
        for c in [[0.3f32, 0.6, 0.1], [2.0, 0.1, 0.05], [-0.05, 0.2, 0.9]] {
            let back = from_oklab(&m, to_oklab(&m, c));
            assert!(c.iter().zip(back).all(|(a, b)| (a - b).abs() < 1e-4), "{c:?} {back:?}");
        }
    }

    #[test]
    fn zero_is_the_identity() {
        let px = picture();
        assert_eq!(run(&px, LookSettings::default(), &NO_CURVES), px);
        let identity: Vec<f32> = (0..CURVES_LEN).map(|i| (i % CURVE_ENTRIES) as f32 / (CURVE_ENTRIES - 1) as f32).collect();
        assert!(parse_curves(&identity).unwrap().iter().all(Option::is_none));
        let mut values = [0.0f32; LOOK_LEN];
        values[LOOK_LEN - 2] = 1.0;
        values[LOOK_LEN - 1] = 0.2;
        assert!(LookSettings::parse(&values).unwrap().is_identity(), "a neutral grade is off");
    }

    #[test]
    fn saturation_down_is_grey_and_up_is_unclamped() {
        let px = picture();
        let grey = run(&px, LookSettings { saturation: -100.0, ..Default::default() }, &NO_CURVES);
        for p in grey.chunks(4) {
            assert!(p[0] == p[1] && p[1] == p[2], "{p:?}");
        }
        let m = oklab_matrices();
        let l_in = to_oklab(&m, [0.5, 0.2, 0.1])[0];
        assert!((to_oklab(&m, [grey[0], grey[1], grey[2]])[0] - l_in).abs() < 1e-4);
        let more = run(&px, LookSettings { saturation: 100.0, ..Default::default() }, &NO_CURVES);
        assert!(more[4] > 2.5, "the bright orange is not clamped: {:?}", &more[4..8]);
    }

    /// The widened ends are taken, the real ones still hold, and 150 keeps
    /// going the way 100 went.
    #[test]
    fn the_wide_ends_are_taken_and_saturation_still_stops_at_grey() {
        let mut values = [0.0f32; LOOK_LEN];
        values[0] = 400.0;
        values[1] = -400.0;
        for (k, v) in values[2..2 + MIXER_LEN].iter_mut().enumerate() {
            *v = if k % 2 == 0 { 400.0 } else { -400.0 };
        }
        let s = LookSettings::parse(&values).unwrap();
        assert_eq!((s.vibrance, s.saturation), (150.0, -100.0));
        assert_eq!(&s.mixer[..6], &[150.0, -100.0, 150.0, -150.0, 150.0, -150.0]);
        let m = oklab_matrices();
        let chroma = |c: [f32; 3]| {
            let l = to_oklab(&m, c);
            (l[1] * l[1] + l[2] * l[2]).sqrt()
        };
        let c = [0.5f32, 0.2, 0.1];
        let at = |sat: f32| chroma(color_pixel(&m, c, sat, 0.0, &[0.0; MIXER_LEN]));
        assert!((at(150.0) / chroma(c) - 2.5).abs() < 1e-3 && at(150.0) > at(100.0));
        let muted = [0.3f32, 0.27, 0.25];
        assert!(chroma(color_pixel(&m, muted, 0.0, 150.0, &[0.0; MIXER_LEN])) > chroma(color_pixel(&m, muted, 0.0, 100.0, &[0.0; MIXER_LEN])));
    }

    /// Black, white, bright and out-of-gamut colours through every look
    /// control at its ends, with a mask's Saturation and Vibrance added on
    /// top: no NaN or infinity.
    #[test]
    fn no_extreme_gives_nan_or_infinity() {
        let m = oklab_matrices();
        let inputs: [[f32; 3]; 7] = [[0.0; 3], [1.0; 3], [8.0; 3], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [-0.05, 0.4, 1.3], [0.02, 0.0, 0.05]];
        for c in inputs {
            for sat in [-200.0f32, -100.0, 150.0, 300.0] {
                for vib in [-200.0f32, -100.0, 150.0, 300.0] {
                    for v in [-150.0f32, -100.0, 150.0] {
                        let mixer: [f32; MIXER_LEN] = std::array::from_fn(|k| if k % 3 == 1 { v.max(-100.0) } else { v });
                        let mut g = [0.0f32; GRADING_LEN];
                        g[0] = 0.6;
                        g[7] = -0.75;
                        g[11] = 0.75;
                        g[16] = 8.0;
                        g[17] = 1.0 / 3.0;
                        let out = grade_pixel(color_pixel(&m, c, sat, vib, &mixer), &g);
                        assert!(out.iter().all(|x| x.is_finite()), "{c:?} sat {sat} vib {vib} mixer {v}: {out:?}");
                    }
                }
            }
        }
    }

    #[test]
    fn vibrance_moves_muted_colours_more() {
        let m = oklab_matrices();
        let chroma = |c: [f32; 3]| {
            let l = to_oklab(&m, c);
            (l[1] * l[1] + l[2] * l[2]).sqrt()
        };
        let muted = [0.3f32, 0.27, 0.25];
        let vivid = [0.6f32, 0.05, 0.02];
        let gain = |c: [f32; 3]| chroma(color_pixel(&m, c, 0.0, 100.0, &[0.0; MIXER_LEN])) / chroma(c);
        assert!(gain(muted) > 1.8 && gain(vivid) < gain(muted), "{} {}", gain(muted), gain(vivid));
    }

    #[test]
    fn curves_follow_the_table_and_continue_past_its_ends() {
        let lift: Vec<f32> = (0..CURVE_ENTRIES).map(|i| 0.1 + 0.8 * i as f32 / (CURVE_ENTRIES - 1) as f32).collect();
        let curves = [Some(lift), None, None, None];
        let out = curves_pixel([0.0, 1.0, 4.0], &curves);
        assert!((srgb_encode(out[0]) - 0.1).abs() < 1e-5);
        assert!((srgb_encode(out[1]) - 0.9).abs() < 1e-5);
        let e4 = srgb_encode(4.0);
        assert!((srgb_encode(out[2]) - (0.9 + 0.8 * (e4 - 1.0))).abs() < 1e-4);
    }

    fn neutral() -> Vec<f32> {
        vec![COLOR_CURVE_NEUTRAL; CURVE_ENTRIES]
    }

    /// A hue table that is `value` within `width` degrees of `hue` (wrapping
    /// round 360°) and neutral elsewhere.
    fn hue_bump(hue: f32, width: f32, value: f32) -> Vec<f32> {
        (0..CURVE_ENTRIES)
            .map(|i| {
                let h = 360.0 * i as f32 / CURVE_ENTRIES as f32;
                let d = (h - hue).rem_euclid(360.0);
                if d.min(360.0 - d) <= width { value } else { COLOR_CURVE_NEUTRAL }
            })
            .collect()
    }

    fn lch(m: &OkLabMatrices, c: [f32; 3]) -> [f32; 3] {
        let l = to_oklab(m, c);
        [l[0], l[1].hypot(l[2]), l[2].atan2(l[1]).to_degrees().rem_euclid(360.0)]
    }

    /// A linear Rec. 2020 colour of OkLCh lightness `l`, chroma `c`, hue `h`.
    fn from_lch(m: &OkLabMatrices, l: f32, c: f32, h: f32) -> [f32; 3] {
        let r = h.to_radians();
        from_oklab(m, [l, c * r.cos(), c * r.sin()])
    }

    fn hue_gap(a: f32, b: f32) -> f32 {
        let d = (a - b).rem_euclid(360.0);
        d.min(360.0 - d)
    }

    #[test]
    fn neutral_colour_curves_parse_to_nothing_and_the_short_layout_still_reads() {
        let identity: Vec<f32> = (0..CURVES_LEN).map(|i| (i % CURVE_ENTRIES) as f32 / (CURVE_ENTRIES - 1) as f32).collect();
        let (point, color) = parse_all_curves(&identity).unwrap();
        assert!(point.iter().chain(&color).all(Option::is_none));
        let mut all = identity.clone();
        all.extend(neutral().repeat(4));
        let (point, color) = parse_all_curves(&all).unwrap();
        assert!(point.iter().chain(&color).all(Option::is_none));
        all[CURVES_LEN + 2 * CURVE_ENTRIES + 7] = 0.6;
        let (_, color) = parse_all_curves(&all).unwrap();
        assert_eq!(color.each_ref().map(Option::is_some), [false, false, true, false]);
        all[CURVES_LEN + 5] = f32::NAN;
        assert!(parse_all_curves(&all).is_err());
        assert!(parse_all_curves(&all[..CURVES_LEN + 1]).is_err());
    }

    #[test]
    fn a_hue_table_wraps_round_360_degrees() {
        let mut t = neutral();
        t[0] = 1.0;
        let step = 360.0 / CURVE_ENTRIES as f32;
        assert!((hue_curve_at(&t, 0.0) - 1.0).abs() < 1e-6);
        assert!((hue_curve_at(&t, 360.0) - 1.0).abs() < 1e-6);
        assert!((hue_curve_at(&t, -720.0) - 1.0).abs() < 1e-6);
        // Half way between the last entry and entry 0, across the seam.
        assert!((hue_curve_at(&t, 360.0 - step / 2.0) - 0.75).abs() < 1e-4);
        assert!((hue_curve_at(&t, step / 2.0) - 0.75).abs() < 1e-4);
    }

    #[test]
    fn hue_by_hue_turns_only_the_hues_it_is_raised_at() {
        let m = oklab_matrices();
        let curves = [Some(hue_bump(140.0, 30.0, 1.0)), None, None, None];
        let green = from_lch(&m, 0.6, 0.12, 140.0);
        let out = lch(&m, color_curves_pixel(&m, green, &curves));
        assert!(hue_gap(out[2], 140.0 + HUE_CURVE_SHIFT_DEG) < 0.05, "{out:?}");
        assert!((out[0] - 0.6).abs() < 1e-4 && (out[1] - 0.12).abs() < 1e-4, "{out:?}");
        // Across the seam: a bump at 0° moves hue 355° and 5°.
        let seam = [Some(hue_bump(0.0, 20.0, 0.25)), None, None, None];
        for h in [355.0f32, 5.0] {
            let out = lch(&m, color_curves_pixel(&m, from_lch(&m, 0.6, 0.12, h), &seam));
            assert!(hue_gap(out[2], h - HUE_CURVE_SHIFT_DEG / 2.0) < 0.05, "{h}: {out:?}");
        }
        let blue = from_lch(&m, 0.5, 0.15, 260.0);
        assert_eq!(color_curves_pixel(&m, blue, &curves), blue);
    }

    #[test]
    fn hue_curves_leave_greys_and_near_neutral_colours_alone() {
        let m = oklab_matrices();
        let every = [Some(vec![1.0; CURVE_ENTRIES]), Some(vec![1.0; CURVE_ENTRIES]), Some(vec![0.0; CURVE_ENTRIES]), None];
        for grey in [[0.0f32; 3], [0.18; 3], [1.0; 3], [6.0; 3]] {
            assert_eq!(color_curves_pixel(&m, grey, &every), grey);
        }
        // Noise-like colours below the grey chroma are not touched at all.
        for h in [10.0f32, 100.0, 200.0, 300.0] {
            let c = from_lch(&m, 0.4, COLOR_CURVE_GREY_CHROMA * 0.9, h);
            assert_eq!(color_curves_pixel(&m, c, &every), c);
        }
        // Between grey and full chroma they act in part.
        let half = (COLOR_CURVE_GREY_CHROMA + COLOR_CURVE_FULL_CHROMA) / 2.0;
        let shift = [Some(vec![1.0; CURVE_ENTRIES]), None, None, None];
        let out = lch(&m, color_curves_pixel(&m, from_lch(&m, 0.5, half, 100.0), &shift));
        assert!(hue_gap(out[2], 100.0 + HUE_CURVE_SHIFT_DEG / 2.0) < 0.1, "{out:?}");
    }

    #[test]
    fn saturation_and_lightness_by_hue_act_on_their_hue() {
        let m = oklab_matrices();
        let orange = from_lch(&m, 0.7, 0.1, 55.0);
        let blue = from_lch(&m, 0.5, 0.15, 260.0);
        let grey_out = [None, Some(hue_bump(55.0, 20.0, 0.0)), None, None];
        let o = lch(&m, color_curves_pixel(&m, orange, &grey_out));
        assert!(o[1] < 1e-4 && (o[0] - 0.7).abs() < 1e-4, "{o:?}");
        assert_eq!(color_curves_pixel(&m, blue, &grey_out), blue);
        let double = [None, Some(hue_bump(55.0, 20.0, 1.0)), None, None];
        assert!((lch(&m, color_curves_pixel(&m, orange, &double))[1] - 0.2).abs() < 1e-4);
        // Lightness at the top: two stops brighter, the same hue and the
        // same chroma for its lightness (a gain on the linear colour).
        let darker = [None, None, Some(hue_bump(260.0, 20.0, 1.0)), None];
        let out = color_curves_pixel(&m, blue, &darker);
        for k in 0..3 {
            assert!((out[k] - blue[k] * 4.0).abs() < 1e-4 * blue[k].abs().max(1.0), "{out:?} {blue:?}");
        }
    }

    #[test]
    fn saturation_by_lightness_follows_the_colour_s_own_lightness() {
        let m = oklab_matrices();
        // Grey in the shadows, unchanged in the highlights.
        let t: Vec<f32> = (0..CURVE_ENTRIES).map(|i| (i as f32 / (CURVE_ENTRIES - 1) as f32).min(0.5)).collect();
        let curves = [None, None, None, Some(t)];
        let dark = lch(&m, color_curves_pixel(&m, from_lch(&m, 0.02, 0.01, 30.0), &curves));
        assert!((dark[1] - 0.01 * 0.04).abs() < 1e-4, "{dark:?}");
        let shadow = lch(&m, color_curves_pixel(&m, from_lch(&m, 0.25, 0.08, 30.0), &curves));
        assert!((shadow[1] - 0.04).abs() < 1e-3, "{shadow:?}");
        let light = from_lch(&m, 0.8, 0.08, 30.0);
        assert_eq!(color_curves_pixel(&m, light, &curves), light);
        // Above white the end value holds.
        let hdr = from_lch(&m, 1.4, 0.1, 30.0);
        assert_eq!(color_curves_pixel(&m, hdr, &curves), hdr);
    }

    #[test]
    fn colour_curves_at_their_ends_give_no_nan_or_infinity() {
        let m = oklab_matrices();
        let ends = [0.0f32, 1.0];
        for &a in &ends {
            for &b in &ends {
                let curves = [Some(vec![a; CURVE_ENTRIES]), Some(vec![b; CURVE_ENTRIES]), Some(vec![a; CURVE_ENTRIES]), Some(vec![b; CURVE_ENTRIES])];
                for c in [[0.0f32; 3], [1.0; 3], [8.0, 0.1, 0.0], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [-0.05, 0.4, 1.3], [0.02, 0.0, 0.05], [1e-6, 0.0, 0.0]] {
                    let out = color_curves_pixel(&m, c, &curves);
                    assert!(out.iter().all(|v| v.is_finite()), "{a} {b} {c:?}: {out:?}");
                }
            }
        }
    }

    #[test]
    fn the_look_reference_runs_the_colour_curves_last() {
        let m = oklab_matrices();
        let px = picture();
        let color = [Some(hue_bump(40.0, 60.0, 0.8)), None, None, None];
        let out = look_reference(&px, 5, 1, &LookInputs { settings: LookSettings::default(), curves: &NO_CURVES, color_curves: &color, areas: &[], area_vibrance: &[] });
        for (p, q) in px.chunks(4).zip(out.chunks(4)) {
            let want = color_curves_pixel(&m, [p[0], p[1], p[2]], &color);
            assert_eq!(&q[..3], &want[..]);
            assert_eq!(q[3], p[3]);
        }
        assert_ne!(out, px, "the orange pixel turns");
    }

    /// A balance exponent of 0 or below and a width of 0 or below are
    /// raised to `MIN_GRADE_SHAPE` when parsed, for the photo's look and an
    /// area's, and the grade then gives finite values.
    #[test]
    fn a_zero_exponent_or_width_grades_to_finite_values() {
        for (e, w) in [(0.0, 0.2), (-1.0, 0.2), (1.0, 0.0), (0.0, 0.0), (1.0, -0.5)] {
            let mut values = [0.0f32; LOOK_LEN];
            let grading = &mut values[2 + MIXER_LEN..];
            grading[0] = 0.1;
            grading[10] = -0.05;
            grading[16] = e;
            grading[17] = w;
            let grading = grading.to_vec();
            for s in [LookSettings::parse(&values).unwrap(), LookSettings::parse_parts(0.0, 0.0, &[0.0; MIXER_LEN], &grading).unwrap()] {
                let g = s.grading.expect("a grade");
                assert_eq!((g[16], g[17]), (e.max(MIN_GRADE_SHAPE), w.max(MIN_GRADE_SHAPE)));
                for c in [[0.0, 0.0, 0.0], [0.01, 0.02, 0.03], [0.18, 0.18, 0.18], [1.0, 1.0, 1.0], [4.0, 0.5, 0.1]] {
                    let out = grade_pixel(c, &g);
                    assert!(out.iter().all(|v| v.is_finite()), "exponent {e}, width {w}: {c:?} gave {out:?}");
                }
            }
        }
    }

    /// Black and white with a mix: every pixel grey, whatever Saturation,
    /// Vibrance and Color by hue say, and a grade after it still tones the
    /// greys (a toned black and white).
    #[test]
    fn a_mix_makes_greys_and_a_grade_tones_them() {
        use crate::bw_mix::{MonoBase, MonoMix};
        let px = picture();
        let mono = MonoMix { base: MonoBase::Luminance, mix: [60.0, 0.0, 0.0, 0.0, 0.0, -80.0, 0.0, 0.0] };
        let settings = LookSettings { saturation: 80.0, vibrance: 40.0, mixer: [50.0; MIXER_LEN], mono: Some(mono), ..Default::default() };
        let grey = run(&px, settings, &NO_CURVES);
        for p in grey.chunks(4) {
            assert!(p[0] == p[1] && p[1] == p[2], "{p:?}");
        }
        let mut g = [0.0f32; GRADING_LEN];
        g[12] = 0.04;
        g[14] = -0.04;
        g[16] = 1.0;
        g[17] = 0.2;
        let toned = run(&px, LookSettings { grading: Some(g), ..settings }, &NO_CURVES);
        for (t, p) in toned.chunks(4).zip(grey.chunks(4)) {
            if p[0] > 0.01 {
                assert!(t[0] > t[2], "warm: {t:?} from {p:?}");
            }
            assert_eq!(t[3], p[3]);
        }
        assert!(!LookSettings { mono: Some(mono), ..Default::default() }.is_identity());
    }

    #[test]
    fn grading_tints_shadows_without_touching_highlights() {
        let mut g = [0.0f32; GRADING_LEN];
        g[0] = 0.1;
        g[2] = -0.1;
        g[16] = 1.0;
        g[17] = 0.1;
        let dark = grade_pixel([0.01, 0.01, 0.01], &g);
        assert!(dark[0] > 0.01 && dark[2] < 0.01 && dark[2] >= 0.0, "{dark:?}");
        assert_eq!(grade_pixel([0.9, 0.9, 0.9], &g), [0.9, 0.9, 0.9]);
        assert_eq!(grade_pixel([3.0, 2.0, 2.0], &g), [3.0, 2.0, 2.0]);
    }
}
