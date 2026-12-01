//! A DNG camera profile file (.dcp) of one calibration: what other RAW
//! software can load to check a matrix against its own rendering.
//!
//! Written from the Adobe DNG Specification 1.6.0.0, "Camera Profile File
//! Format": a little-endian TIFF whose magic number is 0x4352 ("IIRC")
//! instead of 42, with one IFD holding the profile's tags. This profile
//! has one illuminant: `UniqueCameraModel`, `ProfileName`,
//! `ProfileCopyright`, `ProfileEmbedPolicy` (allow copying),
//! `CalibrationIlluminant1`, `ColorMatrix1` and `ForwardMatrix1`. No tone
//! curve, no hue/saturation map, no look table: the matrix alone.

use crate::colorimetry::Mat3;

const UNIQUE_CAMERA_MODEL: u16 = 50708;
const COLOR_MATRIX_1: u16 = 50721;
const CALIBRATION_ILLUMINANT_1: u16 = 50778;
const PROFILE_NAME: u16 = 50936;
const PROFILE_EMBED_POLICY: u16 = 50941;
const PROFILE_COPYRIGHT: u16 = 50942;
const FORWARD_MATRIX_1: u16 = 50964;

const ASCII: u16 = 2;
const SHORT: u16 = 3;
const LONG: u16 = 4;
const SRATIONAL: u16 = 10;

/// The denominator every matrix entry is written over.
pub const DENOMINATOR: i32 = 10_000;

/// What the profile holds.
pub struct Profile<'a> {
    /// The camera's unique model name as RAW software matches profiles to
    /// files (Adobe's form is the make and model, "Canon EOS 6D Mark II").
    pub camera: &'a str,
    pub name: &'a str,
    pub copyright: &'a str,
    /// The EXIF LightSource code of the light the matrices are for.
    pub illuminant: u16,
    pub color_matrix: Mat3,
    pub forward_matrix: Mat3,
}

enum Value {
    Ascii(Vec<u8>),
    Short(u16),
    Long(u32),
    Rationals(Vec<i32>),
}

/// The profile as the bytes of a .dcp file.
pub fn write(p: &Profile) -> Vec<u8> {
    let ascii = |s: &str| {
        let mut b: Vec<u8> = s.bytes().filter(|c| c.is_ascii() && *c != 0).collect();
        b.push(0);
        Value::Ascii(b)
    };
    let rationals = |m: &Mat3| Value::Rationals(m.iter().flatten().flat_map(|v| [(v * f64::from(DENOMINATOR)).round() as i32, DENOMINATOR]).collect());
    // Tags in ascending order, as TIFF requires.
    let entries = [
        (UNIQUE_CAMERA_MODEL, ascii(p.camera)),
        (COLOR_MATRIX_1, rationals(&p.color_matrix)),
        (CALIBRATION_ILLUMINANT_1, Value::Short(p.illuminant)),
        (PROFILE_NAME, ascii(p.name)),
        (PROFILE_EMBED_POLICY, Value::Long(0)),
        (PROFILE_COPYRIGHT, ascii(p.copyright)),
        (FORWARD_MATRIX_1, rationals(&p.forward_matrix)),
    ];
    let mut out = b"IIRC".to_vec();
    out.extend_from_slice(&8u32.to_le_bytes());
    let ifd_len = 2 + entries.len() * 12 + 4;
    let mut data: Vec<u8> = Vec::new();
    out.extend_from_slice(&(entries.len() as u16).to_le_bytes());
    for (tag, value) in &entries {
        let (typ, count, bytes): (u16, u32, Vec<u8>) = match value {
            Value::Ascii(b) => (ASCII, b.len() as u32, b.clone()),
            Value::Short(v) => (SHORT, 1, v.to_le_bytes().to_vec()),
            Value::Long(v) => (LONG, 1, v.to_le_bytes().to_vec()),
            Value::Rationals(v) => (SRATIONAL, (v.len() / 2) as u32, v.iter().flat_map(|x| x.to_le_bytes()).collect()),
        };
        out.extend_from_slice(&tag.to_le_bytes());
        out.extend_from_slice(&typ.to_le_bytes());
        out.extend_from_slice(&count.to_le_bytes());
        if bytes.len() <= 4 {
            let mut field = [0u8; 4];
            field[..bytes.len()].copy_from_slice(&bytes);
            out.extend_from_slice(&field);
        } else {
            let offset = 8 + ifd_len + data.len();
            out.extend_from_slice(&(offset as u32).to_le_bytes());
            data.extend_from_slice(&bytes);
            if data.len() % 2 == 1 {
                data.push(0);
            }
        }
    }
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&data);
    out
}

/// The name RAW software knows a camera by, from the decoder's
/// description of it: the make in Adobe's spelling, then the model
/// (`Fujifilm X-T5`, `Sony ILCE-7M3`, `Nikon Z 6_2`, `Canon EOS 6D Mark
/// II`). A best guess: check it against the software the profile is for.
pub fn unique_camera_model(format: crate::raw::RawFormatId, camera_model: &str) -> String {
    use crate::raw::RawFormatId;
    match format {
        RawFormatId::Raf => format!("Fujifilm {camera_model}"),
        _ => {
            let (make, rest) = camera_model.split_once(' ').unwrap_or((camera_model, ""));
            let make = match make.to_ascii_uppercase().as_str() {
                "SONY" => "Sony",
                "NIKON" => "Nikon",
                "CANON" => "Canon",
                _ => make,
            };
            format!("{make} {rest}").trim().to_string()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A minimal reader of the IFD written above.
    fn read(bytes: &[u8]) -> Vec<(u16, u16, u32, Vec<u8>, usize)> {
        let u16_at = |o: usize| u16::from_le_bytes([bytes[o], bytes[o + 1]]);
        let u32_at = |o: usize| u32::from_le_bytes(bytes[o..o + 4].try_into().unwrap());
        assert_eq!(&bytes[..4], b"IIRC");
        let ifd = u32_at(4) as usize;
        let n = u16_at(ifd) as usize;
        (0..n)
            .map(|k| {
                let e = ifd + 2 + 12 * k;
                let (tag, typ, count) = (u16_at(e), u16_at(e + 2), u32_at(e + 4));
                let size = count as usize * match typ { 2 => 1, 3 => 2, 4 => 4, _ => 8 };
                let at = if size <= 4 { e + 8 } else { u32_at(e + 8) as usize };
                (tag, typ, count, bytes[at..at + size].to_vec(), at)
            })
            .collect()
    }

    #[test]
    fn the_profile_reads_back() {
        let cm = [[0.6, -0.1, -0.05], [-0.45, 1.3, 0.17], [-0.1, 0.2, 0.62]];
        let fm = [[0.71, 0.12, 0.13], [0.28, 0.79, -0.07], [0.01, -0.21, 1.02]];
        let bytes = write(&Profile { camera: "Canon EOS 6D Mark II", name: "Chart", copyright: "", illuminant: 20, color_matrix: cm, forward_matrix: fm });
        let entries = read(&bytes);
        let tags: Vec<u16> = entries.iter().map(|e| e.0).collect();
        let mut sorted = tags.clone();
        sorted.sort_unstable();
        assert_eq!(tags, sorted);
        let get = |tag: u16| entries.iter().find(|e| e.0 == tag).unwrap();
        assert_eq!(get(UNIQUE_CAMERA_MODEL).3, b"Canon EOS 6D Mark II\0");
        assert_eq!(get(CALIBRATION_ILLUMINANT_1).3[..2], 20u16.to_le_bytes());
        for (tag, m) in [(COLOR_MATRIX_1, cm), (FORWARD_MATRIX_1, fm)] {
            let e = get(tag);
            assert_eq!((e.1, e.2), (SRATIONAL, 9));
            for i in 0..9 {
                let num = i32::from_le_bytes(e.3[i * 8..i * 8 + 4].try_into().unwrap());
                let den = i32::from_le_bytes(e.3[i * 8 + 4..i * 8 + 8].try_into().unwrap());
                assert!((f64::from(num) / f64::from(den) - m[i / 3][i % 3]).abs() < 1e-4);
            }
        }
        // Every value stored apart starts on a word boundary.
        assert!(entries.iter().all(|e| e.3.len() <= 4 || e.4 % 2 == 0));
    }

    #[test]
    fn camera_names_take_adobes_spelling() {
        use crate::raw::RawFormatId;
        assert_eq!(unique_camera_model(RawFormatId::Raf, "X-T5"), "Fujifilm X-T5");
        assert_eq!(unique_camera_model(RawFormatId::Arw, "SONY ILCE-7M3"), "Sony ILCE-7M3");
        assert_eq!(unique_camera_model(RawFormatId::Nef, "NIKON Z 6_2"), "Nikon Z 6_2");
        assert_eq!(unique_camera_model(RawFormatId::Cr2, "Canon EOS 6D Mark II"), "Canon EOS 6D Mark II");
    }
}
