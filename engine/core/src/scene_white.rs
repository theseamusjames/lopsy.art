//! Auto white balance for a photo that is not RAW, measured on the scene
//! image. The engine reads the image straight after the input step (linear
//! Rec. 2020, before noise reduction, haze, the tone pass and every slider:
//! the photo before edits) at a small size
//! (`commands::develop::read_scene_neutral`), and [`scene_neutral`]
//! estimates the colour of its neutrals. Photonamous turns that colour into
//! the relative Temperature and Tint the tone pass applies
//! (`crate::scene_tone::white_balance_gains`): gains of one over the
//! neutral, through the same stops ([`temperature_tint_for`] is the same
//! mapping, for the estimator's own use).
//!
//! The estimator is grey world restricted to what can be a neutral:
//!
//! 1. **Pixels that measure something.** Transparent pixels, pixels with a
//!    channel at or below 0, pixels darker than [`NEUTRAL_DARK`] (or, in a
//!    dark photo, an eighth of its median luminance) and pixels with a
//!    channel at or above [`NEUTRAL_CLIP`] in the photo's own primaries
//!    (clipped: the file no longer says their colour) are left out.
//! 2. **Plausible neutrals.** Of those, the pixels a white balance within
//!    [`PLAUSIBLE_TEMPERATURE`] and [`PLAUSIBLE_TINT`] would make neutral:
//!    the colour of a light, not a red wall or a blue sky.
//! 3. **Grey world, then closer in.** The first estimate is the sum of
//!    the plausible pixels (light-weighted grey world). Each round then
//!    keeps the pixels whose channels, divided by the estimate, are within
//!    [`NEUTRAL_RADII`] stops of each other (the spread of max over min),
//!    narrowing round by round, and the estimate becomes their sum. A round
//!    that would keep fewer than [`NEUTRAL_MIN_SHARE`] of the plausible
//!    pixels (or [`NEUTRAL_MIN_PIXELS`]) stops, and the estimate stays.
//!
//! The answer also says how much it rests on: the share of the photo
//! measured and the share of that the last round kept. The app makes a
//! weak answer weaker (`apps/photonamous/src/engine/scene-white-balance.ts`).

use crate::scene_tone::{MIDDLE_GREY, WB_TEMPERATURE_STOPS, WB_TINT_STOPS};
use crate::working_space::{apply, conversion, luma, Gamut};

/// Floats `readSceneNeutral` returns: the share of the opaque pixels
/// measured (step 1), the share of those the estimate rests on (the last
/// round's), then the neutral's red, green and blue in linear Rec. 2020,
/// green 1. With nothing measured, `[0, 0, 1, 1, 1]`.
pub const SCENE_NEUTRAL_LEN: usize = 5;
/// Scene luminance below which a pixel is too dark to measure: five stops
/// under middle grey.
pub const NEUTRAL_DARK: f32 = MIDDLE_GREY / 32.0;
/// A channel at or above this, in the photo's own primaries (white at 1),
/// is clipped.
pub const NEUTRAL_CLIP: f32 = 0.97;
/// The most Temperature a plausible neutral may need, either way.
pub const PLAUSIBLE_TEMPERATURE: f32 = 150.0;
/// The most Tint a plausible neutral may need, either way.
pub const PLAUSIBLE_TINT: f32 = 80.0;
/// Each round's spread, in stops, from grey world in to near-neutral (0.3
/// stops is about the RAW auto's `develop_stats::NEUTRAL_SPREAD` of 1.2).
pub const NEUTRAL_RADII: [f32; 4] = [1.0, 0.6, 0.4, 0.3];
/// The least share of the plausible pixels a round may keep.
pub const NEUTRAL_MIN_SHARE: f32 = 0.01;
/// The least number of pixels a round may keep, and the estimate rest on.
pub const NEUTRAL_MIN_PIXELS: usize = 16;

/// The Temperature and Tint (recipe units, unrounded and unclamped) whose
/// gains (`scene_tone::white_balance_gains`) make `rgb` neutral.
pub fn temperature_tint_for(rgb: [f32; 3]) -> [f32; 2] {
    let [r, g, b] = rgb;
    // Gains 1/r, 1/g, 1/b: red over blue is 2^(2·stops·t/100); green over
    // the mean of red and blue is 2^(−tint stops·tint/100).
    let t = (b / r).log2() / (2.0 * WB_TEMPERATURE_STOPS) * 100.0;
    let m = (g / (r * b).sqrt()).log2() / WB_TINT_STOPS * 100.0;
    [t, m]
}

/// The neutral of straight-alpha RGBA f32 scene pixels (linear Rec. 2020,
/// from a photo encoded in `source`'s primaries), as the module says.
pub fn scene_neutral(rgba: &[f32], source: Gamut) -> [f32; SCENE_NEUTRAL_LEN] {
    let nothing = [0.0, 0.0, 1.0, 1.0, 1.0];
    let w = luma(Gamut::Rec2020);
    let to_source = conversion(Gamut::Rec2020, source);
    let opaque: Vec<([f32; 3], f32)> = rgba
        .chunks_exact(4)
        .filter(|p| p[3] > 0.0)
        .map(|p| {
            let c = [p[0], p[1], p[2]];
            (c, w[0] * c[0] + w[1] * c[1] + w[2] * c[2])
        })
        .collect();
    if opaque.is_empty() {
        return nothing;
    }
    // A dark photo's neutrals are dark too: the floor follows its median.
    let mut lums: Vec<f32> = opaque.iter().map(|&(_, l)| l).filter(|l| l.is_finite()).collect();
    lums.sort_by(f32::total_cmp);
    let median = lums.get(lums.len() / 2).copied().unwrap_or(0.0);
    let floor = NEUTRAL_DARK.min(median / 8.0).max(1e-5);
    let usable: Vec<[f32; 3]> = opaque
        .iter()
        .filter(|&&(c, l)| {
            l.is_finite()
                && l >= floor
                && c.iter().all(|v| v.is_finite() && *v > 0.0)
                && apply(&to_source, c).iter().all(|v| *v < NEUTRAL_CLIP)
        })
        .map(|&(c, _)| c)
        .collect();
    let measured = usable.len() as f32 / opaque.len() as f32;
    let plausible: Vec<[f32; 3]> = usable
        .iter()
        .copied()
        .filter(|&c| {
            let [t, m] = temperature_tint_for(c);
            t.abs() <= PLAUSIBLE_TEMPERATURE && m.abs() <= PLAUSIBLE_TINT
        })
        .collect();
    if plausible.len() < NEUTRAL_MIN_PIXELS {
        return [measured, 0.0, 1.0, 1.0, 1.0];
    }
    let sum = |pixels: &mut dyn Iterator<Item = &[f32; 3]>| -> ([f64; 3], usize) {
        let mut s = [0.0f64; 3];
        let mut n = 0;
        for c in pixels {
            for k in 0..3 {
                s[k] += f64::from(c[k]);
            }
            n += 1;
        }
        (s, n)
    };
    let (mut estimate, mut kept) = sum(&mut plausible.iter());
    let least = NEUTRAL_MIN_PIXELS.max((NEUTRAL_MIN_SHARE * plausible.len() as f32).ceil() as usize);
    for radius in NEUTRAL_RADII {
        let spread = 2f64.powf(f64::from(radius));
        let e = estimate;
        let is_near = |c: &&[f32; 3]| {
            let q = [f64::from(c[0]) / e[0], f64::from(c[1]) / e[1], f64::from(c[2]) / e[2]];
            q[0].max(q[1]).max(q[2]) <= spread * q[0].min(q[1]).min(q[2])
        };
        let (next, n) = sum(&mut plausible.iter().filter(is_near));
        if n < least {
            break;
        }
        estimate = next;
        kept = n;
    }
    if !estimate.iter().all(|v| v.is_finite() && *v > 0.0) {
        return [measured, 0.0, 1.0, 1.0, 1.0];
    }
    let g = estimate[1];
    [measured, kept as f32 / usable.len() as f32, (estimate[0] / g) as f32, 1.0, (estimate[2] / g) as f32]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene_tone::white_balance_gains;
    use crate::working_space::{input_reference, SourceEncoding};

    /// A deterministic scene of sRGB-encoded pixels: greys at many levels
    /// (`grey_share` of the pixels), and the rest saturated or skin-like
    /// colours, as a photo's walls, foliage, sky and people are.
    fn scene(grey_share: f32) -> Vec<[f32; 3]> {
        let colours: [[f32; 3]; 8] = [
            [0.85, 0.65, 0.55], // skin
            [0.30, 0.55, 0.20], // foliage
            [0.45, 0.65, 0.95], // sky
            [0.80, 0.20, 0.15], // red wall
            [0.95, 0.80, 0.30], // yellow
            [0.35, 0.25, 0.20], // brown
            [0.20, 0.35, 0.60], // denim
            [0.60, 0.50, 0.70], // lilac
        ];
        let n = 4000;
        let greys = (grey_share * n as f32) as usize;
        (0..n)
            .map(|i| {
                if i < greys {
                    let v = 0.15 + 0.75 * ((i * 37) % greys.max(1)) as f32 / greys.max(1) as f32;
                    [v, v, v]
                } else {
                    let c = colours[i % colours.len()];
                    let shade = 0.6 + 0.4 * ((i * 13) % 10) as f32 / 10.0;
                    c.map(|v| v * shade)
                }
            })
            .collect()
    }

    /// `pixels` (sRGB-encoded) with a cast of linear gains `cast` on the
    /// sRGB primaries (clipped at white, as a file is), through the input
    /// step.
    fn cast_input(pixels: &[[f32; 3]], cast: [f32; 3]) -> Vec<f32> {
        use crate::working_space::{srgb_decode, srgb_encode};
        let encoded: Vec<f32> = pixels
            .iter()
            .flat_map(|c| {
                let lin = [0, 1, 2].map(|k| (srgb_decode(c[k]) * cast[k]).min(1.0));
                [srgb_encode(lin[0]), srgb_encode(lin[1]), srgb_encode(lin[2]), 1.0]
            })
            .collect();
        input_reference(&encoded, SourceEncoding::Srgb)
    }

    /// The spread, in stops, of a grey (sRGB 0.5) with the cast, after the
    /// white balance that the estimate asks for.
    fn residual_stops(neutral: [f32; 5], cast: [f32; 3]) -> f32 {
        let [t, m] = temperature_tint_for([neutral[2], neutral[3], neutral[4]]);
        let grey = cast_input(&[[0.5, 0.5, 0.5]], cast);
        let gains = white_balance_gains(t, m);
        let out = [grey[0] * gains[0], grey[1] * gains[1], grey[2] * gains[2]];
        (out[0].max(out[1]).max(out[2]) / out[0].min(out[1]).min(out[2])).log2()
    }

    fn spread_of(cast: [f32; 3]) -> f32 {
        let grey = cast_input(&[[0.5, 0.5, 0.5]], cast);
        (grey[0].max(grey[1]).max(grey[2]) / grey[0].min(grey[1]).min(grey[2])).log2()
    }

    #[test]
    fn the_mapping_is_the_inverse_of_the_tone_pass_gains() {
        for t in [-150.0f32, -40.0, 0.0, 25.0, 120.0] {
            for m in [-60.0f32, 0.0, 35.0] {
                let g = white_balance_gains(t, m);
                let [t2, m2] = temperature_tint_for([1.0 / g[0], 1.0 / g[1], 1.0 / g[2]]);
                assert!((t2 - t).abs() < 1e-2 && (m2 - m).abs() < 1e-2, "{t} {m}: {t2} {m2}");
            }
        }
    }

    #[test]
    fn known_casts_come_out_near_neutral() {
        let pixels = scene(0.3);
        // Warm (tungsten-like), cool (shade-like), green (fluorescent),
        // magenta, and a mixed cast.
        let casts = [[1.0, 0.82, 0.55], [0.75, 0.88, 1.0], [0.85, 1.0, 0.85], [1.0, 0.85, 1.0], [0.9, 1.0, 0.7]];
        for cast in casts {
            let neutral = scene_neutral(&cast_input(&pixels, cast), Gamut::Srgb);
            assert!(neutral[0] > 0.9 && neutral[1] > 0.1, "{cast:?}: {neutral:?}");
            let before = spread_of(cast);
            let after = residual_stops(neutral, cast);
            assert!(after < 0.08 && after < 0.2 * before, "{cast:?}: a grey's spread {before:.3} stops before, {after:.3} after ({neutral:?})");
        }
    }

    #[test]
    fn a_balanced_photo_is_left_about_as_it_is() {
        let neutral = scene_neutral(&cast_input(&scene(0.3), [1.0, 1.0, 1.0]), Gamut::Srgb);
        let [t, m] = temperature_tint_for([neutral[2], neutral[3], neutral[4]]);
        assert!(t.abs() < 3.0 && m.abs() < 3.0, "{t} {m} ({neutral:?})");
    }

    #[test]
    fn few_greys_among_colours_still_find_the_light() {
        // A tenth of the photo grey: grey world alone would follow the colours.
        let cast = [1.0, 0.85, 0.65];
        let pixels = scene(0.1);
        let neutral = scene_neutral(&cast_input(&pixels, cast), Gamut::Srgb);
        let after = residual_stops(neutral, cast);
        assert!(after < 0.12, "{after} ({neutral:?})");
    }

    #[test]
    fn a_frame_of_one_strong_colour_asks_for_no_impossible_light() {
        // All red wall: nothing in it could be a neutral under any light.
        let wall: Vec<[f32; 3]> = (0..2000).map(|i| [0.8, 0.15 + 0.05 * (i % 3) as f32, 0.12]).collect();
        let neutral = scene_neutral(&cast_input(&wall, [1.0, 1.0, 1.0]), Gamut::Srgb);
        assert_eq!(neutral[1], 0.0, "{neutral:?}");
        assert_eq!(&neutral[2..], &[1.0, 1.0, 1.0]);
    }

    #[test]
    fn clipped_dark_and_transparent_pixels_are_not_measured() {
        // Greys under a blue cast, plus clipped highlights (white in the file,
        // which would read as neutral) and near-black pixels with a red cast.
        let cast = [0.8, 0.9, 1.0];
        let mut px = cast_input(&scene(0.4), cast);
        let greys = px.len() / 4;
        let mut extra = Vec::new();
        for i in 0..greys {
            extra.extend_from_slice(&[1.0, 1.0, 1.0, 1.0]); // clipped white
            if i % 2 == 0 {
                extra.extend_from_slice(&[0.004, 0.0005, 0.0005, 1.0]); // dark, red
            }
            extra.extend_from_slice(&[5.0, 0.1, 0.1, 0.0]); // transparent
        }
        px.extend(extra);
        let neutral = scene_neutral(&px, Gamut::Srgb);
        assert!(neutral[0] < 0.5, "most of what was added is not measured: {neutral:?}");
        assert!(residual_stops(neutral, cast) < 0.08, "{neutral:?}");
    }

    #[test]
    fn a_dark_photo_is_still_measured() {
        // Three stops under: the floor follows the median down.
        let dark = cast_input(&scene(0.3), [0.125 * 1.0, 0.125 * 0.9, 0.125 * 0.7]);
        let neutral = scene_neutral(&dark, Gamut::Srgb);
        assert!(neutral[0] > 0.5, "{neutral:?}");
        assert!(residual_stops(neutral, [1.0, 0.9, 0.7]) < 0.1, "{neutral:?}");
    }

    #[test]
    fn nothing_to_measure_is_said_so() {
        assert_eq!(scene_neutral(&[], Gamut::Srgb), [0.0, 0.0, 1.0, 1.0, 1.0]);
        assert_eq!(scene_neutral(&[0.5, 0.5, 0.5, 0.0], Gamut::Srgb), [0.0, 0.0, 1.0, 1.0, 1.0]);
        let black = [0.0, 0.0, 0.0, 1.0].repeat(100);
        assert_eq!(scene_neutral(&black, Gamut::Srgb), [0.0, 0.0, 1.0, 1.0, 1.0]);
    }

    #[test]
    fn the_answer_does_not_depend_on_the_photo_s_exposure() {
        // The read is before every slider; a photo's brightness alone moves
        // the floor and the clip, not the neutral.
        let cast = [0.9, 1.0, 0.8];
        let a = scene_neutral(&cast_input(&scene(0.3), cast), Gamut::Srgb);
        let b = scene_neutral(&cast_input(&scene(0.3), cast.map(|v| v * 0.7)), Gamut::Srgb);
        let ta = temperature_tint_for([a[2], a[3], a[4]]);
        let tb = temperature_tint_for([b[2], b[3], b[4]]);
        assert!((ta[0] - tb[0]).abs() < 3.0 && (ta[1] - tb[1]).abs() < 3.0, "{ta:?} {tb:?}");
    }

    #[test]
    fn a_display_p3_photo_is_measured_in_its_own_primaries() {
        let cast = [1.0, 0.9, 0.75];
        let encoded: Vec<f32> = scene(0.3)
            .iter()
            .flat_map(|c| {
                let lin = [0, 1, 2].map(|k| (crate::working_space::srgb_decode(c[k]) * cast[k]).min(1.0));
                [crate::working_space::srgb_encode(lin[0]), crate::working_space::srgb_encode(lin[1]), crate::working_space::srgb_encode(lin[2]), 1.0]
            })
            .collect();
        let px = input_reference(&encoded, SourceEncoding::DisplayP3);
        let neutral = scene_neutral(&px, Gamut::DisplayP3);
        // A grey with the cast in P3, then balanced.
        let [t, m] = temperature_tint_for([neutral[2], neutral[3], neutral[4]]);
        let grey = input_reference(&[0.5f32, 0.5, 0.5, 1.0].iter().enumerate().map(|(k, v)| if k < 3 { crate::working_space::srgb_encode(crate::working_space::srgb_decode(*v) * cast[k]) } else { *v }).collect::<Vec<_>>(), SourceEncoding::DisplayP3);
        let g = white_balance_gains(t, m);
        let out = [grey[0] * g[0], grey[1] * g[1], grey[2] * g[2]];
        let spread = (out[0].max(out[1]).max(out[2]) / out[0].min(out[1]).min(out[2])).log2();
        assert!(spread < 0.08, "{spread} ({neutral:?})");
    }
}
