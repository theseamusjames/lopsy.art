use crate::color::ColorSpace;
use crate::colorimetry::{pcs_colorants, rgb_space, Mat3, RgbSpace, PCS_D50};

/// The ICC profile that describes pixels in `color_space`.
///
/// sRGB, Rec. 2020 and linear sRGB are ICC v4 matrix/TRC display profiles
/// built from each space's primaries and curve (`colorimetry`), the curve
/// as a parametric curve, so the pixels `space_convert` writes and the
/// profile that describes them come from the same numbers. Display P3 is
/// a v2 profile with the sRGB curve as a table; it is right as it is and
/// Lopsy's wide-gamut exports embed it, so it keeps its bytes.
///
/// The two print spaces are v4 profiles of the same kind: Adobe RGB
/// (1998)'s primaries with its pure 563/256 power, and ROMM RGB with its
/// D50 white (so its `chad` is all but the identity) and its 1.8 curve with
/// the linear toe. Their descriptions ([`profile_description`]) do not use
/// either space's trade name alone.
pub fn build_icc_profile(color_space: ColorSpace) -> Vec<u8> {
    match color_space {
        ColorSpace::DisplayP3 => build_display_p3_icc(),
        _ => build_v4_display_profile(profile_description(color_space), &rgb_space(color_space)),
    }
}

/// The name a profile of `color_space` carries in its `desc` tag, and a
/// PNG's `iCCP` chunk its profile under. "Adobe RGB" is Adobe's trademark
/// and "ProPhoto" Kodak's, so the print spaces are named for what they are
/// compatible with or their standard's name.
pub fn profile_description(color_space: ColorSpace) -> &'static str {
    match color_space {
        ColorSpace::Srgb => "sRGB",
        ColorSpace::LinearSrgb => "Linear sRGB",
        ColorSpace::DisplayP3 => "Display P3",
        ColorSpace::Rec2020 => "Rec. 2020",
        ColorSpace::AdobeRgbCompatible => ADOBE_RGB_COMPATIBLE_NAME,
        ColorSpace::Romm => ROMM_NAME,
    }
}

/// The Adobe RGB (1998)-compatible profile's description.
pub const ADOBE_RGB_COMPATIBLE_NAME: &str = "Adobe RGB (1998) compatible";

/// The ROMM RGB profile's description: ISO 22028-2's name, with the one
/// most programs know it by.
pub const ROMM_NAME: &str = "ROMM RGB (ProPhoto compatible)";

/// The sRGB profile Lopsy's sRGB PSD files have always embedded: a v2
/// profile with a plain 2.2 gamma. PSD exports keep it so that they stay
/// byte-identical; every other export uses `build_icc_profile`.
pub fn legacy_srgb_icc_profile() -> Vec<u8> {
    build_rgb_icc_profile(
        b"sRGB",
        // D65 white point
        [0.9505, 0.0, 1.0890],
        // sRGB primaries (XYZ)
        [0.4124, 0.2126, 0.0193],
        [0.3576, 0.7152, 0.1192],
        [0.1805, 0.0722, 0.9505],
        2.2,
    )
}

// ============================================================
// ICC v4 display profiles
// ============================================================

/// Profile version 4.3.
const ICC_V4_VERSION: u32 = 0x0430_0000;

/// The creation date every profile carries, fixed so that exports are
/// reproducible: 2026-11-24 00:00:00.
const PROFILE_DATE: [u16; 6] = [2026, 11, 24, 0, 0, 0];

const COPYRIGHT: &str = "No copyright, use freely";

/// The 128-byte header of an RGB display profile with an XYZ connection
/// space. The caller patches in the size once the tags are placed.
fn profile_header(version: u32) -> Vec<u8> {
    let mut h = Vec::with_capacity(128);
    h.extend_from_slice(&0u32.to_be_bytes()); // size
    h.extend_from_slice(&[0u8; 4]); // preferred CMM: none
    h.extend_from_slice(&version.to_be_bytes());
    h.extend_from_slice(b"mntr");
    h.extend_from_slice(b"RGB ");
    h.extend_from_slice(b"XYZ ");
    for v in PROFILE_DATE {
        h.extend_from_slice(&v.to_be_bytes());
    }
    h.extend_from_slice(b"acsp");
    h.extend_from_slice(&[0u8; 4]); // primary platform: none
    h.extend_from_slice(&[0u8; 4]); // flags
    h.extend_from_slice(&[0u8; 4]); // device manufacturer
    h.extend_from_slice(&[0u8; 4]); // device model
    h.extend_from_slice(&[0u8; 8]); // device attributes
    h.extend_from_slice(&0u32.to_be_bytes()); // rendering intent: perceptual
    for v in PCS_D50 {
        h.extend_from_slice(&to_s15f16(v));
    }
    h.extend_from_slice(&[0u8; 4]); // creator: none
    // The profile ID (MD5) stays zero, which ICC defines as "not computed".
    h.resize(128, 0);
    h
}

/// Lay out a profile: header, tag table, then each distinct tag's data on
/// a 4-byte boundary. Tags given the same data share it.
fn assemble_profile(version: u32, tags: &[(&[u8; 4], &[u8])]) -> Vec<u8> {
    let mut profile = profile_header(version);
    profile.extend_from_slice(&(tags.len() as u32).to_be_bytes());
    let table_at = profile.len();
    profile.resize(table_at + tags.len() * 12, 0);
    let mut placed: Vec<(*const u8, u32)> = Vec::new();
    for (i, (sig, data)) in tags.iter().enumerate() {
        let offset = match placed.iter().find(|(p, _)| *p == data.as_ptr()) {
            Some(&(_, at)) => at,
            None => {
                let at = profile.len() as u32;
                write_padded(&mut profile, data);
                placed.push((data.as_ptr(), at));
                at
            }
        };
        let entry = table_at + i * 12;
        profile[entry..entry + 4].copy_from_slice(*sig);
        profile[entry + 4..entry + 8].copy_from_slice(&offset.to_be_bytes());
        profile[entry + 8..entry + 12].copy_from_slice(&(data.len() as u32).to_be_bytes());
    }
    let size = profile.len() as u32;
    profile[0..4].copy_from_slice(&size.to_be_bytes());
    profile
}

/// A v4 display profile for `space`: description, copyright, the D50
/// media white point v4 requires of display profiles, the adaptation from
/// the space's own white (`chad`), the three adapted colorants and one
/// parametric curve shared by the three channels.
fn build_v4_display_profile(name: &str, space: &RgbSpace) -> Vec<u8> {
    let (colorants, chad) = pcs_colorants(space);
    let [r, g, b] = quantized_colorants(&colorants);
    let desc = build_mluc_tag(name);
    let cprt = build_mluc_tag(COPYRIGHT);
    let wtpt = build_xyz_tag(PCS_D50[0], PCS_D50[1], PCS_D50[2]);
    let chad = build_chad_tag(&chad);
    let rxyz = build_xyz_tag_fixed(r);
    let gxyz = build_xyz_tag_fixed(g);
    let bxyz = build_xyz_tag_fixed(b);
    let trc = build_para_tag(space.transfer.icc_parametric());
    assemble_profile(
        ICC_V4_VERSION,
        &[
            (b"desc", &desc),
            (b"cprt", &cprt),
            (b"wtpt", &wtpt),
            (b"chad", &chad),
            (b"rXYZ", &rxyz),
            (b"gXYZ", &gxyz),
            (b"bXYZ", &bxyz),
            (b"rTRC", &trc),
            (b"gTRC", &trc),
            (b"bTRC", &trc),
        ],
    )
}

/// The colorant columns in s15Fixed16, with blue's rounding chosen so that
/// the three sum exactly to the header's D50: RGB white then lands exactly
/// on the connection space's white, as a matrix profile's should.
fn quantized_colorants(m: &Mat3) -> [[i32; 3]; 3] {
    let q = |v: f64| (v * 65536.0).round() as i32;
    let d50 = PCS_D50.map(q);
    let mut out = [[0i32; 3]; 3];
    for row in 0..3 {
        out[0][row] = q(m[row][0]);
        out[1][row] = q(m[row][1]);
        out[2][row] = d50[row] - out[0][row] - out[1][row];
    }
    out
}

/// `multiLocalizedUnicodeType` with one en-US record, as v4 requires for
/// `desc` and `cprt`.
fn build_mluc_tag(text: &str) -> Vec<u8> {
    let utf16: Vec<u8> = text.encode_utf16().flat_map(|u| u.to_be_bytes()).collect();
    let mut data = Vec::with_capacity(28 + utf16.len());
    data.extend_from_slice(b"mluc");
    data.extend_from_slice(&[0u8; 4]);
    data.extend_from_slice(&1u32.to_be_bytes()); // records
    data.extend_from_slice(&12u32.to_be_bytes()); // record size
    data.extend_from_slice(b"enUS");
    data.extend_from_slice(&(utf16.len() as u32).to_be_bytes());
    data.extend_from_slice(&28u32.to_be_bytes()); // string offset from the tag's start
    data.extend_from_slice(&utf16);
    data
}

/// `parametricCurveType` function 3 from [g, a, b, c, d].
fn build_para_tag(params: [f64; 5]) -> Vec<u8> {
    let mut data = Vec::with_capacity(12 + 20);
    data.extend_from_slice(b"para");
    data.extend_from_slice(&[0u8; 4]);
    data.extend_from_slice(&3u16.to_be_bytes());
    data.extend_from_slice(&[0u8; 2]);
    for v in params {
        data.extend_from_slice(&to_s15f16(v));
    }
    data
}

fn build_xyz_tag_fixed(xyz: [i32; 3]) -> Vec<u8> {
    let mut data = Vec::with_capacity(20);
    data.extend_from_slice(b"XYZ ");
    data.extend_from_slice(&[0u8; 4]);
    for v in xyz {
        data.extend_from_slice(&v.to_be_bytes());
    }
    data
}

// ============================================================
// Display P3 profile: ICC v2
// ============================================================

/// Display P3 colorant columns, Bradford-adapted from D65 to the D50 PCS,
/// plus the adaptation matrix itself (for the `chad` tag).
fn p3_pcs_colorants() -> (Mat3, Mat3) {
    pcs_colorants(&rgb_space(ColorSpace::DisplayP3))
}

/// Number of samples in the TRC curve table. 1024 points keeps the
/// piecewise sRGB curve accurate to well under 1/65535 between samples.
const TRC_SAMPLES: usize = 1024;

/// sRGB EOTF (Display P3 uses the same transfer function).
fn srgb_eotf(v: f64) -> f64 {
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

fn build_srgb_trc_curv_tag() -> Vec<u8> {
    let mut data = Vec::with_capacity(12 + TRC_SAMPLES * 2);
    data.extend_from_slice(b"curv");
    data.extend_from_slice(&[0u8; 4]);
    data.extend_from_slice(&(TRC_SAMPLES as u32).to_be_bytes());
    for i in 0..TRC_SAMPLES {
        let device = i as f64 / (TRC_SAMPLES - 1) as f64;
        let linear = srgb_eotf(device);
        data.extend_from_slice(&((linear * 65535.0).round() as u16).to_be_bytes());
    }
    data
}

/// Full ICC v2 textDescriptionType ('desc') tag.
fn build_text_description_tag(name: &str) -> Vec<u8> {
    let ascii = name.as_bytes();
    let mut data = Vec::with_capacity(12 + ascii.len() + 1 + 78);
    data.extend_from_slice(b"desc");
    data.extend_from_slice(&[0u8; 4]);
    data.extend_from_slice(&((ascii.len() + 1) as u32).to_be_bytes());
    data.extend_from_slice(ascii);
    data.push(0);
    data.extend_from_slice(&0u32.to_be_bytes()); // Unicode language code
    data.extend_from_slice(&0u32.to_be_bytes()); // Unicode count
    data.extend_from_slice(&0u16.to_be_bytes()); // ScriptCode code
    data.push(0); // Macintosh description count
    data.extend_from_slice(&[0u8; 67]); // Macintosh description
    data
}

fn build_text_tag(text: &str) -> Vec<u8> {
    let mut data = Vec::with_capacity(8 + text.len() + 1);
    data.extend_from_slice(b"text");
    data.extend_from_slice(&[0u8; 4]);
    data.extend_from_slice(text.as_bytes());
    data.push(0);
    data
}

fn build_chad_tag(chad: &[[f64; 3]; 3]) -> Vec<u8> {
    let mut data = Vec::with_capacity(8 + 36);
    data.extend_from_slice(b"sf32");
    data.extend_from_slice(&[0u8; 4]);
    for row in chad {
        for &v in row {
            data.extend_from_slice(&to_s15f16(v));
        }
    }
    data
}

fn build_display_p3_icc() -> Vec<u8> {
    let (colorants, chad) = p3_pcs_colorants();

    let desc_data = build_text_description_tag("Display P3");
    let cprt_data = build_text_tag("CC0 - no copyright, use freely");
    let wtpt_data = build_xyz_tag(PCS_D50[0], PCS_D50[1], PCS_D50[2]);
    let chad_data = build_chad_tag(&chad);
    let rxyz_data = build_xyz_tag(colorants[0][0], colorants[1][0], colorants[2][0]);
    let gxyz_data = build_xyz_tag(colorants[0][1], colorants[1][1], colorants[2][1]);
    let bxyz_data = build_xyz_tag(colorants[0][2], colorants[1][2], colorants[2][2]);
    let trc_data = build_srgb_trc_curv_tag();

    // rTRC/gTRC/bTRC share one curve; the table has 10 entries.
    let tag_count = 10u32;
    let header_size = 128u32;
    let tag_table_size = 4 + tag_count * 12;
    let align = |n: u32| -> u32 { (n + 3) & !3 };

    let mut offset = header_size + tag_table_size;
    let mut place = |data: &[u8]| -> (u32, u32) {
        let entry = (offset, data.len() as u32);
        offset += align(data.len() as u32);
        entry
    };
    let desc_entry = place(&desc_data);
    let cprt_entry = place(&cprt_data);
    let wtpt_entry = place(&wtpt_data);
    let chad_entry = place(&chad_data);
    let rxyz_entry = place(&rxyz_data);
    let gxyz_entry = place(&gxyz_data);
    let bxyz_entry = place(&bxyz_data);
    let trc_entry = place(&trc_data);
    let profile_size = offset;

    let mut profile = Vec::with_capacity(profile_size as usize);

    // --- Header (128 bytes) ---
    profile.extend_from_slice(&profile_size.to_be_bytes());
    profile.extend_from_slice(b"lcms"); // preferred CMM
    profile.extend_from_slice(&0x02400000u32.to_be_bytes()); // version 2.4.0
    profile.extend_from_slice(b"mntr"); // device class: display
    profile.extend_from_slice(b"RGB "); // data color space
    profile.extend_from_slice(b"XYZ "); // PCS
    let date_2024_01_01 = [
        0x07, 0xE8, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ];
    profile.extend_from_slice(&date_2024_01_01);
    profile.extend_from_slice(b"acsp"); // magic
    profile.extend_from_slice(b"APPL"); // platform
    profile.extend_from_slice(&[0u8; 4]); // flags
    profile.extend_from_slice(&[0u8; 4]); // device manufacturer
    profile.extend_from_slice(&[0u8; 4]); // device model
    profile.extend_from_slice(&[0u8; 8]); // device attributes
    profile.extend_from_slice(&0u32.to_be_bytes()); // rendering intent: perceptual
    profile.extend_from_slice(&to_s15f16(PCS_D50[0]));
    profile.extend_from_slice(&to_s15f16(PCS_D50[1]));
    profile.extend_from_slice(&to_s15f16(PCS_D50[2]));
    profile.extend_from_slice(b"lcms"); // creator
    profile.resize(header_size as usize, 0);

    // --- Tag table ---
    profile.extend_from_slice(&tag_count.to_be_bytes());
    write_tag_entry(&mut profile, b"desc", desc_entry.0, desc_entry.1);
    write_tag_entry(&mut profile, b"cprt", cprt_entry.0, cprt_entry.1);
    write_tag_entry(&mut profile, b"wtpt", wtpt_entry.0, wtpt_entry.1);
    write_tag_entry(&mut profile, b"chad", chad_entry.0, chad_entry.1);
    write_tag_entry(&mut profile, b"rXYZ", rxyz_entry.0, rxyz_entry.1);
    write_tag_entry(&mut profile, b"gXYZ", gxyz_entry.0, gxyz_entry.1);
    write_tag_entry(&mut profile, b"bXYZ", bxyz_entry.0, bxyz_entry.1);
    write_tag_entry(&mut profile, b"rTRC", trc_entry.0, trc_entry.1);
    write_tag_entry(&mut profile, b"gTRC", trc_entry.0, trc_entry.1);
    write_tag_entry(&mut profile, b"bTRC", trc_entry.0, trc_entry.1);

    // --- Tag data ---
    write_padded(&mut profile, &desc_data);
    write_padded(&mut profile, &cprt_data);
    write_padded(&mut profile, &wtpt_data);
    write_padded(&mut profile, &chad_data);
    write_padded(&mut profile, &rxyz_data);
    write_padded(&mut profile, &gxyz_data);
    write_padded(&mut profile, &bxyz_data);
    write_padded(&mut profile, &trc_data);
    profile.resize(profile_size as usize, 0);

    profile
}

fn build_rgb_icc_profile(
    desc: &[u8; 4],
    _white_point: [f64; 3],
    r_xyz: [f64; 3],
    g_xyz: [f64; 3],
    b_xyz: [f64; 3],
    gamma: f64,
) -> Vec<u8> {
    // Build a simplified ICC v2 profile
    let mut profile = Vec::with_capacity(512);

    // We'll build tags first, then assemble
    let tag_count = 9u32;

    // Tag data payloads
    let desc_data = build_desc_tag(desc);
    let wtpt_data = build_xyz_tag(0.9505, 1.0, 1.0890);
    let rxyz_data = build_xyz_tag(r_xyz[0], r_xyz[1], r_xyz[2]);
    let gxyz_data = build_xyz_tag(g_xyz[0], g_xyz[1], g_xyz[2]);
    let bxyz_data = build_xyz_tag(b_xyz[0], b_xyz[1], b_xyz[2]);
    let trc_data = build_curv_tag(gamma);

    // Calculate offsets
    let header_size = 128;
    let tag_table_size = 4 + tag_count * 12; // count + entries
    let mut offset = header_size + tag_table_size;

    // Align to 4 bytes
    let align = |n: u32| -> u32 { (n + 3) & !3 };

    let desc_offset = offset;
    let desc_size = desc_data.len() as u32;
    offset += align(desc_size);

    let wtpt_offset = offset;
    let wtpt_size = wtpt_data.len() as u32;
    offset += align(wtpt_size);

    let rxyz_offset = offset;
    let xyz_size = rxyz_data.len() as u32;
    offset += align(xyz_size);

    let gxyz_offset = offset;
    offset += align(xyz_size);

    let bxyz_offset = offset;
    offset += align(xyz_size);

    let trc_offset = offset;
    let trc_size = trc_data.len() as u32;
    // rTRC, gTRC, bTRC all share the same data
    offset += align(trc_size);

    let profile_size = offset;

    // Write header (128 bytes)
    profile.extend_from_slice(&profile_size.to_be_bytes());
    profile.extend_from_slice(b"lcms"); // preferred CMM
    profile.extend_from_slice(&0x02100000u32.to_be_bytes()); // v2.1.0
    profile.extend_from_slice(b"mntr"); // device class: monitor
    profile.extend_from_slice(b"RGB "); // color space
    profile.extend_from_slice(b"XYZ "); // PCS
    // Date: 2024-01-01
    profile.extend_from_slice(&[0x07, 0xE8, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    profile.extend_from_slice(b"acsp"); // magic
    profile.extend_from_slice(b"APPL"); // platform
    profile.extend_from_slice(&[0u8; 4]); // flags
    profile.extend_from_slice(b"none"); // device manufacturer
    profile.extend_from_slice(b"none"); // device model
    profile.extend_from_slice(&[0u8; 8]); // device attributes
    profile.extend_from_slice(&1u32.to_be_bytes()); // rendering intent: relative colorimetric
    // PCS illuminant (D50): X=0.9642, Y=1.0, Z=0.8249 as s15Fixed16
    profile.extend_from_slice(&to_s15f16(0.9642));
    profile.extend_from_slice(&to_s15f16(1.0));
    profile.extend_from_slice(&to_s15f16(0.8249));
    profile.extend_from_slice(b"lcms"); // creator
    profile.extend_from_slice(&[0u8; 16]); // profile ID
    // Pad to 128
    while profile.len() < 128 {
        profile.push(0);
    }

    // Tag table
    profile.extend_from_slice(&tag_count.to_be_bytes());

    // Tags: sig(4) + offset(4) + size(4)
    write_tag_entry(&mut profile, b"desc", desc_offset, desc_size);
    write_tag_entry(&mut profile, b"wtpt", wtpt_offset, wtpt_size);
    write_tag_entry(&mut profile, b"rXYZ", rxyz_offset, xyz_size);
    write_tag_entry(&mut profile, b"gXYZ", gxyz_offset, xyz_size);
    write_tag_entry(&mut profile, b"bXYZ", bxyz_offset, xyz_size);
    write_tag_entry(&mut profile, b"rTRC", trc_offset, trc_size);
    write_tag_entry(&mut profile, b"gTRC", trc_offset, trc_size); // shared
    write_tag_entry(&mut profile, b"bTRC", trc_offset, trc_size); // shared
    write_tag_entry(&mut profile, b"cprt", desc_offset, desc_size); // reuse desc as copyright

    // Tag data
    write_padded(&mut profile, &desc_data);
    write_padded(&mut profile, &wtpt_data);
    write_padded(&mut profile, &rxyz_data);
    write_padded(&mut profile, &gxyz_data);
    write_padded(&mut profile, &bxyz_data);
    write_padded(&mut profile, &trc_data);

    // Pad to profile_size
    while profile.len() < profile_size as usize {
        profile.push(0);
    }

    profile
}

fn write_tag_entry(buf: &mut Vec<u8>, sig: &[u8; 4], offset: u32, size: u32) {
    buf.extend_from_slice(sig);
    buf.extend_from_slice(&offset.to_be_bytes());
    buf.extend_from_slice(&size.to_be_bytes());
}

fn write_padded(buf: &mut Vec<u8>, data: &[u8]) {
    buf.extend_from_slice(data);
    while buf.len() % 4 != 0 {
        buf.push(0);
    }
}

fn to_s15f16(v: f64) -> [u8; 4] {
    let fixed = (v * 65536.0).round() as i32;
    fixed.to_be_bytes()
}

fn build_xyz_tag(x: f64, y: f64, z: f64) -> Vec<u8> {
    let mut data = Vec::with_capacity(20);
    data.extend_from_slice(b"XYZ "); // type signature
    data.extend_from_slice(&[0u8; 4]); // reserved
    data.extend_from_slice(&to_s15f16(x));
    data.extend_from_slice(&to_s15f16(y));
    data.extend_from_slice(&to_s15f16(z));
    data
}

fn build_curv_tag(gamma: f64) -> Vec<u8> {
    let mut data = Vec::with_capacity(14);
    data.extend_from_slice(b"curv"); // type signature
    data.extend_from_slice(&[0u8; 4]); // reserved
    data.extend_from_slice(&1u32.to_be_bytes()); // count = 1 (gamma only)
    // u8Fixed8Number for gamma
    let g = (gamma * 256.0).round() as u16;
    data.extend_from_slice(&g.to_be_bytes());
    data
}

fn build_desc_tag(name: &[u8; 4]) -> Vec<u8> {
    let mut data = Vec::with_capacity(32);
    data.extend_from_slice(b"desc"); // type signature
    data.extend_from_slice(&[0u8; 4]); // reserved
    let name_str = std::str::from_utf8(name).unwrap_or("sRGB").trim_end_matches('\0');
    let name_bytes = name_str.as_bytes();
    let count = (name_bytes.len() + 1) as u32; // include null terminator
    data.extend_from_slice(&count.to_be_bytes());
    data.extend_from_slice(name_bytes);
    data.push(0); // null terminator
    // Pad remaining required fields
    data.extend_from_slice(&[0u8; 12]); // localizable strings (empty)
    data
}

/// One PNG chunk to write between `IHDR` and `IDAT`: its type and data.
/// The writer adds the length and CRC.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PngChunk {
    pub kind: [u8; 4],
    pub data: Vec<u8>,
}

/// The chunks that say what colour space a PNG's numbers are in, in the
/// order they are written, all before `IDAT` as the PNG specification
/// requires of `sRGB`, `cICP` and `iCCP`.
///
/// sRGB has the one-byte `sRGB` chunk, which every reader understands and
/// which must not appear beside `iCCP`. Display P3 and Rec. 2020 have
/// `cICP` (which readers that know it prefer) and then `iCCP` with the
/// space's profile for those that do not. The print spaces have no H.273
/// code points, so `iCCP` alone. Later chunks that describe the
/// same image (`mDCV`, `cLLI` for HDR) belong in this list too.
pub fn png_color_chunks(color_space: ColorSpace) -> Vec<PngChunk> {
    match color_space {
        ColorSpace::DisplayP3 | ColorSpace::Rec2020 | ColorSpace::AdobeRgbCompatible | ColorSpace::Romm => {
            let mut chunks: Vec<PngChunk> = cicp(color_space).into_iter().collect();
            chunks.push(PngChunk {
                kind: *b"iCCP",
                data: build_iccp_chunk_payload(profile_description(color_space).as_bytes(), &build_icc_profile(color_space)),
            });
            chunks
        }
        // Rendering intent 0, perceptual.
        ColorSpace::Srgb | ColorSpace::LinearSrgb => vec![PngChunk { kind: *b"sRGB", data: vec![0] }],
    }
}

/// The `cICP` chunk for a space that has code points (ITU-T H.273):
/// colour primaries, transfer characteristics, matrix coefficients (0,
/// RGB) and full range (1). Display P3 is primaries 12 (SMPTE EG 432-1)
/// with transfer 13 (the sRGB curve). Rec. 2020 is primaries 9 with
/// transfer 1, the BT.709 OETF its pixels are encoded with
/// (`colorimetry::Transfer::Bt709`); H.273 defines 1, 14 and 15 by the
/// same formula.
fn cicp(color_space: ColorSpace) -> Option<PngChunk> {
    let (primaries, transfer) = match color_space {
        ColorSpace::DisplayP3 => (12, 13),
        ColorSpace::Rec2020 => (9, 1),
        _ => return None,
    };
    Some(PngChunk { kind: *b"cICP", data: vec![primaries, transfer, 0, 1] })
}

/// Encode u16 RGBA pixel data as a 16-bit PNG tagged as `color_space`
/// (`png_color_chunks`). The pixels must already be in that space: this
/// only labels them (`space_convert` converts).
pub fn encode_png_16(
    pixels: &[u16],
    width: u32,
    height: u32,
    color_space: ColorSpace,
) -> Result<Vec<u8>, String> {
    let expected = (width as usize) * (height as usize) * 4;
    if pixels.len() < expected {
        return Err(format!(
            "pixel data too short: expected {} u16 values, got {}",
            expected,
            pixels.len()
        ));
    }

    let mut buf = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut buf, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Sixteen);

        let mut writer = encoder
            .write_header()
            .map_err(|e| format!("PNG header: {e}"))?;

        for chunk in png_color_chunks(color_space) {
            writer
                .write_chunk(png::chunk::ChunkType(chunk.kind), &chunk.data)
                .map_err(|e| format!("PNG {}: {e}", String::from_utf8_lossy(&chunk.kind)))?;
        }

        // The rows are given to the encoder a band at a time, each band's
        // big-endian bytes made as it goes: no copy of the whole picture.
        let row = width as usize * 4;
        write_rows(&mut writer, pixels[..expected].chunks(row), row * 2, |values, out| {
            for (&val, bytes) in values.iter().zip(out.chunks_exact_mut(2)) {
                bytes.copy_from_slice(&val.to_be_bytes());
            }
        })?;
    }

    Ok(buf)
}

/// About how many bytes of rows [`write_rows`] hands the encoder at a time,
/// and the size of each `IDAT` chunk it writes.
const PNG_BAND_BYTES: usize = 1 << 20;

/// Streams a PNG's image data: each of `rows` becomes `row_bytes` bytes of
/// the file's samples through `encode`, a band of rows at a time, so the
/// samples are never held whole beside the picture. The encoder filters
/// and compresses each row as it comes, as `write_image_data` does.
pub(crate) fn write_rows<'a, W: std::io::Write, T: 'a>(
    writer: &mut png::Writer<W>,
    rows: impl Iterator<Item = &'a [T]>,
    row_bytes: usize,
    encode: impl Fn(&[T], &mut [u8]),
) -> Result<(), String> {
    use std::io::Write;
    let rows_per_band = (PNG_BAND_BYTES / row_bytes.max(1)).max(1);
    let mut stream = writer.stream_writer_with_size(PNG_BAND_BYTES).map_err(|e| format!("PNG write: {e}"))?;
    let mut band = Vec::new();
    band.try_reserve_exact(rows_per_band * row_bytes).map_err(|_| "not enough memory to encode the PNG".to_string())?;
    let mut rows = rows.peekable();
    while rows.peek().is_some() {
        band.clear();
        for values in rows.by_ref().take(rows_per_band) {
            let at = band.len();
            band.resize(at + row_bytes, 0);
            encode(values, &mut band[at..]);
        }
        stream.write_all(&band).map_err(|e| format!("PNG write: {e}"))?;
    }
    stream.finish().map_err(|e| format!("PNG write: {e}"))
}

/// Build the raw payload for a PNG iCCP chunk: profile name + null + compression method + zlib(icc_data).
fn build_iccp_chunk_payload(name: &[u8], icc_data: &[u8]) -> Vec<u8> {
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    let mut payload = Vec::with_capacity(name.len() + 2 + icc_data.len());
    payload.extend_from_slice(name);
    payload.push(0); // null separator
    payload.push(0); // compression method (0 = zlib/deflate)

    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(icc_data).unwrap();
    let compressed = encoder.finish().unwrap();
    payload.extend_from_slice(&compressed);
    payload
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read_u32(data: &[u8], off: usize) -> u32 {
        u32::from_be_bytes([data[off], data[off + 1], data[off + 2], data[off + 3]])
    }

    fn from_s15f16(data: &[u8], off: usize) -> f64 {
        read_u32(data, off) as i32 as f64 / 65536.0
    }

    /// Find a tag in the profile's tag table; returns (offset, size).
    fn find_tag(profile: &[u8], sig: &[u8; 4]) -> Option<(usize, usize)> {
        let count = read_u32(profile, 128) as usize;
        for i in 0..count {
            let entry = 132 + i * 12;
            if &profile[entry..entry + 4] == sig {
                return Some((
                    read_u32(profile, entry + 4) as usize,
                    read_u32(profile, entry + 8) as usize,
                ));
            }
        }
        None
    }

    fn read_xyz_tag(profile: &[u8], sig: &[u8; 4]) -> [f64; 3] {
        let (off, _) = find_tag(profile, sig).unwrap_or_else(|| panic!("missing tag"));
        assert_eq!(&profile[off..off + 4], b"XYZ ");
        [
            from_s15f16(profile, off + 8),
            from_s15f16(profile, off + 12),
            from_s15f16(profile, off + 16),
        ]
    }

    #[test]
    fn test_build_srgb_profile() {
        let profile = build_icc_profile(ColorSpace::Srgb);
        assert!(!profile.is_empty());
        // Check magic number at offset 36
        assert_eq!(&profile[36..40], b"acsp");
        // Check color space
        assert_eq!(&profile[16..20], b"RGB ");
    }

    #[test]
    fn test_build_p3_profile() {
        let profile = build_icc_profile(ColorSpace::DisplayP3);
        assert!(!profile.is_empty());
        assert_eq!(&profile[36..40], b"acsp");
        assert_eq!(&profile[12..16], b"mntr");
        assert_eq!(&profile[16..20], b"RGB ");
        assert_eq!(&profile[20..24], b"XYZ ");
    }

    #[test]
    fn test_profile_size_matches() {
        for cs in [ColorSpace::Srgb, ColorSpace::DisplayP3, ColorSpace::Rec2020, ColorSpace::LinearSrgb] {
            let profile = build_icc_profile(cs);
            let declared_size = read_u32(&profile, 0);
            assert_eq!(declared_size as usize, profile.len());
        }
    }

    /// The P3 colorants must be Bradford-adapted to the D50 PCS. Reference
    /// values are the colorants in Apple's canonical "Display P3" profile.
    #[test]
    fn test_p3_colorants_match_apple_reference() {
        let profile = build_icc_profile(ColorSpace::DisplayP3);
        let r = read_xyz_tag(&profile, b"rXYZ");
        let g = read_xyz_tag(&profile, b"gXYZ");
        let b = read_xyz_tag(&profile, b"bXYZ");

        let reference = [
            ([0.51512, 0.24120, -0.00105], r),
            ([0.29198, 0.69225, 0.04189], g),
            ([0.15710, 0.06657, 0.78407], b),
        ];
        for (expected, actual) in reference {
            for i in 0..3 {
                assert!(
                    (expected[i] - actual[i]).abs() < 0.002,
                    "colorant mismatch: expected {expected:?}, got {actual:?}"
                );
            }
        }
    }

    /// Colorant columns must sum to the PCS illuminant (white maps to D50).
    #[test]
    fn test_p3_colorants_sum_to_d50() {
        let profile = build_icc_profile(ColorSpace::DisplayP3);
        let r = read_xyz_tag(&profile, b"rXYZ");
        let g = read_xyz_tag(&profile, b"gXYZ");
        let b = read_xyz_tag(&profile, b"bXYZ");
        for i in 0..3 {
            let sum = r[i] + g[i] + b[i];
            assert!(
                (sum - PCS_D50[i]).abs() < 0.001,
                "white point mismatch at {i}: {sum} vs {}",
                PCS_D50[i]
            );
        }
    }

    /// The chad tag must hold the Bradford D65→D50 matrix (Lindbloom).
    #[test]
    fn test_p3_chad_is_bradford_d65_to_d50() {
        let profile = build_icc_profile(ColorSpace::DisplayP3);
        let (off, size) = find_tag(&profile, b"chad").expect("missing chad tag");
        assert_eq!(&profile[off..off + 4], b"sf32");
        assert_eq!(size, 8 + 36);
        let expected = [
            1.0478112, 0.0228866, -0.0501270, //
            0.0295424, 0.9904844, -0.0170491, //
            -0.0092345, 0.0150436, 0.7521316,
        ];
        for (i, &e) in expected.iter().enumerate() {
            let actual = from_s15f16(&profile, off + 8 + i * 4);
            assert!(
                (actual - e).abs() < 0.002,
                "chad[{i}]: expected {e}, got {actual}"
            );
        }
    }

    #[test]
    fn test_p3_wtpt_is_d50() {
        let profile = build_icc_profile(ColorSpace::DisplayP3);
        let wtpt = read_xyz_tag(&profile, b"wtpt");
        for i in 0..3 {
            assert!((wtpt[i] - PCS_D50[i]).abs() < 0.0001);
        }
    }

    /// The shared TRC curve must be the sRGB EOTF: monotonic, correct
    /// endpoints, and matching the piecewise definition at spot values.
    #[test]
    fn test_p3_trc_is_srgb_curve() {
        let profile = build_icc_profile(ColorSpace::DisplayP3);
        let (r_off, r_size) = find_tag(&profile, b"rTRC").expect("missing rTRC");
        let (g_off, _) = find_tag(&profile, b"gTRC").expect("missing gTRC");
        let (b_off, _) = find_tag(&profile, b"bTRC").expect("missing bTRC");
        assert_eq!(r_off, g_off, "TRC tags should share data");
        assert_eq!(r_off, b_off, "TRC tags should share data");
        assert_eq!(&profile[r_off..r_off + 4], b"curv");

        let count = read_u32(&profile, r_off + 8) as usize;
        assert_eq!(count, TRC_SAMPLES);
        assert_eq!(r_size, 12 + count * 2);

        let entry = |i: usize| -> u16 {
            u16::from_be_bytes([profile[r_off + 12 + i * 2], profile[r_off + 13 + i * 2]])
        };
        assert_eq!(entry(0), 0);
        assert_eq!(entry(count - 1), 65535);
        let mut prev = 0u16;
        for i in 0..count {
            assert!(entry(i) >= prev, "TRC must be monotonic");
            prev = entry(i);
        }
        // Spot-check the sRGB piecewise curve at mid-gray.
        let mid = count / 2;
        let device = mid as f64 / (count - 1) as f64;
        let expected = (srgb_eotf(device) * 65535.0).round() as u16;
        assert_eq!(entry(mid), expected);
    }

    /// sRGB PSD exports must stay byte-identical: the legacy sRGB profile
    /// they embed must not change shape.
    #[test]
    fn test_srgb_profile_layout_unchanged() {
        let profile = legacy_srgb_icc_profile();
        assert_eq!(read_u32(&profile, 128), 9, "legacy sRGB profile has 9 tags");
        assert_eq!(read_u32(&profile, 8), 0x02100000, "legacy version 2.1.0");
        assert_eq!(profile.len(), 368);
    }

    /// A profile parsed back as a reader would, checking the structure
    /// ICC requires: header fields, a tag table whose entries all point
    /// inside the profile on 4-byte boundaries, and a 4-byte padded size.
    struct Parsed<'a> {
        bytes: &'a [u8],
        tags: Vec<([u8; 4], usize, usize)>,
    }

    impl<'a> Parsed<'a> {
        fn new(bytes: &'a [u8]) -> Self {
            assert!(bytes.len() >= 132);
            assert_eq!(read_u32(bytes, 0) as usize, bytes.len(), "declared size");
            assert_eq!(bytes.len() % 4, 0, "profile size is a multiple of 4");
            assert_eq!(&bytes[12..16], b"mntr");
            assert_eq!(&bytes[16..20], b"RGB ");
            assert_eq!(&bytes[20..24], b"XYZ ");
            assert_eq!(&bytes[36..40], b"acsp");
            assert_eq!(&bytes[68..80], &[0, 0, 0xF6, 0xD6, 0, 1, 0, 0, 0, 0, 0xD3, 0x2D], "D50 illuminant");
            assert!(bytes[100..128].iter().all(|&b| b == 0), "reserved header bytes");
            let count = read_u32(bytes, 128) as usize;
            let table_end = 132 + count * 12;
            let mut tags = Vec::new();
            for i in 0..count {
                let e = 132 + i * 12;
                let sig: [u8; 4] = bytes[e..e + 4].try_into().unwrap();
                let (off, size) = (read_u32(bytes, e + 4) as usize, read_u32(bytes, e + 8) as usize);
                assert!(off >= table_end, "{sig:?} overlaps the tag table");
                assert_eq!(off % 4, 0, "{sig:?} is 4-byte aligned");
                assert!(off + size <= bytes.len(), "{sig:?} runs past the end");
                assert!(!tags.iter().any(|(s, _, _)| *s == sig), "{sig:?} twice");
                tags.push((sig, off, size));
            }
            Self { bytes, tags }
        }

        fn tag(&self, sig: &[u8; 4]) -> &'a [u8] {
            let &(_, off, size) = self.tags.iter().find(|(s, _, _)| s == sig).unwrap_or_else(|| panic!("no {sig:?}"));
            &self.bytes[off..off + size]
        }

        fn xyz(&self, sig: &[u8; 4]) -> [f64; 3] {
            let t = self.tag(sig);
            assert_eq!(&t[..4], b"XYZ ");
            assert_eq!(t.len(), 20);
            [from_s15f16(t, 8), from_s15f16(t, 12), from_s15f16(t, 16)]
        }

        fn xyz_raw(&self, sig: &[u8; 4]) -> [i32; 3] {
            let t = self.tag(sig);
            [8, 12, 16].map(|o| read_u32(t, o) as i32)
        }

        fn mluc_en_us(&self, sig: &[u8; 4]) -> String {
            let t = self.tag(sig);
            assert_eq!(&t[..4], b"mluc");
            assert_eq!(read_u32(t, 8), 1, "one record");
            assert_eq!(read_u32(t, 12), 12, "record size");
            assert_eq!(&t[16..20], b"enUS");
            let (len, off) = (read_u32(t, 20) as usize, read_u32(t, 24) as usize);
            assert!(off + len <= t.len());
            let units: Vec<u16> = t[off..off + len].chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
            String::from_utf16(&units).unwrap()
        }

        fn para(&self, sig: &[u8; 4]) -> [f64; 5] {
            let t = self.tag(sig);
            assert_eq!(&t[..4], b"para");
            assert_eq!(u16::from_be_bytes([t[8], t[9]]), 3, "function type 3");
            assert_eq!(t.len(), 12 + 5 * 4);
            [12, 16, 20, 24, 28].map(|o| from_s15f16(t, o))
        }
    }

    fn assert_close(what: &str, got: [f64; 3], want: [f64; 3], tol: f64) {
        for i in 0..3 {
            assert!((got[i] - want[i]).abs() < tol, "{what}: {got:?} vs {want:?}");
        }
    }

    /// The v4 profiles parse, and carry what each space is made of.
    #[test]
    fn v4_profiles_parse_with_the_right_values() {
        for (cs, name) in [(ColorSpace::Srgb, "sRGB"), (ColorSpace::Rec2020, "Rec. 2020"), (ColorSpace::LinearSrgb, "Linear sRGB")] {
            let bytes = build_icc_profile(cs);
            let p = Parsed::new(&bytes);
            assert_eq!(read_u32(&bytes, 8), 0x0430_0000, "{name}: version 4.3");
            assert_eq!(p.tags.len(), 10);
            assert_eq!(p.mluc_en_us(b"desc"), name);
            assert_eq!(p.mluc_en_us(b"cprt"), COPYRIGHT);
            assert_close("wtpt", p.xyz(b"wtpt"), PCS_D50, 1e-9);
            // RGB white lands exactly on D50.
            let (r, g, b) = (p.xyz_raw(b"rXYZ"), p.xyz_raw(b"gXYZ"), p.xyz_raw(b"bXYZ"));
            assert_eq!([r[0] + g[0] + b[0], r[1] + g[1] + b[1], r[2] + g[2] + b[2]], [0xF6D6, 0x10000, 0xD32D]);
            // The three curves are one.
            assert_eq!(p.tag(b"rTRC").as_ptr(), p.tag(b"gTRC").as_ptr());
            assert_eq!(p.tag(b"rTRC").as_ptr(), p.tag(b"bTRC").as_ptr());
            let want = crate::colorimetry::rgb_space(cs).transfer.icc_parametric();
            let got = p.para(b"rTRC");
            for i in 0..5 {
                assert!((got[i] - want[i]).abs() <= 0.5 / 65536.0 + 1e-12, "{name} para[{i}]: {got:?} vs {want:?}");
            }
            // chad: Bradford D65 → D50 (Lindbloom).
            let chad = p.tag(b"chad");
            assert_eq!(&chad[..4], b"sf32");
            assert_eq!(chad.len(), 8 + 36);
            let expected = [1.0478112, 0.0228866, -0.0501270, 0.0295424, 0.9904844, -0.0170491, -0.0092345, 0.0150436, 0.7521316];
            for (i, e) in expected.iter().enumerate() {
                assert!((from_s15f16(chad, 8 + i * 4) - e).abs() < 1e-3, "chad[{i}]: {}", from_s15f16(chad, 8 + i * 4));
            }
        }
    }

    /// The well-known D50-adapted sRGB colorants, and the sRGB curve.
    #[test]
    fn srgb_profile_is_srgb() {
        let bytes = build_icc_profile(ColorSpace::Srgb);
        let p = Parsed::new(&bytes);
        assert_close("rXYZ", p.xyz(b"rXYZ"), [0.4361, 0.2225, 0.0139], 2e-4);
        assert_close("gXYZ", p.xyz(b"gXYZ"), [0.3851, 0.7169, 0.0971], 2e-4);
        assert_close("bXYZ", p.xyz(b"bXYZ"), [0.1431, 0.0606, 0.7141], 2e-4);
        let [g, a, b, c, d] = p.para(b"rTRC");
        assert!((g - 2.4).abs() < 1e-4 && (a - 1.0 / 1.055).abs() < 1e-4 && (b - 0.055 / 1.055).abs() < 1e-4);
        assert!((c - 1.0 / 12.92).abs() < 1e-4 && (d - 0.04045).abs() < 1e-4);
    }

    /// Rec. 2020's D50-adapted colorants (as in widely used Rec. 2020
    /// profiles, e.g. Elle Stone's) and the BT.709 curve.
    #[test]
    fn rec2020_profile_is_rec2020() {
        let bytes = build_icc_profile(ColorSpace::Rec2020);
        let p = Parsed::new(&bytes);
        assert_close("rXYZ", p.xyz(b"rXYZ"), [0.6734, 0.2790, -0.0019], 2e-4);
        assert_close("gXYZ", p.xyz(b"gXYZ"), [0.1656, 0.6753, 0.0299], 2e-4);
        assert_close("bXYZ", p.xyz(b"bXYZ"), [0.1251, 0.0456, 0.7969], 2e-4);
        let [g, a, b, c, d] = p.para(b"rTRC");
        assert!((g - 1.0 / 0.45).abs() < 1e-4 && (a - 1.0 / 1.0993).abs() < 1e-4 && (b - 0.0993 / 1.0993).abs() < 1e-4);
        assert!((c - 1.0 / 4.5).abs() < 1e-4 && (d - 0.081243).abs() < 1e-4);
    }

    /// The print spaces' profiles parse as the other v4 profiles do, named
    /// without either trade name alone, with their colorants adapted to D50
    /// (Adobe RGB (1998)'s from D65 by Bradford, as in widely used profiles;
    /// ROMM RGB's are its own, its white being D50) and their curves.
    #[test]
    fn print_profiles_parse_with_the_right_values() {
        for (cs, name, colorants, para) in [
            (
                ColorSpace::AdobeRgbCompatible,
                "Adobe RGB (1998) compatible",
                [[0.6097, 0.3111, 0.0195], [0.2053, 0.6257, 0.0609], [0.1492, 0.0632, 0.7446]],
                [563.0 / 256.0, 1.0, 0.0, 1.0, 0.0],
            ),
            (
                ColorSpace::Romm,
                "ROMM RGB (ProPhoto compatible)",
                [[0.7977, 0.2880, 0.0], [0.1352, 0.7119, 0.0], [0.0313, 0.0001, 0.8249]],
                [1.8, 1.0, 0.0, 1.0 / 16.0, 1.0 / 32.0],
            ),
        ] {
            let bytes = build_icc_profile(cs);
            let p = Parsed::new(&bytes);
            assert_eq!(read_u32(&bytes, 8), 0x0430_0000, "{name}: version 4.3");
            assert_eq!(p.tags.len(), 10);
            assert_eq!(p.mluc_en_us(b"desc"), name);
            assert_eq!(profile_description(cs), name);
            assert_close("wtpt", p.xyz(b"wtpt"), PCS_D50, 1e-9);
            assert_close(&format!("{name} rXYZ"), p.xyz(b"rXYZ"), colorants[0], 3e-4);
            assert_close(&format!("{name} gXYZ"), p.xyz(b"gXYZ"), colorants[1], 3e-4);
            assert_close(&format!("{name} bXYZ"), p.xyz(b"bXYZ"), colorants[2], 3e-4);
            let (r, g, b) = (p.xyz_raw(b"rXYZ"), p.xyz_raw(b"gXYZ"), p.xyz_raw(b"bXYZ"));
            assert_eq!([r[0] + g[0] + b[0], r[1] + g[1] + b[1], r[2] + g[2] + b[2]], [0xF6D6, 0x10000, 0xD32D]);
            let got = p.para(b"rTRC");
            for i in 0..5 {
                assert!((got[i] - para[i]).abs() <= 0.5 / 65536.0 + 1e-12, "{name} para[{i}]: {got:?} vs {para:?}");
            }
        }
        // Adobe RGB (1998)'s 563/256 is exact in s15Fixed16.
        let adobe = build_icc_profile(ColorSpace::AdobeRgbCompatible);
        assert_eq!(Parsed::new(&adobe).para(b"rTRC")[0], 563.0 / 256.0);
    }

    /// A known colour, rendered by the develop chain's output step for each
    /// export space (`output::output_rgb`), read back through that space's
    /// profile as a colour-managed reader would (its parametric curve, then
    /// its colorants to the D50 connection space) is the colour that went
    /// in: the profile describes the pixels the engine writes.
    #[test]
    fn each_profile_round_trips_a_known_colour_through_the_output_step() {
        use crate::colorimetry::{bradford_adaptation, mat_mul, mat_vec, rgb_to_xyz_matrix, xy_to_xyz, D65_XY, REC2020_PRIMARIES_XY};
        use crate::output::{output_rgb, OutputSettings, OutputTarget};
        use crate::working_space::Gamut;
        // A muted orange, a blue-green and a grey in linear sRGB, so inside
        // every space here and the output step only converts them, taken to
        // rendered linear Rec. 2020.
        let to_2020 = crate::working_space::conversion(Gamut::Srgb, Gamut::Rec2020);
        let colours = [[0.40f32, 0.22, 0.10], [0.05, 0.30, 0.28], [0.18, 0.18, 0.18]]
            .map(|c| crate::working_space::apply(&to_2020, c).map(f64::from));
        let d65 = xy_to_xyz(D65_XY.0, D65_XY.1);
        let to_pcs = mat_mul(&bradford_adaptation(&d65, &PCS_D50), &rgb_to_xyz_matrix(&REC2020_PRIMARIES_XY, &d65));
        for (cs, target) in [
            (ColorSpace::Srgb, OutputTarget::Srgb),
            (ColorSpace::Rec2020, OutputTarget::Rec2020),
            (ColorSpace::AdobeRgbCompatible, OutputTarget::AdobeRgb),
            (ColorSpace::Romm, OutputTarget::Romm),
        ] {
            let bytes = build_icc_profile(cs);
            let p = Parsed::new(&bytes);
            let [g, a, b, c, d] = p.para(b"rTRC");
            let curve = |v: f64| if v >= d { (a * v + b).powf(g) } else { c * v };
            let (rx, gx, bx) = (p.xyz(b"rXYZ"), p.xyz(b"gXYZ"), p.xyz(b"bXYZ"));
            let settings = OutputSettings::sdr(target, Gamut::Rec2020, false);
            for colour in colours {
                let encoded = output_rgb(colour.map(|v| v as f32), &settings);
                // As a 16-bit file holds it.
                let lin = encoded.map(|e| curve((f64::from(e) * 65535.0).round() / 65535.0));
                let got: [f64; 3] = std::array::from_fn(|i| rx[i] * lin[0] + gx[i] * lin[1] + bx[i] * lin[2]);
                let want = mat_vec(&to_pcs, &colour);
                assert_close(&format!("{cs:?} {colour:?} (encoded {encoded:?})"), got, want, 6e-4);
            }
        }
    }

    /// The Display P3 and legacy sRGB profiles are structurally valid too.
    #[test]
    fn every_profile_parses() {
        for bytes in [build_icc_profile(ColorSpace::DisplayP3), legacy_srgb_icc_profile()] {
            Parsed::new(&bytes);
        }
        let p3 = build_icc_profile(ColorSpace::DisplayP3);
        let p = Parsed::new(&p3);
        assert_eq!(read_u32(&p3, 8), 0x0240_0000);
        for sig in [b"desc", b"cprt", b"wtpt", b"chad", b"rXYZ", b"gXYZ", b"bXYZ", b"rTRC", b"gTRC", b"bTRC"] {
            p.tag(sig);
        }
    }

    // ------------------------------------------------------------
    // PNG chunks
    // ------------------------------------------------------------

    /// Every chunk of a PNG: type and data, each CRC checked.
    fn png_chunks(png: &[u8]) -> Vec<([u8; 4], Vec<u8>)> {
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        let mut out = Vec::new();
        let mut i = 8;
        while i < png.len() {
            let len = read_u32(png, i) as usize;
            let kind: [u8; 4] = png[i + 4..i + 8].try_into().unwrap();
            let data = &png[i + 8..i + 8 + len];
            let mut crc = flate2::Crc::new();
            crc.update(&png[i + 4..i + 8 + len]);
            assert_eq!(crc.sum(), read_u32(png, i + 8 + len), "{} CRC", String::from_utf8_lossy(&kind));
            out.push((kind, data.to_vec()));
            i += 12 + len;
        }
        assert_eq!(i, png.len());
        out
    }

    /// The chunks' kinds in order, a run of `IDAT` (the encoder streams its data in several) as one.
    fn kinds(chunks: &[([u8; 4], Vec<u8>)]) -> Vec<String> {
        let mut kinds: Vec<String> = chunks.iter().map(|(k, _)| String::from_utf8_lossy(k).into_owned()).collect();
        kinds.dedup_by(|a, b| a == "IDAT" && b == "IDAT");
        kinds
    }

    fn sample_png(cs: ColorSpace) -> Vec<u8> {
        let px: Vec<u16> = (0..3 * 2 * 4).map(|i| (i * 2731) as u16).collect();
        encode_png_16(&px, 3, 2, cs).unwrap()
    }

    #[test]
    fn png_chunks_are_in_a_legal_order_with_correct_crcs() {
        let srgb = png_chunks(&sample_png(ColorSpace::Srgb));
        assert_eq!(kinds(&srgb), ["IHDR", "sRGB", "IDAT", "IEND"]);
        assert_eq!(srgb[1].1, [0]);

        for (cs, cicp, name) in [
            (ColorSpace::DisplayP3, [12u8, 13, 0, 1], &b"Display P3"[..]),
            (ColorSpace::Rec2020, [9, 1, 0, 1], &b"Rec. 2020"[..]),
        ] {
            let chunks = png_chunks(&sample_png(cs));
            assert_eq!(kinds(&chunks), ["IHDR", "cICP", "iCCP", "IDAT", "IEND"], "{cs:?}");
            assert_eq!(chunks[1].1, cicp);
            // iCCP: name, NUL, method 0, then the zlib'd profile.
            let iccp = &chunks[2].1;
            assert_eq!(&iccp[..name.len()], name);
            assert_eq!(&iccp[name.len()..name.len() + 2], &[0, 0]);
            let mut profile = Vec::new();
            std::io::Read::read_to_end(&mut flate2::read::ZlibDecoder::new(&iccp[name.len() + 2..]), &mut profile).unwrap();
            assert_eq!(profile, build_icc_profile(cs));
        }
    }

    /// The print spaces' PNGs carry their profile in `iCCP` alone: neither
    /// has an H.273 code point for `cICP`.
    #[test]
    fn print_space_pngs_carry_their_profile() {
        for cs in [ColorSpace::AdobeRgbCompatible, ColorSpace::Romm] {
            let chunks = png_chunks(&sample_png(cs));
            assert_eq!(kinds(&chunks), ["IHDR", "iCCP", "IDAT", "IEND"], "{cs:?}");
            let name = profile_description(cs).as_bytes();
            let iccp = &chunks[1].1;
            assert_eq!(&iccp[..name.len()], name);
            assert_eq!(&iccp[name.len()..name.len() + 2], &[0, 0]);
            let mut profile = Vec::new();
            std::io::Read::read_to_end(&mut flate2::read::ZlibDecoder::new(&iccp[name.len() + 2..]), &mut profile).unwrap();
            assert_eq!(profile, build_icc_profile(cs));
        }
    }

    /// A PNG reader reads each back with its pixels and colour information.
    #[test]
    fn png_reader_reads_the_tags() {
        for cs in [ColorSpace::Srgb, ColorSpace::DisplayP3, ColorSpace::Rec2020, ColorSpace::AdobeRgbCompatible, ColorSpace::Romm] {
            let png = sample_png(cs);
            let mut reader = png::Decoder::new(std::io::Cursor::new(&png)).read_info().unwrap();
            let mut buf = vec![0; reader.output_buffer_size()];
            reader.next_frame(&mut buf).unwrap();
            let info = reader.info();
            assert_eq!(info.icc_profile.is_some(), cs != ColorSpace::Srgb, "{cs:?}");
            assert_eq!(info.srgb.is_some(), cs == ColorSpace::Srgb, "{cs:?}");
            assert_eq!(u16::from_be_bytes([buf[2], buf[3]]), 2731);
        }
    }
}
