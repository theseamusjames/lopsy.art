//! SYNTHETIC ICC profiles, written by the tests themselves from the ICC
//! specification's layouts. They describe no real printer or paper: each
//! is an invented device whose gamut is known exactly, so a test can say
//! which colours it holds. Never use them as real profiles.
//!
//! The invented printer: device RGB is sRGB-encoded; what it prints is that
//! colour with its chroma halved about its own luminance (`SATURATION`),
//! its black lifted to `INK_BLACK` (the darkest colour it makes, relative to
//! the paper), on a paper whose white is `PAPER_WHITE`. So a colour is
//! inside its gamut exactly when halving the chroma of some sRGB colour
//! gives it, at a luminance from `INK_BLACK` up. The perceptual tables
//! bring a colour in by keeping the device's halving rather than undoing it.
//!
//! Also used by `engine/tests/render.rs` (through `#[path]`) and to write
//! the e2e fixture `apps/photonamous/e2e/fixtures/synthetic-print.icc`.
#![allow(dead_code)]

use lopsy_core::colorimetry::{bradford_adaptation, mat_inverse, mat_mul, mat_vec, rgb_to_xyz_matrix, xy_to_xyz, Mat3, D65_XY, PCS_D50, SRGB_PRIMARIES_XY};
use lopsy_core::icc::{lab_to_xyz, xyz_to_lab};

pub const SATURATION: f64 = 0.5;
pub const INK_BLACK: f64 = 0.02;
pub const PAPER_WHITE: [f64; 3] = [0.90, 0.93, 0.72];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tables {
    /// `mft2` (lut16Type) tables in a version 2 profile.
    Lut16,
    /// `mAB ` and `mBA ` tables in a version 4 profile.
    V4,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Device {
    Rgb,
    Cmyk,
}

/// Grid points of the A2B and B2A tables.
pub const GRID: usize = 17;

fn srgb_to_pcs() -> Mat3 {
    let d65 = xy_to_xyz(D65_XY.0, D65_XY.1);
    mat_mul(&bradford_adaptation(&d65, &PCS_D50), &rgb_to_xyz_matrix(&SRGB_PRIMARIES_XY, &d65))
}

fn decode(e: f64) -> f64 {
    if e <= 0.04045 {
        e / 12.92
    } else {
        ((e + 0.055) / 1.055).powf(2.4)
    }
}

fn encode(v: f64) -> f64 {
    if v <= 0.0031308 {
        v * 12.92
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

const LUMA: [f64; 3] = [0.2126, 0.7152, 0.0722];

/// What the invented printer prints for device RGB, as PCS XYZ relative to the paper.
pub fn printed(device: [f64; 3]) -> [f64; 3] {
    let lin = device.map(decode);
    let y = LUMA[0] * lin[0] + LUMA[1] * lin[1] + LUMA[2] * lin[2];
    let desat = lin.map(|v| y + SATURATION * (v - y));
    let lifted = desat.map(|v| INK_BLACK + (1.0 - INK_BLACK) * v);
    mat_vec(&srgb_to_pcs(), &lifted)
}

/// Device RGB for PCS XYZ, unclamped: inside the gamut exactly when every value is in 0..1.
pub fn device_for(xyz: [f64; 3], perceptual: bool) -> [f64; 3] {
    let lifted = mat_vec(&mat_inverse(&srgb_to_pcs()), &xyz);
    let desat = lifted.map(|v| (v - INK_BLACK) / (1.0 - INK_BLACK));
    let y = LUMA[0] * desat[0] + LUMA[1] * desat[1] + LUMA[2] * desat[2];
    let undo = if perceptual { 1.0 } else { 1.0 / SATURATION };
    desat.map(|v| y + undo * (v - y))
}

/// Whether the invented printer can print PCS XYZ `xyz` (with a margin `eps`).
pub fn is_inside(xyz: [f64; 3], eps: f64) -> bool {
    device_for(xyz, false).iter().all(|&v| v >= -eps && v <= 1.0 + eps)
}

fn device_encoded(xyz: [f64; 3], perceptual: bool) -> [f64; 3] {
    device_for(xyz, perceptual).map(|v| encode(v.clamp(0.0, 1.0)))
}

fn rgb_to_cmyk(rgb: [f64; 3]) -> [f64; 4] {
    let max = rgb[0].max(rgb[1]).max(rgb[2]);
    let k = 1.0 - max;
    if max <= 0.0 {
        return [0.0, 0.0, 0.0, 1.0];
    }
    [(max - rgb[0]) / max, (max - rgb[1]) / max, (max - rgb[2]) / max, k]
}

fn cmyk_to_rgb(c: [f64; 4]) -> [f64; 3] {
    let w = 1.0 - c[3];
    [(1.0 - c[0]) * w, (1.0 - c[1]) * w, (1.0 - c[2]) * w]
}

// ---- bytes ----------------------------------------------------------

fn be16(out: &mut Vec<u8>, v: u16) {
    out.extend_from_slice(&v.to_be_bytes());
}

fn be32(out: &mut Vec<u8>, v: u32) {
    out.extend_from_slice(&v.to_be_bytes());
}

fn s15(out: &mut Vec<u8>, v: f64) {
    be32(out, ((v * 65536.0).round() as i32) as u32);
}

fn u16_of(v: f64) -> u16 {
    (v.clamp(0.0, 1.0) * 65535.0).round() as u16
}

fn pad4(out: &mut Vec<u8>) {
    while out.len() % 4 != 0 {
        out.push(0);
    }
}

pub fn xyz_tag(v: [f64; 3]) -> Vec<u8> {
    let mut out = b"XYZ \0\0\0\0".to_vec();
    for x in v {
        s15(&mut out, x);
    }
    out
}

pub fn mluc_tag(text: &str) -> Vec<u8> {
    let units: Vec<u16> = text.encode_utf16().collect();
    let mut out = b"mluc\0\0\0\0".to_vec();
    be32(&mut out, 1);
    be32(&mut out, 12);
    out.extend_from_slice(b"enUS");
    be32(&mut out, (units.len() * 2) as u32);
    be32(&mut out, 28);
    for u in units {
        be16(&mut out, u);
    }
    out
}

pub fn desc_tag(text: &str) -> Vec<u8> {
    let mut out = b"desc\0\0\0\0".to_vec();
    be32(&mut out, text.len() as u32 + 1);
    out.extend_from_slice(text.as_bytes());
    out.push(0);
    // The Unicode and ScriptCode parts, empty.
    be32(&mut out, 0);
    be32(&mut out, 0);
    be16(&mut out, 0);
    out.push(0);
    out.extend_from_slice(&[0u8; 67]);
    out
}

pub fn gamma_curv(g: f64) -> Vec<u8> {
    let mut out = b"curv\0\0\0\0".to_vec();
    be32(&mut out, 1);
    be16(&mut out, (g * 256.0).round() as u16);
    out
}

pub fn para(kind: u16, p: &[f64]) -> Vec<u8> {
    let mut out = b"para\0\0\0\0".to_vec();
    be16(&mut out, kind);
    be16(&mut out, 0);
    for &v in p {
        s15(&mut out, v);
    }
    out
}

fn identity_curv() -> Vec<u8> {
    let mut out = b"curv\0\0\0\0".to_vec();
    be32(&mut out, 0);
    out
}

/// The PCS (Lab) as a table's normalized values.
fn lab_encode(xyz: [f64; 3], tables: Tables) -> [f64; 3] {
    let [l, a, b] = xyz_to_lab(xyz);
    match tables {
        Tables::Lut16 => [l / 100.0 * 65280.0 / 65535.0, (a + 128.0) * 256.0 / 65535.0, (b + 128.0) * 256.0 / 65535.0],
        Tables::V4 => [l / 100.0, (a + 128.0) / 255.0, (b + 128.0) / 255.0],
    }
}

fn lab_decode(v: [f64; 3], tables: Tables) -> [f64; 3] {
    let lab = match tables {
        Tables::Lut16 => [v[0] * 65535.0 / 65280.0 * 100.0, v[1] * 65535.0 / 256.0 - 128.0, v[2] * 65535.0 / 256.0 - 128.0],
        Tables::V4 => [v[0] * 100.0, v[1] * 255.0 - 128.0, v[2] * 255.0 - 128.0],
    };
    lab_to_xyz(lab)
}

/// A colour table's values: `inputs` dimensions of `grid` points, the first slowest.
fn clut_values(inputs: usize, grid: usize, f: &dyn Fn(&[f64]) -> Vec<f64>) -> Vec<u16> {
    let total = grid.pow(inputs as u32);
    let mut out = Vec::new();
    for index in 0..total {
        let mut rest = index;
        let mut x = vec![0.0; inputs];
        for d in (0..inputs).rev() {
            x[d] = (rest % grid) as f64 / (grid - 1) as f64;
            rest /= grid;
        }
        out.extend(f(&x).into_iter().map(u16_of));
    }
    out
}

fn lut16(inputs: usize, outputs: usize, grid: usize, f: &dyn Fn(&[f64]) -> Vec<f64>) -> Vec<u8> {
    let mut out = b"mft2\0\0\0\0".to_vec();
    out.extend_from_slice(&[inputs as u8, outputs as u8, grid as u8, 0]);
    for (i, v) in [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0].iter().enumerate() {
        let _ = i;
        s15(&mut out, *v);
    }
    be16(&mut out, 2);
    be16(&mut out, 2);
    for _ in 0..inputs {
        be16(&mut out, 0);
        be16(&mut out, 65535);
    }
    for v in clut_values(inputs, grid, f) {
        be16(&mut out, v);
    }
    for _ in 0..outputs {
        be16(&mut out, 0);
        be16(&mut out, 65535);
    }
    out
}

/// An `mAB ` (a_to_b) or `mBA ` with identity A and B curves and a 16-bit colour table.
fn lut_v4(a_to_b: bool, inputs: usize, outputs: usize, grid: usize, f: &dyn Fn(&[f64]) -> Vec<f64>) -> Vec<u8> {
    let (a_channels, b_channels) = if a_to_b { (inputs, outputs) } else { (outputs, inputs) };
    let mut out = if a_to_b { b"mAB \0\0\0\0".to_vec() } else { b"mBA \0\0\0\0".to_vec() };
    out.extend_from_slice(&[inputs as u8, outputs as u8, 0, 0]);
    let offsets_at = out.len();
    out.extend_from_slice(&[0u8; 20]);
    let b_off = out.len();
    for i in 0..b_channels {
        // Alternate the two kinds of identity curve, so both are read.
        if i % 2 == 0 {
            out.extend(identity_curv());
        } else {
            out.extend(para(0, &[1.0]));
        }
        pad4(&mut out);
    }
    let clut_off = out.len();
    let mut grid_bytes = [0u8; 16];
    for g in grid_bytes.iter_mut().take(inputs) {
        *g = grid as u8;
    }
    out.extend_from_slice(&grid_bytes);
    out.extend_from_slice(&[2, 0, 0, 0]);
    for v in clut_values(inputs, grid, f) {
        be16(&mut out, v);
    }
    pad4(&mut out);
    let a_off = out.len();
    for _ in 0..a_channels {
        out.extend(identity_curv());
        pad4(&mut out);
    }
    let offs = [b_off as u32, 0, 0, clut_off as u32, a_off as u32];
    for (i, o) in offs.iter().enumerate() {
        out[offsets_at + 4 * i..offsets_at + 4 * i + 4].copy_from_slice(&o.to_be_bytes());
    }
    out
}

/// Assembles a profile from its tags.
pub fn assemble(version: (u8, u8), class: &[u8; 4], space: &[u8; 4], pcs: &[u8; 4], tags: &[([u8; 4], Vec<u8>)]) -> Vec<u8> {
    let mut head = vec![0u8; 128];
    head[8] = version.0;
    head[9] = version.1 << 4;
    head[12..16].copy_from_slice(class);
    head[16..20].copy_from_slice(space);
    head[20..24].copy_from_slice(pcs);
    head[36..40].copy_from_slice(b"acsp");
    let mut ill = Vec::new();
    for v in PCS_D50 {
        s15(&mut ill, v);
    }
    head[68..80].copy_from_slice(&ill);
    let mut table = Vec::new();
    be32(&mut table, tags.len() as u32);
    let mut data = Vec::new();
    let start = 128 + 4 + 12 * tags.len();
    for (sig, body) in tags {
        let at = start + data.len();
        table.extend_from_slice(sig);
        be32(&mut table, at as u32);
        be32(&mut table, body.len() as u32);
        data.extend_from_slice(body);
        pad4(&mut data);
    }
    let mut out = head;
    out.extend(table);
    out.extend(data);
    let size = out.len() as u32;
    out[0..4].copy_from_slice(&size.to_be_bytes());
    out
}

/// A display-like RGB profile of a matrix and three curves: sRGB's
/// primaries adapted to D50 and a 2.2 gamma (as a `curv` for red, a
/// `para` for green and blue). Its gamut is sRGB's.
pub fn matrix_trc_profile() -> Vec<u8> {
    let m = srgb_to_pcs();
    let col = |i: usize| [m[0][i], m[1][i], m[2][i]];
    assemble(
        (4, 4),
        b"mntr",
        b"RGB ",
        b"XYZ ",
        &[
            (*b"desc", mluc_tag("Synthetic matrix profile (test)")),
            (*b"wtpt", xyz_tag(PCS_D50)),
            (*b"rXYZ", xyz_tag(col(0))),
            (*b"gXYZ", xyz_tag(col(1))),
            (*b"bXYZ", xyz_tag(col(2))),
            (*b"rTRC", gamma_curv(2.2)),
            (*b"gTRC", para(0, &[2.2])),
            (*b"bTRC", para(0, &[2.2])),
        ],
    )
}

/// The invented printer as a table profile (Lab PCS), RGB or CMYK, with
/// `mft2` or `mAB `/`mBA ` tables for the perceptual and colorimetric
/// intents, and optionally its exact gamut as a `gamt` tag.
pub fn lut_profile(tables: Tables, device: Device, with_gamut_tag: bool) -> Vec<u8> {
    let channels = if device == Device::Rgb { 3 } else { 4 };
    let a2b = |x: &[f64]| -> Vec<f64> {
        let rgb = if x.len() == 4 { cmyk_to_rgb([x[0], x[1], x[2], x[3]]) } else { [x[0], x[1], x[2]] };
        lab_encode(printed(rgb), tables).to_vec()
    };
    let b2a = |perceptual: bool| {
        move |x: &[f64]| -> Vec<f64> {
            let rgb = device_encoded(lab_decode([x[0], x[1], x[2]], tables), perceptual);
            if channels == 4 {
                rgb_to_cmyk(rgb).to_vec()
            } else {
                rgb.to_vec()
            }
        }
    };
    let gamt = |x: &[f64]| -> Vec<f64> { vec![if is_inside(lab_decode([x[0], x[1], x[2]], tables), 1e-3) { 0.0 } else { 1.0 }] };
    let table = |a_to_b: bool, f: &dyn Fn(&[f64]) -> Vec<f64>| -> Vec<u8> {
        let (i, o) = if a_to_b { (channels, 3) } else { (3, channels) };
        let grid = if channels == 4 && a_to_b { 9 } else { GRID };
        match tables {
            Tables::Lut16 => lut16(i, o, grid, f),
            Tables::V4 => lut_v4(a_to_b, i, o, grid, f),
        }
    };
    let name = match (tables, device) {
        (Tables::Lut16, Device::Rgb) => "Synthetic small-gamut printer, RGB, lut16 (test)",
        (Tables::V4, Device::Rgb) => "Synthetic small-gamut printer, RGB, v4 (test)",
        (Tables::Lut16, Device::Cmyk) => "Synthetic small-gamut printer, CMYK, lut16 (test)",
        (Tables::V4, Device::Cmyk) => "Synthetic small-gamut printer, CMYK, v4 (test)",
    };
    let mut tags = vec![
        (*b"desc", if tables == Tables::Lut16 { desc_tag(name) } else { mluc_tag(name) }),
        (*b"wtpt", xyz_tag(PAPER_WHITE)),
        (*b"A2B0", table(true, &a2b)),
        (*b"A2B1", table(true, &a2b)),
        (*b"B2A0", table(false, &b2a(true))),
        (*b"B2A1", table(false, &b2a(false))),
    ];
    if with_gamut_tag {
        tags.push((*b"gamt", match tables {
            Tables::Lut16 => lut16(3, 1, 33, &gamt),
            Tables::V4 => lut_v4(false, 3, 1, 33, &gamt),
        }));
    }
    let version = if tables == Tables::Lut16 { (2, 1) } else { (4, 4) };
    let space = if device == Device::Rgb { b"RGB " } else { b"CMYK" };
    assemble(version, b"prtr", space, b"Lab ", &tags)
}
