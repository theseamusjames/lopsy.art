//! Previewing a print: the photo on screen as a printer and paper,
//! described by an ICC profile (`crate::icc`), would reproduce it, and
//! where it cannot. A screen-only view: it is drawn on the live frame and
//! never reaches an export (`engine/src/develop/mod.rs`, stage 10p).
//!
//! The transform is baked into a 3D table over the rendered image's
//! colours (linear Rec. 2020 with the sRGB curve, so the grid is closer in
//! the shadows, where the eye is), `GRID`³ points, each holding:
//!
//! - RGB: the colour the print would show, as linear Rec. 2020: the
//!   colour taken into the PCS, to the device through the chosen intent's
//!   table (`B2A0` or `B2A1`), and back through the colorimetric one
//!   (`A2B1`), then shown against the screen's white. With the paper white
//!   on, the result is taken from relative to absolute colorimetric (the
//!   medium's white, `wtpt`, is shown as the paper's colour); with the ink
//!   black on (implied by the paper white), the profile's darkest colour is
//!   shown as it is, and otherwise it is scaled to the screen's black.
//! - A: how far outside the printer's gamut the colour is, over 0..1,
//!   where above [`OUTSIDE`] is outside. From the profile's own gamut tag
//!   (`gamt`) where it has one, else from a round trip to the device and
//!   back through the colorimetric tables: the CIEDE2000 difference over
//!   twice [`ROUND_TRIP_LIMIT`].
//!
//! The GPU looks the table up with eight texel reads and trilinear weights
//! (`develop/print_preview.wgsl`); [`print_preview_reference`] is its CPU
//! reference, reading the table rounded to half floats as the texture
//! holds it.

use crate::colorimetry::{bradford_adaptation, mat_inverse, mat_mul, mat_vec, rgb_to_xyz_matrix, xy_to_xyz, Mat3, D65_XY, PCS_D50, REC2020_PRIMARIES_XY};
use crate::half::{f16_to_f32, f32_to_f16};
use crate::icc::{delta_e_2000, xyz_to_lab, Intent, Profile};
use crate::output::GAMUT_WARNING_GREY;
use crate::working_space::{luma, srgb_decode, srgb_encode, Gamut};

/// Grid points on each side of the table.
pub const GRID: usize = 33;

/// A round trip to the device and back that moves a colour by more than
/// this CIEDE2000 difference marks it outside the gamut. A colour inside
/// comes back within a table's interpolation error, typically under 1;
/// one outside comes back as the nearest colour the printer makes.
pub const ROUND_TRIP_LIMIT: f64 = 3.0;

/// The table's A above this is outside the gamut.
pub const OUTSIDE: f32 = 0.5;

/// The black of version 4's perceptual reference medium, PCS XYZ
/// (ICC.1:2010 6.3.4.3).
const V4_PERCEPTUAL_BLACK: [f64; 3] = [0.00336, 0.0034731, 0.00287];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PreviewOptions {
    pub intent: Intent,
    /// Show the paper's own white (absolute colorimetric); implies `ink_black`.
    pub paper_white: bool,
    /// Show the printer's darkest colour as it is, not scaled to the screen's black.
    pub ink_black: bool,
}

/// The baked table: `size`³ RGBA texels laid out as the texture holds
/// them, red fastest, then green, then blue: texel (r, g, b) at
/// `x = r + size·g`, `y = b`, in a texture `size²` wide and `size` high.
#[derive(Clone, Debug)]
pub struct PreviewTable {
    pub size: usize,
    pub texels: Vec<f32>,
    /// Whether A came from the profile's gamut tag rather than a round trip.
    pub gamut_from_tag: bool,
}

impl PreviewTable {
    pub fn width(&self) -> u32 {
        (self.size * self.size) as u32
    }

    pub fn height(&self) -> u32 {
        self.size as u32
    }
}

/// Linear Rec. 2020 (D65) to PCS XYZ (D50), adapted with Bradford.
pub fn rec2020_to_pcs() -> Mat3 {
    let d65 = xy_to_xyz(D65_XY.0, D65_XY.1);
    mat_mul(&bradford_adaptation(&d65, &PCS_D50), &rgb_to_xyz_matrix(&REC2020_PRIMARIES_XY, &d65))
}

/// The profile's darkest colour, as the luminance of PCS XYZ relative to
/// the medium: PCS black to the device and back through the colorimetric
/// tables, as the printer's black ink would be measured.
pub fn black_point(profile: &Profile) -> f64 {
    let device = profile.to_device([0.0; 3], Intent::RelativeColorimetric);
    profile.to_pcs(device, Intent::RelativeColorimetric)[1].clamp(0.0, 0.5)
}

/// What the print shows for PCS XYZ `xyz` (the rendered colour), as PCS
/// XYZ relative to the screen's white; and the gamut measure (A).
pub fn preview_colour(profile: &Profile, options: &PreviewOptions, black: f64, xyz: [f64; 3]) -> ([f64; 3], f64) {
    let into = if profile.uses_v4_perceptual_black(options.intent) {
        // Version 4's perceptual and saturation tables expect the reference
        // medium's black, not zero; the colorimetric table does not.
        std::array::from_fn(|i| V4_PERCEPTUAL_BLACK[i] + xyz[i] * (PCS_D50[i] - V4_PERCEPTUAL_BLACK[i]) / PCS_D50[i])
    } else {
        xyz
    };
    let device = profile.to_device(into, options.intent);
    let mut printed = profile.to_pcs(device, Intent::RelativeColorimetric);
    let round_trip = if options.intent == Intent::RelativeColorimetric {
        printed
    } else {
        profile.to_pcs(profile.to_device(xyz, Intent::RelativeColorimetric), Intent::RelativeColorimetric)
    };
    if options.paper_white {
        printed = std::array::from_fn(|i| printed[i] * profile.media_white[i] / PCS_D50[i]);
    } else if !options.ink_black && black > 0.0 {
        printed = std::array::from_fn(|i| (printed[i] - black * PCS_D50[i]) / (1.0 - black));
    }
    let measure = match profile.gamut_tag(xyz) {
        Some(v) => v,
        None => delta_e_2000(xyz_to_lab(xyz), xyz_to_lab(round_trip)) / (2.0 * ROUND_TRIP_LIMIT),
    };
    (printed, measure)
}

/// Bakes the preview of `profile` with `options` into a table. Refuses with
/// a sentence when the profile gives a colour that is not a number (a
/// table that should not have parsed).
pub fn bake(profile: &Profile, options: &PreviewOptions) -> Result<PreviewTable, String> {
    let to_pcs = rec2020_to_pcs();
    let from_pcs = mat_inverse(&to_pcs);
    let black = black_point(profile);
    let n = GRID;
    let mut texels = Vec::new();
    texels.try_reserve_exact(n * n * n * 4).map_err(|_| "There is not enough memory to preview the print.".to_string())?;
    let node = |i: usize| srgb_decode(i as f32 / (n - 1) as f32) as f64;
    for b in 0..n {
        for g in 0..n {
            for r in 0..n {
                let rgb = [node(r), node(g), node(b)];
                let (printed, measure) = preview_colour(profile, options, black, mat_vec(&to_pcs, &rgb));
                let out = mat_vec(&from_pcs, &printed);
                if !(out.iter().all(|v| v.is_finite()) && measure.is_finite()) {
                    return Err("The profile gives colours that are not numbers, so it cannot preview a print.".to_string());
                }
                texels.extend_from_slice(&[out[0] as f32, out[1] as f32, out[2] as f32, measure.clamp(0.0, 1.0) as f32]);
            }
        }
    }
    Ok(PreviewTable { size: n, texels, gamut_from_tag: profile.has_gamut_tag() })
}

/// The table's texels as the half-float texture holds them.
fn texel_half(table: &PreviewTable, x: usize, y: usize) -> [f32; 4] {
    let at = (y * table.size * table.size + x) * 4;
    std::array::from_fn(|k| f16_to_f32(f32_to_f16(table.texels[at + k])))
}

/// One pixel through the table (`develop/print_preview.wgsl`'s CPU
/// reference): the SDR roll-off (luminance above white scaled to white),
/// clamped to 0..1, the sRGB curve, then the table trilinearly. With
/// `warn`, a colour outside the gamut is the gamut warning's grey.
pub fn preview_pixel(table: &PreviewTable, warn: bool, c: [f32; 3]) -> [f32; 3] {
    let w = luma(Gamut::Rec2020);
    let y = w[0] * c[0] + w[1] * c[1] + w[2] * c[2];
    let mut c = c;
    if y > 1.0 {
        c = c.map(|v| v * (1.0 / y));
    }
    let n = table.size;
    let top = (n - 1) as f32;
    let mut base = [0usize; 3];
    let mut f = [0f32; 3];
    for k in 0..3 {
        let p = srgb_encode(c[k].clamp(0.0, 1.0)) * top;
        let i = p.floor().min(top - 1.0).max(0.0);
        base[k] = i as usize;
        f[k] = p - i;
    }
    let mut out = [0f32; 4];
    for corner in 0..8 {
        let (ur, ug, ub) = (corner & 1, (corner >> 1) & 1, (corner >> 2) & 1);
        let weight = (if ur == 1 { f[0] } else { 1.0 - f[0] }) * (if ug == 1 { f[1] } else { 1.0 - f[1] }) * (if ub == 1 { f[2] } else { 1.0 - f[2] });
        let t = texel_half(table, base[0] + ur + n * (base[1] + ug), base[2] + ub);
        for k in 0..4 {
            out[k] += weight * t[k];
        }
    }
    if warn && out[3] > OUTSIDE {
        return [GAMUT_WARNING_GREY; 3];
    }
    [out[0], out[1], out[2]]
}

/// The preview over straight-alpha RGBA rendered linear Rec. 2020, alpha kept.
pub fn print_preview_reference(rgba: &[f32], table: &PreviewTable, warn: bool) -> Vec<f32> {
    let mut out = rgba.to_vec();
    for px in out.chunks_exact_mut(4) {
        let c = preview_pixel(table, warn, [px[0], px[1], px[2]]);
        px[..3].copy_from_slice(&c);
    }
    out
}
