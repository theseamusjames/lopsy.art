//! One RAW interface over every format the develop chain takes: RAF, DNG,
//! Sony ARW, Canon CR2 and Nikon NEF. A host asks for a file's format
//! ([`sniff`]), prepares it once ([`prepare`]: the plane, the parameters as
//! the format's own JSON, and a [`RawDescription`] of everything the app
//! needs to show and develop it), then renders bands and the binned first
//! view through functions that take the format and its parameters string
//! ([`render_linear_band`], [`render_binned_linear`], [`plan_bands`],
//! [`render_finished_band`]).
//!
//! Each format implements [`RawFormat`] by delegating to its own decoder
//! (`raf.rs`, `dng.rs`); ARW, CR2 and NEF are [`bayer::BayerReader`]s
//! (`arw.rs`, `cr2.rs`, `nef.rs`), which share one plane, one set of
//! parameters and one adapter (`bayer`). RAF's parameters are exactly the
//! string `rafPrepare` writes, and its renders exactly `raf::develop`'s.
//! The parameters travel as the format's own JSON, with the format named
//! beside them, rather than as one tagged enum, so no format's floats are
//! parsed twice on their way to a worker.
//!
//! What every format shares lives here too: bands (`band`), the prepared
//! plane and its renders (`plane`), the Bayer demosaic (`demosaic`),
//! clipped-channel reconstruction (`highlights`), the develop settings and
//! profiles (`settings`), the CPU reference of the GPU's RAW step
//! (`stage`), the Standard curve (`standard`), the opening exposure
//! matched to the camera's preview (`preview`) and white balance in the
//! recipe's units (`white_balance`). The containers files are stored in
//! are `crate::container`.
//!
//! **White balance** stays in the recipe's relative units for every format
//! (`white_balance`); what differs is the model the description reports:
//! the matrix is fixed (RAF, CR2, NEF, an ARW without measured colour) or
//! follows the white (DNG, a measured ARW), and Kelvin is fitted (RAF), measured (DNG,
//! measured ARW) or absent.
//!
//! **Another format** brings a decoder under `core/src/<fmt>/`, an `impl
//! RawFormat` (or, for a Bayer file without a calibration of its own, an
//! `impl bayer::BayerReader`), one [`RawFormatId`] variant, one [`sniff`]
//! arm and the arms of the `dispatch!` matches below (the compiler lists
//! every one).

pub mod arw;
pub mod band;
pub mod bayer;
pub mod cr2;
pub mod demosaic;
pub mod dng;
pub mod highlights;
pub mod look;
pub mod nef;
pub mod plane;
pub mod preview;
pub mod raf;
pub mod scaled;
pub mod settings;
pub mod stage;
pub mod standard;
pub mod white_balance;
pub mod window;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::noise_profile::SampleLayout;
use crate::raw::settings::{DevelopProfile, ProfileRole, ProfileSettings, RawDevelopSettings};
pub use look::{OpeningCurve, OpeningLook, STANDARD_SATURATION};
use crate::raf::wb_presets::RecipeWbPreset;
use crate::raw::band::{Band, BandPixels};
pub use scaled::ScaledBand;

/// Rows of a plane to render: output rows `[y0, y1)` from plane rows
/// `[src_y0, src_y1)` (the halo included). Every format's bands are this
/// type, which RAF introduced.
pub type RawBand = Band;

/// Rendered rows: where they go in the oriented frame, their size and RGBA
/// f32 pixels. Every format's renders are this type, which RAF introduced.
pub type RawBandPixels = BandPixels;

/// The formats the RAW interface knows.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RawFormatId {
    Raf,
    Dng,
    Arw,
    Cr2,
    Nef,
}

impl RawFormatId {
    pub fn as_str(self) -> &'static str {
        match self {
            RawFormatId::Raf => "raf",
            RawFormatId::Dng => "dng",
            RawFormatId::Arw => "arw",
            RawFormatId::Cr2 => "cr2",
            RawFormatId::Nef => "nef",
        }
    }

    pub fn parse(s: &str) -> Result<Self, String> {
        match s {
            "raf" => Ok(RawFormatId::Raf),
            "dng" => Ok(RawFormatId::Dng),
            "arw" => Ok(RawFormatId::Arw),
            "cr2" => Ok(RawFormatId::Cr2),
            "nef" => Ok(RawFormatId::Nef),
            other => Err(format!("'{other}' is not a RAW format this engine reads")),
        }
    }
}

/// The format of a file, from its header only: a RAF by its magic, a DNG by
/// a TIFF IFD0 with `DNGVersion`, a Sony raw by `arw::is_sony_raw` (which
/// includes Sony's older SR2 and SRF; preparing them says they are not
/// supported). `None` for anything else.
pub fn sniff(data: &[u8]) -> Option<RawFormatId> {
    if data.starts_with(b"FUJIFILMCCD-RAW") {
        return Some(RawFormatId::Raf);
    }
    if crate::cr2::is_canon_cr2(data) {
        return Some(RawFormatId::Cr2);
    }
    let reader = crate::container::tiff::TiffReader::new(data).ok()?;
    let ifd0 = reader.read_ifd(0).ok()?;
    if ifd0.iter().any(|e| e.tag == 0xC612) {
        return Some(RawFormatId::Dng);
    }
    if crate::nef::is_nikon_raw(data) {
        return Some(RawFormatId::Nef);
    }
    crate::arw::is_sony_raw(data).then_some(RawFormatId::Arw)
}

/// A prepared file: its parameters, its plane (the RAF mosaic, the DNG or
/// ARW prepared plane), and what the decode noticed.
pub struct RawPlane<P> {
    pub params: P,
    pub plane: Vec<f32>,
    pub not_applied: Vec<String>,
    pub debug_log: Vec<String>,
    /// The lens corrections the file offers (`crate::lens`); `None` for a
    /// format that carries none this engine reads.
    pub lens: Option<crate::lens::LensDescription>,
    /// The camera preview's median the opening exposure was matched to
    /// through the opening curve (`raw::preview`); `None` when the
    /// exposure is not such a match.
    pub matched_median: Option<f32>,
}

/// How the matrix of the RAW step relates to the white balance.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MatrixModel {
    /// One matrix whatever the white (the profile's `camToRgb`).
    Fixed,
    /// The matrix follows the white: ask `white_for_recipe` for it.
    PerWhite,
}

/// Where Kelvin comes from, if anywhere.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum KelvinModel {
    /// A line fitted through the camera's calibration whites (RAF):
    /// `kelvin = 1e6 / (miredAtZero + miredPerUnit · temperature)`.
    Fitted { mired_at_zero: f32, mired_per_unit: f32, as_shot_kelvin: f32 },
    /// From the file's calibration (DNG, measured ARW): the correlated
    /// colour temperature of each white, through `white_for_recipe`.
    Measured { as_shot_kelvin: f32, as_shot_tint: f32 },
    /// No Kelvin: Temperature shows the recipe's relative numbers.
    None,
}

/// Where the white-balance presets come from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PresetSource {
    /// The body's own presets (RAF).
    Camera,
    /// CIE standard illuminants, through the file's calibration.
    Illuminants,
    None,
}

/// A format's white-balance model for the app.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WhiteBalanceModel {
    pub matrix: MatrixModel,
    pub kelvin: KelvinModel,
    pub preset_source: PresetSource,
    /// In the recipe's units, in menu order.
    pub presets: Vec<RecipeWbPreset>,
}

/// Everything the app needs to show and develop a prepared file.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawDescription {
    pub format: RawFormatId,
    /// The final (oriented) size: the size of the developed picture, and of
    /// the baked decode.
    pub width: u32,
    pub height: u32,
    /// The plane's size, before orientation; a plane row is
    /// `plane_width · samples_per_pixel` values.
    pub plane_width: u32,
    pub plane_height: u32,
    pub samples_per_pixel: u32,
    pub clip_levels: Option<[f32; 3]>,
    pub camera_model: String,
    /// A sentence to show under the Profile control, when there is one.
    pub color_note: Option<String>,
    pub not_applied: Vec<String>,
    /// `setRawDevelop`'s settings to open with.
    pub develop_defaults: RawDevelopSettings,
    /// The Profile control's entries (`id`, `name`, `settings`).
    pub profiles: Vec<DevelopProfile>,
    pub white_balance: WhiteBalanceModel,
    /// Whether `render_finished_band` renders the finished look (RAF's
    /// legacy path); for the others the host uses the baked decode. Always
    /// the format's [`RawFormat::FINISHED_BANDS`], which
    /// [`renders_finished_bands`] answers before a file is prepared.
    pub finished_bands: bool,
    /// The camera's monochrome mode when the file was shot in one
    /// (`crate::monochrome`); then the camera entry and the defaults have
    /// no colour. `null` otherwise, and for a format that does not say.
    pub monochrome: Option<crate::monochrome::Monochrome>,
    /// The lens corrections the file offers, on the oriented frame at full
    /// size (`crate::lens::LensDescription`): today a DNG's opcode lists
    /// and a RAF's lens tables (`crate::raf::lens`, as radial curves).
    /// `null` when it offers none.
    pub lens: Option<crate::lens::LensDescription>,
    /// The gain the decode applied to camera RGB (the as-shot white
    /// balance, green 1), which a camera profile the user adds
    /// (`crate::dcp`) needs to find the camera neutral of any white.
    /// `null` when the file does not record its white balance.
    pub as_shot_gain: Option<[f32; 3]>,
    /// When the defaults' exposure was matched to the camera's preview
    /// through their base curve: the preview's median, as encoded
    /// luminance (`raw::preview`). Another base curve then takes the
    /// exposure that renders the same median
    /// ([`look::exposure_for_curve`]), as a camera profile the user adds
    /// does. `null` when the exposure is not such a match (a RAF, a DNG
    /// at its BaselineExposure, a file without a usable preview).
    pub matched_median: Option<f32>,
}

/// The RAW step's white balance for recipe values (see `white_balance`).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RawWhite {
    pub wb_ratio: [f32; 3],
    /// `None`: the matrix is fixed (the profile's `camToRgb`).
    pub cam_to_rgb: Option<[f32; 9]>,
    pub kelvin: Option<f32>,
    /// `cct::TINT_PER_DUV` × Duv, for display only.
    pub tint: Option<f32>,
}

/// One format on the RAW interface.
pub trait RawFormat {
    const ID: RawFormatId;
    /// Whether the format renders finished bands
    /// ([`RawFormat::render_finished_band`] gives `Some`), which its
    /// description's `finished_bands` repeats.
    const FINISHED_BANDS: bool = false;
    type Params: Serialize + DeserializeOwned;

    /// `look` is what a format without film looks opens with (RAF ignores
    /// it); [`OpeningLook::default`] is today's.
    fn prepare(data: &[u8], look: &OpeningLook) -> Result<RawPlane<Self::Params>, String>;
    /// Needs the bytes: RAF's presets and Kelvin scale come from its
    /// makernote. `look` as for `prepare`.
    fn describe(data: &[u8], prep: &RawPlane<Self::Params>, look: &OpeningLook) -> Result<RawDescription, String>;
    /// The plane's height, which bands are planned over.
    fn plane_height(p: &Self::Params) -> u32;
    /// The EXIF orientation (1..=8) the renders apply, which says where a
    /// band of plane rows lands in the oriented frame (`scaled`).
    fn orientation(p: &Self::Params) -> u16;
    /// The final (oriented) size, the description's `width` and `height`.
    fn oriented_size(p: &Self::Params) -> (u32, u32);
    fn plan_bands(p: &Self::Params, max_bands: u32) -> Vec<RawBand> {
        crate::raw::band::plan_bands(Self::plane_height(p), max_bands)
    }
    /// A band that renders plane rows `[y0, y1)` (and perhaps a few more),
    /// with the context the format's renders need.
    fn band_for_rows(p: &Self::Params, y0: u32, y1: u32) -> RawBand {
        crate::raw::band::band_for_rows(Self::plane_height(p), y0, y1)
    }
    fn render_linear_band(src: &[f32], p: &Self::Params, band: RawBand) -> Result<RawBandPixels, String>;
    fn render_binned_linear(plane: &[f32], p: &Self::Params, min_long_edge: u32) -> Result<(u32, u32, Vec<f32>), String>;
    /// The finished look of a band, for formats that have one (RAF).
    fn render_finished_band(_src: &[f32], _p: &Self::Params, _band: RawBand) -> Option<Result<RawBandPixels, String>> {
        None
    }
    /// How the prepared plane's samples are laid out, for measuring its
    /// noise (`crate::noise_profile::estimate`): the colour of plane sample
    /// (x, y) as the format's renders read it, or three samples a pixel.
    fn sample_layout(p: &Self::Params) -> SampleLayout;
    /// The RAW step's white balance for the recipe's temperature and tint.
    fn white_for_recipe(p: &Self::Params, temperature: f32, tint: f32) -> Result<RawWhite, String>;
    /// The recipe temperature whose white reads `kelvin`, holding the
    /// recipe's `tint`.
    fn temperature_for_kelvin(p: &Self::Params, kelvin: f32, tint: f32) -> Result<f32, String>;
}

/// The Profile control of a format without film looks (DNG, ARW), with
/// the same fields as RAF's (`raw::settings::DevelopProfile`): the camera
/// entry is the maker-neutral standard look and stands for no other entry.
/// - `camera`, "Standard": the develop defaults, the Standard look
///   (`look::OpeningLook::default`). The app reads the engine's `camera`
///   entry as its recipe's default profile, `standard`.
/// - `neutral`, "Neutral": the near-linear `NEUTRAL` curve and no added
///   saturation, the look these formats opened with before Standard: a flat
///   start for grading. Same exposure as Standard.
/// - `monochrome`, "Monochrome": Standard with no colour.
///
/// A DNG that opens with its own curve (its gain table map applied, its
/// `ProfileToneCurve` used) lists its camera look first instead, "Camera",
/// then Standard matched to the camera's preview (`raw::dng`), id
/// `standard-look`: the app's recipe already calls the camera entry
/// `standard`, so no other entry may.
pub(crate) fn standard_profiles(defaults: &RawDevelopSettings) -> Vec<DevelopProfile> {
    let settings = |saturation: f32, base_curve: Option<Vec<f32>>| ProfileSettings {
        cam_to_rgb: defaults.cam_to_rgb,
        exposure_ev: defaults.exposure_ev,
        saturation,
        highlight_desaturation: defaults.highlight_desaturation,
        base_curve,
        look: None,
    };
    let entry = |id: &str, name: &str, role: ProfileRole, settings: ProfileSettings| DevelopProfile {
        id: id.into(),
        name: name.into(),
        settings,
        role,
        menu_name: name.into(),
        listed: true,
        same_as: None,
        maker_standard: role == ProfileRole::Camera,
    };
    vec![
        entry("camera", "Standard", ProfileRole::Camera, ProfileSettings { look: defaults.look, ..settings(defaults.saturation, defaults.base_curve.clone()) }),
        entry("neutral", "Neutral", ProfileRole::Neutral, settings(1.0, Some(OpeningCurve::Neutral.lut()))),
        entry("monochrome", "Monochrome", ProfileRole::Monochrome, settings(0.0, defaults.base_curve.clone())),
    ]
}

fn params_from<P: DeserializeOwned>(format: RawFormatId, json: &str) -> Result<P, String> {
    serde_json::from_str(json).map_err(|e| format!("{} params: {e}", format.as_str().to_uppercase()))
}

/// Run `$body` with `$F` the format's type.
macro_rules! dispatch {
    ($format:expr, $F:ident => $body:expr) => {
        match $format {
            RawFormatId::Raf => {
                type $F = raf::Raf;
                $body
            }
            RawFormatId::Dng => {
                type $F = dng::Dng;
                $body
            }
            RawFormatId::Arw => {
                type $F = arw::Arw;
                $body
            }
            RawFormatId::Cr2 => {
                type $F = cr2::Cr2;
                $body
            }
            RawFormatId::Nef => {
                type $F = nef::Nef;
                $body
            }
        }
    };
}

/// A prepared file of any format.
pub enum Prepared {
    Raf(RawPlane<<raf::Raf as RawFormat>::Params>),
    Dng(RawPlane<<dng::Dng as RawFormat>::Params>),
    Arw(RawPlane<<arw::Arw as RawFormat>::Params>),
    Cr2(RawPlane<<cr2::Cr2 as RawFormat>::Params>),
    Nef(RawPlane<<nef::Nef as RawFormat>::Params>),
}

/// What [`prepare`] gives: the file prepared, its description and its
/// parameters as the format's own JSON.
pub struct PreparedRaw {
    pub format: RawFormatId,
    pub description: RawDescription,
    pub params_json: String,
    pub prepared: Prepared,
}

impl PreparedRaw {
    pub fn plane(&self) -> &[f32] {
        match &self.prepared {
            Prepared::Raf(p) => &p.plane,
            Prepared::Dng(p) => &p.plane,
            Prepared::Arw(p) => &p.plane,
            Prepared::Cr2(p) => &p.plane,
            Prepared::Nef(p) => &p.plane,
        }
    }

    pub fn take_plane(&mut self) -> Vec<f32> {
        match &mut self.prepared {
            Prepared::Raf(p) => std::mem::take(&mut p.plane),
            Prepared::Dng(p) => std::mem::take(&mut p.plane),
            Prepared::Arw(p) => std::mem::take(&mut p.plane),
            Prepared::Cr2(p) => std::mem::take(&mut p.plane),
            Prepared::Nef(p) => std::mem::take(&mut p.plane),
        }
    }

    pub fn debug_log(&self) -> &[String] {
        match &self.prepared {
            Prepared::Raf(p) => &p.debug_log,
            Prepared::Dng(p) => &p.debug_log,
            Prepared::Arw(p) => &p.debug_log,
            Prepared::Cr2(p) => &p.debug_log,
            Prepared::Nef(p) => &p.debug_log,
        }
    }

    /// How the plane's samples are laid out (`RawFormat::sample_layout`).
    pub fn sample_layout(&self) -> SampleLayout {
        match &self.prepared {
            Prepared::Raf(p) => raf::Raf::sample_layout(&p.params),
            Prepared::Dng(p) => dng::Dng::sample_layout(&p.params),
            Prepared::Arw(p) => arw::Arw::sample_layout(&p.params),
            Prepared::Cr2(p) => cr2::Cr2::sample_layout(&p.params),
            Prepared::Nef(p) => nef::Nef::sample_layout(&p.params),
        }
    }

    /// The binned first view of the plane this still holds.
    pub fn binned_linear(&self, min_long_edge: u32) -> Result<(u32, u32, Vec<f32>), String> {
        match &self.prepared {
            Prepared::Raf(p) => raf::Raf::render_binned_linear(&p.plane, &p.params, min_long_edge),
            Prepared::Dng(p) => dng::Dng::render_binned_linear(&p.plane, &p.params, min_long_edge),
            Prepared::Arw(p) => arw::Arw::render_binned_linear(&p.plane, &p.params, min_long_edge),
            Prepared::Cr2(p) => cr2::Cr2::render_binned_linear(&p.plane, &p.params, min_long_edge),
            Prepared::Nef(p) => nef::Nef::render_binned_linear(&p.plane, &p.params, min_long_edge),
        }
    }
}

/// Prepare and describe a file, and measure its sensor noise from the
/// prepared plane into the develop defaults (`crate::noise_profile`), with
/// the description's clip levels, which are in the plane's units.
fn finish<F: RawFormat>(data: &[u8], look: &OpeningLook, wrap: fn(RawPlane<F::Params>) -> Prepared) -> Result<PreparedRaw, String> {
    let mut prep = F::prepare(data, look)?;
    let mut description = F::describe(data, &prep, look)?;
    let noise = crate::noise_profile::estimate(&prep.plane, &F::sample_layout(&prep.params), description.clip_levels);
    prep.debug_log.push(match &noise {
        Some(n) => format!("[noise] {:?}: a [{:.3e}, {:.3e}, {:.3e}], b [{:.3e}, {:.3e}, {:.3e}]", n.source, n.a[0], n.a[1], n.a[2], n.b[0], n.b[1], n.b[2]),
        None => "[noise] not measured: the plane has too few smooth blocks".into(),
    });
    description.develop_defaults.noise = noise;
    let params_json = serde_json::to_string(&prep.params).map_err(|e| format!("JSON serialize: {e}"))?;
    Ok(PreparedRaw { format: F::ID, description, params_json, prepared: wrap(prep) })
}

/// Why [`prepare`] did not open a file, so a host can act on the kind and
/// not on the words. Each carries the sentence a person reads, which
/// `Display` gives as it always has. Only this boundary is typed: the
/// decoders below it still return sentences, sorted here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum RawError {
    /// Not a RAW format this engine reads.
    NotRaw(String),
    /// A RAW this engine knows and refuses (a codec or variant it does not
    /// decode). Nothing else here will open it either.
    Unsupported(String),
    /// A DNG the RAW path refuses that the baked decode may still open.
    /// Displayed with the "DNG cannot open as RAW:" prefix hosts know.
    UseBaked(String),
    /// The file is cut short or its structure is wrong.
    Damaged(String),
    /// The picture is larger than the decoder takes.
    TooLarge(String),
    /// A buffer could not be allocated.
    OutOfMemory(String),
}

impl RawError {
    /// A short stable name for the kind, for a host's code (the `code` on
    /// the error the wasm host throws).
    pub fn code(&self) -> &'static str {
        match self {
            Self::NotRaw(_) => "not-raw",
            Self::Unsupported(_) => "unsupported",
            Self::UseBaked(_) => "use-baked",
            Self::Damaged(_) => "damaged",
            Self::TooLarge(_) => "too-large",
            Self::OutOfMemory(_) => "out-of-memory",
        }
    }

    /// A decoder's sentence, sorted by what it says: the decoders write
    /// "not enough memory", "not supported" (or "isn't supported") and a
    /// size limit's "exceeds" (`decode::check_image_size`) or "larger
    /// than" consistently; anything else is damage.
    /// `use_baked` sorts the rest as [`RawError::UseBaked`] (a DNG).
    fn from_sentence(sentence: String, use_baked: bool) -> Self {
        let lower = sentence.to_ascii_lowercase();
        if lower.contains("not enough memory") {
            Self::OutOfMemory(sentence)
        } else if use_baked {
            Self::UseBaked(sentence)
        } else if lower.contains("not supported") || lower.contains("isn't supported") {
            Self::Unsupported(sentence)
        } else if [" exceeds ", ", more than ", "too large", "larger than"].iter().any(|w| lower.contains(w)) {
            Self::TooLarge(sentence)
        } else {
            Self::Damaged(sentence)
        }
    }
}

impl std::fmt::Display for RawError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::UseBaked(s) => write!(f, "DNG cannot open as RAW: {s}"),
            Self::NotRaw(s) | Self::Unsupported(s) | Self::Damaged(s) | Self::TooLarge(s) | Self::OutOfMemory(s) => f.write_str(s),
        }
    }
}

impl std::error::Error for RawError {}

impl From<RawError> for String {
    fn from(e: RawError) -> String {
        e.to_string()
    }
}

/// Prepare a file of any format the interface knows. An error says what
/// kind of refusal it is ([`RawError`]); for [`RawError::UseBaked`] (a
/// DNG) the host uses the baked decode.
pub fn prepare(data: &[u8]) -> Result<PreparedRaw, RawError> {
    prepare_with(data, &OpeningLook::default())
}

/// [`prepare`] with an opening look other than today's (`look`), for
/// comparing the Standard candidates.
pub fn prepare_with(data: &[u8], look: &OpeningLook) -> Result<PreparedRaw, RawError> {
    // A Canon CR3's container is read, but not its codec: refused with
    // why (`cr3`).
    if crate::cr3::is_canon_cr3(data) {
        let why = crate::cr3::refusal(data);
        let codec = why == crate::cr3::RAW_REFUSAL || why == crate::cr3::CRAW_REFUSAL;
        return Err(if codec { RawError::Unsupported(why) } else { RawError::from_sentence(why, false) });
    }
    let format = sniff(data).ok_or_else(|| RawError::NotRaw("This file is not a RAW format this app reads".into()))?;
    let prepared = match format {
        RawFormatId::Raf => finish::<raf::Raf>(data, look, Prepared::Raf),
        RawFormatId::Dng => finish::<dng::Dng>(data, look, Prepared::Dng),
        RawFormatId::Arw => finish::<arw::Arw>(data, look, Prepared::Arw),
        RawFormatId::Cr2 => finish::<cr2::Cr2>(data, look, Prepared::Cr2),
        RawFormatId::Nef => finish::<nef::Nef>(data, look, Prepared::Nef),
    };
    prepared.map_err(|e| RawError::from_sentence(e, format == RawFormatId::Dng))
}

/// Bands for the plane of a prepared file.
pub fn plan_bands(format: RawFormatId, params_json: &str, max_bands: u32) -> Result<Vec<RawBand>, String> {
    dispatch!(format, F => Ok(F::plan_bands(&params_from::<<F as RawFormat>::Params>(format, params_json)?, max_bands)))
}

/// Bands that render the frame reduced to `dst_width`×`dst_height`
/// (`scaled`): each a [`RawBand`] of plane rows and the destination rows or
/// columns it makes.
pub fn plan_scaled_bands(format: RawFormatId, params_json: &str, dst_width: u32, dst_height: u32, max_bands: u32) -> Result<Vec<ScaledBand>, String> {
    dispatch!(format, F => scaled::plan::<F>(&params_from::<<F as RawFormat>::Params>(format, params_json)?, dst_width, dst_height, max_bands))
}

/// One band of the frame reduced to `dst_width`×`dst_height` (`scaled`):
/// `src` holds plane rows `[band.src_y0, band.src_y1)`, and the result is
/// destination rows (or columns) `[d0, d1)`, oriented RGBA f32, placed in
/// the reduced frame: linear camera RGB, or with `linear` false the
/// format's finished look (an error for a format without one).
pub fn render_scaled_band(format: RawFormatId, src: &[f32], params_json: &str, scaled: ScaledBand, dst_width: u32, dst_height: u32, linear: bool) -> Result<RawBandPixels, String> {
    dispatch!(format, F => scaled::render::<F>(src, &params_from::<<F as RawFormat>::Params>(format, params_json)?, scaled, dst_width, dst_height, linear))
}

/// Bands of plane rows that render the window of the oriented frame at
/// (`x`, `y`), `width`×`height`, at the frame's own size (`window`).
pub fn plan_window_bands(format: RawFormatId, params_json: &str, x: u32, y: u32, width: u32, height: u32, max_bands: u32) -> Result<Vec<RawBand>, String> {
    dispatch!(format, F => window::plan::<F>(&params_from::<<F as RawFormat>::Params>(format, params_json)?, (x, y, width, height), max_bands))
}

/// Render plane rows `[band.src_y0, band.src_y1)` (`src`) to linear camera
/// RGB: oriented RGBA f32, bit-identical to the same rows of the whole frame.
pub fn render_linear_band(format: RawFormatId, src: &[f32], params_json: &str, band: RawBand) -> Result<RawBandPixels, String> {
    dispatch!(format, F => F::render_linear_band(src, &params_from::<<F as RawFormat>::Params>(format, params_json)?, band))
}

/// The binned first view of a whole plane.
pub fn render_binned_linear(format: RawFormatId, plane: &[f32], params_json: &str, min_long_edge: u32) -> Result<(u32, u32, Vec<f32>), String> {
    dispatch!(format, F => F::render_binned_linear(plane, &params_from::<<F as RawFormat>::Params>(format, params_json)?, min_long_edge))
}

/// Whether `format` renders finished bands (RAF's legacy look), from the
/// format alone, before any file is prepared: what every description of
/// that format says in `finished_bands`.
pub fn renders_finished_bands(format: RawFormatId) -> bool {
    dispatch!(format, F => F::FINISHED_BANDS)
}

/// The finished look of a band (RAF); an error for a format without one.
pub fn render_finished_band(format: RawFormatId, src: &[f32], params_json: &str, band: RawBand) -> Result<RawBandPixels, String> {
    dispatch!(format, F => {
        let p = params_from::<<F as RawFormat>::Params>(format, params_json)?;
        F::render_finished_band(src, &p, band).unwrap_or_else(|| Err(format!("{} has no finished bands: use the baked decode", format.as_str().to_uppercase())))
    })
}

/// The RAW step's white balance for the recipe's temperature and tint.
pub fn white_for_recipe(format: RawFormatId, params_json: &str, temperature: f32, tint: f32) -> Result<RawWhite, String> {
    dispatch!(format, F => F::white_for_recipe(&params_from::<<F as RawFormat>::Params>(format, params_json)?, temperature, tint))
}

/// The recipe temperature whose white reads `kelvin` at the recipe's tint.
pub fn temperature_for_kelvin(format: RawFormatId, params_json: &str, kelvin: f32, tint: f32) -> Result<f32, String> {
    dispatch!(format, F => F::temperature_for_kelvin(&params_from::<<F as RawFormat>::Params>(format, params_json)?, kelvin, tint))
}

/// A profile list's ids are unique, the camera entry (and only it) is
/// `camera`, and no entry is `standard`: the app reads the camera entry
/// under its recipe id `standard`, so another entry with that id would
/// collide with it.
#[cfg(test)]
pub(crate) fn assert_profile_ids_are_safe(list: &[crate::raw::settings::DevelopProfile]) {
    use crate::raw::settings::ProfileRole;
    let ids: Vec<&str> = list.iter().map(|p| p.id.as_str()).collect();
    let mut unique = ids.clone();
    unique.sort_unstable();
    unique.dedup();
    assert_eq!(unique.len(), ids.len(), "repeated ids: {ids:?}");
    for p in list {
        assert_ne!(p.id, "standard", "{ids:?}");
        assert_eq!(p.id == "camera", p.role == ProfileRole::Camera, "{}: {:?}", p.id, p.role);
    }
}

#[cfg(test)]
mod error_tests {
    use super::*;

    /// Each kind is told from the decoders' own sentences, and a DNG's
    /// refusal keeps the prefix hosts know.
    #[test]
    fn refusals_are_sorted_by_kind_and_keep_their_sentences() {
        let sort = |s: &str, dng| RawError::from_sentence(s.into(), dng).code();
        assert_eq!(sort("not enough memory for the RAF's pixels", false), "out-of-memory");
        assert_eq!(sort("not enough memory for the DNG's data", true), "out-of-memory");
        assert_eq!(sort("This Canon RAW is a reduced-size sRAW or mRAW, which is not supported", false), "unsupported");
        assert_eq!(sort("This camera's compressed RAW format isn't supported yet (x)", false), "unsupported");
        assert_eq!(sort("40000x40000 exceeds the 32768px limit", false), "too-large");
        assert_eq!(sort("This Sony RAW is cut short", false), "damaged");
        assert_eq!(sort("the file has no ColorMatrix1", true), "use-baked");
        let baked = RawError::from_sentence("the file has no ColorMatrix1".into(), true);
        assert_eq!(baked.to_string(), "DNG cannot open as RAW: the file has no ColorMatrix1");
        let refused = prepare(b"not a raw at all").err().unwrap();
        assert_eq!((refused.code(), refused.to_string().as_str()), ("not-raw", "This file is not a RAW format this app reads"));
    }
}
