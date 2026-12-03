//! The develop chain's working space: linear Rec. 2020 (D65), float, with
//! nothing clamped. This module holds the colour spaces the chain converts
//! between, their conversion matrices, and the CPU references of the two
//! conversions that are not tone or output: the input step that brings a
//! photo that is not RAW into the working space, and the display encoding
//! the stages written for sRGB-encoded values run in
//! (`engine/src/develop/working_space.rs` is the GPU side).
//!
//! The spaces themselves, their matrices and the extended sRGB curve are
//! `crate::colorimetry`'s (`Gamut`, `conversion`), derived from the
//! spaces' primaries and white point in f64, so the CPU references, the
//! shaders' uniforms and the export profiles share one source and no table
//! of rounded constants can drift from another.

use crate::colorimetry::{apply, conversion, srgb_decode, srgb_encode, Gamut};

/// How a photo that is not RAW is encoded when it reaches the chain: the
/// sRGB transfer curve on sRGB or Display P3 primaries. The engine has no
/// colour space of its own for a document, so the host says which when it
/// turns the working space on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SourceEncoding {
    Srgb,
    DisplayP3,
}

impl SourceEncoding {
    /// 0 is sRGB, 1 Display P3; anything else is refused.
    pub fn from_code(code: u8) -> Result<Self, String> {
        match code {
            0 => Ok(Self::Srgb),
            1 => Ok(Self::DisplayP3),
            _ => Err(format!("Source colour space {code} is not 0 (sRGB) or 1 (Display P3)")),
        }
    }

    pub const fn gamut(self) -> Gamut {
        match self {
            Self::Srgb => Gamut::Srgb,
            Self::DisplayP3 => Gamut::DisplayP3,
        }
    }
}

/// The input step on the CPU: straight-alpha RGBA, encoded as `source`
/// says, to linear Rec. 2020 with no tone curve (the identity profile:
/// rendered equals scene). Colour is decoded and converted; alpha is
/// untouched, since the composite holds straight alpha.
pub fn input_reference(rgba: &[f32], source: SourceEncoding) -> Vec<f32> {
    let m = conversion(source.gamut(), Gamut::Rec2020);
    map_rgb(rgba, |c| apply(&m, c.map(srgb_decode)))
}

/// Rendered linear Rec. 2020 to the display encoding the wrapped stages
/// work in: sRGB primaries and the extended sRGB curve, nothing clamped.
pub fn to_display_reference(rgba: &[f32]) -> Vec<f32> {
    let m = conversion(Gamut::Rec2020, Gamut::Srgb);
    map_rgb(rgba, |c| apply(&m, c).map(srgb_encode))
}

/// The inverse of [`to_display_reference`].
pub fn from_display_reference(rgba: &[f32]) -> Vec<f32> {
    let m = conversion(Gamut::Srgb, Gamut::Rec2020);
    map_rgb(rgba, |c| apply(&m, c.map(srgb_decode)))
}

/// Each pixel's colour through `f`, alpha kept.
pub(crate) fn map_rgb(rgba: &[f32], mut f: impl FnMut([f32; 3]) -> [f32; 3]) -> Vec<f32> {
    let mut out = Vec::with_capacity(rgba.len());
    for px in rgba.chunks_exact(4) {
        let [r, g, b] = f([px[0], px[1], px[2]]);
        out.extend_from_slice(&[r, g, b, px[3]]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::colorimetry::luma;

    fn close(a: f32, b: f32, tol: f32) -> bool {
        (a - b).abs() <= tol
    }

    #[test]
    fn the_luminance_weights_are_the_published_ones() {
        let srgb = luma(Gamut::Srgb);
        for (got, want) in srgb.iter().zip([0.2126, 0.7152, 0.0722]) {
            assert!(close(*got, want, 1e-4), "{srgb:?}");
        }
        let r2020 = luma(Gamut::Rec2020);
        for (got, want) in r2020.iter().zip([0.2627, 0.6780, 0.0593]) {
            assert!(close(*got, want, 1e-4), "{r2020:?}");
        }
    }

    #[test]
    fn conversions_keep_white_and_invert_each_other() {
        for (a, b) in [(Gamut::Srgb, Gamut::Rec2020), (Gamut::DisplayP3, Gamut::Rec2020), (Gamut::Srgb, Gamut::DisplayP3)] {
            let there = conversion(a, b);
            let back = conversion(b, a);
            for row in there.chunks(3) {
                assert!(close(row.iter().sum(), 1.0, 1e-6), "{a:?} -> {b:?}: {there:?}");
            }
            let c = [0.3, 0.7, 0.1];
            let round = apply(&back, apply(&there, c));
            assert!(round.iter().zip(c).all(|(x, y)| close(*x, y, 1e-6)), "{round:?}");
        }
        // The published sRGB -> Rec. 2020 matrix (ITU-R BT.2087).
        let m = conversion(Gamut::Srgb, Gamut::Rec2020);
        for (got, want) in m.iter().zip([0.6274, 0.3293, 0.0433, 0.0691, 0.9195, 0.0114, 0.0164, 0.0880, 0.8956]) {
            assert!(close(*got, want, 2e-4), "{m:?}");
        }
    }

    #[test]
    fn luminance_does_not_depend_on_the_primaries() {
        let c = [0.8, 0.2, 0.4];
        let y_srgb: f32 = luma(Gamut::Srgb).iter().zip(c).map(|(w, v)| w * v).sum();
        let in_2020 = apply(&conversion(Gamut::Srgb, Gamut::Rec2020), c);
        let y_2020: f32 = luma(Gamut::Rec2020).iter().zip(in_2020).map(|(w, v)| w * v).sum();
        assert!(close(y_srgb, y_2020, 1e-6));
    }

    #[test]
    fn the_extended_curve_is_odd_and_round_trips() {
        for v in [-2.0f32, -0.5, -0.001, 0.0, 0.002, 0.18, 0.5, 1.0, 3.0, 16.0] {
            let e = srgb_encode(v);
            assert!(e.signum() * v.signum() >= 0.0);
            assert!(close(srgb_decode(e), v, 1e-5 * v.abs().max(1.0)), "{v} -> {e}");
            assert_eq!(srgb_encode(-v), -e);
        }
        assert!(close(srgb_encode(0.18), 0.4613, 1e-3));
        assert!(srgb_encode(2.0) > 1.0);
    }

    #[test]
    fn the_input_step_and_the_display_encoding_agree_on_srgb() {
        // An sRGB-encoded pixel brought in, then encoded for display, is itself.
        let px = [0.9f32, 0.25, 0.04, 0.5, 0.0, 1.0, 0.5, 1.0];
        let linear = input_reference(&px, SourceEncoding::Srgb);
        let back = to_display_reference(&linear);
        assert!(back.iter().zip(&px).all(|(a, b)| close(*a, *b, 1e-5)), "{back:?}");
        let again = from_display_reference(&back);
        assert!(again.iter().zip(&linear).all(|(a, b)| close(*a, *b, 1e-5)));
        assert_eq!(linear[3], 0.5);
    }

    #[test]
    fn p3_red_is_outside_srgb_and_inside_rec2020() {
        let red = input_reference(&[1.0, 0.0, 0.0, 1.0], SourceEncoding::DisplayP3);
        let in_srgb = apply(&conversion(Gamut::Rec2020, Gamut::Srgb), [red[0], red[1], red[2]]);
        assert!(in_srgb[0] > 1.0 && in_srgb[1] < 0.0, "{in_srgb:?}");
        // P3's red sits a hair outside Rec. 2020's red-blue edge.
        assert!(red[..3].iter().all(|v| (-0.002..=1.0).contains(v)), "{red:?}");
        assert!(Gamut::Srgb.is_inside(Gamut::DisplayP3) && !Gamut::Rec2020.is_inside(Gamut::DisplayP3));
    }

    const ALL: [Gamut; 5] = [Gamut::Srgb, Gamut::DisplayP3, Gamut::Rec2020, Gamut::AdobeRgb, Gamut::Romm];

    /// `is_inside` is what the primaries say: a gamut is inside another when
    /// each of its primaries, in the other's linear RGB, has no channel
    /// below −1/256 of the largest, the gamut warning's margin (the
    /// tolerance that lets Display P3 in Rec. 2020 and Rec. 2020 in ROMM RGB
    /// count as inside).
    #[test]
    fn containment_follows_the_primaries() {
        for a in ALL {
            for b in ALL {
                let m = conversion(a, b);
                let measured = (0..3).all(|p| {
                    let mut c = [0.0f32; 3];
                    c[p] = 1.0;
                    let t = apply(&m, c);
                    let top = t[0].max(t[1]).max(t[2]);
                    t.iter().all(|&v| v >= -top / 256.0)
                });
                assert_eq!(a.is_inside(b), measured, "{a:?} inside {b:?}");
            }
        }
        assert!(!Gamut::DisplayP3.is_inside(Gamut::AdobeRgb) && !Gamut::AdobeRgb.is_inside(Gamut::DisplayP3));
    }

    /// Every conversion keeps white white, the D50 one's included (Bradford
    /// adapts the whites), and a conversion there and back is the identity.
    /// The D65 spaces' matrices do not involve an adaptation at all.
    #[test]
    fn the_print_gamuts_convert_white_to_white_and_back() {
        for a in ALL {
            for b in ALL {
                let there = conversion(a, b);
                let back = conversion(b, a);
                for row in there.chunks(3) {
                    assert!(close(row.iter().sum(), 1.0, 2e-6), "{a:?} -> {b:?}: {there:?}");
                }
                let c = [0.3, 0.7, 0.1];
                let round = apply(&back, apply(&there, c));
                assert!(round.iter().zip(c).all(|(x, y)| close(*x, y, 2e-6)), "{a:?} -> {b:?}: {round:?}");
            }
        }
        // sRGB to Adobe RGB (1998), as its specification's matrices give it.
        let m = conversion(Gamut::Srgb, Gamut::AdobeRgb);
        for (got, want) in m.iter().zip([0.7152, 0.2848, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0412, 0.9588]) {
            assert!(close(*got, want, 2e-4), "{m:?}");
        }
    }
}
