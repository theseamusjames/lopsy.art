//! Black and white with a mix by hue: how a monochrome photo's colours
//! become greys, in the develop chain's look pass
//! (`engine/src/gpu/shaders/develop/look.wgsl`, `crate::look`), and Auto's
//! choice of a mix from the photo's colours. Change the shader with it.
//!
//! **The grey.** The pass's colour step gives way to this one while a mix
//! is set (`setDevelopMonochrome`): each pixel becomes the grey of its
//! *base*, brightened or darkened by the mix at its hue. The base is the
//! grey the photo's monochrome profile already gives, so a mix of zeros
//! renders as the profile does without one:
//!
//! - [`MonoBase::Lightness`]: the grey of the colour's OkLab lightness, as
//!   Saturation −100 gives it (a photo that is not RAW);
//! - [`MonoBase::Luminance`]: the colour's Rec. 2020 luminance, as a RAW
//!   profile's saturation of 0 gives it in the tone step (the RAW step then
//!   keeps the colour, and this step takes it away).
//!
//! **The mix** is eight values, −100..100, on the eight hue bands of
//! Color by hue (`crate::color_mixer`: the same centres and the same
//! smooth weights, two neighbouring bands sharing each hue), so a gradient
//! from one band to the next moves smoothly and never bands. At a pixel the
//! blended value `m` scales its grey by
//!
//! ```text
//! 2^(m / 100 · MAX_STOPS · smoothstep(0, FULL_CHROMA, C))
//! ```
//!
//! with `C` the colour's OkLab chroma: a vivid colour moves up to
//! [`MAX_STOPS`] either way, a muted one less, and a grey not at all. The
//! smoothstep is flat at 0, so the chroma noise of a grey wall (whose hue
//! wanders from band to band) is not turned into grain. A factor, never an
//! offset: black stays black, nothing goes below it, and HDR values scale
//! with the rest. Nothing is clamped.
//!
//! **Auto** ([`auto_mix`]) reads the scene image (the scene statistics'
//! capture, `commands::develop::read_scene_statistics`: linear Rec. 2020
//! with colour, even under a monochrome profile) and, for each band, how
//! much of the photo's colour is there and how bright it is in stops
//! against the whole photo. A band brighter than the photo is lightened and
//! a darker one darkened ([`AUTO_STOPS_GAIN`] per stop), so colours that
//! held apart by brightness stay apart in grey, with a little of the
//! classic warm-light, cool-dark lean ([`AUTO_WARMTH`]) so that two colours
//! of the same brightness still part. A band with almost none of the
//! photo's colour is left at 0. Values are whole numbers within
//! ±[`AUTO_LIMIT`].

use crate::color_mixer::{band_weights, BAND_HUES};
use crate::look::{to_oklab, OkLabMatrices};
use crate::working_space::{luma, Gamut};

/// Bands in a mix, in Color by hue's order: red, orange, yellow, green,
/// aqua, blue, purple, magenta.
pub const BANDS: usize = BAND_HUES.len();
/// Floats `setDevelopMonochrome` takes: the base (0 lightness, 1
/// luminance), then the eight bands.
pub const MONO_LEN: usize = 1 + BANDS;
/// A band's value at either end.
pub const MIX_END: f32 = 100.0;
/// Stops a vivid colour's grey moves at ±100.
pub const MAX_STOPS: f32 = 2.0;
/// OkLab chroma at and above which a colour moves the whole way.
pub const FULL_CHROMA: f32 = 0.16;

/// What a pixel's grey starts from; see the module notes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MonoBase {
    Lightness,
    Luminance,
}

/// Black and white with a mix: the base and the eight band values.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MonoMix {
    pub base: MonoBase,
    pub mix: [f32; BANDS],
}

impl MonoMix {
    /// `values`: [`MONO_LEN`] floats, the base (0 or 1) and the eight
    /// bands, clamped to ±[`MIX_END`].
    pub fn parse(values: &[f32]) -> Result<Self, String> {
        if values.len() != MONO_LEN {
            return Err(format!("Develop monochrome needs {MONO_LEN} floats, got {}", values.len()));
        }
        if !values.iter().all(|v| v.is_finite()) {
            return Err("Develop monochrome values must be finite".to_string());
        }
        let base = match values[0] {
            v if v == 0.0 => MonoBase::Lightness,
            v if v == 1.0 => MonoBase::Luminance,
            v => return Err(format!("Develop monochrome's base is 0 or 1, got {v}")),
        };
        Ok(Self { base, mix: std::array::from_fn(|i| values[1 + i].clamp(-MIX_END, MIX_END)) })
    }

    /// The base as the shader takes it: 0 lightness, 1 luminance.
    pub fn base_flag(&self) -> i32 {
        i32::from(self.base == MonoBase::Luminance)
    }
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// The stops a colour of OkLab `chroma` at OkLab `hue` (degrees) moves.
pub fn mix_stops(mix: &[f32; BANDS], hue: f32, chroma: f32) -> f32 {
    let w = band_weights(hue);
    let m: f32 = (0..BANDS).map(|i| w[i] * mix[i]).sum();
    m / 100.0 * MAX_STOPS * smoothstep(0.0, FULL_CHROMA, chroma)
}

/// One pixel of rendered linear Rec. 2020 to its grey.
pub fn mono_pixel(m: &OkLabMatrices, c: [f32; 3], mono: &MonoMix) -> [f32; 3] {
    let lab = to_oklab(m, c);
    let chroma = (lab[1] * lab[1] + lab[2] * lab[2]).sqrt();
    let hue = lab[2].atan2(lab[1]).to_degrees();
    let base = match mono.base {
        MonoBase::Lightness => lab[0] * lab[0] * lab[0],
        MonoBase::Luminance => {
            let w = luma(Gamut::Rec2020);
            w[0] * c[0] + w[1] * c[1] + w[2] * c[2]
        }
    };
    let g = base * mix_stops(&mono.mix, hue, chroma).exp2();
    [g; 3]
}

/// Auto's lean per band, warm colours lighter and cool ones darker, in
/// band order.
pub const AUTO_WARMTH_LEAN: [f32; BANDS] = [0.5, 1.0, 0.6, 0.0, -0.6, -1.0, -0.6, 0.2];
/// How much of the lean Auto adds, in mix units.
pub const AUTO_WARMTH: f32 = 15.0;
/// Mix units per stop a band lies above or below the photo.
pub const AUTO_STOPS_GAIN: f32 = 30.0;
/// The largest value Auto sets.
pub const AUTO_LIMIT: f32 = 60.0;
/// A band's share of the photo's colour (chroma-weighted) at and above
/// which Auto sets it in full; below, in proportion to the smoothstep.
pub const AUTO_FULL_SHARE: f32 = 0.08;
/// OkLab chroma below which a pixel says nothing about its hue.
pub const AUTO_MIN_CHROMA: f32 = 0.02;
/// Luminance below which a pixel is too dark to say anything, linear.
const AUTO_MIN_LUMINANCE: f32 = 1e-5;

/// Auto's mix from straight-alpha RGBA f32 scene pixels (linear Rec.
/// 2020): see the module notes. All zeros for a photo without colour.
pub fn auto_mix(rgba: &[f32]) -> [f32; BANDS] {
    let m = crate::look::oklab_matrices();
    let w = luma(Gamut::Rec2020);
    // Every pixel's stops, for the photo's mean, and each band's weight and weighted stops.
    let (mut all_stops, mut all_n) = (0.0f64, 0.0f64);
    let mut weight = [0.0f64; BANDS];
    let mut stops = [0.0f64; BANDS];
    let mut total_weight = 0.0f64;
    for p in rgba.chunks_exact(4) {
        if !(p[3] > 0.0) {
            continue;
        }
        let c = [p[0], p[1], p[2]];
        let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
        if !(y > AUTO_MIN_LUMINANCE) || !y.is_finite() {
            continue;
        }
        let s = f64::from(y.log2());
        all_stops += s;
        all_n += 1.0;
        let lab = to_oklab(&m, c);
        let chroma = (lab[1] * lab[1] + lab[2] * lab[2]).sqrt();
        if !(chroma > AUTO_MIN_CHROMA) || !chroma.is_finite() {
            continue;
        }
        let bw = band_weights(lab[2].atan2(lab[1]).to_degrees());
        for i in 0..BANDS {
            let k = f64::from(bw[i] * chroma);
            weight[i] += k;
            stops[i] += k * s;
        }
        total_weight += f64::from(chroma);
    }
    if all_n == 0.0 || total_weight <= 0.0 {
        return [0.0; BANDS];
    }
    let mean = all_stops / all_n;
    std::array::from_fn(|i| {
        if weight[i] <= 0.0 {
            return 0.0;
        }
        let share = (weight[i] / total_weight) as f32;
        let above = (stops[i] / weight[i] - mean) as f32;
        let v = (AUTO_STOPS_GAIN * above + AUTO_WARMTH * AUTO_WARMTH_LEAN[i]).clamp(-AUTO_LIMIT, AUTO_LIMIT);
        let v = (v * smoothstep(0.0, AUTO_FULL_SHARE, share)).round();
        // No negative zero in what the app stores.
        if v == 0.0 { 0.0 } else { v }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::look::{from_oklab, oklab_matrices};

    fn mono(base: MonoBase, mix: [f32; BANDS]) -> MonoMix {
        MonoMix { base, mix }
    }

    /// A colour of OkLab lightness `l`, chroma `c` at hue `h` degrees.
    fn lch(l: f32, c: f32, h: f32) -> [f32; 3] {
        let m = oklab_matrices();
        let r = h.to_radians();
        from_oklab(&m, [l, c * r.cos(), c * r.sin()])
    }

    #[test]
    fn parse_takes_nine_floats_and_clamps_the_bands() {
        let mut v = [0.0f32; MONO_LEN];
        v[0] = 1.0;
        v[1] = 250.0;
        v[8] = -400.0;
        let p = MonoMix::parse(&v).unwrap();
        assert_eq!(p.base, MonoBase::Luminance);
        assert_eq!((p.mix[0], p.mix[7]), (100.0, -100.0));
        assert!(MonoMix::parse(&v[..8]).is_err());
        v[0] = 0.5;
        assert!(MonoMix::parse(&v).is_err(), "the base is 0 or 1");
        v[0] = 0.0;
        v[3] = f32::NAN;
        assert!(MonoMix::parse(&v).is_err());
    }

    /// A mix of zeros is the grey the profile gives: OkLab lightness, as
    /// Saturation −100 does, or Rec. 2020 luminance, as the tone step's
    /// saturation of 0 does.
    #[test]
    fn zeros_give_the_profiles_grey() {
        let m = oklab_matrices();
        for c in [[0.5f32, 0.2, 0.1], [0.05, 0.3, 0.6], [2.5, 1.2, 0.3], [0.18; 3], [-0.02, 0.3, 0.6]] {
            let lightness = mono_pixel(&m, c, &mono(MonoBase::Lightness, [0.0; BANDS]));
            let sat = crate::look::color_pixel(&m, c, -100.0, 0.0, &[0.0; crate::color_mixer::VALUES_LEN]);
            assert_eq!(lightness, sat, "{c:?}");
            let lum = mono_pixel(&m, c, &mono(MonoBase::Luminance, [0.0; BANDS]));
            let w = luma(Gamut::Rec2020);
            let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
            assert_eq!(lum, [y; 3], "{c:?}");
        }
    }

    /// Each band moves its own colour's grey and leaves the others' alone:
    /// red +100 lightens a red and not a blue, blue −100 darkens the blue.
    #[test]
    fn a_band_moves_its_own_colours_grey() {
        let m = oklab_matrices();
        let red = lch(0.6, 0.2, BAND_HUES[0]);
        let blue = lch(0.6, 0.2, BAND_HUES[5]);
        let grey = |c: [f32; 3], mix: [f32; BANDS]| mono_pixel(&m, c, &mono(MonoBase::Lightness, mix))[0];
        let mut mix = [0.0; BANDS];
        mix[0] = 100.0;
        assert!(grey(red, mix) > grey(red, [0.0; BANDS]) * 2.5, "{} {}", grey(red, mix), grey(red, [0.0; BANDS]));
        assert!((grey(blue, mix) - grey(blue, [0.0; BANDS])).abs() < 1e-6);
        mix[5] = -100.0;
        assert!(grey(blue, mix) < grey(blue, [0.0; BANDS]) / 2.5);
        // The full move is MAX_STOPS.
        let ratio = grey(red, mix) / grey(red, [0.0; BANDS]);
        assert!((ratio.log2() - MAX_STOPS).abs() < 1e-3, "{ratio}");
    }

    /// Greys do not move, and a near-grey barely: the chroma noise of a
    /// grey wall is not turned into grain.
    #[test]
    fn greys_stay_and_near_greys_barely_move() {
        let m = oklab_matrices();
        let mix = [100.0, -100.0, 100.0, -100.0, 100.0, -100.0, 100.0, -100.0];
        let g = mono_pixel(&m, [0.3; 3], &mono(MonoBase::Luminance, mix));
        assert!((g[0] - 0.3).abs() < 1e-6, "{g:?}");
        for h in (0..360).step_by(7) {
            let c = lch(0.6, 0.01, h as f32);
            let still = mono_pixel(&m, c, &mono(MonoBase::Lightness, [0.0; BANDS]))[0];
            let moved = mono_pixel(&m, c, &mono(MonoBase::Lightness, mix))[0];
            assert!((moved / still).log2().abs() < 0.03, "hue {h}: {}", (moved / still).log2());
        }
    }

    /// Round the hue circle and up the chroma, a mix that changes sharply
    /// from band to band still gives greys that change smoothly: no step
    /// between neighbouring hues or chromas is more than a small part of
    /// the whole move.
    #[test]
    fn gradients_stay_smooth() {
        let m = oklab_matrices();
        let mix = [100.0, -100.0, 100.0, -100.0, 100.0, -100.0, 100.0, -100.0];
        let stops = |c: [f32; 3]| {
            let base = mono_pixel(&m, c, &mono(MonoBase::Lightness, [0.0; BANDS]))[0];
            (mono_pixel(&m, c, &mono(MonoBase::Lightness, mix))[0] / base).log2()
        };
        let mut last = stops(lch(0.6, 0.2, 0.0));
        for k in 1..=3600 {
            let s = stops(lch(0.6, 0.2, k as f32 / 10.0));
            assert!((s - last).abs() < 0.03, "hue {}: {last} to {s}", k as f32 / 10.0);
            last = s;
        }
        let mut last = 0.0;
        for k in 0..=400 {
            let s = stops(lch(0.6, k as f32 / 1000.0, BAND_HUES[0]));
            assert!((s - last).abs() < 0.03, "chroma {}: {last} to {s}", k as f32 / 1000.0);
            last = s;
        }
    }

    /// Black, HDR and out-of-gamut colours at the mix's ends: finite, black
    /// stays black.
    #[test]
    fn no_extreme_gives_nan_and_black_stays_black() {
        let m = oklab_matrices();
        for v in [-100.0f32, 100.0] {
            for base in [MonoBase::Lightness, MonoBase::Luminance] {
                let mm = mono(base, [v; BANDS]);
                assert_eq!(mono_pixel(&m, [0.0; 3], &mm), [0.0; 3]);
                for c in [[8.0f32, 0.5, 0.1], [1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [-0.05, 0.4, 1.3], [0.02, 0.0, 0.05]] {
                    assert!(mono_pixel(&m, c, &mm).iter().all(|x| x.is_finite()), "{c:?} {v}");
                }
            }
        }
    }

    fn picture(colours: &[([f32; 3], usize)]) -> Vec<f32> {
        colours.iter().flat_map(|&(c, n)| std::iter::repeat([c[0], c[1], c[2], 1.0]).take(n).flatten()).collect()
    }

    #[test]
    fn auto_leaves_a_grey_photo_alone() {
        let px = picture(&[([0.05; 3], 50), ([0.4; 3], 50), ([0.0; 3], 10)]);
        assert_eq!(auto_mix(&px), [0.0; BANDS]);
        assert_eq!(auto_mix(&[]), [0.0; BANDS]);
    }

    /// A bright orange subject under a dark blue sky: orange lighter, blue
    /// darker, the absent bands 0, every value whole and within the limit.
    #[test]
    fn auto_parts_a_bright_colour_from_a_dark_one() {
        let orange = lch(0.8, 0.15, BAND_HUES[1]);
        let blue = lch(0.45, 0.12, BAND_HUES[5]);
        let mix = auto_mix(&picture(&[(orange, 400), (blue, 600), ([0.1; 3], 200)]));
        assert!(mix[1] > 20.0 && mix[5] < -20.0, "{mix:?}");
        for (i, v) in mix.iter().enumerate() {
            assert!(v.fract() == 0.0 && v.abs() <= AUTO_LIMIT, "{i}: {v}");
        }
        assert_eq!((mix[3], mix[4]), (0.0, 0.0), "{mix:?}");
        // The same picture brighter by two stops: the same mix.
        let bright: Vec<f32> = picture(&[(orange, 400), (blue, 600), ([0.1; 3], 200)]).chunks(4).flat_map(|p| [p[0] * 4.0, p[1] * 4.0, p[2] * 4.0, p[3]]).collect();
        assert_eq!(auto_mix(&bright), mix);
    }

    /// Two colours of the same brightness still part, warm lighter.
    #[test]
    fn auto_parts_equal_colours_warm_over_cool() {
        let red = lch(0.6, 0.15, BAND_HUES[0]);
        let blue = lch(0.6, 0.15, BAND_HUES[5]);
        let mix = auto_mix(&picture(&[(red, 500), (blue, 500)]));
        assert!(mix[0] > 0.0 && mix[5] < 0.0, "{mix:?}");
    }
}
