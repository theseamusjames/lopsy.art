//! What the rendered picture is made of, by hue: the share of its pixels in
//! each of Color by hue's eight bands, and the share that is neutral.
//! Photonamous draws it as a bar where the histogram was while the Edit
//! view's right-hand column is hidden. Read from the same 8-bit sRGB
//! thumbnail the histogram is binned from.

use crate::color_mixer::band_weights;
use crate::colorimetry::{apply, conversion, srgb_decode, Gamut};
use crate::look::{oklab_matrices, to_oklab};

/// Bands, red to magenta (`color_mixer::BAND_HUES`), then neutral.
pub const LEN: usize = 9;

/// OkLab chroma below which a pixel counts as neutral (grey, white, black):
/// it has no hue to see.
pub const NEUTRAL_CHROMA: f32 = 0.03;

/// OkLab lightness below which a pixel counts as neutral: too dark for its
/// hue to be seen.
pub const NEUTRAL_LIGHTNESS: f32 = 0.15;

/// The share of straight-alpha sRGB RGBA8 `pixels` in each hue band (a
/// pixel between two band centres split between them as Color by hue
/// weighs it), and the share that is neutral, in that order; they add up
/// to 1. Fully transparent pixels are skipped; all zeros when none is left.
pub fn hue_shares_from_rgba8(pixels: &[u8]) -> [f32; LEN] {
    let to_rec2020 = conversion(Gamut::Srgb, Gamut::Rec2020);
    let m = oklab_matrices();
    let decode: [f32; 256] = std::array::from_fn(|v| srgb_decode(v as f32 / 255.0));
    let mut sums = [0.0f64; LEN];
    let mut count = 0.0f64;
    for px in pixels.chunks_exact(4) {
        if px[3] == 0 {
            continue;
        }
        count += 1.0;
        let linear = [decode[px[0] as usize], decode[px[1] as usize], decode[px[2] as usize]];
        let lab = to_oklab(&m, apply(&to_rec2020, linear));
        let chroma = (lab[1] * lab[1] + lab[2] * lab[2]).sqrt();
        if !(chroma >= NEUTRAL_CHROMA) || !(lab[0] >= NEUTRAL_LIGHTNESS) {
            sums[LEN - 1] += 1.0;
            continue;
        }
        let w = band_weights(lab[2].atan2(lab[1]).to_degrees());
        for (sum, weight) in sums.iter_mut().zip(w) {
            *sum += f64::from(weight);
        }
    }
    if count == 0.0 {
        return [0.0; LEN];
    }
    sums.map(|s| (s / count) as f32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pixels(colours: &[[u8; 4]]) -> Vec<u8> {
        colours.iter().flatten().copied().collect()
    }

    #[test]
    fn greys_and_darks_are_neutral() {
        let s = hue_shares_from_rgba8(&pixels(&[[128, 128, 128, 255], [255, 255, 255, 255], [8, 0, 0, 255]]));
        assert_eq!(s[LEN - 1], 1.0);
    }

    #[test]
    fn a_vivid_colour_lands_in_its_band() {
        // sRGB blue sits in the blue band (index 5), sRGB red mostly in red (0).
        let blue = hue_shares_from_rgba8(&pixels(&[[0, 0, 255, 255]]));
        assert!(blue[5] > 0.5, "{blue:?}");
        let red = hue_shares_from_rgba8(&pixels(&[[255, 0, 0, 255]]));
        assert!(red[0] > 0.5, "{red:?}");
    }

    #[test]
    fn shares_add_up_and_skip_transparent_pixels() {
        let s = hue_shares_from_rgba8(&pixels(&[[255, 0, 0, 255], [0, 0, 255, 255], [128, 128, 128, 255], [0, 255, 0, 0]]));
        let total: f32 = s.iter().sum();
        assert!((total - 1.0).abs() < 1e-5, "{s:?}");
        assert!((s[LEN - 1] - 1.0 / 3.0).abs() < 1e-5);
        assert_eq!(hue_shares_from_rgba8(&[]), [0.0; LEN]);
    }

    #[test]
    fn red_and_magenta_either_side_of_the_wrap_are_their_own_bands() {
        // Red (index 0) sits just above 0°, magenta (7) just below 360°: neither falls into a neighbour or nowhere.
        assert!(hue_shares_from_rgba8(&pixels(&[[255, 0, 0, 255]]))[0] > 0.9);
        assert!(hue_shares_from_rgba8(&pixels(&[[180, 40, 40, 255]]))[0] > 0.9);
        assert!(hue_shares_from_rgba8(&pixels(&[[255, 0, 255, 255]]))[7] > 0.9);
        assert!(hue_shares_from_rgba8(&pixels(&[[128, 0, 128, 255]]))[7] > 0.9);
        // A pink between them is split across the wrap, red and magenta, and nothing else.
        let pink = hue_shares_from_rgba8(&pixels(&[[255, 0, 128, 255]]));
        assert!(pink[0] > 0.3 && pink[7] > 0.3, "{pink:?}");
        assert!((pink[0] + pink[7] - 1.0).abs() < 1e-5, "{pink:?}");
        // A mix: half red, a quarter magenta, a quarter grey.
        let mix = hue_shares_from_rgba8(&pixels(&[[255, 0, 0, 255], [255, 0, 0, 255], [255, 0, 255, 255], [128, 128, 128, 255]]));
        assert!(mix[0] > 0.45 && mix[7] > 0.24 && (mix[LEN - 1] - 0.25).abs() < 1e-5, "{mix:?}");
    }
}
