//! What the Bayer formats without a calibration of their own (Sony ARW,
//! Canon CR2, Nikon NEF) share once their reader has the sensor data: the
//! prepared plane and its parameters ([`PreparedBayer`], [`BayerParams`]),
//! the develop settings they open with ([`develop_defaults_with`]), the
//! baked decode ([`bake`]), and their place on the RAW interface (any
//! [`BayerReader`] is a `RawFormat`). A reader supplies only what differs:
//! how the file's samples, crop, black and white levels and colour are
//! read ([`BayerFrame`]), and where the camera's preview is.
//!
//! The develop settings follow a RAF's model: one fixed matrix
//! (white-balanced camera RGB → linear sRGB) and white balance as channel
//! gains (`wbRatio`), unless the body has a measured calibration
//! ([`BayerParams::calibration`], Sony bodies with measured colour), whose
//! white balance follows the DNG colour method.

use serde::{Deserialize, Serialize};

use super::white_balance::{fixed_white, illuminant_presets, measured_white, temperature_for_kelvin};
use super::{standard_profiles, KelvinModel, MatrixModel, OpeningLook, PresetSource, RawDescription, RawFormat, RawFormatId, RawPlane, RawWhite, WhiteBalanceModel};
use crate::black_level::BlackLevels;
use crate::dng::camera_color::{DngCalibration, DngWhiteBalance};
use crate::dng::DngImage;
use crate::raw::band::{Band, BandPixels};
use crate::raw::highlights::ChromaGrid;
use crate::raw::plane::{fill_plane, plane_scales, render_binned_linear_for, render_linear_band, PlaneKind, PlaneLayout, PlaneMapping, PlaneParams, StoredPlane};
use crate::raw::preview::{Preview, PreviewMatch};
use crate::raw::settings::RawDevelopSettings;

/// Whose Bayer file it is: what its sentences and log lines name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Maker {
    Sony,
    Canon,
    Nikon,
}

impl Maker {
    /// The maker's name, as a sentence says it.
    pub fn name(self) -> &'static str {
        match self {
            Maker::Sony => "Sony",
            Maker::Canon => "Canon",
            Maker::Nikon => "Nikon",
        }
    }

    /// The debug log's tag: the format's.
    pub fn tag(self) -> &'static str {
        match self {
            Maker::Sony => "[ARW]",
            Maker::Canon => "[CR2]",
            Maker::Nikon => "[NEF]",
        }
    }
}

/// The picture's crop in the stored mosaic: left, top, width, height.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Crop {
    pub left: u32,
    pub top: u32,
    pub width: u32,
    pub height: u32,
}

/// Where a Bayer file's colour came from. A measured calibration and the
/// engine's table are calibrated; the other two are approximate, and
/// [`BayerColour::note`] says so for a person.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BayerColour {
    /// Sony's `ColorMatrix` from the SR2 block: part of the camera's matrix.
    SonyColorMatrix,
    /// No usable matrix: the as-shot white balance only.
    WhiteBalanceOnly,
    /// The body's calibration from measured spectral sensitivities
    /// (`arw::colour`), through the DNG colour method.
    Measured,
    /// The body's matrix from the engine's table (`camera_colour`): one
    /// matrix, which does not follow the white balance.
    CameraTable,
}

impl BayerColour {
    /// Whether the colour is an approximation a person should be told of.
    pub fn is_approximate(self) -> bool {
        matches!(self, BayerColour::SonyColorMatrix | BayerColour::WhiteBalanceOnly)
    }

    /// Whether the matrix is a calibrated one, with the large off-diagonal
    /// terms that turn a channel clipped above the others into a colour.
    pub fn is_calibrated(self) -> bool {
        !self.is_approximate()
    }

    /// What a person should be told about the colour of `maker`'s file,
    /// when anything.
    pub fn note(self, maker: Maker) -> Option<&'static str> {
        match (self, maker) {
            (BayerColour::SonyColorMatrix, _) => Some(
                "Colour is approximate: this Sony RAW carries only part of the camera's colour matrix, so colours look less saturated than in the camera's own JPEG.",
            ),
            (BayerColour::WhiteBalanceOnly, Maker::Sony) => Some(
                "Colour is approximate: this Sony RAW carries no colour matrix, so only its white balance is applied and colours look washed out.",
            ),
            (BayerColour::WhiteBalanceOnly, Maker::Canon) => Some(
                "Colour is approximate: this Canon RAW carries no colour matrix, so only its white balance is applied and colours look washed out.",
            ),
            (BayerColour::WhiteBalanceOnly, Maker::Nikon) => Some(
                "Colour is approximate: there is no colour matrix for this Nikon camera yet, so only its white balance is applied and colours look washed out.",
            ),
            (BayerColour::Measured | BayerColour::CameraTable, _) => None,
        }
    }
}

/// Every per-image decision the renders need, settled by a reader's
/// prepare. Serializable so each worker gets exactly the same.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BayerParams {
    pub maker: Maker,
    /// The prepared plane's size: the crop, before orientation.
    pub width: u32,
    pub height: u32,
    /// The 2×2 Bayer pattern from the crop's top-left (0 R, 1 G, 2 B).
    pub cfa: [u8; 4],
    /// EXIF orientation (1..=8).
    pub orientation: u16,
    /// The white level the plane was scaled by, in the units the black
    /// level uses (after a linearization table, when the file has one).
    pub white_level: u32,
    /// The gain the plane already carries: the as-shot white balance,
    /// green 1.
    pub as_shot_gain: [f32; 3],
    /// Each channel's clip level in the renders' units (`as_shot_gain`).
    pub clip_levels: Option<[f32; 3]>,
    /// White-balanced camera RGB → linear sRGB, row-major; rows sum to 1.
    pub cam_to_rgb: [f32; 9],
    /// Where `cam_to_rgb` came from.
    pub colour: BayerColour,
    /// The body's measured calibration, when it has one: white balance
    /// then follows the DNG colour method ([`white_balance_for_ratio`]).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub calibration: Option<DngCalibration>,
    /// `Make Model`, for the host to show.
    pub camera_model: String,
    /// The exposure the develop chain opens with, in stops: matched to the
    /// camera's embedded preview by the RAW interface's prepare
    /// ([`match_develop_exposure`]), 0 otherwise. Carried here so every
    /// worker and mode gets the same; the baked decode never reads it.
    #[serde(default)]
    pub default_exposure_ev: f32,
    /// What the renders need to reconstruct clipped channels, measured by
    /// the RAW interface's prepare (`raw::plane::measure_highlight_chroma`);
    /// `None` (and not written) otherwise.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub highlight_chroma: Option<ChromaGrid>,
}

impl BayerParams {
    /// The final (displayed) size after orientation.
    pub fn oriented_size(&self) -> (u32, u32) {
        self.layout().oriented_size()
    }

    /// What a person should be told about the colour, when anything.
    pub fn colour_note(&self) -> Option<&'static str> {
        self.colour.note(self.maker)
    }
}

impl PlaneParams for BayerParams {
    fn layout(&self) -> PlaneLayout {
        PlaneLayout { width: self.width, height: self.height, kind: PlaneKind::Bayer, samples_per_pixel: 1, cfa: self.cfa, orientation: self.orientation }
    }

    fn highlight_chroma(&self) -> Option<&ChromaGrid> {
        self.highlight_chroma.as_ref()
    }
}

/// A reader's prepare: the plane and its parameters.
pub struct PreparedBayer {
    pub params: BayerParams,
    /// `width × height` values, the Bayer mosaic of the crop.
    pub plane: Vec<f32>,
    /// What the file records that this decode does not apply.
    pub unhandled: Vec<String>,
    pub debug_log: Vec<String>,
    /// The lens corrections the file's tables offer, on the oriented crop
    /// at full size (ARW's, `arw::lens`).
    pub lens: Option<crate::lens::LensDescription>,
}

/// The stored mosaic as a reader found it, for [`fill`].
pub struct BayerFrame<'a> {
    pub maker: Maker,
    /// The stored values, `width` a row.
    pub values: &'a [u16],
    pub width: u32,
    /// The file's linearization table, applied to each value first.
    pub table: Option<&'a [u16]>,
    pub crop: Crop,
    /// The Bayer pattern and the black level of each position, from the
    /// stored mosaic's top-left (row-major 2×2).
    pub cfa: [u8; 4],
    pub black: [f64; 4],
    pub white: u32,
    pub as_shot_gain: [f32; 3],
}

/// The crop of `frame` as the prepared plane (each value through the
/// table, minus its position's black level, over the white level, times
/// the as-shot gain; `raw::plane::fill_plane`), and the Bayer pattern from
/// the crop's top-left.
pub fn fill(frame: &BayerFrame) -> Result<([u8; 4], Vec<f32>), String> {
    let c = frame.crop;
    let (top, left, w, h) = (c.top as usize, c.left as usize, c.width as usize, c.height as usize);
    // The pattern and the black levels from the crop's top-left.
    let at = |r: usize, col: usize| ((r + top) & 1) * 2 + ((col + left) & 1);
    let cfa = [frame.cfa[at(0, 0)], frame.cfa[at(0, 1)], frame.cfa[at(1, 0)], frame.cfa[at(1, 1)]];
    let black_tile = vec![frame.black[at(0, 0)], frame.black[at(0, 1)], frame.black[at(1, 0)], frame.black[at(1, 1)]];
    let black = BlackLevels::tile(2, 2, 1, black_tile).ok_or_else(|| format!("This {} RAW's black level is damaged", frame.maker.name()))?;
    let (scales, _) = plane_scales(&black, &[], &[], &[frame.white], w, h, 1)?;
    let source = StoredPlane { values: frame.values, width: frame.width as usize, samples: 1, top, left, width_out: w, height_out: h };
    let mapping = PlaneMapping { kind: PlaneKind::Bayer, cfa, table: frame.table, black: &black, black_origin: (0, 0), scales: &scales, gain: frame.as_shot_gain, maps: None };
    let plane = fill_plane(&source, |v| v, &mapping)?;
    Ok((cfa, plane))
}

/// The develop settings a Bayer file opens with: the as-shot white balance
/// (`wbRatio` 1), the file's matrix, `default_exposure_ev`, and the base
/// curve and saturation of `look`.
pub fn develop_defaults_with(params: &BayerParams, look: &OpeningLook) -> RawDevelopSettings {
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

/// [`develop_defaults_with`] the Standard look (`raw::OpeningLook::default`).
pub fn develop_defaults(params: &BayerParams) -> RawDevelopSettings {
    develop_defaults_with(params, &OpeningLook::default())
}

/// The exposure (stops) at which the develop chain's rendering of a plane
/// `R` prepared, with `settings` (its exposure replaced), has the median
/// brightness of the camera's embedded preview, or `None` without a usable
/// preview: `raw::preview`'s method, on the binned view of the plane at the
/// preview's long edge. The match comes with the preview's median.
pub fn match_develop_exposure<R: BayerReader>(data: &[u8], params: &BayerParams, plane: &[f32], settings: &RawDevelopSettings) -> Option<PreviewMatch> {
    use crate::raw::preview::{match_preview, preview_sized_view, MAX_EV, MIN_EV};
    let (ow, oh) = params.oriented_size();
    let preview = R::camera_preview(data, ow, oh)?;
    let (sw, sh, rgba) = preview_sized_view(plane, params, &preview)?;
    Some(match_preview(&rgba, sw, sh, settings, &preview, (MIN_EV, MAX_EV)))
}

/// The RAW step's `wbRatio` and `camToRgb`, and the white point's kelvin
/// and tint, for a `wbRatio` on top of the as-shot balance, by the DNG
/// colour method. An error for a body without measured colour, whose
/// matrix is fixed (`develop_defaults`' `camToRgb` holds for every white
/// balance) and whose white balance has no colour temperature.
pub fn white_balance_for_ratio(params: &BayerParams, wb_ratio: [f32; 3]) -> Result<DngWhiteBalance, String> {
    let cal = params.calibration.as_ref().ok_or(NO_CALIBRATION)?;
    cal.white_balance_for_ratio(wb_ratio, params.as_shot_gain)
        .ok_or_else(|| format!("white balance {wb_ratio:?} is not a colour this camera can see"))
}

/// The same for a white point in kelvin and tint.
pub fn white_balance_for_temperature(params: &BayerParams, kelvin: f32, tint: f32) -> Result<DngWhiteBalance, String> {
    if !(kelvin.is_finite() && tint.is_finite()) {
        return Err("temperature and tint must be numbers".into());
    }
    let cal = params.calibration.as_ref().ok_or(NO_CALIBRATION)?;
    cal.white_balance_for_temperature(f64::from(kelvin), f64::from(tint), params.as_shot_gain)
        .ok_or_else(|| format!("{kelvin} K, tint {tint} is not a white this camera can see"))
}

const NO_CALIBRATION: &str = "This camera has no measured colour data, so its white balance has no colour temperature";

/// A baked decode's result: the image, and where its colour came from.
pub struct BayerImage {
    /// sRGB f32 RGBA in 0..1, upright and cropped, as `read_dng` gives.
    /// `baseline_exposure` is 0 and `tone_curve` empty: these files have
    /// neither.
    pub image: DngImage,
    pub maker: Maker,
    pub colour: BayerColour,
    pub camera_model: String,
    /// What the file records that the decode does not apply.
    pub not_applied: Vec<String>,
    /// The exposure applied to match the camera's preview, in stops (0
    /// when the file has no usable preview).
    pub exposure_ev: f32,
}

impl BayerImage {
    /// What a person should be told about the colour, when anything.
    pub fn colour_note(&self) -> Option<&'static str> {
        self.colour.note(self.maker)
    }
}

/// The baked decode of a prepared plane, through the DNG baked decode's
/// steps (the Bayer demosaic, the camera matrix, the sRGB transfer,
/// orientation). With the camera's `preview`, its exposure is matched to
/// it ([`bake_matched`]); without, as before exposure matching
/// ([`bake_unmatched`]).
pub fn bake(prep: PreparedBayer, preview: Option<&Preview>) -> Result<BayerImage, String> {
    match preview {
        Some(preview) => bake_matched(prep, preview),
        None => bake_unmatched(prep, 0.0),
    }
}

/// The baked decode with its exposure matched to the camera's preview
/// (`raw::preview`): the clip of every channel at the lowest clip level,
/// the camera matrix, the exposure found on a small copy, the output
/// step's highlight roll-off, the neutral base curve and the sRGB
/// transfer, with no auto-levels.
pub fn bake_matched(prep: PreparedBayer, preview: &Preview) -> Result<BayerImage, String> {
    use crate::raw::preview::{downscale, match_exposure, median_luminance, render_pixel, rolloff_for};
    let PreparedBayer { params, plane, unhandled, mut debug_log, .. } = prep;
    // A clipped channel carries its white-balance gain; clipped at the
    // lowest clip level, a clipped highlight is white before the matrix.
    let mut rgb = demosaic_from_black(plane, &params, true)?;
    let ci = crate::dng::centre_index(params.width, params.height);
    crate::dng::bake_colour(&mut rgb, None, Some(&params.cam_to_rgb), None, &mut debug_log, ci);
    let curve = crate::raf::base_curves::curve_lut(&crate::raf::base_curves::NEUTRAL);
    let (sw, sh, small) = downscale(&rgb, params.width as usize, params.height as usize, (preview.width * preview.height) as usize);
    let ev = match_exposure(&small, preview.median, &curve);
    let gain = ev.exp2();
    let roll = rolloff_for(gain, median_luminance(&small));
    drop(small);
    for px in rgb.chunks_exact_mut(3) {
        let c = render_pixel([px[0], px[1], px[2]], gain, roll);
        px.copy_from_slice(&c);
    }
    debug_log.push(format!(
        "{} exposure {ev:+.3} EV to the camera's {}×{} preview (median {:.3}, matched on {sw}×{sh}), roll-off (knee, peak) {roll:?}",
        params.maker.tag(),
        preview.width,
        preview.height,
        preview.median
    ));
    finish(rgb, params, unhandled, debug_log, &curve, false, ev)
}

/// The baked decode of a file without a usable preview: the decode as it
/// was before exposure matching (the calibrated bodies' clip, the matrix,
/// the neutral base curve, sRGB, auto-levels), with `exposure_ev` stops
/// added before the colour steps (0 as shipped; other values are for
/// experiments).
pub fn bake_unmatched(prep: PreparedBayer, exposure_ev: f32) -> Result<BayerImage, String> {
    let PreparedBayer { params, mut plane, unhandled, mut debug_log, .. } = prep;
    if exposure_ev != 0.0 {
        // After the clamp below black, which a gain does not change.
        let gain = exposure_ev.exp2();
        for v in plane.iter_mut() {
            *v = v.max(0.0) * gain;
        }
    }
    // A clipped channel carries its white-balance gain (R and B clip at
    // their gains, above green's 1), which a calibrated matrix turns into
    // magenta highlights. With a calibrated matrix every channel is
    // clipped at the lowest clip level first, so clipped highlights stay
    // white. (Sony's partial matrix is close to the identity and the final
    // clamp hides it; those bodies decode as before.)
    let calibrated = params.colour.is_calibrated();
    let mut rgb = demosaic_from_black(plane, &params, calibrated)?;
    let ci = crate::dng::centre_index(params.width, params.height);
    crate::dng::bake_colour(&mut rgb, None, Some(&params.cam_to_rgb), None, &mut debug_log, ci);
    // These files have no profile tone curve: in its place, the engine's
    // neutral base curve, which the RAW develop path's defaults use
    // (`develop_defaults`), sampled as the curve's own lookup table.
    let curve = crate::raf::base_curves::curve_lut(&crate::raf::base_curves::NEUTRAL);
    finish(rgb, params, unhandled, debug_log, &curve, true, 0.0)
}

/// The plane from black (as `read_dng`'s normalization starts; the plane
/// already carries the as-shot white balance), demosaiced, with every
/// channel clipped at the lowest clip level when `clip`.
fn demosaic_from_black(mut plane: Vec<f32>, params: &BayerParams, clip: bool) -> Result<Vec<f32>, String> {
    for v in plane.iter_mut() {
        *v = v.max(0.0);
    }
    let mut rgb = crate::raw::demosaic::try_demosaic(&plane, params.width, params.height, &params.cfa)
        .ok_or_else(|| format!("not enough memory for the {} RAW's pixels", params.maker.name()))?;
    drop(plane);
    if clip {
        let clip = params.as_shot_gain.iter().copied().fold(1.0f32, f32::min);
        for v in rgb.iter_mut() {
            *v = v.min(clip);
        }
    }
    Ok(rgb)
}

/// The tone curve, auto-levels when `auto_levels`, the orientation, and the
/// result.
fn finish(rgb: Vec<f32>, params: BayerParams, not_applied: Vec<String>, mut debug_log: Vec<String>, curve: &[f32], auto_levels: bool, exposure_ev: f32) -> Result<BayerImage, String> {
    let last = (curve.len() - 1) as f64;
    let tone_curve: Vec<(f64, f64)> = curve.iter().enumerate().map(|(i, &y)| (i as f64 / last, f64::from(y))).collect();
    let (width, height, pixels) = crate::dng::bake_finish(rgb, params.width, params.height, &tone_curve, params.orientation, auto_levels, &mut debug_log)?;
    Ok(BayerImage {
        image: DngImage { width, height, pixels, baseline_exposure: 0.0, tone_curve: Vec::new(), debug_log },
        maker: params.maker,
        colour: params.colour,
        camera_model: params.camera_model,
        not_applied,
        exposure_ev,
    })
}

/// A Bayer format's reader, which makes it a format of the RAW interface.
pub trait BayerReader {
    const ID: RawFormatId;
    /// The file's samples to a prepared plane.
    fn prepare(data: &[u8]) -> Result<PreparedBayer, String>;
    /// The camera's embedded preview of the whole picture, for a picture
    /// of `ow` × `oh` after orientation, when the file has a usable one.
    fn camera_preview(data: &[u8], ow: u32, oh: u32) -> Option<Preview>;
}

impl<R: BayerReader> RawFormat for R {
    const ID: RawFormatId = R::ID;
    type Params = BayerParams;

    fn prepare(data: &[u8], look: &OpeningLook) -> Result<RawPlane<BayerParams>, String> {
        let mut prep = R::prepare(data)?;
        // Clipped channels are reconstructed, as a RAF's.
        prep.params.highlight_chroma = crate::raw::plane::measure_highlight_chroma(&prep.plane, &prep.params.layout(), prep.params.clip_levels);
        // The develop chain opens as bright as the camera's own preview,
        // through the curve it opens with.
        let settings = develop_defaults_with(&prep.params, look);
        let mut matched_median = None;
        if let Some(m) = match_develop_exposure::<R>(data, &prep.params, &prep.plane, &settings) {
            let ev = m.ev;
            prep.params.default_exposure_ev = ev;
            matched_median = Some(m.median);
            prep.debug_log.push(format!("{} develop exposure {ev:+.3} EV, matched to the camera's preview", prep.params.maker.tag()));
        }
        Ok(RawPlane { params: prep.params, plane: prep.plane, not_applied: prep.unhandled, debug_log: prep.debug_log, lens: prep.lens, matched_median })
    }

    fn describe(_data: &[u8], prep: &RawPlane<BayerParams>, look: &OpeningLook) -> Result<RawDescription, String> {
        let p = &prep.params;
        let defaults = develop_defaults_with(p, look);
        let (width, height) = p.oriented_size();
        let white_balance = match &p.calibration {
            Some(cal) => {
                let as_shot = measured_white(cal, p.as_shot_gain, 0.0, 0.0)?;
                WhiteBalanceModel {
                    matrix: MatrixModel::PerWhite,
                    kelvin: KelvinModel::Measured { as_shot_kelvin: as_shot.kelvin.unwrap_or(0.0), as_shot_tint: as_shot.tint.unwrap_or(0.0) },
                    preset_source: PresetSource::Illuminants,
                    presets: illuminant_presets(cal, p.as_shot_gain),
                }
            }
            None => WhiteBalanceModel { matrix: MatrixModel::Fixed, kelvin: KelvinModel::None, preset_source: PresetSource::None, presets: Vec::new() },
        };
        Ok(RawDescription {
            format: R::ID,
            as_shot_gain: Some(p.as_shot_gain),
            matched_median: prep.matched_median,
            width,
            height,
            plane_width: p.width,
            plane_height: p.height,
            samples_per_pixel: 1,
            clip_levels: p.clip_levels,
            camera_model: p.camera_model.clone(),
            color_note: p.colour_note().map(str::to_string),
            not_applied: prep.not_applied.clone(),
            profiles: standard_profiles(&defaults),
            develop_defaults: defaults,
            white_balance,
            finished_bands: Self::FINISHED_BANDS,
            monochrome: None,
            lens: prep.lens.clone(),
        })
    }

    fn plane_height(p: &BayerParams) -> u32 {
        p.height
    }

    fn orientation(p: &BayerParams) -> u16 {
        p.orientation
    }

    fn oriented_size(p: &BayerParams) -> (u32, u32) {
        p.oriented_size()
    }

    fn render_linear_band(src: &[f32], p: &BayerParams, band: Band) -> Result<BandPixels, String> {
        render_linear_band(src, p, band)
    }

    fn render_binned_linear(plane: &[f32], p: &BayerParams, min_long_edge: u32) -> Result<(u32, u32, Vec<f32>), String> {
        render_binned_linear_for(plane, p, min_long_edge)
    }

    fn sample_layout(p: &BayerParams) -> crate::noise_profile::SampleLayout {
        crate::noise_profile::SampleLayout::from_plane(&p.layout())
    }

    fn white_for_recipe(p: &BayerParams, temperature: f32, tint: f32) -> Result<RawWhite, String> {
        match &p.calibration {
            Some(cal) => measured_white(cal, p.as_shot_gain, temperature, tint),
            None => Ok(fixed_white(temperature, tint)),
        }
    }

    fn temperature_for_kelvin(p: &BayerParams, kelvin: f32, tint: f32) -> Result<f32, String> {
        let cal = p.calibration.as_ref().ok_or(NO_CALIBRATION)?;
        temperature_for_kelvin(cal, p.as_shot_gain, kelvin, tint)
    }
}
