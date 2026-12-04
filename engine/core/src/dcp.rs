//! Camera profiles the user adds: DNG camera profile files (`.dcp`), read
//! and applied as the Adobe DNG Specification (1.6.0.0) defines them, in
//! its chapters on camera profiles and on mapping camera colour to XYZ.
//! Written from that specification only.
//!
//! **The file.** A camera profile file is a TIFF whose magic number is
//! 0x4352 ("RC": "IIRC" little-endian, "MMCR" big-endian) in place of 42,
//! with one IFD holding profile tags:
//!
//! | Tag | Name | Here |
//! |---|---|---|
//! | 50708 | UniqueCameraModel | required; matched against the photo's camera ([`CameraProfile::matches_camera`]) |
//! | 50721, 50722 | ColorMatrix1, 2 | XYZ → camera, 3 × 3; the first required |
//! | 50778, 50779 | CalibrationIlluminant1, 2 | EXIF light-source codes |
//! | 50964, 50965 | ForwardMatrix1, 2 | camera → XYZ (D50) |
//! | 50936 | ProfileName | the menu's name |
//! | 50937 | ProfileHueSatMapDims | hue, saturation, value divisions |
//! | 50938, 50939 | ProfileHueSatMapData1, 2 | per illuminant |
//! | 50940 | ProfileToneCurve | (x, y) pairs in 0..1 |
//! | 50941 | ProfileEmbedPolicy | honoured: it decides which photos the profile may be used on ([`policy_allows`]) |
//! | 50942 | ProfileCopyright | kept for the record |
//! | 50981, 50982 | ProfileLookTableDims, Data | the look |
//! | 51107, 51108 | ProfileHueSatMapEncoding, ProfileLookTableEncoding | 0 linear, 1 sRGB: how the value axis is indexed |
//! | 51109 | BaselineExposureOffset | added to the camera's baseline exposure |
//!
//! Not read: the third illuminant of DNG 1.6 (`CalibrationIlluminant3`,
//! `ColorMatrix3`, …), `DefaultBlackRender`, `ProfileCalibrationSignature`
//! (a DCP has no camera calibration of its own to match).
//!
//! **The embed policy.** A profile says how it may be used
//! (ProfileEmbedPolicy; 0, "allow copying", when the tag is absent). The
//! specification lets a profile of policy 0, 1 or 2 process DNG files and
//! says of them that it "may not be used to process non-DNG files"; only
//! 3, "no restrictions", is free of that. Nothing here embeds a profile
//! in a file or copies one out of one, so that is the whole of the policy
//! for this engine: [`policy_allows`], which the host asks before it
//! offers or applies a profile on a photo.
//!
//! **Untrusted input.** The file comes from the user and may be anything:
//! the size is capped ([`MAX_DCP_BYTES`]), the IFD reader bounds every
//! offset and count against the file (`container::tiff`), each table's cells are
//! capped ([`MAX_TABLE_CELLS`]) and must match its dimensions exactly,
//! tables are allocated with `try_reserve`, and every number must be
//! finite. A file that breaks any of this is refused with a sentence.
//!
//! **Applying it** (the develop chain, with the working space):
//!
//! - The matrices give the RAW step's camera matrix for each white balance
//!   by the specification's method (`dng::camera_color`, through
//!   [`CameraProfile::calibration`]): two illuminants interpolated by
//!   inverse colour temperature, forward matrices when present. The white's
//!   weight also mixes the two hue/saturation maps ([`HsvTable::mix`]).
//! - The hue/saturation map and the look table are 3-D tables over hue,
//!   saturation and value in linear ProPhoto RGB (the specification's
//!   reference space, white D50: the working space's colour is adapted to
//!   D50 by Bradford and back). Each cell holds a hue shift in degrees and
//!   saturation and value scales; they are read trilinearly, hue wrapping
//!   round ([`apply_table`]). The map runs at the start of the tone pass,
//!   on scene data, its cells read at the value before the RAW step's
//!   exposure, where the specification places it ([`apply_table_at`]);
//!   the look table in the profile's part of it, before its
//!   tone curve, inside the profile's Amount.
//! - The tone curve, a monotone cubic through its points, becomes the
//!   profile's base curve (`tone_curve_lut`), on luminance, as the camera's
//!   own curves are. A profile without one keeps the camera's curve.
//! - The exposure. `BaselineExposureOffset` adds to a baseline exposure,
//!   which only a DNG states. A photo whose opening exposure was instead
//!   matched to the camera's preview through the opening curve
//!   (`RawDescription::matched_median`) takes, with a profile's curve,
//!   the exposure at which that curve renders the same median
//!   (`raw::look::exposure_for_curve`), and no offset: the opening
//!   exposure already holds the opening curve's lift of the midtones, and
//!   a profile's curve, which lifts them by its own amount, would
//!   otherwise count both. The host does this (`rawExposureForCurve`).

use serde::Serialize;

use crate::colorimetry::{self, Mat3};
use crate::dng::camera_color::{Calibration, DngCalibration};
use crate::container::tiff::{IfdEntry, TiffReader};

/// The largest camera profile file read (real ones are a few hundred
/// kilobytes; the largest tables allowed fit well inside).
pub const MAX_DCP_BYTES: usize = 16 << 20;
/// The most cells one table may have: 2^18 (a 90 × 30 × 32 map is 86,400;
/// an 8 MB table is far beyond any real one).
pub const MAX_TABLE_CELLS: usize = 1 << 18;
/// The largest saturation or value scale a table cell keeps (real ones are
/// near 1); larger ones are read as this.
pub const MAX_TABLE_SCALE: f32 = 16.0;
/// The most points a tone curve may have.
pub const MAX_CURVE_POINTS: usize = 8192;
/// The longest name or camera model kept, in characters.
pub const MAX_TEXT: usize = 256;
/// Entries of the base curve made from the tone curve.
pub const TONE_LUT_SIZE: usize = 4096;

const TAG_UNIQUE_CAMERA_MODEL: u16 = 50708;
const TAG_COLOR_MATRIX1: u16 = 50721;
const TAG_COLOR_MATRIX2: u16 = 50722;
const TAG_CALIBRATION_ILLUMINANT1: u16 = 50778;
const TAG_CALIBRATION_ILLUMINANT2: u16 = 50779;
const TAG_PROFILE_NAME: u16 = 50936;
const TAG_HUE_SAT_MAP_DIMS: u16 = 50937;
const TAG_HUE_SAT_MAP_DATA1: u16 = 50938;
const TAG_HUE_SAT_MAP_DATA2: u16 = 50939;
const TAG_PROFILE_TONE_CURVE: u16 = 50940;
const TAG_PROFILE_EMBED_POLICY: u16 = 50941;
const TAG_PROFILE_COPYRIGHT: u16 = 50942;
const TAG_FORWARD_MATRIX1: u16 = 50964;
const TAG_FORWARD_MATRIX2: u16 = 50965;
const TAG_LOOK_TABLE_DIMS: u16 = 50981;
const TAG_LOOK_TABLE_DATA: u16 = 50982;
const TAG_HUE_SAT_MAP_ENCODING: u16 = 51107;
const TAG_LOOK_TABLE_ENCODING: u16 = 51108;
const TAG_BASELINE_EXPOSURE_OFFSET: u16 = 51109;

/// ProfileEmbedPolicy's "no restrictions": the one policy under which a
/// profile may be used on a file that is not a DNG.
pub const EMBED_NO_RESTRICTIONS: u32 = 3;

/// Whether a profile whose ProfileEmbedPolicy is `embed_policy` may be
/// used on a photo of the RAW format `format` (`RawFormatId::as_str`): on a
/// DNG whatever the policy, on any other file only with "no restrictions"
/// (the module docs quote the rule). A policy past 3 is not one the
/// specification defines and is held to the strictest reading.
pub fn policy_allows(embed_policy: u32, format: &str) -> bool {
    embed_policy == EMBED_NO_RESTRICTIONS || format == crate::raw::RawFormatId::Dng.as_str()
}

/// A hue/saturation/value table: per cell a hue shift in degrees and
/// saturation and value scales, value divisions outermost, then hue, then
/// saturation (the specification's nesting).
#[derive(Clone, Debug, PartialEq)]
pub struct HsvTable {
    pub hue_divisions: u32,
    pub saturation_divisions: u32,
    pub value_divisions: u32,
    /// The value axis is indexed by sRGB-encoded value (encoding 1), else
    /// linear.
    pub srgb_value: bool,
    pub cells: Vec<[f32; 3]>,
}

/// A parsed camera profile.
#[derive(Clone, Debug, PartialEq)]
pub struct CameraProfile {
    pub name: String,
    pub camera_model: String,
    pub copyright: String,
    pub embed_policy: u32,
    pub illuminant1: u16,
    pub color_matrix1: [f64; 9],
    pub forward_matrix1: Option<[f64; 9]>,
    /// The second illuminant's set, when the profile has one.
    pub second: Option<(u16, [f64; 9], Option<[f64; 9]>)>,
    /// For illuminant 1, and 2 when there are two.
    pub hue_sat_map: Option<(HsvTable, Option<HsvTable>)>,
    pub look_table: Option<HsvTable>,
    /// Points, x increasing, in 0..1.
    pub tone_curve: Option<Vec<(f32, f32)>>,
    pub baseline_exposure_offset: f64,
}

/// What the app is told about a profile (`cameraProfileDescribe`).
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileDescription {
    pub name: String,
    pub camera_model: String,
    pub copyright: String,
    /// ProfileEmbedPolicy, 0..3 ([`policy_allows`]).
    pub embed_policy: u32,
    pub illuminants: Vec<u16>,
    pub has_hue_sat_map: bool,
    pub has_look_table: bool,
    /// The tone curve as a base curve (`TONE_LUT_SIZE` entries over 0..1),
    /// or `null` when the profile has none.
    pub base_curve: Option<Vec<f32>>,
    pub baseline_exposure_offset: f64,
    /// The colour calibration, for `cameraProfileWhite`.
    pub calibration: DngCalibration,
}

fn find(entries: &[IfdEntry], tag: u16) -> Option<&IfdEntry> {
    entries.iter().find(|e| e.tag == tag)
}

fn text(entries: &[IfdEntry], tag: u16) -> String {
    let Some(e) = find(entries, tag) else { return String::new() };
    // ASCII, or BYTE holding UTF-8 (both allowed for the name).
    if e.typ != 1 && e.typ != 2 && e.typ != 7 {
        return String::new();
    }
    let end = e.raw_bytes.iter().position(|&b| b == 0).unwrap_or(e.raw_bytes.len());
    let s = String::from_utf8_lossy(&e.raw_bytes[..end]);
    s.chars().filter(|c| !c.is_control()).take(MAX_TEXT).collect::<String>().trim().to_string()
}

fn number(entries: &[IfdEntry], tag: u16) -> Result<Option<f64>, String> {
    let Some(e) = find(entries, tag) else { return Ok(None) };
    let v = match e.typ {
        3 | 4 => e.as_u32().map(f64::from),
        5 | 10 | 11 | 12 => e.as_rational_vec().first().copied(),
        _ => None,
    };
    match v {
        Some(v) if v.is_finite() => Ok(Some(v)),
        _ => Err(format!("tag {tag} is not a number")),
    }
}

fn matrix(entries: &[IfdEntry], tag: u16, what: &str) -> Result<Option<[f64; 9]>, String> {
    let Some(e) = find(entries, tag) else { return Ok(None) };
    let values = e.as_rational_vec();
    if values.len() != 9 {
        return Err(format!("{what} is not a 3 × 3 matrix (a camera profile for three colours)"));
    }
    if values.iter().any(|v| !v.is_finite()) {
        return Err(format!("{what} has a value that is not a number"));
    }
    Ok(Some(std::array::from_fn(|i| values[i])))
}

fn dims(entries: &[IfdEntry], tag: u16, what: &str) -> Result<Option<(u32, u32, u32)>, String> {
    let Some(e) = find(entries, tag) else { return Ok(None) };
    let d = e.as_u32_vec().filter(|d| d.len() == 3).ok_or_else(|| format!("{what} dimensions are not three numbers"))?;
    let (h, s, v) = (d[0], d[1], d[2]);
    if h < 1 || s < 2 || v < 1 {
        return Err(format!("{what} needs at least 1 hue, 2 saturation and 1 value divisions, has {h}, {s}, {v}"));
    }
    let cells = (h as u64) * (s as u64) * (v as u64);
    if cells > MAX_TABLE_CELLS as u64 {
        return Err(format!("{what} has {cells} cells, more than the {MAX_TABLE_CELLS} allowed"));
    }
    Ok(Some((h, s, v)))
}

fn table(entries: &[IfdEntry], tag: u16, dims: (u32, u32, u32), srgb_value: bool, what: &str) -> Result<Option<HsvTable>, String> {
    let Some(e) = find(entries, tag) else { return Ok(None) };
    if e.typ != 11 {
        return Err(format!("{what} is not stored as floats"));
    }
    let n = (dims.0 as usize) * (dims.1 as usize) * (dims.2 as usize);
    if e.raw_bytes.len() != n * 12 {
        return Err(format!("{what} holds {} values where its dimensions need {}", e.raw_bytes.len() / 4, n * 3));
    }
    let mut cells: Vec<[f32; 3]> = Vec::new();
    cells.try_reserve_exact(n).map_err(|_| format!("{what} is too large to read"))?;
    for c in e.raw_bytes.chunks_exact(12) {
        // `TiffReader` stores values little-endian, whatever the file's order.
        let f = |i: usize| f32::from_le_bytes([c[i], c[i + 1], c[i + 2], c[i + 3]]);
        let (hue, sat, val) = (f(0), f(4), f(8));
        if !(hue.is_finite() && sat.is_finite() && val.is_finite()) {
            return Err(format!("{what} has a value that is not a number"));
        }
        // A negative scale means nothing; it is read as none. The GPU holds
        // the cells as half floats, where anything past 65,504 is infinite
        // and gives NaN pixels: the shift is wrapped into ±180 degrees (the
        // same turn) and the scales kept to 0..MAX_TABLE_SCALE.
        cells.push([hue - 360.0 * (hue / 360.0).round(), sat.clamp(0.0, MAX_TABLE_SCALE), val.clamp(0.0, MAX_TABLE_SCALE)]);
    }
    Ok(Some(HsvTable { hue_divisions: dims.0, saturation_divisions: dims.1, value_divisions: dims.2, srgb_value, cells }))
}

fn tone_curve(entries: &[IfdEntry]) -> Result<Option<Vec<(f32, f32)>>, String> {
    let Some(e) = find(entries, TAG_PROFILE_TONE_CURVE) else { return Ok(None) };
    let values = e.as_rational_vec();
    if values.len() < 4 || values.len() % 2 != 0 || values.len() / 2 > MAX_CURVE_POINTS {
        return Err("The tone curve is not between 2 and 8192 points".into());
    }
    let mut points: Vec<(f32, f32)> = Vec::new();
    points.try_reserve_exact(values.len() / 2).map_err(|_| "The tone curve is too large to read".to_string())?;
    for p in values.chunks_exact(2) {
        let (x, y) = (p[0] as f32, p[1] as f32);
        if !(x.is_finite() && y.is_finite() && (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y)) {
            return Err("The tone curve has a point outside 0 to 1".into());
        }
        if points.last().is_some_and(|&(px, _)| x <= px) {
            return Err("The tone curve's inputs do not rise".into());
        }
        points.push((x, y));
    }
    Ok(Some(points))
}

impl CameraProfile {
    /// Reads a camera profile file, or says why it cannot.
    pub fn parse(data: &[u8]) -> Result<Self, String> {
        if data.len() > MAX_DCP_BYTES {
            return Err(format!("This file is larger than a camera profile can be ({} MB at most)", MAX_DCP_BYTES >> 20));
        }
        let reader = TiffReader::camera_profile(data).map_err(|_| "This is not a camera profile (.dcp) file".to_string())?;
        let ifd = reader.read_ifd(0).map_err(|e| format!("This camera profile cannot be read: {e}"))?;
        let camera_model = text(&ifd, TAG_UNIQUE_CAMERA_MODEL);
        if camera_model.is_empty() {
            return Err("This camera profile does not say which camera it is for".into());
        }
        let color_matrix1 = matrix(&ifd, TAG_COLOR_MATRIX1, "ColorMatrix1")?.ok_or("This camera profile has no colour matrix")?;
        let color_matrix2 = matrix(&ifd, TAG_COLOR_MATRIX2, "ColorMatrix2")?;
        let illuminant = |tag| number(&ifd, tag).map(|v| v.map_or(0, |v| v.clamp(0.0, 65535.0) as u16));
        let illuminant1 = illuminant(TAG_CALIBRATION_ILLUMINANT1)?;
        let illuminant2 = illuminant(TAG_CALIBRATION_ILLUMINANT2)?;
        let forward_matrix1 = matrix(&ifd, TAG_FORWARD_MATRIX1, "ForwardMatrix1")?;
        let forward_matrix2 = matrix(&ifd, TAG_FORWARD_MATRIX2, "ForwardMatrix2")?;
        let second = color_matrix2.map(|cm| (illuminant2, cm, forward_matrix2));

        let encoding = |tag| number(&ifd, tag).map(|v| v == Some(1.0));
        let hsm_srgb = encoding(TAG_HUE_SAT_MAP_ENCODING)?;
        let hue_sat_map = match dims(&ifd, TAG_HUE_SAT_MAP_DIMS, "The hue/saturation map")? {
            Some(d) => {
                let first = table(&ifd, TAG_HUE_SAT_MAP_DATA1, d, hsm_srgb, "The hue/saturation map")?;
                let other = table(&ifd, TAG_HUE_SAT_MAP_DATA2, d, hsm_srgb, "The second hue/saturation map")?;
                match (first, other) {
                    (Some(a), b) => Some((a, if second.is_some() { b } else { None })),
                    (None, Some(b)) => Some((b, None)),
                    (None, None) => None,
                }
            }
            None => None,
        };
        let look_srgb = encoding(TAG_LOOK_TABLE_ENCODING)?;
        let look_table = match dims(&ifd, TAG_LOOK_TABLE_DIMS, "The look table")? {
            Some(d) => table(&ifd, TAG_LOOK_TABLE_DATA, d, look_srgb, "The look table")?,
            None => None,
        };
        let profile = CameraProfile {
            name: text(&ifd, TAG_PROFILE_NAME),
            camera_model,
            copyright: text(&ifd, TAG_PROFILE_COPYRIGHT),
            // Absent is 0 by the specification; a value it does not define is held to 0 too, the strictest.
            embed_policy: number(&ifd, TAG_PROFILE_EMBED_POLICY)?.map_or(0, |v| if v.fract() == 0.0 && (0.0..=3.0).contains(&v) { v as u32 } else { 0 }),
            illuminant1,
            color_matrix1,
            forward_matrix1,
            second,
            hue_sat_map,
            look_table,
            tone_curve: tone_curve(&ifd)?,
            baseline_exposure_offset: number(&ifd, TAG_BASELINE_EXPOSURE_OFFSET)?.unwrap_or(0.0).clamp(-10.0, 10.0),
        };
        profile.calibration().validate().map_err(|e| format!("This camera profile's colour cannot be used: {e}"))?;
        Ok(profile)
    }

    /// The profile's colour as the DNG colour method takes it: no analog
    /// balance, no camera calibration, no as-shot white of its own (the
    /// photo's comes with each call), `BaselineExposureOffset` as the
    /// baseline.
    pub fn calibration(&self) -> DngCalibration {
        DngCalibration {
            first: Calibration { illuminant: self.illuminant1, color_matrix: self.color_matrix1, forward_matrix: self.forward_matrix1, camera_calibration: None },
            second: self.second.map(|(illuminant, color_matrix, forward_matrix)| Calibration { illuminant, color_matrix, forward_matrix, camera_calibration: None }),
            analog_balance: [1.0, 1.0, 1.0],
            as_shot_neutral: None,
            as_shot_white_xy: None,
            baseline_exposure: self.baseline_exposure_offset,
        }
    }

    /// Whether the profile is for the camera called `model` (a photo's
    /// EXIF model, with or without the maker's name in front): letters and
    /// digits compared without case, the profile's name with or without its
    /// leading words. "Fujifilm X-T3" fits "X-T3" and "FUJIFILM X-T3", not
    /// "X-T30".
    pub fn matches_camera(&self, model: &str) -> bool {
        camera_matches(&self.camera_model, model)
    }

    /// Whether its embed policy lets it be used on a photo of `format`
    /// ([`policy_allows`]).
    pub fn allows_format(&self, format: &str) -> bool {
        policy_allows(self.embed_policy, format)
    }

    /// What the app is told about it.
    pub fn describe(&self) -> ProfileDescription {
        let mut illuminants = vec![self.illuminant1];
        if let Some((i, _, _)) = self.second {
            illuminants.push(i);
        }
        ProfileDescription {
            name: if self.name.is_empty() { self.camera_model.clone() } else { self.name.clone() },
            camera_model: self.camera_model.clone(),
            copyright: self.copyright.clone(),
            embed_policy: self.embed_policy,
            illuminants,
            has_hue_sat_map: self.hue_sat_map.is_some(),
            has_look_table: self.look_table.is_some(),
            base_curve: self.tone_curve.as_deref().map(|c| tone_curve_lut(c, TONE_LUT_SIZE)),
            baseline_exposure_offset: self.baseline_exposure_offset,
            calibration: self.calibration(),
        }
    }

    /// The tables for a white whose weight of the first calibration is
    /// `weight` (`DngCalibration::weight_for_kelvin`): the two maps mixed.
    pub fn tables(&self, weight: f32) -> ProfileTables {
        let hue_sat = self.hue_sat_map.as_ref().map(|(a, b)| match b {
            Some(b) => a.mix(b, weight),
            None => a.clone(),
        });
        ProfileTables { hue_sat, look: self.look_table.clone() }
    }
}

/// The host's calls (`cameraProfile…` in the wasm API): what a file is,
/// as JSON ([`ProfileDescription`]), or why it is not one.
pub fn describe_json(bytes: &[u8]) -> Result<String, String> {
    let p = CameraProfile::parse(bytes)?;
    serde_json::to_string(&p.describe()).map_err(|e| format!("JSON serialize: {e}"))
}

/// The RAW step's white balance for a profile's colour (`describe`'s
/// `calibration`, as JSON) on a photo whose decode applied `as_shot_gain`,
/// for the recipe's Temperature and Tint, as `raw::white_balance`'s
/// per-white matrix does for a DNG: JSON `{ wbRatio, camToRgb, kelvin,
/// tint, weight }`, `weight` the first illuminant's share for that white
/// (`setRawDevelop`'s `profileWeight`).
pub fn white_json(calibration_json: &str, as_shot_gain: [f32; 3], temperature: f32, tint: f32) -> Result<String, String> {
    let cal: DngCalibration = serde_json::from_str(calibration_json).map_err(|e| format!("Camera profile colour: {e}"))?;
    cal.validate()?;
    if as_shot_gain.iter().any(|g| !(g.is_finite() && *g > 0.0)) {
        return Err("The photo's white balance is not known, so a camera profile cannot be used with it".into());
    }
    let white = crate::raw::white_balance::measured_white(&cal, as_shot_gain, temperature, tint)?;
    let weight = white.kelvin.map_or(1.0, |k| cal.weight_for_kelvin(f64::from(k)) as f32);
    #[derive(Serialize)]
    #[serde(rename_all = "camelCase")]
    struct Out {
        #[serde(flatten)]
        white: crate::raw::RawWhite,
        weight: f32,
    }
    serde_json::to_string(&Out { white, weight }).map_err(|e| format!("JSON serialize: {e}"))
}

/// The recipe Temperature whose white reads `kelvin` at `tint` with this
/// profile's colour (`raw::white_balance::temperature_for_kelvin`).
pub fn temperature_for_kelvin(calibration_json: &str, as_shot_gain: [f32; 3], kelvin: f32, tint: f32) -> Result<f32, String> {
    let cal: DngCalibration = serde_json::from_str(calibration_json).map_err(|e| format!("Camera profile colour: {e}"))?;
    cal.validate()?;
    crate::raw::white_balance::temperature_for_kelvin(&cal, as_shot_gain, kelvin, tint)
}

/// Letters and digits, lower case.
fn squash(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// `CameraProfile::matches_camera` on two names: equal once squashed, or
/// one equal to the other with leading words dropped.
pub fn camera_matches(profile_model: &str, model: &str) -> bool {
    let tails = |s: &str| -> Vec<String> {
        let words: Vec<&str> = s.split_whitespace().collect();
        (0..words.len()).map(|k| squash(&words[k..].join(" "))).collect()
    };
    let (a, b) = (squash(profile_model), squash(model));
    if a.is_empty() || b.is_empty() {
        return false;
    }
    tails(profile_model).contains(&b) || tails(model).contains(&a)
}

impl HsvTable {
    /// `self · w + other · (1 − w)`, cell by cell (the specification's
    /// interpolation of the two maps). The shapes must match; the first
    /// table is kept when they do not.
    pub fn mix(&self, other: &HsvTable, w: f32) -> HsvTable {
        if self.cells.len() != other.cells.len() {
            return self.clone();
        }
        let w = w.clamp(0.0, 1.0);
        let cells = self.cells.iter().zip(&other.cells).map(|(a, b)| std::array::from_fn(|i| w * a[i] + (1.0 - w) * b[i])).collect();
        HsvTable { cells, ..self.clone() }
    }

    /// The cell at hue `h` (wrapping), saturation `s` and value `v` (each
    /// held inside the table).
    fn cell(&self, h: i64, s: i64, v: i64) -> [f32; 3] {
        let (hd, sd, vd) = (self.hue_divisions as i64, self.saturation_divisions as i64, self.value_divisions as i64);
        let h = h.rem_euclid(hd);
        let s = s.clamp(0, sd - 1);
        let v = v.clamp(0, vd - 1);
        self.cells[((v * hd + h) * sd + s) as usize]
    }

    /// The table's shift and scales at a colour of hue `hue` (0..6),
    /// saturation `sat` and value `val`, read trilinearly.
    pub fn lookup(&self, hue: f32, sat: f32, val: f32) -> [f32; 3] {
        let hf = hue / 6.0 * self.hue_divisions as f32;
        let sf = sat.clamp(0.0, 1.0) * (self.saturation_divisions - 1) as f32;
        let v = if self.srgb_value { crate::colorimetry::srgb_encode(val.clamp(0.0, 1.0)) } else { val.clamp(0.0, 1.0) };
        let vf = v * (self.value_divisions.max(1) - 1) as f32;
        let (h0, s0, v0) = (hf.floor(), sf.floor(), vf.floor());
        let (th, ts, tv) = (hf - h0, sf - s0, vf - v0);
        let mut out = [0.0f32; 3];
        for (dv, wv) in [(0, 1.0 - tv), (1, tv)] {
            for (dh, wh) in [(0, 1.0 - th), (1, th)] {
                for (ds, ws) in [(0, 1.0 - ts), (1, ts)] {
                    let w = wv * wh * ws;
                    if w == 0.0 {
                        continue;
                    }
                    let c = self.cell(h0 as i64 + dh, s0 as i64 + ds, v0 as i64 + dv);
                    for i in 0..3 {
                        out[i] += w * c[i];
                    }
                }
            }
        }
        out
    }
}

/// The tables applied for one white: the hue/saturation map (the two mixed)
/// and the look table.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ProfileTables {
    pub hue_sat: Option<HsvTable>,
    pub look: Option<HsvTable>,
}

/// Linear Rec. 2020 (D65) to linear ProPhoto RGB (D50), Bradford adapted,
/// and back: the tables' space. Row-major.
pub fn prophoto_matrices() -> ([f32; 9], [f32; 9]) {
    let d65 = colorimetry::xy_to_xyz(colorimetry::D65_XY.0, colorimetry::D65_XY.1);
    let rec2020 = colorimetry::rgb_to_xyz_matrix(&colorimetry::REC2020_PRIMARIES_XY, &d65);
    let prophoto = colorimetry::rgb_to_xyz_matrix(&PROPHOTO_PRIMARIES_XY, &colorimetry::PCS_D50);
    let adapt = colorimetry::bradford_adaptation(&d65, &colorimetry::PCS_D50);
    let to: Mat3 = colorimetry::mat_mul(&colorimetry::mat_inverse(&prophoto), &colorimetry::mat_mul(&adapt, &rec2020));
    let from = colorimetry::mat_inverse(&to);
    (crate::colorimetry::RowMat3::from(&to).0, crate::colorimetry::RowMat3::from(&from).0)
}

/// ProPhoto (ROMM) RGB's primaries, CIE 1931 xy.
pub const PROPHOTO_PRIMARIES_XY: [(f64, f64); 3] = [(0.7347, 0.2653), (0.1596, 0.8404), (0.0366, 0.0001)];

/// Hue (0..6), saturation and value of an RGB colour; saturation may pass 1
/// for a colour with a negative channel.
pub fn rgb_to_hsv(c: [f32; 3]) -> (f32, f32, f32) {
    let max = c[0].max(c[1]).max(c[2]);
    let min = c[0].min(c[1]).min(c[2]);
    let delta = max - min;
    if max <= 0.0 || delta <= 0.0 {
        return (0.0, 0.0, max);
    }
    let h = if max == c[0] {
        (c[1] - c[2]) / delta
    } else if max == c[1] {
        2.0 + (c[2] - c[0]) / delta
    } else {
        4.0 + (c[0] - c[1]) / delta
    };
    (h.rem_euclid(6.0), delta / max, max)
}

/// The inverse of [`rgb_to_hsv`] (hue 0..6).
pub fn hsv_to_rgb(h: f32, s: f32, v: f32) -> [f32; 3] {
    let h = h.rem_euclid(6.0);
    let i = h.floor();
    let f = h - i;
    let p = v * (1.0 - s);
    let q = v * (1.0 - s * f);
    let t = v * (1.0 - s * (1.0 - f));
    match i as i32 {
        0 => [v, t, p],
        1 => [q, v, p],
        2 => [p, v, t],
        3 => [p, q, v],
        4 => [t, p, v],
        _ => [v, p, q],
    }
}

/// One table on one colour of linear Rec. 2020: to ProPhoto, to HSV, the
/// cell's shift and scales (saturation kept at most 1 for a colour inside
/// the space, never pushed further out for one outside it), back.
pub fn apply_table(c: [f32; 3], table: &HsvTable, to_prophoto: &[f32; 9], from_prophoto: &[f32; 9]) -> [f32; 3] {
    apply_table_at(c, table, to_prophoto, from_prophoto, 1.0)
}

/// [`apply_table`] with the cell read at the value times `value_scale`;
/// the scales still apply to the value itself. The hue/saturation map
/// runs before the exposure in the specification's order (map, exposure,
/// look table, tone curve), but here after the RAW step has applied it:
/// it is read at `1 / gain` (the tone pass's `u_rawStep.y`), so a map
/// with more than one value division sees the value it was made for.
pub fn apply_table_at(c: [f32; 3], table: &HsvTable, to_prophoto: &[f32; 9], from_prophoto: &[f32; 9], value_scale: f32) -> [f32; 3] {
    use crate::colorimetry::apply;
    let p = apply(to_prophoto, c);
    let (h, s, v) = rgb_to_hsv(p);
    if v <= 0.0 {
        return c;
    }
    let [shift, sat_scale, val_scale] = table.lookup(h, s, v * value_scale);
    let s2 = (s * sat_scale).min(s.max(1.0));
    apply(from_prophoto, hsv_to_rgb(h + shift / 60.0, s2, v * val_scale))
}

/// A table over straight-alpha RGBA of linear Rec. 2020, alpha untouched:
/// the CPU reference of the tone pass's table steps.
pub fn table_reference(rgba: &[f32], table: &HsvTable) -> Vec<f32> {
    table_reference_at(rgba, table, 1.0)
}

/// [`table_reference`] read at the value times `value_scale`
/// ([`apply_table_at`]): the hue/saturation map's reference after a RAW
/// step with exposure gain `1 / value_scale`.
pub fn table_reference_at(rgba: &[f32], table: &HsvTable, value_scale: f32) -> Vec<f32> {
    let (to, from) = prophoto_matrices();
    crate::working_space::map_rgb(rgba, |c| apply_table_at(c, table, &to, &from, value_scale))
}

/// The tone curve as `size` evenly spaced samples over 0..1: a monotone
/// cubic (Fritsch–Carlson) through the points, flat beyond the first and
/// last.
pub fn tone_curve_lut(points: &[(f32, f32)], size: usize) -> Vec<f32> {
    let n = points.len();
    if n == 0 || size < 2 {
        return vec![0.0; size.max(2)];
    }
    if n == 1 {
        return vec![points[0].1; size];
    }
    let d: Vec<f32> = points.windows(2).map(|w| (w[1].1 - w[0].1) / (w[1].0 - w[0].0)).collect();
    let mut m = vec![0.0f32; n];
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for i in 1..n - 1 {
        m[i] = if d[i - 1] * d[i] <= 0.0 { 0.0 } else { 0.5 * (d[i - 1] + d[i]) };
    }
    for i in 0..n - 1 {
        if d[i] == 0.0 {
            m[i] = 0.0;
            m[i + 1] = 0.0;
            continue;
        }
        let (a, b) = (m[i] / d[i], m[i + 1] / d[i]);
        let q = a * a + b * b;
        if q > 9.0 {
            let t = 3.0 / q.sqrt();
            m[i] = t * a * d[i];
            m[i + 1] = t * b * d[i];
        }
    }
    let mut seg = 0;
    (0..size)
        .map(|k| {
            let x = k as f32 / (size - 1) as f32;
            if x <= points[0].0 {
                return points[0].1;
            }
            if x >= points[n - 1].0 {
                return points[n - 1].1;
            }
            while seg + 2 < n && x > points[seg + 1].0 {
                seg += 1;
            }
            let (x0, y0) = points[seg];
            let (x1, y1) = points[seg + 1];
            let h = x1 - x0;
            let t = (x - x0) / h;
            let (t2, t3) = (t * t, t * t * t);
            (2.0 * t3 - 3.0 * t2 + 1.0) * y0 + (t3 - 2.0 * t2 + t) * h * m[seg] + (-2.0 * t3 + 3.0 * t2) * y1 + (t3 - t2) * h * m[seg + 1]
        })
        .collect()
}

/// The texels of the tables on the GPU: RGBA f32, `TABLE_WIDTH` a row,
/// cell `i` of the hue/saturation map at texel `i`, the look table's from
/// texel `look_offset`, alpha 1. Returns the texels, the rows and the look
/// table's offset.
pub fn table_texels(tables: &ProfileTables) -> Result<(Vec<f32>, u32, u32), String> {
    let hsm = tables.hue_sat.as_ref().map_or(0, |t| t.cells.len());
    let look = tables.look.as_ref().map_or(0, |t| t.cells.len());
    let rows = (hsm.div_ceil(TABLE_WIDTH) + look.div_ceil(TABLE_WIDTH)).max(1);
    let mut texels: Vec<f32> = Vec::new();
    texels.try_reserve_exact(rows * TABLE_WIDTH * 4).map_err(|_| "The profile's tables are too large".to_string())?;
    let push_rows = |texels: &mut Vec<f32>, table: Option<&HsvTable>| {
        let Some(t) = table else { return };
        for c in &t.cells {
            texels.extend_from_slice(&[c[0], c[1], c[2], 1.0]);
        }
        let pad = t.cells.len().div_ceil(TABLE_WIDTH) * TABLE_WIDTH - t.cells.len();
        texels.extend(std::iter::repeat_n([0.0, 1.0, 1.0, 1.0], pad).flatten());
    };
    push_rows(&mut texels, tables.hue_sat.as_ref());
    let look_offset = texels.len() / 4;
    push_rows(&mut texels, tables.look.as_ref());
    texels.resize(rows * TABLE_WIDTH * 4, 1.0);
    Ok((texels, rows as u32, look_offset as u32))
}

/// Texels a row of the tables' texture.
pub const TABLE_WIDTH: usize = 256;

/// For tests here and in the engine's; unused code, so no host carries it.
#[doc(hidden)]
pub mod test_writer {
    //! A small camera profile writer, from the specification, for tests:
    //! little- or big-endian, any of the tags this module reads.

    /// One tag's value.
    pub enum Value {
        Ascii(String),
        Short(u16),
        Long(Vec<u32>),
        SRational(Vec<f64>),
        Float(Vec<f32>),
    }

    pub struct Writer {
        pub big_endian: bool,
        pub magic: u16,
        pub tags: Vec<(u16, Value)>,
    }

    impl Writer {
        pub fn new() -> Self {
            Writer { big_endian: false, magic: 0x4352, tags: Vec::new() }
        }

        pub fn tag(mut self, tag: u16, value: Value) -> Self {
            self.tags.push((tag, value));
            self
        }

        pub fn bytes(mut self) -> Vec<u8> {
            self.tags.sort_by_key(|(t, _)| *t);
            let be = self.big_endian;
            let u16b = |v: u16| if be { v.to_be_bytes() } else { v.to_le_bytes() };
            let u32b = |v: u32| if be { v.to_be_bytes() } else { v.to_le_bytes() };
            let mut out = Vec::new();
            out.extend_from_slice(if be { b"MM" } else { b"II" });
            out.extend_from_slice(&u16b(self.magic));
            out.extend_from_slice(&u32b(8));
            let n = self.tags.len();
            let mut data_at = 8 + 2 + n * 12 + 4;
            let mut entries = Vec::new();
            let mut data = Vec::new();
            for (tag, value) in &self.tags {
                let (typ, count, bytes): (u16, u32, Vec<u8>) = match value {
                    Value::Ascii(s) => {
                        let mut b = s.as_bytes().to_vec();
                        b.push(0);
                        (2, b.len() as u32, b)
                    }
                    Value::Short(v) => (3, 1, u16b(*v).to_vec()),
                    Value::Long(v) => (4, v.len() as u32, v.iter().flat_map(|x| u32b(*x)).collect()),
                    Value::SRational(v) => (
                        10,
                        v.len() as u32,
                        v.iter()
                            .flat_map(|x| {
                                let num = (x * 10000.0).round() as i32;
                                let mut b = u32b(num as u32).to_vec();
                                b.extend_from_slice(&u32b(10000));
                                b
                            })
                            .collect(),
                    ),
                    Value::Float(v) => (11, v.len() as u32, v.iter().flat_map(|x| u32b(x.to_bits())).collect()),
                };
                let mut e = Vec::new();
                e.extend_from_slice(&u16b(*tag));
                e.extend_from_slice(&u16b(typ));
                e.extend_from_slice(&u32b(count));
                if bytes.len() <= 4 {
                    let mut b = bytes.clone();
                    b.resize(4, 0);
                    e.extend_from_slice(&b);
                } else {
                    e.extend_from_slice(&u32b(data_at as u32));
                    data_at += bytes.len();
                    data.extend_from_slice(&bytes);
                }
                entries.extend_from_slice(&e);
            }
            out.extend_from_slice(&u16b(n as u16));
            out.extend_from_slice(&entries);
            out.extend_from_slice(&u32b(0));
            out.extend_from_slice(&data);
            out
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_writer::{Value, Writer};
    use super::*;

    /// XYZ (D65) → a plausible camera: sRGB-like primaries with cross talk.
    const CM_D65: [f64; 9] = [0.8, -0.2, -0.05, -0.4, 1.2, 0.15, -0.05, 0.15, 0.6];
    const CM_A: [f64; 9] = [0.9, -0.3, -0.05, -0.35, 1.15, 0.2, -0.02, 0.2, 0.45];

    fn identity_table(h: u32, s: u32, v: u32) -> Vec<f32> {
        (0..h * s * v).flat_map(|_| [0.0, 1.0, 1.0]).collect()
    }

    fn base() -> Writer {
        Writer::new()
            .tag(50708, Value::Ascii("Fujifilm X-T3".into()))
            .tag(50936, Value::Ascii("Test Look".into()))
            .tag(50778, Value::Short(17))
            .tag(50779, Value::Short(21))
            .tag(50721, Value::SRational(CM_A.to_vec()))
            .tag(50722, Value::SRational(CM_D65.to_vec()))
    }

    #[test]
    fn reads_a_written_profile_little_and_big_endian() {
        for big_endian in [false, true] {
            let mut w = base()
                .tag(50937, Value::Long(vec![6, 2, 1]))
                .tag(50938, Value::Float(identity_table(6, 2, 1)))
                .tag(50939, Value::Float(identity_table(6, 2, 1)))
                .tag(50981, Value::Long(vec![4, 3, 2]))
                .tag(50982, Value::Float(identity_table(4, 3, 2)))
                .tag(51108, Value::Long(vec![1]))
                .tag(50940, Value::Float(vec![0.0, 0.0, 0.5, 0.6, 1.0, 1.0]))
                .tag(51109, Value::SRational(vec![-0.5]));
            w.big_endian = big_endian;
            let p = CameraProfile::parse(&w.bytes()).expect("parses");
            assert_eq!(p.name, "Test Look");
            assert_eq!(p.camera_model, "Fujifilm X-T3");
            assert_eq!(p.illuminant1, 17);
            assert_eq!(p.second.map(|s| s.0), Some(21));
            assert!((p.color_matrix1[1] + 0.3).abs() < 1e-4);
            let (hsm, hsm2) = p.hue_sat_map.clone().expect("map");
            assert_eq!((hsm.hue_divisions, hsm.saturation_divisions, hsm.value_divisions), (6, 2, 1));
            assert!(hsm2.is_some());
            let look = p.look_table.clone().expect("look");
            assert!(look.srgb_value && look.cells.len() == 24);
            assert_eq!(p.tone_curve.as_deref().map(<[_]>::len), Some(3));
            assert!((p.baseline_exposure_offset + 0.5).abs() < 1e-6);
            let d = p.describe();
            assert_eq!(d.base_curve.as_ref().map(Vec::len), Some(TONE_LUT_SIZE));
            assert_eq!(d.illuminants, vec![17, 21]);
        }
    }

    #[test]
    fn cells_past_what_a_half_float_holds_are_brought_in() {
        let mut cells = identity_table(6, 2, 1);
        cells[0] = 1.0e9;
        cells[1] = 1.0e9;
        cells[5] = 70_000.0;
        cells[6] = -190.0;
        cells[9] = 540.0;
        let w = base().tag(50937, Value::Long(vec![6, 2, 1])).tag(50938, Value::Float(cells));
        let p = CameraProfile::parse(&w.bytes()).expect("parses");
        let (map, _) = p.hue_sat_map.expect("map");
        let c = &map.cells;
        // Every cell fits a half float; the shifts are the same turns.
        assert!(c.iter().flatten().all(|v| v.abs() <= 180.0), "{c:?}");
        assert_eq!((c[0][1], c[1][2], c[2][0], c[3][0].abs()), (MAX_TABLE_SCALE, MAX_TABLE_SCALE, 170.0, 180.0));
    }

    #[test]
    fn refuses_malformed_files_with_a_sentence() {
        let cases: Vec<(&str, Vec<u8>)> = vec![
            ("empty", Vec::new()),
            ("a TIFF, not a profile", {
                let mut w = base();
                w.magic = 42;
                w.bytes()
            }),
            ("no camera", Writer::new().tag(50721, Value::SRational(CM_D65.to_vec())).bytes()),
            ("no matrix", Writer::new().tag(50708, Value::Ascii("X".into())).bytes()),
            ("short matrix", Writer::new().tag(50708, Value::Ascii("X".into())).tag(50721, Value::SRational(vec![1.0; 6])).bytes()),
            ("singular matrix", Writer::new().tag(50708, Value::Ascii("X".into())).tag(50721, Value::SRational(vec![1.0; 9])).bytes()),
            ("table of the wrong size", base().tag(50937, Value::Long(vec![6, 2, 1])).tag(50938, Value::Float(identity_table(6, 2, 2))).bytes()),
            ("too many cells", base().tag(50937, Value::Long(vec![1000, 1000, 1])).tag(50938, Value::Float(identity_table(2, 2, 1))).bytes()),
            ("one saturation division", base().tag(50981, Value::Long(vec![6, 1, 1])).tag(50982, Value::Float(identity_table(6, 1, 1))).bytes()),
            ("a NaN in a table", base().tag(50981, Value::Long(vec![1, 2, 1])).tag(50982, Value::Float(vec![0.0, 1.0, f32::NAN, 0.0, 1.0, 1.0])).bytes()),
            ("a falling curve", base().tag(50940, Value::Float(vec![0.0, 0.0, 0.6, 0.5, 0.5, 0.6, 1.0, 1.0])).bytes()),
            ("a curve outside 0..1", base().tag(50940, Value::Float(vec![0.0, 0.0, 1.0, 1.5])).bytes()),
        ];
        for (what, bytes) in cases {
            let err = CameraProfile::parse(&bytes).expect_err(what);
            assert!(!err.is_empty() && err.chars().next().unwrap().is_uppercase(), "{what}: {err}");
        }
        // Truncated anywhere: refused or read, never a panic.
        let good = base().tag(50981, Value::Long(vec![4, 3, 2])).tag(50982, Value::Float(identity_table(4, 3, 2))).bytes();
        for len in 0..good.len() {
            let _ = CameraProfile::parse(&good[..len]);
        }
        // Every byte flipped in turn: never a panic.
        for i in 0..good.len() {
            let mut bad = good.clone();
            bad[i] ^= 0xa5;
            let _ = CameraProfile::parse(&bad);
        }
    }

    #[test]
    fn the_embed_policy_decides_the_files_a_profile_may_be_used_on() {
        // Absent is "allow copying": DNG files only.
        let absent = CameraProfile::parse(&base().bytes()).unwrap();
        assert_eq!(absent.embed_policy, 0);
        assert!(absent.allows_format("dng") && !absent.allows_format("raf"));
        for (policy, elsewhere) in [(0u32, false), (1, false), (2, false), (3, true)] {
            let p = CameraProfile::parse(&base().tag(50941, Value::Long(vec![policy])).bytes()).unwrap();
            assert_eq!((p.embed_policy, p.describe().embed_policy), (policy, policy));
            assert!(p.allows_format("dng"), "policy {policy} on a DNG");
            for format in ["raf", "arw", "cr2", "nef", ""] {
                assert_eq!(p.allows_format(format), elsewhere, "policy {policy} on {format:?}");
            }
        }
        // A value the specification does not define is read as the strictest.
        let odd = CameraProfile::parse(&base().tag(50941, Value::Long(vec![7])).bytes()).unwrap();
        assert_eq!(odd.embed_policy, 0);
        assert!(policy_allows(7, "dng") && !policy_allows(7, "raf"));
        // The description says it, for the host.
        let json: serde_json::Value = serde_json::from_str(&describe_json(&base().tag(50941, Value::Long(vec![3])).bytes()).unwrap()).unwrap();
        assert_eq!(json["embedPolicy"], 3);
    }

    #[test]
    fn matches_its_camera_with_or_without_the_maker() {
        assert!(camera_matches("Fujifilm X-T3", "X-T3"));
        assert!(camera_matches("Fujifilm X-T3", "FUJIFILM X-T3"));
        assert!(!camera_matches("Fujifilm X-T3", "X-T30"));
        assert!(!camera_matches("Fujifilm X-T30", "X-T3"));
        assert!(camera_matches("Nikon D850", "NIKON D850"));
        assert!(camera_matches("Canon EOS 5D Mark IV", "Canon EOS 5D Mark IV"));
        assert!(!camera_matches("Canon EOS R", "Canon EOS R5"));
        assert!(camera_matches("X-T3", "FUJIFILM X-T3"));
        assert!(!camera_matches("Fujifilm X-T3", ""));
    }

    #[test]
    fn identity_tables_change_nothing_and_a_hue_shift_turns_hue() {
        let rgba = [0.4f32, 0.2, 0.1, 1.0, 0.05, 0.3, 0.6, 0.5, 0.3, 0.3, 0.3, 1.0, 1.8, 0.9, 0.2, 1.0];
        let same = HsvTable { hue_divisions: 6, saturation_divisions: 2, value_divisions: 3, srgb_value: true, cells: vec![[0.0, 1.0, 1.0]; 36] };
        let got = table_reference(&rgba, &same);
        for (a, b) in got.iter().zip(&rgba) {
            assert!((a - b).abs() < 1e-5, "{a} {b}");
        }
        let turned = HsvTable { cells: vec![[30.0, 1.0, 1.0]; 36], ..same.clone() };
        let (to, from) = prophoto_matrices();
        let c = [0.4f32, 0.2, 0.1];
        let (h0, s0, v0) = rgb_to_hsv(crate::colorimetry::apply(&to, c));
        let out = apply_table(c, &turned, &to, &from);
        let (h1, s1, v1) = rgb_to_hsv(crate::colorimetry::apply(&to, out));
        assert!((h1 - h0 - 0.5).abs() < 1e-4, "{h0} {h1}");
        assert!((s1 - s0).abs() < 1e-4 && (v1 - v0).abs() < 1e-4);
        // Grey stays grey whatever the table.
        let grey = apply_table([0.3, 0.3, 0.3], &turned, &to, &from);
        assert!((grey[0] - grey[2]).abs() < 1e-5 && (grey[0] - 0.3).abs() < 1e-5);
    }

    #[test]
    fn tables_are_read_trilinearly_with_hue_wrapping() {
        // Value scale depends on the hue division only: 1 at division 0, 2 at the rest.
        let mut cells = vec![[0.0f32, 1.0, 1.0]; 4 * 2];
        for h in 1..4 {
            for s in 0..2 {
                cells[h * 2 + s] = [0.0, 1.0, 2.0];
            }
        }
        let t = HsvTable { hue_divisions: 4, saturation_divisions: 2, value_divisions: 1, srgb_value: false, cells };
        // Hue 0 (red) is division 0; half way to division 1 (hue 0.75) is 1.5; hue 5.25 wraps between 3 and 0.
        assert!((t.lookup(0.0, 0.5, 0.5)[2] - 1.0).abs() < 1e-6);
        assert!((t.lookup(0.75, 0.5, 0.5)[2] - 1.5).abs() < 1e-6);
        assert!((t.lookup(5.25, 0.5, 0.5)[2] - 1.5).abs() < 1e-6);
        let mixed = t.mix(&HsvTable { cells: vec![[10.0, 1.0, 1.0]; 8], ..t.clone() }, 0.25);
        assert!((mixed.cells[0][0] - 7.5).abs() < 1e-6);
    }

    #[test]
    fn the_matrices_follow_the_white_as_a_dngs_do() {
        let p = CameraProfile::parse(&base().bytes()).unwrap();
        let cal = p.calibration();
        let warm = crate::raw::white_balance::measured_white(&cal, [1.8, 1.0, 1.4], 60.0, 0.0).unwrap();
        let cool = crate::raw::white_balance::measured_white(&cal, [1.8, 1.0, 1.4], -60.0, 0.0).unwrap();
        assert_ne!(warm.cam_to_rgb, cool.cam_to_rgb);
        assert!(warm.kelvin.unwrap() > cool.kelvin.unwrap(), "a warmer rendering is the white of a bluer light");
        // White stays white: the camera matrix takes the balanced neutral to [1, 1, 1].
        let m = warm.cam_to_rgb.unwrap();
        for r in 0..3 {
            let sum: f32 = m[r * 3..r * 3 + 3].iter().sum();
            assert!((sum - 1.0).abs() < 1e-3, "{sum}");
        }
    }

    #[test]
    fn the_host_calls_answer_in_json() {
        let bytes = base().bytes();
        let d: serde_json::Value = serde_json::from_str(&describe_json(&bytes).unwrap()).unwrap();
        assert_eq!(d["name"], "Test Look");
        assert_eq!(d["cameraModel"], "Fujifilm X-T3");
        assert!(d["baseCurve"].is_null());
        let cal = d["calibration"].to_string();
        let white: serde_json::Value = serde_json::from_str(&white_json(&cal, [1.8, 1.0, 1.4], 0.0, 0.0).unwrap()).unwrap();
        assert_eq!(white["camToRgb"].as_array().map(Vec::len), Some(9));
        let w = white["weight"].as_f64().unwrap();
        assert!((0.0..=1.0).contains(&w));
        let k = white["kelvin"].as_f64().unwrap() as f32;
        let t = temperature_for_kelvin(&cal, [1.8, 1.0, 1.4], k, 0.0).unwrap();
        assert!(t.abs() < 0.5, "{t}");
        assert!(white_json(&cal, [0.0, 1.0, 1.0], 0.0, 0.0).is_err());
        assert!(describe_json(b"IIRC").is_err());
    }

    #[test]
    fn the_tone_curve_passes_through_its_points_and_rises() {
        let pts = [(0.0f32, 0.0f32), (0.25, 0.4), (0.7, 0.85), (1.0, 1.0)];
        let lut = tone_curve_lut(&pts, 4096);
        assert_eq!(lut.len(), 4096);
        assert!((lut[0]).abs() < 1e-6 && (lut[4095] - 1.0).abs() < 1e-6);
        assert!((lut[1024] - 0.4).abs() < 2e-3, "{}", lut[1024]);
        assert!(lut.windows(2).all(|w| w[1] >= w[0] - 1e-6));
    }

    #[test]
    fn table_texels_place_both_tables() {
        let t = |n: u32| HsvTable { hue_divisions: n, saturation_divisions: 2, value_divisions: 1, srgb_value: false, cells: vec![[n as f32, 1.0, 1.0]; (n * 2) as usize] };
        let tables = ProfileTables { hue_sat: Some(t(200)), look: Some(t(5)) };
        let (texels, rows, look_offset) = table_texels(&tables).unwrap();
        assert_eq!(rows, 3);
        assert_eq!(look_offset, 512);
        assert_eq!(texels.len(), 3 * TABLE_WIDTH * 4);
        assert_eq!(texels[0], 200.0);
        assert_eq!(texels[512 * 4], 5.0);
    }
}
