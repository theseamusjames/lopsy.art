//! The RGB colour spaces the engine reads, develops and writes, as numbers:
//! primaries, white point and transfer curve, and the matrices between
//! them. The develop chain's spaces ([`Gamut`], [`conversion`], [`luma`],
//! the extended sRGB curve), the ICC profiles (`export`) and the pixel
//! conversion (`space_convert`) are all built from these, so a file's
//! pixels and its profile cannot disagree, and the CPU references and the
//! shaders' uniforms share one source. Matrices are worked in f64 as
//! [`Mat3`] and handed on as f32 [`RowMat3`].

use crate::color::ColorSpace;

pub type Mat3 = [[f64; 3]; 3];

/// CIE chromaticities of the D65 white point (x, y).
pub const D65_XY: (f64, f64) = (0.3127, 0.3290);

/// The ICC profile connection space illuminant (D50), exactly as its
/// s15Fixed16 encoding in a profile header (0xF6D6, 0x10000, 0xD32D).
pub const PCS_D50: [f64; 3] = [63190.0 / 65536.0, 1.0, 54061.0 / 65536.0];

/// Bradford cone response matrix, which ICC prescribes for adapting
/// colorants to the D50 connection space.
pub const BRADFORD: Mat3 = [
    [0.8951, 0.2664, -0.1614],
    [-0.7502, 1.7135, 0.0367],
    [0.0389, -0.0685, 1.0296],
];

/// sRGB (and Rec. 709) primaries as CIE chromaticities: red, green, blue.
pub const SRGB_PRIMARIES_XY: [(f64, f64); 3] = [(0.640, 0.330), (0.300, 0.600), (0.150, 0.060)];

/// Display P3 primaries as CIE chromaticities: red, green, blue.
pub const P3_PRIMARIES_XY: [(f64, f64); 3] = [(0.680, 0.320), (0.265, 0.690), (0.150, 0.060)];

/// Rec. 2020 primaries as CIE chromaticities: red, green, blue.
pub const REC2020_PRIMARIES_XY: [(f64, f64); 3] = [(0.708, 0.292), (0.170, 0.797), (0.131, 0.046)];

/// Adobe RGB (1998)'s primaries as CIE chromaticities: red, green, blue.
/// Its white is D65.
pub const ADOBE_RGB_PRIMARIES_XY: [(f64, f64); 3] = [(0.640, 0.330), (0.210, 0.710), (0.150, 0.060)];

/// ROMM RGB's (ProPhoto RGB's) primaries as CIE chromaticities: red, green,
/// blue (ISO 22028-2). Its white is D50 ([`D50_XY`]).
pub const ROMM_PRIMARIES_XY: [(f64, f64); 3] = [(0.7347, 0.2653), (0.1596, 0.8404), (0.0366, 0.0001)];

/// CIE chromaticities of the D50 white point as ROMM RGB defines it: the
/// ICC connection space's white ([`PCS_D50`], X 0.9642, Z 0.8249), so that
/// a ROMM RGB profile's colorants need no adaptation.
pub const D50_XY: (f64, f64) = (
    PCS_D50[0] / (PCS_D50[0] + PCS_D50[1] + PCS_D50[2]),
    PCS_D50[1] / (PCS_D50[0] + PCS_D50[1] + PCS_D50[2]),
);

/// Adobe RGB (1998)'s curve: a pure power of 563/256 (about 2.2), the
/// value its specification gives as an exact 8.8 fixed-point number.
pub const ADOBE_RGB_GAMMA: f64 = 563.0 / 256.0;

/// ROMM RGB's curve: a power of 1.8, linear (16·v) below 1/512 of linear
/// light, where the two meet exactly at 1/32 encoded.
pub const ROMM_GAMMA: f64 = 1.8;
pub const ROMM_TOE: f64 = 1.0 / 512.0;
pub const ROMM_TOE_SLOPE: f64 = 16.0;

/// The constants of the BT.709 / BT.2020 OETF at full precision, the
/// values that make its two segments meet (BT.2020 table 4, H.273).
pub const BT709_ALPHA: f64 = 1.099_296_826_809_44;
pub const BT709_BETA: f64 = 0.018_053_968_510_807;

/// How a space's numbers encode linear light.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Transfer {
    /// The piecewise sRGB curve, which Display P3 shares.
    Srgb,
    /// The BT.709 OETF, which BT.2020 uses unchanged. Rec. 2020 files are
    /// encoded with it because it has an exact ICC parametric form and a
    /// cICP code point.
    Bt709,
    Linear,
    /// Adobe RGB (1998)'s pure power, [`ADOBE_RGB_GAMMA`].
    AdobeRgbGamma,
    /// ROMM RGB's power of 1.8 with its linear toe ([`ROMM_GAMMA`]).
    Romm,
}

impl Transfer {
    /// Encoded value (0..1) to linear light.
    pub fn to_linear(self, v: f64) -> f64 {
        match self {
            Transfer::Srgb => {
                if v <= 0.04045 {
                    v / 12.92
                } else {
                    ((v + 0.055) / 1.055).powf(2.4)
                }
            }
            Transfer::Bt709 => {
                if v < 4.5 * BT709_BETA {
                    v / 4.5
                } else {
                    ((v + (BT709_ALPHA - 1.0)) / BT709_ALPHA).powf(1.0 / 0.45)
                }
            }
            Transfer::Linear => v,
            Transfer::AdobeRgbGamma => v.max(0.0).powf(ADOBE_RGB_GAMMA),
            Transfer::Romm => {
                if v < ROMM_TOE * ROMM_TOE_SLOPE {
                    v / ROMM_TOE_SLOPE
                } else {
                    v.powf(ROMM_GAMMA)
                }
            }
        }
    }

    /// Linear light to encoded value. The inverse of `to_linear`.
    pub fn from_linear(self, l: f64) -> f64 {
        match self {
            Transfer::Srgb => {
                if l <= 0.0031308 {
                    l * 12.92
                } else {
                    1.055 * l.powf(1.0 / 2.4) - 0.055
                }
            }
            Transfer::Bt709 => {
                if l < BT709_BETA {
                    4.5 * l
                } else {
                    BT709_ALPHA * l.powf(0.45) - (BT709_ALPHA - 1.0)
                }
            }
            Transfer::Linear => l,
            Transfer::AdobeRgbGamma => l.max(0.0).powf(1.0 / ADOBE_RGB_GAMMA),
            Transfer::Romm => {
                if l < ROMM_TOE {
                    ROMM_TOE_SLOPE * l
                } else {
                    l.powf(1.0 / ROMM_GAMMA)
                }
            }
        }
    }

    /// The curve as ICC `parametricCurveType` function 3: linear =
    /// (a·v + b)^g for v ≥ d, else c·v. Returns [g, a, b, c, d].
    pub fn icc_parametric(self) -> [f64; 5] {
        match self {
            Transfer::Srgb => [2.4, 1.0 / 1.055, 0.055 / 1.055, 1.0 / 12.92, 0.04045],
            Transfer::Bt709 => [
                1.0 / 0.45,
                1.0 / BT709_ALPHA,
                (BT709_ALPHA - 1.0) / BT709_ALPHA,
                1.0 / 4.5,
                4.5 * BT709_BETA,
            ],
            // A function-3 curve with c = a = 1, b = 0 and g = 1 is the identity.
            Transfer::Linear => [1.0, 1.0, 0.0, 1.0, 0.0],
            // A pure power: the linear segment is never taken (d = 0).
            Transfer::AdobeRgbGamma => [ADOBE_RGB_GAMMA, 1.0, 0.0, 1.0, 0.0],
            Transfer::Romm => [ROMM_GAMMA, 1.0, 0.0, 1.0 / ROMM_TOE_SLOPE, ROMM_TOE * ROMM_TOE_SLOPE],
        }
    }
}

/// An RGB colour space as the numbers that define it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RgbSpace {
    pub primaries: [(f64, f64); 3],
    pub white: (f64, f64),
    pub transfer: Transfer,
}

/// The definition of each colour space an export can be written in.
pub fn rgb_space(color_space: ColorSpace) -> RgbSpace {
    let (primaries, transfer) = match color_space {
        ColorSpace::Srgb => (SRGB_PRIMARIES_XY, Transfer::Srgb),
        ColorSpace::LinearSrgb => (SRGB_PRIMARIES_XY, Transfer::Linear),
        ColorSpace::DisplayP3 => (P3_PRIMARIES_XY, Transfer::Srgb),
        ColorSpace::Rec2020 => (REC2020_PRIMARIES_XY, Transfer::Bt709),
        ColorSpace::AdobeRgbCompatible => (ADOBE_RGB_PRIMARIES_XY, Transfer::AdobeRgbGamma),
        ColorSpace::Romm => (ROMM_PRIMARIES_XY, Transfer::Romm),
    };
    let white = if color_space == ColorSpace::Romm { D50_XY } else { D65_XY };
    RgbSpace { primaries, white, transfer }
}

pub fn xy_to_xyz(x: f64, y: f64) -> [f64; 3] {
    [x / y, 1.0, (1.0 - x - y) / y]
}

pub fn mat_mul(a: &Mat3, b: &Mat3) -> Mat3 {
    let mut out = [[0.0; 3]; 3];
    for (i, row) in out.iter_mut().enumerate() {
        for (j, cell) in row.iter_mut().enumerate() {
            *cell = (0..3).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    out
}

pub fn mat_vec(m: &Mat3, v: &[f64; 3]) -> [f64; 3] {
    [
        m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
        m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
        m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
    ]
}

pub fn mat_inverse(m: &Mat3) -> Mat3 {
    let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    let inv_det = 1.0 / det;
    [
        [
            (m[1][1] * m[2][2] - m[1][2] * m[2][1]) * inv_det,
            (m[0][2] * m[2][1] - m[0][1] * m[2][2]) * inv_det,
            (m[0][1] * m[1][2] - m[0][2] * m[1][1]) * inv_det,
        ],
        [
            (m[1][2] * m[2][0] - m[1][0] * m[2][2]) * inv_det,
            (m[0][0] * m[2][2] - m[0][2] * m[2][0]) * inv_det,
            (m[0][2] * m[1][0] - m[0][0] * m[1][2]) * inv_det,
        ],
        [
            (m[1][0] * m[2][1] - m[1][1] * m[2][0]) * inv_det,
            (m[0][1] * m[2][0] - m[0][0] * m[2][1]) * inv_det,
            (m[0][0] * m[1][1] - m[0][1] * m[1][0]) * inv_det,
        ],
    ]
}

/// Bradford chromatic adaptation matrix taking colours from `src_white` to
/// `dst_white` (both XYZ with Y = 1).
pub fn bradford_adaptation(src_white: &[f64; 3], dst_white: &[f64; 3]) -> Mat3 {
    let cone_src = mat_vec(&BRADFORD, src_white);
    let cone_dst = mat_vec(&BRADFORD, dst_white);
    let scale = [
        [cone_dst[0] / cone_src[0], 0.0, 0.0],
        [0.0, cone_dst[1] / cone_src[1], 0.0],
        [0.0, 0.0, cone_dst[2] / cone_src[2]],
    ];
    mat_mul(&mat_inverse(&BRADFORD), &mat_mul(&scale, &BRADFORD))
}

/// Linear RGB to XYZ (the columns are the colorants) for the given
/// primaries and white point, relative to that white point.
pub fn rgb_to_xyz_matrix(primaries_xy: &[(f64, f64); 3], white_xyz: &[f64; 3]) -> Mat3 {
    let p: Vec<[f64; 3]> = primaries_xy.iter().map(|&(x, y)| xy_to_xyz(x, y)).collect();
    let m = [
        [p[0][0], p[1][0], p[2][0]],
        [p[0][1], p[1][1], p[2][1]],
        [p[0][2], p[1][2], p[2][2]],
    ];
    let s = mat_vec(&mat_inverse(&m), white_xyz);
    [
        [m[0][0] * s[0], m[0][1] * s[1], m[0][2] * s[2]],
        [m[1][0] * s[0], m[1][1] * s[1], m[1][2] * s[2]],
        [m[2][0] * s[0], m[2][1] * s[1], m[2][2] * s[2]],
    ]
}

/// A space's colorants adapted to the D50 connection space, and the
/// adaptation used (the profile's `chad` tag).
pub fn pcs_colorants(space: &RgbSpace) -> (Mat3, Mat3) {
    let white = xy_to_xyz(space.white.0, space.white.1);
    let chad = bradford_adaptation(&white, &PCS_D50);
    let m = rgb_to_xyz_matrix(&space.primaries, &white);
    (mat_mul(&chad, &m), chad)
}

/// Linear RGB in `from` to linear RGB in `to`, through XYZ. Spaces with
/// different white points are adapted with Bradford.
pub fn rgb_to_rgb_matrix(from: &RgbSpace, to: &RgbSpace) -> Mat3 {
    let from_white = xy_to_xyz(from.white.0, from.white.1);
    let to_white = xy_to_xyz(to.white.0, to.white.1);
    let from_xyz = rgb_to_xyz_matrix(&from.primaries, &from_white);
    let to_rgb = mat_inverse(&rgb_to_xyz_matrix(&to.primaries, &to_white));
    let adapt = bradford_adaptation(&from_white, &to_white);
    mat_mul(&to_rgb, &mat_mul(&adapt, &from_xyz))
}

/// A 3×3 matrix as the engine passes it to shaders and per-pixel code: f32,
/// row-major, nine values. [`Mat3`] is the f64 one the maths is done in;
/// the two convert with `From`, so no matrix is laid out by hand.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RowMat3(pub [f32; 9]);

impl From<&Mat3> for RowMat3 {
    /// Each entry rounded to f32.
    fn from(m: &Mat3) -> Self {
        RowMat3([m[0][0], m[0][1], m[0][2], m[1][0], m[1][1], m[1][2], m[2][0], m[2][1], m[2][2]].map(|v| v as f32))
    }
}

impl From<RowMat3> for Mat3 {
    fn from(RowMat3(m): RowMat3) -> Self {
        [[m[0], m[1], m[2]], [m[3], m[4], m[5]], [m[6], m[7], m[8]]].map(|row| row.map(f64::from))
    }
}

/// Rec. 709 (and sRGB) luminance weights as the standard rounds them; the
/// CPU code that has always used those numbers uses these, and [`luma`]
/// gives the exact ones from the primaries.
pub const REC709_LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

/// Rec. 709 luminance of `[r, g, b]` with [`REC709_LUMA`].
pub fn rec709_luma([r, g, b]: [f32; 3]) -> f32 {
    REC709_LUMA[0] * r + REC709_LUMA[1] * g + REC709_LUMA[2] * b
}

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

    /// The CIE xy chromaticities of red, green and blue, as the export
    /// profiles are built from them.
    pub const fn primaries(self) -> [(f64, f64); 3] {
        match self {
            Gamut::Srgb => SRGB_PRIMARIES_XY,
            Gamut::DisplayP3 => P3_PRIMARIES_XY,
            Gamut::Rec2020 => REC2020_PRIMARIES_XY,
            Gamut::AdobeRgb => ADOBE_RGB_PRIMARIES_XY,
            Gamut::Romm => ROMM_PRIMARIES_XY,
        }
    }

    /// The white's xy chromaticity: D65, or D50 for ROMM RGB.
    pub const fn white(self) -> (f64, f64) {
        match self {
            Gamut::Romm => D50_XY,
            _ => D65_XY,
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

/// Linear RGB in `gamut` to CIE XYZ relative to its own white, at Y = 1.
fn rgb_to_xyz(gamut: Gamut) -> Mat3 {
    let (x, y) = gamut.white();
    rgb_to_xyz_matrix(&gamut.primaries(), &xy_to_xyz(x, y))
}

/// The matrix that takes linear RGB in `from` to linear RGB in `to`,
/// row-major. White maps to white, so each row sums to 1. Between two
/// whites the XYZ is adapted with Bradford ([`bradford_adaptation`]);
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
        let (fw, tw) = (from.white(), to.white());
        let adapt = bradford_adaptation(&xy_to_xyz(fw.0, fw.1), &xy_to_xyz(tw.0, tw.1));
        mat_mul(&adapt, &rgb_to_xyz(from))
    };
    RowMat3::from(&mat_mul(&mat_inverse(&rgb_to_xyz(to)), &to_xyz)).0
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

    #[test]
    fn row_matrices_round_trip() {
        let m = rgb_to_xyz(Gamut::Rec2020);
        let row = RowMat3::from(&m);
        assert_eq!(RowMat3::from(&Mat3::from(row)), row);
        assert_eq!(row.0[1], m[0][1] as f32);
    }

    #[test]
    fn transfers_invert() {
        for t in [Transfer::Srgb, Transfer::Bt709, Transfer::Linear, Transfer::AdobeRgbGamma, Transfer::Romm] {
            for i in 0..=1000 {
                let v = i as f64 / 1000.0;
                assert!((t.from_linear(t.to_linear(v)) - v).abs() < 1e-12, "{t:?} at {v}");
            }
        }
    }

    /// The parametric form reproduces each curve.
    #[test]
    fn parametric_curves_match_the_transfers() {
        for t in [Transfer::Srgb, Transfer::Bt709, Transfer::Linear, Transfer::AdobeRgbGamma, Transfer::Romm] {
            let [g, a, b, c, d] = t.icc_parametric();
            for i in 0..=1000 {
                let v = i as f64 / 1000.0;
                let y = if v >= d { (a * v + b).powf(g) } else { c * v };
                assert!((y - t.to_linear(v)).abs() < 1e-9, "{t:?} at {v}: {y}");
            }
        }
    }

    /// ROMM's segments meet exactly: 16 · 2⁻⁹ = (2⁻⁹)^(1 / 1.8) = 2⁻⁵.
    #[test]
    fn romm_is_continuous() {
        let lin = ROMM_TOE_SLOPE * ROMM_TOE;
        assert_eq!(lin, 1.0 / 32.0);
        assert!((ROMM_TOE.powf(1.0 / ROMM_GAMMA) - lin).abs() < 1e-15);
        assert!((Transfer::Romm.from_linear(0.18) - 0.18f64.powf(1.0 / 1.8)).abs() < 1e-15);
    }

    /// The well-known Adobe RGB (1998) matrices: linear RGB to XYZ (D65), as
    /// its specification gives them to four places, and ROMM RGB to XYZ
    /// (D50) as ISO 22028-2 gives it.
    #[test]
    fn the_print_spaces_have_their_published_matrices() {
        let a = rgb_space(ColorSpace::AdobeRgbCompatible);
        let m = rgb_to_xyz_matrix(&a.primaries, &xy_to_xyz(a.white.0, a.white.1));
        let want = [[0.5767, 0.1856, 0.1882], [0.2974, 0.6273, 0.0753], [0.0270, 0.0707, 0.9911]];
        for (r, row) in m.iter().enumerate() {
            for (c, v) in row.iter().enumerate() {
                assert!((v - want[r][c]).abs() < 3e-4, "Adobe RGB [{r}][{c}] = {v}");
            }
        }
        let p = rgb_space(ColorSpace::Romm);
        assert_eq!(p.white, D50_XY);
        let m = rgb_to_xyz_matrix(&p.primaries, &xy_to_xyz(p.white.0, p.white.1));
        let want = [[0.7977, 0.1352, 0.0313], [0.2880, 0.7119, 0.0001], [0.0, 0.0, 0.8249]];
        for (r, row) in m.iter().enumerate() {
            for (c, v) in row.iter().enumerate() {
                assert!((v - want[r][c]).abs() < 2e-4, "ROMM [{r}][{c}] = {v}");
            }
        }
    }

    /// BT.709's segments meet: the constants are the full-precision ones.
    #[test]
    fn bt709_is_continuous() {
        let lin = 4.5 * BT709_BETA;
        let pow = BT709_ALPHA * BT709_BETA.powf(0.45) - (BT709_ALPHA - 1.0);
        assert!((lin - pow).abs() < 1e-12);
    }

    /// The well-known linear sRGB → Display P3 matrix (CSS Color 4).
    #[test]
    fn srgb_to_p3_matrix_is_the_published_one() {
        let m = rgb_to_rgb_matrix(&rgb_space(ColorSpace::Srgb), &rgb_space(ColorSpace::DisplayP3));
        let expected = [
            [0.822_461_969, 0.177_538_031, 0.0],
            [0.033_194_199, 0.966_805_801, 0.0],
            [0.017_082_631, 0.072_397_440, 0.910_519_929],
        ];
        for i in 0..3 {
            for j in 0..3 {
                assert!((m[i][j] - expected[i][j]).abs() < 1e-4, "[{i}][{j}] = {}", m[i][j]);
            }
        }
    }

    /// The well-known linear sRGB → Rec. 2020 matrix (BT.2087).
    #[test]
    fn srgb_to_rec2020_matrix_is_the_published_one() {
        let m = rgb_to_rgb_matrix(&rgb_space(ColorSpace::Srgb), &rgb_space(ColorSpace::Rec2020));
        let expected = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0114], [0.0164, 0.0880, 0.8956]];
        for i in 0..3 {
            for j in 0..3 {
                assert!((m[i][j] - expected[i][j]).abs() < 1e-3, "[{i}][{j}] = {}", m[i][j]);
            }
        }
    }
}
