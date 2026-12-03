//! ICC profiles of printers and papers (and of other RGB or CMYK devices),
//! read for previewing a print (`crate::print_preview`). Written from the
//! ICC specification, ICC.1:2010 (profile version 4.3) and ICC.1:2001-04
//! (version 2), and nothing else.
//!
//! What is read: the header, the tag table, the media white (`wtpt`), the
//! description (`desc`), the device-to-PCS and PCS-to-device tables for
//! each rendering intent (`A2B0`–`A2B2`, `B2A0`–`B2A2`, in `mft1`, `mft2`,
//! `mAB ` or `mBA `), the gamut tag (`gamt`), and a matrix/TRC model
//! (`rXYZ`, `gXYZ`, `bXYZ`, `rTRC`, `gTRC`, `bTRC`) for an RGB profile
//! without tables. The device is RGB or CMYK; the PCS is XYZ or Lab.
//!
//! The file is untrusted: every size is checked before it is used, counts
//! are bounded (`MAX_PROFILE_BYTES`, `MAX_TAGS`, `lut::MAX_CLUT_VALUES`,
//! `curve::MAX_CURVE_ENTRIES`), offsets are checked in 64-bit arithmetic,
//! every number read is finite, and every refusal is a sentence the app
//! can show.

mod curve;
mod lut;
mod read;

pub use curve::Curve;
pub use lut::{Encoding, Lut};

use read::{sig_text, Bytes};
use std::sync::Arc;

use crate::colorimetry::PCS_D50;

/// The largest profile read: real printer profiles are under 4 MiB.
pub const MAX_PROFILE_BYTES: usize = 16 << 20;
/// The most tags a profile may list.
pub const MAX_TAGS: usize = 1024;
/// The tags this reads; a damaged tag of any other kind is ignored.
const USED_TAGS: [&[u8; 4]; 14] = [
    b"A2B0", b"A2B1", b"A2B2", b"B2A0", b"B2A1", b"B2A2", b"gamt", b"wtpt", b"rXYZ", b"gXYZ", b"bXYZ", b"rTRC", b"gTRC", b"bTRC",
];

/// The longest description kept, in characters.
pub const MAX_DESCRIPTION_CHARS: usize = 200;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeviceSpace {
    Rgb,
    Cmyk,
}

impl DeviceSpace {
    pub fn channels(self) -> usize {
        match self {
            DeviceSpace::Rgb => 3,
            DeviceSpace::Cmyk => 4,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pcs {
    Xyz,
    Lab,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ProfileClass {
    Output,
    Display,
    Input,
    ColourSpace,
}

/// A rendering intent: how colours the device cannot make are brought in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Intent {
    Perceptual = 0,
    RelativeColorimetric = 1,
    Saturation = 2,
}

impl Intent {
    pub fn from_code(code: u32) -> Result<Intent, String> {
        match code {
            0 => Ok(Intent::Perceptual),
            1 => Ok(Intent::RelativeColorimetric),
            2 => Ok(Intent::Saturation),
            _ => Err(format!("Rendering intent {code} is not one of 0 (perceptual), 1 (relative colorimetric) or 2 (saturation).")),
        }
    }
}

/// An RGB device described by three colorants and three curves.
#[derive(Clone, Debug)]
pub struct MatrixTrc {
    /// Linear device RGB to PCS XYZ, row-major (the colorants are its columns).
    pub matrix: [f64; 9],
    pub inverse: [f64; 9],
    pub curves: [Curve; 3],
}

/// A profile, read and checked.
#[derive(Clone, Debug)]
pub struct Profile {
    /// Major and minor version (2.x or 4.x).
    pub version: (u8, u8),
    pub class: ProfileClass,
    pub device: DeviceSpace,
    pub pcs: Pcs,
    /// The profile's own name for itself, or empty.
    pub description: String,
    /// The paper (or medium) white as PCS XYZ: `wtpt`, or D50 without one.
    pub media_white: [f64; 3],
    /// Shared where tags name the same bytes.
    a2b: [Option<Arc<Lut>>; 3],
    b2a: [Option<Arc<Lut>>; 3],
    gamut: Option<Arc<Lut>>,
    matrix: Option<MatrixTrc>,
}

/// The facts about a profile the app shows and stores.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSummary {
    pub description: String,
    /// "rgb" or "cmyk".
    pub device: String,
    /// "output", "display", "input" or "colour space".
    pub class: String,
    pub version: String,
    /// Whether the profile has a perceptual table of its own (otherwise
    /// the perceptual intent is the colorimetric one).
    pub has_perceptual: bool,
    /// Whether the profile carries its own gamut tag.
    pub has_gamut_tag: bool,
    /// Whether the profile is a matrix and three curves rather than tables.
    pub is_matrix: bool,
}

impl Profile {
    /// Reads and checks a profile. Every refusal is a sentence.
    pub fn parse(data: &[u8]) -> Result<Profile, String> {
        if data.len() < 132 {
            return Err(format!("This file is {} bytes, too small to be an ICC profile.", data.len()));
        }
        if data.len() > MAX_PROFILE_BYTES {
            return Err(format!("This file is larger than the {} MB an ICC profile is read up to.", MAX_PROFILE_BYTES >> 20));
        }
        let all = Bytes::new(data);
        if &all.sig_at(36)? != b"acsp" {
            return Err("This file is not an ICC profile: it has no 'acsp' signature.".to_string());
        }
        let size = all.u32_at(0)? as usize;
        if size < 132 || size > data.len() {
            return Err(format!("The profile says it is {size} bytes, but the file has {}.", data.len()));
        }
        let bytes = Bytes::new(&data[..size]);
        let version = (bytes.u8_at(8)?, bytes.u8_at(9)? >> 4);
        if version.0 != 2 && version.0 != 4 {
            return Err(format!("This is a version {} profile; versions 2 and 4 are read.", version.0));
        }
        let class = match &bytes.sig_at(12)? {
            b"prtr" => ProfileClass::Output,
            b"mntr" => ProfileClass::Display,
            b"scnr" => ProfileClass::Input,
            b"spac" => ProfileClass::ColourSpace,
            b"link" => return Err("This is a device link profile, which joins two devices; a profile of one printer and paper is needed.".to_string()),
            b"abst" => return Err("This is an abstract profile, which describes an effect, not a printer.".to_string()),
            b"nmcl" => return Err("This is a named colour profile, a list of spot colours, not a printer.".to_string()),
            other => return Err(format!("This profile is of class '{}', which is not a device class.", sig_text(*other))),
        };
        let device = match &bytes.sig_at(16)? {
            b"RGB " => DeviceSpace::Rgb,
            b"CMYK" => DeviceSpace::Cmyk,
            b"GRAY" => return Err("This profile is for a grey-only device; RGB and CMYK printers are read.".to_string()),
            other => return Err(format!("This profile's device colours are '{}'; RGB and CMYK printers are read.", sig_text(*other))),
        };
        let pcs = match &bytes.sig_at(20)? {
            b"XYZ " => Pcs::Xyz,
            b"Lab " => Pcs::Lab,
            other => return Err(format!("This profile connects through '{}', which is neither XYZ nor Lab.", sig_text(*other))),
        };
        let count = bytes.u32_at(128)? as usize;
        if count > MAX_TAGS {
            return Err(format!("The profile lists {count} tags; at most {MAX_TAGS} are read."));
        }
        if 132 + count * 12 > size {
            return Err(format!("The profile lists {count} tags, more than its {size} bytes can hold."));
        }
        let mut tags: Vec<([u8; 4], usize, usize)> = Vec::with_capacity(count);
        for i in 0..count {
            let at = 132 + 12 * i;
            let sig = bytes.sig_at(at)?;
            let offset = bytes.u32_at(at + 4)? as usize;
            let len = bytes.u32_at(at + 8)? as usize;
            if offset.checked_add(len).is_none_or(|e| e > size) || len < 8 {
                // A tag this does not read may be damaged without harm; one it reads may not.
                if USED_TAGS.contains(&&sig) {
                    return Err(format!("The profile's '{}' tag lies outside the profile.", sig_text(sig)));
                }
                continue;
            }
            tags.push((sig, offset, len));
        }
        let find = |sig: &[u8; 4]| tags.iter().find(|t| &t.0 == sig).map(|t| (t.1, t.2));

        let channels = device.channels();
        // Tags may share their bytes (a profile's three intents often do):
        // each table is read once and shared, and all of them together are
        // held to `lut::MAX_PROFILE_CLUT_VALUES`.
        let mut budget = lut::MAX_PROFILE_CLUT_VALUES;
        let mut read: Vec<((usize, usize, usize, usize, bool), Arc<Lut>)> = Vec::new();
        let mut table = |sig: &[u8; 4], i: usize, o: usize, pcs_in: bool, name: &str| -> Result<Option<Arc<Lut>>, String> {
            let Some((at, len)) = find(sig) else { return Ok(None) };
            let key = (at, len, i, o, pcs_in);
            if let Some((_, lut)) = read.iter().find(|(k, _)| *k == key) {
                return Ok(Some(lut.clone()));
            }
            let lut = Arc::new(Lut::parse(&bytes, at, len, i, o, pcs_in, name, &mut budget)?);
            read.push((key, lut.clone()));
            Ok(Some(lut))
        };
        let (dev_in, dev_out) = ((channels, 3), (3, channels));
        let a2b = [
            table(b"A2B0", dev_in.0, dev_in.1, false, "perceptual table to the PCS (A2B0)")?,
            table(b"A2B1", dev_in.0, dev_in.1, false, "colorimetric table to the PCS (A2B1)")?,
            table(b"A2B2", dev_in.0, dev_in.1, false, "saturation table to the PCS (A2B2)")?,
        ];
        let b2a = [
            table(b"B2A0", dev_out.0, dev_out.1, true, "perceptual table to the device (B2A0)")?,
            table(b"B2A1", dev_out.0, dev_out.1, true, "colorimetric table to the device (B2A1)")?,
            table(b"B2A2", dev_out.0, dev_out.1, true, "saturation table to the device (B2A2)")?,
        ];
        let gamut = table(b"gamt", 3, 1, true, "gamut tag (gamt)")?;
        let matrix = if device == DeviceSpace::Rgb { parse_matrix_trc(&bytes, &find)? } else { None };
        let has_tables = a2b.iter().any(Option::is_some) && b2a.iter().any(Option::is_some);
        if !has_tables && matrix.is_none() {
            return Err(if a2b.iter().any(Option::is_some) || b2a.iter().any(Option::is_some) {
                "The profile has tables in one direction only; a print preview needs both, to the printer and back.".to_string()
            } else {
                "The profile has neither colour tables nor a matrix and curves, so it describes no colours.".to_string()
            });
        }
        if matrix.is_some() && !has_tables && pcs != Pcs::Xyz {
            return Err("The profile's matrix and curves connect through Lab, which the ICC specification does not allow.".to_string());
        }
        let media_white = match find(b"wtpt") {
            None => PCS_D50,
            Some((at, len)) => {
                let w = read_xyz(&bytes, at, len, "media white (wtpt)")?;
                if !(w[1] > 0.05 && w.iter().all(|&v| v > 0.0 && v < 2.0)) {
                    return Err("The profile's media white is not a colour a paper could be.".to_string());
                }
                w
            }
        };
        let description = find(b"desc").map(|(at, len)| read_description(&bytes, at, len)).unwrap_or_default();
        Ok(Profile { version, class, device, pcs, description, media_white, a2b, b2a, gamut, matrix })
    }

    pub fn summary(&self) -> ProfileSummary {
        ProfileSummary {
            description: self.description.clone(),
            device: match self.device {
                DeviceSpace::Rgb => "rgb",
                DeviceSpace::Cmyk => "cmyk",
            }
            .to_string(),
            class: match self.class {
                ProfileClass::Output => "output",
                ProfileClass::Display => "display",
                ProfileClass::Input => "input",
                ProfileClass::ColourSpace => "colour space",
            }
            .to_string(),
            version: format!("{}.{}", self.version.0, self.version.1),
            has_perceptual: self.has_tables() && self.b2a[0].is_some(),
            has_gamut_tag: self.has_gamut_tag(),
            is_matrix: !self.has_tables(),
        }
    }

    pub fn has_gamut_tag(&self) -> bool {
        self.gamut.is_some()
    }

    fn has_tables(&self) -> bool {
        self.a2b.iter().any(Option::is_some) && self.b2a.iter().any(Option::is_some)
    }

    /// The table for `intent` in a direction: its own, else the perceptual
    /// one (ICC.1:2010 8.4: tag 0 stands in for a missing intent), else
    /// whichever there is.
    fn pick(tables: &[Option<Arc<Lut>>; 3], intent: Intent) -> Option<&Lut> {
        Self::picked(tables, intent).and_then(|i| tables[i].as_deref())
    }

    /// Which table [`pick`](Self::pick) takes for `intent`: 0, 1 or 2.
    fn picked(tables: &[Option<Arc<Lut>>; 3], intent: Intent) -> Option<usize> {
        [intent as usize, 0, 1, 2].into_iter().find(|&i| tables[i].is_some())
    }

    /// Whether the table to the device that `intent` uses expects version
    /// 4's perceptual PCS, whose reference medium's black is above zero
    /// (ICC.1:2010 6.3.4.3): the perceptual (B2A0) or saturation (B2A2)
    /// table of a version 4 profile, as lcms treats them, and not the
    /// colorimetric one (B2A1) a profile without B2A0 falls back to.
    pub fn uses_v4_perceptual_black(&self, intent: Intent) -> bool {
        self.version.0 >= 4 && self.has_tables() && matches!(Self::picked(&self.b2a, intent), Some(0 | 2))
    }

    /// PCS XYZ (D50, relative to the medium for the colorimetric intents)
    /// to device values 0..1 through `intent`.
    pub fn to_device(&self, xyz: [f64; 3], intent: Intent) -> [f64; 4] {
        if self.has_tables() {
            if let Some(lut) = Self::pick(&self.b2a, intent) {
                let input = encode_pcs(xyz, self.pcs, lut.encoding);
                return lut.eval(&input);
            }
        }
        let m = self.matrix.as_ref().expect("a profile without tables has a matrix");
        let lin = mat3(&m.inverse, xyz);
        [m.curves[0].invert(lin[0]), m.curves[1].invert(lin[1]), m.curves[2].invert(lin[2]), 0.0]
    }

    /// Device values to PCS XYZ through `intent`.
    pub fn to_pcs(&self, device: [f64; 4], intent: Intent) -> [f64; 3] {
        if self.has_tables() {
            if let Some(lut) = Self::pick(&self.a2b, intent) {
                let out = lut.eval(&device);
                return decode_pcs([out[0], out[1], out[2]], self.pcs, lut.encoding);
            }
        }
        let m = self.matrix.as_ref().expect("a profile without tables has a matrix");
        let lin = [m.curves[0].eval(device[0]), m.curves[1].eval(device[1]), m.curves[2].eval(device[2])];
        mat3(&m.matrix, lin)
    }

    /// The gamut tag's answer for PCS XYZ: 0 inside, above 0 outside; None
    /// without the tag.
    pub fn gamut_tag(&self, xyz: [f64; 3]) -> Option<f64> {
        let lut = self.gamut.as_ref()?;
        Some(lut.eval(&encode_pcs(xyz, self.pcs, lut.encoding))[0])
    }
}

fn mat3(m: &[f64; 9], v: [f64; 3]) -> [f64; 3] {
    [
        m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
        m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
        m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
    ]
}

fn read_xyz(bytes: &Bytes, at: usize, len: usize, name: &str) -> Result<[f64; 3], String> {
    if &bytes.sig_at(at)? != b"XYZ " || len < 20 {
        return Err(format!("The profile's {name} is not an XYZ value."));
    }
    Ok([bytes.s15_at(at + 8)?, bytes.s15_at(at + 12)?, bytes.s15_at(at + 16)?])
}

type Find<'f> = dyn Fn(&[u8; 4]) -> Option<(usize, usize)> + 'f;

/// The matrix/TRC model, when all six tags are there; None when none of them is.
fn parse_matrix_trc(bytes: &Bytes, find: &Find) -> Result<Option<MatrixTrc>, String> {
    let colorants = [b"rXYZ", b"gXYZ", b"bXYZ"];
    let trcs = [b"rTRC", b"gTRC", b"bTRC"];
    let present = colorants.iter().chain(trcs.iter()).filter(|s| find(s).is_some()).count();
    if present == 0 {
        return Ok(None);
    }
    if present < 6 {
        return Err("The profile has some of the matrix and curve tags but not all six.".to_string());
    }
    let mut cols = [[0.0; 3]; 3];
    for (i, sig) in colorants.iter().enumerate() {
        let (at, len) = find(sig).expect("present");
        cols[i] = read_xyz(bytes, at, len, &format!("colorant ({})", sig_text(**sig)))?;
    }
    let matrix = [cols[0][0], cols[1][0], cols[2][0], cols[0][1], cols[1][1], cols[2][1], cols[0][2], cols[1][2], cols[2][2]];
    let inverse = invert3(&matrix).ok_or_else(|| "The profile's three colorants lie on one line, so its colours cannot be undone.".to_string())?;
    let mut curves = Vec::with_capacity(3);
    for sig in trcs {
        let (at, len) = find(sig).expect("present");
        let (curve, _) = Curve::parse(bytes, at, at + len).map_err(|e| format!("{e} (in its {})", sig_text(*sig)))?;
        curves.push(curve);
    }
    let curves: [Curve; 3] = curves.try_into().expect("three curves");
    Ok(Some(MatrixTrc { matrix, inverse, curves }))
}

fn invert3(m: &[f64; 9]) -> Option<[f64; 9]> {
    let c00 = m[4] * m[8] - m[5] * m[7];
    let c01 = m[5] * m[6] - m[3] * m[8];
    let c02 = m[3] * m[7] - m[4] * m[6];
    let det = m[0] * c00 + m[1] * c01 + m[2] * c02;
    if !det.is_finite() || det.abs() < 1e-9 {
        return None;
    }
    let inv = [
        c00,
        m[2] * m[7] - m[1] * m[8],
        m[1] * m[5] - m[2] * m[4],
        c01,
        m[0] * m[8] - m[2] * m[6],
        m[2] * m[3] - m[0] * m[5],
        c02,
        m[1] * m[6] - m[0] * m[7],
        m[0] * m[4] - m[1] * m[3],
    ];
    Some(inv.map(|v| v / det))
}

/// The description: a version 2 `desc` (ASCII) or a version 4 `mluc`
/// (UTF-16, the English record if there is one). Empty when unreadable;
/// control characters are dropped and the length is capped.
fn read_description(bytes: &Bytes, at: usize, len: usize) -> String {
    let text = (|| -> Result<String, String> {
        match &bytes.sig_at(at)? {
            b"desc" => {
                let n = (bytes.u32_at(at + 8)? as usize).min(len.saturating_sub(12)).min(4 * MAX_DESCRIPTION_CHARS);
                let raw = bytes.slice(at + 12, n)?;
                Ok(raw.iter().take_while(|&&b| b != 0).map(|&b| if b < 0x80 { b as char } else { '?' }).collect())
            }
            b"mluc" => {
                let records = (bytes.u32_at(at + 8)? as usize).min(64);
                let record_size = bytes.u32_at(at + 12)? as usize;
                if record_size < 12 {
                    return Ok(String::new());
                }
                let mut chosen = None;
                for r in 0..records {
                    let p = at + 16 + r * record_size;
                    let lang = bytes.slice(p, 2)?;
                    let (n, off) = (bytes.u32_at(p + 4)? as usize, bytes.u32_at(p + 8)? as usize);
                    if chosen.is_none() || lang == b"en" {
                        chosen = Some((n, off));
                    }
                    if lang == b"en" {
                        break;
                    }
                }
                let Some((n, off)) = chosen else { return Ok(String::new()) };
                let n = n.min(len.saturating_sub(off)).min(4 * MAX_DESCRIPTION_CHARS) & !1;
                let raw = bytes.slice(at.checked_add(off).ok_or("offset")?, n)?;
                let units: Vec<u16> = raw.chunks_exact(2).map(|b| u16::from_be_bytes([b[0], b[1]])).collect();
                Ok(String::from_utf16_lossy(&units).trim_end_matches('\0').to_string())
            }
            _ => Ok(String::new()),
        }
    })()
    .unwrap_or_default();
    text.chars().filter(|c| !c.is_control()).take(MAX_DESCRIPTION_CHARS).collect::<String>().trim().to_string()
}

// ---- The PCS encodings (ICC.1:2010 6.3.4.2, A.2 and A.3) --------------

/// CIE XYZ (D50 PCS, white Y = 1) to CIELAB against the PCS white.
pub fn xyz_to_lab(xyz: [f64; 3]) -> [f64; 3] {
    let f = |t: f64| if t > 216.0 / 24389.0 { t.cbrt() } else { (24389.0 / 27.0 * t + 16.0) / 116.0 };
    let [fx, fy, fz] = [f(xyz[0] / PCS_D50[0]), f(xyz[1] / PCS_D50[1]), f(xyz[2] / PCS_D50[2])];
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

pub fn lab_to_xyz(lab: [f64; 3]) -> [f64; 3] {
    let fy = (lab[0] + 16.0) / 116.0;
    let fx = fy + lab[1] / 500.0;
    let fz = fy - lab[2] / 200.0;
    let g = |f: f64| if f * f * f > 216.0 / 24389.0 { f * f * f } else { (116.0 * f - 16.0) * 27.0 / 24389.0 };
    [g(fx) * PCS_D50[0], g(fy) * PCS_D50[1], g(fz) * PCS_D50[2]]
}

/// PCS XYZ to a table's normalized input in its encoding.
pub fn encode_pcs(xyz: [f64; 3], pcs: Pcs, encoding: Encoding) -> [f64; 3] {
    match pcs {
        // u1Fixed15: 1.0 is 0x8000 of 0xFFFF.
        Pcs::Xyz => xyz.map(|v| v * 32768.0 / 65535.0),
        Pcs::Lab => {
            let [l, a, b] = xyz_to_lab(xyz);
            match encoding {
                Encoding::Lut16 => [l / 100.0 * 65280.0 / 65535.0, (a + 128.0) * 256.0 / 65535.0, (b + 128.0) * 256.0 / 65535.0],
                Encoding::Lut8 | Encoding::V4 => [l / 100.0, (a + 128.0) / 255.0, (b + 128.0) / 255.0],
            }
        }
    }
}

/// A table's normalized output in its encoding to PCS XYZ.
pub fn decode_pcs(v: [f64; 3], pcs: Pcs, encoding: Encoding) -> [f64; 3] {
    match pcs {
        Pcs::Xyz => v.map(|x| x * 65535.0 / 32768.0),
        Pcs::Lab => {
            let lab = match encoding {
                Encoding::Lut16 => [v[0] * 65535.0 / 65280.0 * 100.0, v[1] * 65535.0 / 256.0 - 128.0, v[2] * 65535.0 / 256.0 - 128.0],
                Encoding::Lut8 | Encoding::V4 => [v[0] * 100.0, v[1] * 255.0 - 128.0, v[2] * 255.0 - 128.0],
            };
            lab_to_xyz(lab)
        }
    }
}

/// CIEDE2000 colour difference between two CIELAB colours.
pub fn delta_e_2000(lab1: [f64; 3], lab2: [f64; 3]) -> f64 {
    use std::f64::consts::PI;
    let [l1, a1, b1] = lab1;
    let [l2, a2, b2] = lab2;
    let c1 = a1.hypot(b1);
    let c2 = a2.hypot(b2);
    let cm = 0.5 * (c1 + c2);
    let g = 0.5 * (1.0 - (cm.powi(7) / (cm.powi(7) + 25f64.powi(7))).sqrt());
    let a1p = (1.0 + g) * a1;
    let a2p = (1.0 + g) * a2;
    let c1p = a1p.hypot(b1);
    let c2p = a2p.hypot(b2);
    let hue = |b: f64, a: f64| {
        if a == 0.0 && b == 0.0 {
            0.0
        } else {
            let h = b.atan2(a).to_degrees();
            if h < 0.0 {
                h + 360.0
            } else {
                h
            }
        }
    };
    let h1p = hue(b1, a1p);
    let h2p = hue(b2, a2p);
    let dl = l2 - l1;
    let dc = c2p - c1p;
    let dh = if c1p * c2p == 0.0 {
        0.0
    } else if (h2p - h1p).abs() <= 180.0 {
        h2p - h1p
    } else if h2p - h1p > 180.0 {
        h2p - h1p - 360.0
    } else {
        h2p - h1p + 360.0
    };
    let dhh = 2.0 * (c1p * c2p).sqrt() * (dh.to_radians() / 2.0).sin();
    let lm = 0.5 * (l1 + l2);
    let cmp = 0.5 * (c1p + c2p);
    let hm = if c1p * c2p == 0.0 {
        h1p + h2p
    } else if (h1p - h2p).abs() <= 180.0 {
        0.5 * (h1p + h2p)
    } else if h1p + h2p < 360.0 {
        0.5 * (h1p + h2p + 360.0)
    } else {
        0.5 * (h1p + h2p - 360.0)
    };
    let t = 1.0 - 0.17 * (hm - 30.0).to_radians().cos() + 0.24 * (2.0 * hm).to_radians().cos() + 0.32 * (3.0 * hm + 6.0).to_radians().cos()
        - 0.20 * (4.0 * hm - 63.0).to_radians().cos();
    let d_theta = 30.0 * (-((hm - 275.0) / 25.0).powi(2)).exp();
    let rc = 2.0 * (cmp.powi(7) / (cmp.powi(7) + 25f64.powi(7))).sqrt();
    let sl = 1.0 + 0.015 * (lm - 50.0).powi(2) / (20.0 + (lm - 50.0).powi(2)).sqrt();
    let sc = 1.0 + 0.045 * cmp;
    let sh = 1.0 + 0.015 * cmp * t;
    let rt = -(2.0 * d_theta * PI / 180.0).sin() * rc;
    ((dl / sl).powi(2) + (dc / sc).powi(2) + (dhh / sh).powi(2) + rt * (dc / sc) * (dhh / sh)).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An `mft1` table of `points` per side between three channels: identity
    /// matrix, linear curves, a CLUT of mid grey.
    fn mft1(points: usize) -> Vec<u8> {
        let mut t = b"mft1\0\0\0\0".to_vec();
        t.extend_from_slice(&[3, 3, points as u8, 0]);
        for i in 0..9 {
            t.extend_from_slice(&(if i % 4 == 0 { 0x0001_0000u32 } else { 0 }).to_be_bytes());
        }
        let ramp: Vec<u8> = (0..=255).collect();
        (0..3).for_each(|_| t.extend_from_slice(&ramp));
        t.resize(t.len() + points.pow(3) * 3, 128);
        (0..3).for_each(|_| t.extend_from_slice(&ramp));
        t
    }

    /// An RGB printer profile of `version` whose tags are `(signature, index
    /// into `tables`)`: tags with the same index share their bytes.
    fn profile(version: u8, tags: &[(&[u8; 4], usize)], tables: &[Vec<u8>]) -> Vec<u8> {
        let mut data = vec![0u8; 132 + 12 * tags.len()];
        let mut offsets = Vec::new();
        for t in tables {
            offsets.push(data.len());
            data.extend_from_slice(t);
            data.resize(data.len().next_multiple_of(4), 0);
        }
        let size = data.len() as u32;
        data[0..4].copy_from_slice(&size.to_be_bytes());
        data[8] = version;
        data[12..16].copy_from_slice(b"prtr");
        data[16..20].copy_from_slice(b"RGB ");
        data[20..24].copy_from_slice(b"XYZ ");
        data[36..40].copy_from_slice(b"acsp");
        data[128..132].copy_from_slice(&(tags.len() as u32).to_be_bytes());
        for (n, (sig, i)) in tags.iter().enumerate() {
            let at = 132 + 12 * n;
            data[at..at + 4].copy_from_slice(*sig);
            data[at + 4..at + 8].copy_from_slice(&(offsets[*i] as u32).to_be_bytes());
            data[at + 8..at + 12].copy_from_slice(&(tables[*i].len() as u32).to_be_bytes());
        }
        data
    }

    /// Tables are held to a budget across the profile, and tags that share
    /// their bytes are read once and count once.
    #[test]
    fn a_profiles_tables_are_counted_together_and_shared_tags_read_once() {
        // 111³ × 3 values: just under one table's limit; two fit the
        // profile's budget, three do not.
        let big = || mft1(111);
        let all = [b"A2B0", b"A2B1", b"A2B2", b"B2A0", b"B2A1", b"B2A2"];
        let shared: Vec<(&[u8; 4], usize)> = all.iter().enumerate().map(|(n, s)| (*s, n / 3)).collect();
        let p = Profile::parse(&profile(2, &shared, &[big(), big()])).unwrap();
        assert!(Arc::ptr_eq(p.a2b[0].as_ref().unwrap(), p.a2b[2].as_ref().unwrap()));
        let three = [(all[0], 0), (all[1], 1), (all[3], 2)];
        let e = Profile::parse(&profile(2, &three, &[big(), big(), big()])).unwrap_err();
        assert!(e.contains("in all"), "{e}");
    }

    /// The v4 perceptual black goes with the table that is used: B2A0 or
    /// B2A2 of a version 4 profile, not B2A1 standing in for a missing B2A0.
    #[test]
    fn the_v4_perceptual_black_follows_the_table_picked() {
        let t = || mft1(2);
        let with = |version, sigs: &[&[u8; 4]]| {
            let tags: Vec<(&[u8; 4], usize)> = sigs.iter().enumerate().map(|(n, s)| (*s, n)).collect();
            Profile::parse(&profile(version, &tags, &vec![t(); sigs.len()])).unwrap()
        };
        let full = with(4, &[b"A2B0", b"A2B1", b"B2A0", b"B2A1", b"B2A2"]);
        assert!(full.uses_v4_perceptual_black(Intent::Perceptual));
        assert!(full.uses_v4_perceptual_black(Intent::Saturation));
        assert!(!full.uses_v4_perceptual_black(Intent::RelativeColorimetric));
        let no_perceptual = with(4, &[b"A2B1", b"B2A1"]);
        assert!(!no_perceptual.uses_v4_perceptual_black(Intent::Perceptual));
        assert!(!no_perceptual.uses_v4_perceptual_black(Intent::Saturation));
        let v2 = with(2, &[b"A2B0", b"B2A0"]);
        assert!(!v2.uses_v4_perceptual_black(Intent::Perceptual));
    }

    #[test]
    fn lab_and_xyz_round_trip() {
        for lab in [[50.0, 20.0, -30.0], [5.0, 0.0, 0.0], [95.0, -10.0, 60.0]] {
            let back = xyz_to_lab(lab_to_xyz(lab));
            for i in 0..3 {
                assert!((back[i] - lab[i]).abs() < 1e-9);
            }
        }
    }

    #[test]
    fn the_pcs_encodings_round_trip() {
        let xyz = lab_to_xyz([62.0, 31.0, -12.0]);
        for (pcs, enc) in [(Pcs::Lab, Encoding::Lut16), (Pcs::Lab, Encoding::V4), (Pcs::Xyz, Encoding::Lut16), (Pcs::Xyz, Encoding::V4)] {
            let back = decode_pcs(encode_pcs(xyz, pcs, enc), pcs, enc);
            for i in 0..3 {
                assert!((back[i] - xyz[i]).abs() < 1e-9, "{pcs:?} {enc:?}");
            }
        }
    }

    #[test]
    fn ciede2000_matches_sharma_wu_and_dalal() {
        // Pairs 1, 7 and 17 of Sharma, Wu and Dalal's published test data (2005).
        let pairs = [
            ([50.0, 2.6772, -79.7751], [50.0, 0.0, -82.7485], 2.0425),
            ([50.0, 0.0, 0.0], [50.0, -1.0, 2.0], 2.3669),
            ([50.0, 2.5, 0.0], [73.0, 25.0, -18.0], 27.1492),
        ];
        for (a, b, want) in pairs {
            assert!((delta_e_2000(a, b) - want).abs() < 1e-4, "{a:?} {b:?}");
        }
    }
}
