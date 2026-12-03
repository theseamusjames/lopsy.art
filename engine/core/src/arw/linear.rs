//! A Sony ARW decoded for the develop chain: linear camera RGB at the
//! as-shot white balance, the counterpart of `dng::linear` and drawn by its
//! renders. [`prepare_arw`] makes the prepared plane with the DNG decode's
//! own `fill_plane` (the stored values through the file's linearization,
//! minus Sony's black level, over its white level, cropped, times the
//! as-shot gains); [`ArwRenderParams`] is a `raw::plane::PlaneParams`, so
//! `raw::plane::render_linear_band` and `render_binned_linear_for` render
//! it, with the same units and the same band contract as a Bayer DNG's.
//!
//! The develop settings follow a RAF's model, not a DNG's: one fixed
//! matrix (white-balanced camera RGB → linear sRGB) and white balance as
//! channel gains (`wbRatio`), because an ARW carries no two-illuminant
//! calibration. See the `arw` module docs for where the matrix comes from
//! and why its colour is approximate.

use serde::{Deserialize, Serialize};

use super::{read_info, read_mosaic, ArwColour};
use crate::black_level::BlackLevels;
use crate::raw::plane::{fill_plane, plane_scales, PlaneKind, PlaneLayout, PlaneMapping, PlaneParams, StoredPlane};
use crate::dng::camera_color::{DngCalibration, DngWhiteBalance};
use crate::raw::settings::RawDevelopSettings;

/// Every per-image decision the renders need, settled by [`prepare_arw`].
/// Serializable so each worker gets exactly the same.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArwRenderParams {
    /// The prepared plane's size: the crop, before orientation.
    pub width: u32,
    pub height: u32,
    /// The 2×2 Bayer pattern from the crop's top-left (0 R, 1 G, 2 B).
    pub cfa: [u8; 4],
    /// EXIF orientation (1..=8).
    pub orientation: u16,
    /// The white level, in the linearized units the black level uses.
    pub white_level: u32,
    /// The gain the plane already carries: the as-shot white balance,
    /// green 1.
    pub as_shot_gain: [f32; 3],
    /// Each channel's clip level in the renders' units (`as_shot_gain`).
    pub clip_levels: Option<[f32; 3]>,
    /// White-balanced camera RGB → linear sRGB, row-major; rows sum to 1.
    pub cam_to_rgb: [f32; 9],
    /// Where `cam_to_rgb` came from.
    pub colour: ArwColour,
    /// The body's measured calibration, when it has one: white balance
    /// then follows the DNG colour method (`white_balance_for_ratio`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calibration: Option<DngCalibration>,
    /// `Make Model`, for the host to show.
    pub camera_model: String,
    /// The exposure the develop chain opens with, in stops: matched to the
    /// camera's embedded preview by the RAW interface's prepare
    /// (`match_develop_exposure`), 0 otherwise. Carried here so
    /// every worker and mode gets the same; the baked decode never reads it.
    #[serde(default)]
    pub default_exposure_ev: f32,
    /// What the renders need to reconstruct clipped channels, measured by
    /// the RAW interface's prepare (`raw::plane::measure_highlight_chroma`);
    /// `None` (and not written) otherwise.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub highlight_chroma: Option<crate::raw::highlights::ChromaGrid>,
}

impl ArwRenderParams {
    /// The final (displayed) size after orientation.
    pub fn oriented_size(&self) -> (u32, u32) {
        self.layout().oriented_size()
    }
}

impl PlaneParams for ArwRenderParams {
    fn layout(&self) -> PlaneLayout {
        PlaneLayout { width: self.width, height: self.height, kind: PlaneKind::Bayer, samples_per_pixel: 1, cfa: self.cfa, orientation: self.orientation }
    }

    fn highlight_chroma(&self) -> Option<&crate::raw::highlights::ChromaGrid> {
        self.highlight_chroma.as_ref()
    }
}

/// [`prepare_arw`]'s result.
pub struct ArwPrepared {
    pub params: ArwRenderParams,
    /// `width × height` values, the Bayer mosaic of the crop.
    pub plane: Vec<f32>,
    /// What the file records that this decode does not apply: lens tables
    /// it carries but that could not be read.
    pub unhandled: Vec<String>,
    pub debug_log: Vec<String>,
    /// The lens corrections the file's tables offer (`super::lens`), on the
    /// oriented crop at full size.
    pub lens: Option<crate::lens::LensDescription>,
}

/// Decode an ARW to linear camera RGB for the develop chain. An error is a
/// sentence a person can read (an unsupported variant or a damaged file).
pub fn prepare_arw(data: &[u8]) -> Result<ArwPrepared, String> {
    let stored = read_info(data)?;
    let mosaic = read_mosaic(data, &stored)?;
    let c = stored.crop;
    let (top, left, w, h) = (c.top as usize, c.left as usize, c.width as usize, c.height as usize);
    // The pattern and the black levels from the crop's top-left.
    let at = |r: usize, col: usize| ((r + top) & 1) * 2 + ((col + left) & 1);
    let cfa = [stored.cfa[at(0, 0)], stored.cfa[at(0, 1)], stored.cfa[at(1, 0)], stored.cfa[at(1, 1)]];
    let black_tile = vec![stored.black[at(0, 0)], stored.black[at(0, 1)], stored.black[at(1, 0)], stored.black[at(1, 1)]];
    let black = BlackLevels::tile(2, 2, 1, black_tile).ok_or("This Sony RAW's black level is damaged")?;
    let (scales, _) = plane_scales(&black, &[], &[], &[stored.white], w, h, 1)?;
    let source = StoredPlane { values: &mosaic.values, width: stored.width as usize, samples: 1, top, left, width_out: w, height_out: h };
    let table = mosaic.table.as_deref();
    let mapping = PlaneMapping { kind: PlaneKind::Bayer, cfa, table, black: &black, black_origin: (0, 0), scales: &scales, gain: stored.as_shot_gain, maps: None };
    let plane = fill_plane(&source, |v| v, &mapping)?;
    let params = ArwRenderParams {
        width: c.width,
        height: c.height,
        cfa,
        orientation: stored.orientation,
        white_level: stored.white,
        as_shot_gain: stored.as_shot_gain,
        clip_levels: Some(stored.as_shot_gain),
        cam_to_rgb: stored.cam_to_rgb,
        colour: stored.colour,
        calibration: stored.calibration,
        camera_model: stored.camera_model,
        default_exposure_ev: 0.0,
        highlight_chroma: None,
    };
    let (mut unhandled, mut debug_log) = (stored.unhandled, stored.debug_log);
    let lens = super::lens::describe(&stored.lens_tables, c.width, c.height, stored.orientation, &mut debug_log);
    if lens.is_none() && stored.lens_tables.any() {
        unhandled.push("lens data (tags 0x7031–0x7037) this decoder could not read".into());
    }
    Ok(ArwPrepared { params, plane, unhandled, debug_log, lens })
}

/// The develop settings an ARW opens with: the as-shot white balance
/// (`wbRatio` 1), the file's matrix, `default_exposure_ev` (an ARW records
/// no baseline exposure: the RAW interface matches it to the camera's
/// preview, `match_develop_exposure`; 0 from `prepare_arw` alone),
/// and the Standard look's base curve and saturation
/// (`raw::OpeningLook::default`).
pub fn develop_defaults(params: &ArwRenderParams) -> RawDevelopSettings {
    develop_defaults_with(params, &crate::raw::OpeningLook::default())
}

/// [`develop_defaults`] with the base curve and saturation of `look`.
pub fn develop_defaults_with(params: &ArwRenderParams, look: &crate::raw::OpeningLook) -> RawDevelopSettings {
    RawDevelopSettings {
        wb_ratio: [1.0, 1.0, 1.0],
        cam_to_rgb: params.cam_to_rgb,
        exposure_ev: params.default_exposure_ev,
        saturation: look.saturation,
        highlight_desaturation: true,
        base_curve: Some(look.curve.lut()),
        look: None,
        clip_levels: params.clip_levels,
        noise: None,
    }
}

/// The RAW step's `wbRatio` and `camToRgb`, and the white point's kelvin
/// and tint, for a `wbRatio` on top of the as-shot balance, by the DNG
/// colour method. An error for a body without measured colour, whose
/// matrix is fixed (`develop_defaults`' `camToRgb` holds for every white
/// balance) and whose white balance has no colour temperature.
pub fn white_balance_for_ratio(params: &ArwRenderParams, wb_ratio: [f32; 3]) -> Result<DngWhiteBalance, String> {
    let cal = params.calibration.as_ref().ok_or(NO_CALIBRATION)?;
    cal.white_balance_for_ratio(wb_ratio, params.as_shot_gain)
        .ok_or_else(|| format!("white balance {wb_ratio:?} is not a colour this camera can see"))
}

/// The same for a white point in kelvin and tint.
pub fn white_balance_for_temperature(params: &ArwRenderParams, kelvin: f32, tint: f32) -> Result<DngWhiteBalance, String> {
    if !(kelvin.is_finite() && tint.is_finite()) {
        return Err("temperature and tint must be numbers".into());
    }
    let cal = params.calibration.as_ref().ok_or(NO_CALIBRATION)?;
    cal.white_balance_for_temperature(f64::from(kelvin), f64::from(tint), params.as_shot_gain)
        .ok_or_else(|| format!("{kelvin} K, tint {tint} is not a white this camera can see"))
}

const NO_CALIBRATION: &str = "This camera has no measured colour data, so its white balance has no colour temperature";

/// The exposure (stops) at which the develop chain's default rendering of a
/// prepared ARW has the median brightness of the camera's embedded preview,
/// or `None` without a usable preview: [`match_develop_exposure_with`] and
/// [`develop_defaults`].
pub fn match_develop_exposure(data: &[u8], params: &ArwRenderParams, plane: &[f32]) -> Option<f32> {
    match_develop_exposure_with(data, params, plane, &develop_defaults(params)).map(|m| m.ev)
}

/// The exposure (stops) at which the develop chain's rendering of a
/// prepared ARW with `settings` (its exposure replaced) has the median
/// brightness of the camera's embedded preview, or `None` without a usable
/// preview. The rendering is the chain's CPU references at that exposure:
/// `scene_reference` (white balance, matrix, exposure into linear Rec.
/// 2020), the scene tone step with every slider at 0, the tone step (the
/// settings' base curve and its shoulder) and the SDR output step for sRGB,
/// so the median is matched after the curve, whatever the curve. It is
/// rendered on the binned view of the plane at the preview's long edge,
/// reduced to the preview's pixel count (a quarter of it moved the median
/// by 0.011), and bisected over [`MIN_EV`](crate::raw::preview::MIN_EV)..[`MAX_EV`](crate::raw::preview::MAX_EV) to 1/256 stop on
/// every 8th pixel of it ([`match_rendered_median`](crate::raw::preview::match_rendered_median)); the median is the one
/// [`whole_picture_preview`](crate::raw::preview::whole_picture_preview) takes (encoded Rec. 709 luminance of linear
/// sRGB). The match comes with that median.
pub fn match_develop_exposure_with(data: &[u8], params: &ArwRenderParams, plane: &[f32], settings: &crate::raw::settings::RawDevelopSettings) -> Option<crate::raw::preview::PreviewMatch> {
    let (ow, oh) = params.oriented_size();
    use crate::raw::preview::{match_preview, preview_sized_view, whole_picture_preview, MAX_EV, MIN_EV};
    let preview = whole_picture_preview(data, ow, oh)?;
    let (sw, sh, rgba) = preview_sized_view(plane, params, &preview)?;
    Some(match_preview(&rgba, sw, sh, settings, &preview, (MIN_EV, MAX_EV)))
}
