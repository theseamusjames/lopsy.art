//! The develop chain's working space: linear Rec. 2020 (D65), float, with
//! nothing clamped. This module holds the colour spaces the chain converts
//! between, their conversion matrices, and the CPU references of the two
//! conversions that are not tone or output: the input step that brings a
//! photo that is not RAW into the working space, and the display encoding
//! the stages written for sRGB-encoded values run in
//! (`engine/src/develop/working_space.rs` is the GPU side).
//!
//! Every matrix here is derived from the spaces' primaries and white point
//! in f64, so the CPU references and the shaders' uniforms share one source
//! and no table of rounded constants can drift from another.

/// An RGB colour space the develop chain reads from or writes to. Each is
/// defined by its primaries and white: D65 for all but ROMM RGB, whose
/// white is D50 (a conversion to or from it adapts the white with Bradford,
/// as an ICC profile's connection space does).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Gamut {
    Srgb,
    DisplayP3,
    Rec2020,
    /// Adobe RGB (1998)'s primaries (`ColorSpace::AdobeRgbCompatible`).
    AdobeRgb,
    /// ROMM RGB, known as ProPhoto RGB (`ColorSpace::Romm`).
    Romm,
}

impl Gamut {
    /// Every gamut, in declaration order (`as usize` indexes it).
    const ALL: [Gamut; 5] = [Gamut::Srgb, Gamut::DisplayP3, Gamut::Rec2020, Gamut::AdobeRgb, Gamut::Romm];
    const COUNT: usize = Self::ALL.len();

    /// The CIE xy chromaticities of red, green and blue
    /// (`crate::colorimetry`'s, which the export profiles are built from).
    const fn primaries(self) -> [[f64; 2]; 3] {
        match self {
            Gamut::Srgb => [[0.640, 0.330], [0.300, 0.600], [0.150, 0.060]],
            Gamut::DisplayP3 => [[0.680, 0.320], [0.265, 0.690], [0.150, 0.060]],
            Gamut::Rec2020 => [[0.708, 0.292], [0.170, 0.797], [0.131, 0.046]],
            Gamut::AdobeRgb => [[0.640, 0.330], [0.210, 0.710], [0.150, 0.060]],
            Gamut::Romm => [[0.7347, 0.2653], [0.1596, 0.8404], [0.0366, 0.0001]],
        }
    }

    /// The white's xy chromaticity.
    const fn white(self) -> [f64; 2] {
        match self {
            Gamut::Romm => D50,
            _ => D65,
        }
    }

    /// Whether every colour of `self` is inside `other`. sRGB is inside
    /// every other; Display P3 and Adobe RGB each reach outside the other
    /// (P3's red, Adobe RGB's green); both are inside Rec. 2020, and
    /// Rec. 2020 inside ROMM RGB. Display P3's red is outside Rec. 2020 by
    /// 0.12% of a channel, and Rec. 2020's red outside ROMM RGB by 0.28% of
    /// its largest, both under the gamut warning's margin (1/256), which
    /// counts as inside
    /// (`containment_follows_the_primaries` measures each).
    pub const fn is_inside(self, other: Gamut) -> bool {
        use Gamut::*;
        matches!(
            (self, other),
            (Srgb, _)
                | (DisplayP3, DisplayP3 | Rec2020 | Romm)
                | (AdobeRgb, AdobeRgb | Rec2020 | Romm)
                | (Rec2020, Rec2020 | Romm)
                | (Romm, Romm)
        )
    }
}

/// The D65 white point's xy chromaticity.
const D65: [f64; 2] = [0.3127, 0.3290];

/// The D50 white point's xy chromaticity, as ROMM RGB defines it
/// (`crate::colorimetry::D50_XY`, the ICC connection space's white).
const D50: [f64; 2] = [crate::colorimetry::D50_XY.0, crate::colorimetry::D50_XY.1];

fn xy_to_xyz([x, y]: [f64; 2]) -> [f64; 3] {
    [x / y, 1.0, (1.0 - x - y) / y]
}

type M3 = [[f64; 3]; 3];

fn mul(a: &M3, b: &M3) -> M3 {
    let mut out = [[0.0; 3]; 3];
    for (r, row) in out.iter_mut().enumerate() {
        for (c, v) in row.iter_mut().enumerate() {
            *v = (0..3).map(|k| a[r][k] * b[k][c]).sum();
        }
    }
    out
}

fn invert(m: &M3) -> M3 {
    let c00 = m[1][1] * m[2][2] - m[1][2] * m[2][1];
    let c01 = m[1][2] * m[2][0] - m[1][0] * m[2][2];
    let c02 = m[1][0] * m[2][1] - m[1][1] * m[2][0];
    let det = m[0][0] * c00 + m[0][1] * c01 + m[0][2] * c02;
    let inv = [
        [c00, m[0][2] * m[2][1] - m[0][1] * m[2][2], m[0][1] * m[1][2] - m[0][2] * m[1][1]],
        [c01, m[0][0] * m[2][2] - m[0][2] * m[2][0], m[0][2] * m[1][0] - m[0][0] * m[1][2]],
        [c02, m[0][1] * m[2][0] - m[0][0] * m[2][1], m[0][0] * m[1][1] - m[0][1] * m[1][0]],
    ];
    inv.map(|row| row.map(|v| v / det))
}

/// Linear RGB in `gamut` to CIE XYZ relative to its own white, at Y = 1.
fn rgb_to_xyz(gamut: Gamut) -> M3 {
    let p = gamut.primaries().map(xy_to_xyz);
    // Columns are the primaries' XYZ, each scaled so that they add up to white.
    let columns: M3 = [[p[0][0], p[1][0], p[2][0]], [p[0][1], p[1][1], p[2][1]], [p[0][2], p[1][2], p[2][2]]];
    let w = xy_to_xyz(gamut.white());
    let inv = invert(&columns);
    let s: [f64; 3] = std::array::from_fn(|r| (0..3).map(|k| inv[r][k] * w[k]).sum());
    columns.map(|row| [row[0] * s[0], row[1] * s[1], row[2] * s[2]])
}

/// The matrix that takes linear RGB in `from` to linear RGB in `to`,
/// row-major. White maps to white, so each row sums to 1. Between two
/// whites the XYZ is adapted with Bradford (`colorimetry::bradford_adaptation`);
/// between spaces that share one nothing is added, so their matrices are
/// the ones they have always been.
pub fn conversion(from: Gamut, to: Gamut) -> [f32; 9] {
    // Built once per pair: the per-pixel references (the output step, the
    // exposure match's 18 renders) ask for it at every pixel.
    static TABLE: std::sync::OnceLock<[[[f32; 9]; Gamut::COUNT]; Gamut::COUNT]> = std::sync::OnceLock::new();
    TABLE.get_or_init(|| Gamut::ALL.map(|f| Gamut::ALL.map(|t| build_conversion(f, t))))[from as usize][to as usize]
}

fn build_conversion(from: Gamut, to: Gamut) -> [f32; 9] {
    let to_xyz = if from.white() == to.white() {
        rgb_to_xyz(from)
    } else {
        let adapt = crate::colorimetry::bradford_adaptation(&xy_to_xyz(from.white()), &xy_to_xyz(to.white()));
        mul(&adapt, &rgb_to_xyz(from))
    };
    let m = mul(&invert(&rgb_to_xyz(to)), &to_xyz);
    [m[0][0], m[0][1], m[0][2], m[1][0], m[1][1], m[1][2], m[2][0], m[2][1], m[2][2]].map(|v| v as f32)
}

/// The weights that give luminance (CIE Y) from linear RGB in `gamut`.
/// Rec. 2020's are about (0.2627, 0.6780, 0.0593); sRGB's are Rec. 709's.
pub fn luma(gamut: Gamut) -> [f32; 3] {
    static TABLE: std::sync::OnceLock<[[f32; 3]; Gamut::COUNT]> = std::sync::OnceLock::new();
    TABLE.get_or_init(|| Gamut::ALL.map(|g| rgb_to_xyz(g)[1].map(|v| v as f32)))[gamut as usize]
}

/// `m` (row-major) times `rgb`.
pub fn apply(m: &[f32; 9], [r, g, b]: [f32; 3]) -> [f32; 3] {
    [
        m[0] * r + m[1] * g + m[2] * b,
        m[3] * r + m[4] * g + m[5] * b,
        m[6] * r + m[7] * g + m[8] * b,
    ]
}

/// The sRGB transfer curve (encoding), extended to every real value: odd
/// about 0, and the same formula above 1, so negative and above-white values
/// survive an encode and a decode.
pub fn srgb_encode(v: f32) -> f32 {
    let a = v.abs();
    let e = if a <= 0.0031308 { a * 12.92 } else { 1.055 * a.powf(1.0 / 2.4) - 0.055 };
    e.copysign(v)
}

/// The inverse of [`srgb_encode`].
pub fn srgb_decode(e: f32) -> f32 {
    let a = e.abs();
    let v = if a <= 0.04045 { a / 12.92 } else { ((a + 0.055) / 1.055).powf(2.4) };
    v.copysign(e)
}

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

    /// The cached tables are indexed by `as usize`: `ALL` must be in
    /// declaration order, and each entry what building it gives.
    #[test]
    fn the_cached_matrices_are_the_built_ones() {
        for (i, &g) in Gamut::ALL.iter().enumerate() {
            assert_eq!(g as usize, i);
            assert_eq!(luma(g), rgb_to_xyz(g)[1].map(|v| v as f32));
            for &t in &Gamut::ALL {
                assert_eq!(conversion(g, t), build_conversion(g, t), "{g:?} → {t:?}");
            }
        }
    }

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
