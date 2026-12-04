//! The develop settings of a RAW photo, the same for every format: what
//! the GPU's RAW step takes (`RawDevelopSettings`, `setRawDevelop`'s JSON),
//! and the entries of the Edit view's Profile control (`DevelopProfile`).
//! Each format fills them in its own `develop_defaults` and profile list
//! (`raf::develop`, `raw::look` for DNG, ARW, CR2 and NEF).

use serde::{Deserialize, Serialize};

use crate::film_look::FilmLook;

/// What the GPU develop stage needs, in the JSON shape `setRawDevelop`
/// takes. Every field but `baseCurve` is required.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawDevelopSettings {
    /// Per-channel multipliers in camera RGB, relative to the as-shot white
    /// balance: `[1, 1, 1]` is as shot.
    pub wb_ratio: [f32; 3],
    /// Camera RGB → linear sRGB, row-major, neutralized (a neutral camera
    /// value maps to a neutral output).
    pub cam_to_rgb: [f32; 9],
    /// Total exposure in EV: the baseline plus the user's adjustment.
    pub exposure_ev: f32,
    /// Luma-preserving (Rec. 709) saturation factor; 1 leaves colour alone.
    pub saturation: f32,
    /// Blend channels above 1.0 toward their maximum, as `render_rgb` does.
    pub highlight_desaturation: bool,
    /// Tone curve on linear luminance, sampled at evenly spaced inputs over
    /// 0..1 (at least 2 entries); `None` for no curve.
    #[serde(default)]
    pub base_curve: Option<Vec<f32>>,
    /// The profile's film look (`crate::film_look`), which takes the base
    /// curve per channel as well as on luminance and adds colour by hue;
    /// `None` (or absent) for the base curve on luminance alone.
    #[serde(default)]
    pub look: Option<FilmLook>,
    /// The photo's clip level per channel (R, G, B) in linear camera RGB at
    /// the as-shot white balance, as `RafRenderParams::clip_levels`: the
    /// white balance picker skips a pixel with any channel at or near its
    /// level. Optional; absent, the picker measures every pixel.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clip_levels: Option<[f32; 3]>,
    /// The photo's sensor noise (`crate::noise_profile`): the variance of a
    /// sample of each colour by its level, in the same units as
    /// `clip_levels`, measured once from the RAW file's own samples when
    /// the RAW interface prepares it (`raw::prepare`). Optional; absent,
    /// nothing was measured (a format's own `develop_defaults` measure
    /// nothing).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub noise: Option<crate::noise_profile::NoiseProfile>,
}

/// What a profile sets: every `setRawDevelop` field except `wbRatio`.
/// `exposureEv` is the baseline; the app adds the user's exposure to it and
/// supplies `wbRatio` before passing the result to `setRawDevelop`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileSettings {
    pub cam_to_rgb: [f32; 9],
    pub exposure_ev: f32,
    pub saturation: f32,
    pub highlight_desaturation: bool,
    pub base_curve: Option<Vec<f32>>,
    /// As `RawDevelopSettings::look`; `null` in the JSON for none, so a
    /// profile without a look replaces the camera's.
    #[serde(default)]
    pub look: Option<FilmLook>,
}

/// One entry of the Profile control, for every format (RAF's list here,
/// DNG and ARW's in `raw::standard_profiles`). The menu needs nothing but
/// these fields: list the entries whose `listed` is true, in order, under
/// `menuName`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DevelopProfile {
    /// Stable id: `camera`, `provia`, `velvia`, `astia`, `classic-chrome`,
    /// `pro-neg`, `standard-look` (a gain-mapped DNG's Standard look),
    /// `neutral`, `monochrome`. Unique in a list; only the camera entry is
    /// `camera`, and none is `standard`, the app's recipe id for the camera
    /// entry.
    pub id: String,
    /// The entry's own name (a RAF look's "Velvia look"; the camera entry's
    /// "Camera (Velvia look)").
    pub name: String,
    pub settings: ProfileSettings,
    /// What the entry is.
    #[serde(default)]
    pub role: ProfileRole,
    /// The name the menu shows, as given: `name`, or `name` with the
    /// maker's standard noted ("Standard (Provia look)", "Camera (Provia
    /// look, Standard)").
    #[serde(default)]
    pub menu_name: String,
    /// Whether the menu lists the entry: false for a look the camera entry
    /// already is (`sameAs`), so it is not listed twice.
    #[serde(default = "listed_by_default")]
    pub listed: bool,
    /// For the `camera` entry, the id of the look entry it is (a RAF's
    /// recorded film simulation, `velvia`); `null` otherwise, and for a
    /// format whose camera entry is no other entry.
    #[serde(default)]
    pub same_as: Option<String>,
    /// Whether the entry is, or (the camera entry) stands for, the maker's
    /// standard look: Fujifilm's Provia; for DNG and ARW, Standard.
    #[serde(default)]
    pub maker_standard: bool,
}

fn listed_by_default() -> bool {
    true
}

/// What a Profile entry is.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProfileRole {
    /// The look the file opens with, first in the list; the app's recipe
    /// default (`standard`).
    Camera,
    /// A maker's look to choose instead (RAF's film looks).
    #[default]
    Look,
    /// Near-linear, no added saturation: a flat start for grading.
    Neutral,
    /// No colour.
    Monochrome,
}
