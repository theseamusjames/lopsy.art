//! The RAW exports (`lopsy_core::raw`): one set of calls for every format
//! on the RAW interface. `rawPrepare` runs the whole-frame stage once and
//! describes the file; workers render bands with `rawRenderLinearBand` (or
//! `rawRenderFinishedBand`, RAF's legacy look) from rows of the plane,
//! planned with `rawPlanBands` (or `rawRenderScaledBand` from
//! `rawPlanScaledBands`, for a frame reduced to fit the GPU's textures);
//! the main thread asks `rawWhiteBalance` and
//! `rawTemperatureForKelvin` for the RAW step's white balance in recipe
//! units, and `rawAutoWhiteBalance` for Auto. Every call after
//! `rawPrepare` takes the format id (`RawPrepared.format`) and that
//! format's own params string. Rendered rows come back as a
//! [`RawRenderedBand`], whose pixels go out as floats or, for a float
//! texture, as half floats. None of these touch the GPU except
//! `decodeAndUploadRawBaked`. Lopsy's RAF import keeps its own `raf…`
//! exports (`api/raf.rs`).

use wasm_bindgen::prelude::*;

use lopsy_core::raw::{self, RawBand, RawBandPixels, RawFormatId};

use crate::Engine;

fn err(e: String) -> JsError {
    JsError::new(&e)
}

fn format_of(format: &str) -> Result<RawFormatId, JsError> {
    RawFormatId::parse(format).map_err(err)
}

/// Rows of a rendered RAW picture, from `rawRenderLinearBand`,
/// `rawRenderFinishedBand` or `RawPrepared.binnedLinear`: where they go in
/// the oriented frame (`x`, `y`), their size, and RGBA f32 pixels, moved
/// out once with `takePixels`.
#[wasm_bindgen]
pub struct RawRenderedBand {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    pixels: Vec<f32>,
}

impl From<RawBandPixels> for RawRenderedBand {
    fn from(b: RawBandPixels) -> Self {
        RawRenderedBand { x: b.x, y: b.y, width: b.width, height: b.height, pixels: b.pixels }
    }
}

#[wasm_bindgen]
impl RawRenderedBand {
    #[wasm_bindgen(getter)]
    pub fn x(&self) -> u32 {
        self.x
    }

    #[wasm_bindgen(getter)]
    pub fn y(&self) -> u32 {
        self.y
    }

    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.width
    }

    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// Moves the RGBA f32 pixels out.
    #[wasm_bindgen(js_name = "takePixels")]
    pub fn take_pixels(&mut self) -> Vec<f32> {
        std::mem::take(&mut self.pixels)
    }

    /// Moves the pixels out as RGBA half floats (`lopsy_core::half` bits,
    /// ties to even), which a float texture stores as they are: half the
    /// bytes to send and upload, and no conversion on the page (review
    /// 6.11).
    #[wasm_bindgen(js_name = "takeHalves")]
    pub fn take_halves(&mut self) -> Vec<u16> {
        std::mem::take(&mut self.pixels).into_iter().map(lopsy_core::half::f32_to_f16).collect()
    }

    /// Keeps only the part inside the window (`x`, `y`, `width` ×
    /// `height`, in frame pixels), with `x` and `y` moved to it: a tile's
    /// band is rendered whole rows (or columns) wide, and only the window's
    /// part is sent (review 6.10). False, with nothing left, when the band
    /// is outside the window.
    #[wasm_bindgen(js_name = "cropTo")]
    pub fn crop_to(&mut self, x: u32, y: u32, width: u32, height: u32) -> bool {
        let span = |a: u32, a_len: u32, b: u32, b_len: u32| {
            let start = u64::from(a).max(u64::from(b));
            let end = (u64::from(a) + u64::from(a_len)).min(u64::from(b) + u64::from(b_len));
            (start < end).then_some((start as u32, end as u32))
        };
        let (Some((x0, x1)), Some((y0, y1))) = (span(self.x, self.width, x, width), span(self.y, self.height, y, height)) else {
            *self = RawRenderedBand { x, y, width: 0, height: 0, pixels: Vec::new() };
            return false;
        };
        if (x0, y0, x1 - x0, y1 - y0) == (self.x, self.y, self.width, self.height) {
            return true;
        }
        let row = self.width as usize * 4;
        let (col, first) = ((x0 - self.x) as usize * 4, (y0 - self.y) as usize);
        let kept = (x1 - x0) as usize * 4;
        let rows = (y1 - y0) as usize;
        if kept == row {
            // Whole rows are one run: moved down in place.
            self.pixels.drain(..first * row);
            self.pixels.truncate(rows * row);
        } else {
            let mut part = Vec::with_capacity(kept * rows);
            for r in first..first + rows {
                part.extend_from_slice(&self.pixels[r * row + col..r * row + col + kept]);
            }
            self.pixels = part;
        }
        (self.x, self.y, self.width, self.height) = (x0, y0, x1 - x0, y1 - y0);
        true
    }

    /// Auto white balance of these pixels (linear camera RGB) as
    /// `rawAutoWhiteBalance` measures it, without moving them out.
    #[wasm_bindgen(js_name = "autoWhiteBalance")]
    pub fn auto_white_balance(&self, clip_levels: &[f32]) -> Vec<f32> {
        raw_auto_white_balance(&self.pixels, clip_levels)
    }
}

/// Result of `rawPrepare`.
#[wasm_bindgen]
pub struct RawPrepared {
    inner: raw::PreparedRaw,
    describe_json: String,
}

#[wasm_bindgen]
impl RawPrepared {
    /// `"raf"`, `"dng"` or `"arw"`: pass it to every later `raw…` call.
    #[wasm_bindgen(getter)]
    pub fn format(&self) -> String {
        self.inner.format.as_str().to_string()
    }

    /// The `RawDescription` as JSON: `{ format, width, height, planeWidth,
    /// planeHeight, samplesPerPixel, clipLevels, cameraModel, colorNote,
    /// notApplied, developDefaults, profiles, whiteBalance: { matrix,
    /// kelvin, presetSource, presets }, finishedBands }` (see
    /// `lopsy_core::raw::RawDescription`). Each profile is `{ id, name,
    /// settings, role, menuName, listed, sameAs, makerStandard }`: a menu
    /// lists the entries whose `listed` is true, in order, under `menuName`
    /// (`lopsy_core::raf::develop::DevelopProfile`).
    #[wasm_bindgen(getter, js_name = "describeJson")]
    pub fn describe_json(&self) -> String {
        self.describe_json.clone()
    }

    /// The format's own render parameters, kept as the string Rust wrote so
    /// every worker gets exactly the same.
    #[wasm_bindgen(getter, js_name = "paramsJson")]
    pub fn params_json(&self) -> String {
        self.inner.params_json.clone()
    }

    /// The binned first view of the plane this still holds (call it before
    /// `takePlane`): linear camera RGB, oriented, x = y = 0.
    #[wasm_bindgen(js_name = "binnedLinear")]
    pub fn binned_linear(&self, min_long_edge: u32) -> Result<RawRenderedBand, JsError> {
        if self.inner.plane().is_empty() {
            return Err(JsError::new("The plane was already taken; call binnedLinear before takePlane"));
        }
        let (width, height, pixels) = self.inner.binned_linear(min_long_edge).map_err(err)?;
        Ok(RawRenderedBand { x: 0, y: 0, width, height, pixels })
    }

    /// Moves the plane out: `planeWidth × planeHeight × samplesPerPixel`
    /// f32, row-major. Rows `[srcY0, srcY1)` of it are `subarray(srcY0 ·
    /// rowLen, srcY1 · rowLen)` with `rowLen = planeWidth · samplesPerPixel`.
    #[wasm_bindgen(js_name = "takePlane")]
    pub fn take_plane(&mut self) -> Vec<f32> {
        self.inner.take_plane()
    }
}

/// A refusal as a JS `Error` whose message is the sentence a person reads
/// and whose `code` says the kind (`RawError::code`: `"not-raw"`,
/// `"unsupported"`, `"use-baked"`, `"damaged"`, `"too-large"`,
/// `"out-of-memory"`).
fn raw_error(e: raw::RawError) -> JsValue {
    let error = js_sys::Error::new(&e.to_string());
    // Setting a property on a fresh Error cannot fail.
    let _ = js_sys::Reflect::set(&error, &"code".into(), &e.code().into());
    error.into()
}

/// Prepare a RAW file of any format. An error is a sentence a person can
/// read, with a `code` naming the kind of refusal; on `"use-baked"` (a
/// DNG, whose sentence starts "DNG cannot open as RAW:") a host uses the
/// baked decode.
#[wasm_bindgen(js_name = "rawPrepare")]
pub fn raw_prepare(data: &[u8]) -> Result<RawPrepared, JsValue> {
    let inner = raw::prepare(data).map_err(raw_error)?;
    for line in inner.debug_log() {
        web_sys::console::log_1(&line.into());
    }
    let describe_json = serde_json::to_string(&inner.description).map_err(|e| JsValue::from(JsError::new(&format!("JSON serialize: {e}"))))?;
    Ok(RawPrepared { inner, describe_json })
}

/// Bands for the plane, flattened as `[y0, y1, srcY0, srcY1, …]`.
#[wasm_bindgen(js_name = "rawPlanBands")]
pub fn raw_plan_bands(format: &str, params_json: &str, max_bands: u32) -> Result<Vec<u32>, JsError> {
    let bands = raw::plan_bands(format_of(format)?, params_json, max_bands).map_err(err)?;
    Ok(bands.into_iter().flat_map(|b| [b.y0, b.y1, b.src_y0, b.src_y1]).collect())
}

/// Bands that render the window (x, y, width, height) of the oriented
/// frame at its own size, flattened as `rawPlanBands` gives them.
#[wasm_bindgen(js_name = "rawPlanWindowBands")]
pub fn raw_plan_window_bands(format: &str, params_json: &str, x: u32, y: u32, width: u32, height: u32, max_bands: u32) -> Result<Vec<u32>, JsError> {
    let bands = raw::plan_window_bands(format_of(format)?, params_json, x, y, width, height, max_bands).map_err(err)?;
    Ok(bands.into_iter().flat_map(|b| [b.y0, b.y1, b.src_y0, b.src_y1]).collect())
}

/// Render plane rows `[srcY0, srcY1)` (passed as `src`) into rows
/// `[y0, y1)` of linear camera RGB at the as-shot white balance: oriented
/// RGBA f32, unclamped, bit-identical to the same rows of the whole frame.
#[wasm_bindgen(js_name = "rawRenderLinearBand")]
pub fn raw_render_linear_band(format: &str, src: &[f32], params_json: &str, y0: u32, y1: u32, src_y0: u32, src_y1: u32) -> Result<RawRenderedBand, JsError> {
    let out = raw::render_linear_band(format_of(format)?, src, params_json, RawBand { y0, y1, src_y0, src_y1 }).map_err(err)?;
    Ok(out.into())
}

/// Bands that render the frame reduced to `dstWidth`×`dstHeight` (each side
/// at most the frame's), for a device whose largest texture is smaller than
/// the frame (`lopsy_core::raw::scaled`), flattened as `[y0, y1, srcY0,
/// srcY1, d0, d1, …]`: plane rows to render, as `rawPlanBands` gives them,
/// and the destination rows (or columns, when the frame is turned a quarter)
/// `[d0, d1)` they make.
#[wasm_bindgen(js_name = "rawPlanScaledBands")]
pub fn raw_plan_scaled_bands(format: &str, params_json: &str, dst_width: u32, dst_height: u32, max_bands: u32) -> Result<Vec<u32>, JsError> {
    let bands = raw::plan_scaled_bands(format_of(format)?, params_json, dst_width, dst_height, max_bands).map_err(err)?;
    Ok(bands.into_iter().flat_map(|s| [s.band.y0, s.band.y1, s.band.src_y0, s.band.src_y1, s.d0, s.d1]).collect())
}

/// One band of `rawPlanScaledBands`: plane rows `[srcY0, srcY1)` (passed as
/// `src`) rendered as `rawRenderLinearBand` renders them (or, with `linear`
/// false, as `rawRenderFinishedBand` does), then reduced by area to
/// destination rows (or columns) `[d0, d1)` of the `dstWidth`×`dstHeight`
/// frame, placed in it (`x`, `y`): oriented RGBA f32, bit-identical to the
/// same pixels of the whole frame reduced.
#[allow(clippy::too_many_arguments)]
#[wasm_bindgen(js_name = "rawRenderScaledBand")]
pub fn raw_render_scaled_band(
    format: &str,
    src: &[f32],
    params_json: &str,
    y0: u32,
    y1: u32,
    src_y0: u32,
    src_y1: u32,
    dst_width: u32,
    dst_height: u32,
    d0: u32,
    d1: u32,
    linear: bool,
) -> Result<RawRenderedBand, JsError> {
    let scaled = raw::ScaledBand { band: RawBand { y0, y1, src_y0, src_y1 }, d0, d1 };
    let out = raw::render_scaled_band(format_of(format)?, src, params_json, scaled, dst_width, dst_height, linear).map_err(err)?;
    Ok(out.into())
}

/// Whether a format renders finished bands (`rawRenderFinishedBand`, RAF's
/// legacy look), from its id alone, before a file is prepared: what that
/// format's description says in `finishedBands`. An error for an id that
/// is not `"raf"`, `"dng"` or `"arw"`.
#[wasm_bindgen(js_name = "rawRendersFinishedBands")]
pub fn raw_renders_finished_bands(format: &str) -> Result<bool, JsError> {
    Ok(raw::renders_finished_bands(format_of(format)?))
}

/// The finished look of a band, for a format whose description has
/// `finishedBands` (RAF); an error for the others, which use
/// `decodeAndUploadRawBaked`.
#[wasm_bindgen(js_name = "rawRenderFinishedBand")]
pub fn raw_render_finished_band(format: &str, src: &[f32], params_json: &str, y0: u32, y1: u32, src_y0: u32, src_y1: u32) -> Result<RawRenderedBand, JsError> {
    let out = raw::render_finished_band(format_of(format)?, src, params_json, RawBand { y0, y1, src_y0, src_y1 }).map_err(err)?;
    Ok(out.into())
}

/// Auto white balance of linear camera RGB of any format (RGBA f32 from
/// `binnedLinear` or `rawRenderLinearBand`): `[r, g, b]` wbRatio
/// multipliers relative to as shot, green = 1. Pixels with a channel at or
/// above 90 % of its clip level are left out (clipped and reconstructed
/// highlights are not measurements of a neutral): `clipLevels` is the
/// description's `clipLevels`, three floats; any other length (or `null`
/// passed as an empty array) measures every pixel
/// (`lopsy_core::develop_stats::auto_white_balance_clipped`).
#[wasm_bindgen(js_name = "rawAutoWhiteBalance")]
pub fn raw_auto_white_balance(linear_rgba: &[f32], clip_levels: &[f32]) -> Vec<f32> {
    let clip = <[f32; 3]>::try_from(clip_levels).ok();
    lopsy_core::develop_stats::auto_white_balance_clipped(linear_rgba, clip).to_vec()
}

/// The RAW step's white balance for the recipe's Temperature and Tint
/// (relative to as shot, −200..200), as JSON `{ wbRatio, camToRgb,
/// kelvin, tint }`: `wbRatio` for `setRawDevelop`; `camToRgb` the matrix
/// to send with it, or `null` when the matrix is fixed (keep the
/// profile's); `kelvin` and `tint` the white's colour temperature and
/// tint, or `null` when the format has no measured Kelvin.
#[wasm_bindgen(js_name = "rawWhiteBalance")]
pub fn raw_white_balance(format: &str, params_json: &str, temperature: f32, tint: f32) -> Result<String, JsError> {
    let white = raw::white_for_recipe(format_of(format)?, params_json, temperature, tint).map_err(err)?;
    serde_json::to_string(&white).map_err(|e| JsError::new(&format!("JSON serialize: {e}")))
}

/// The recipe Temperature (unrounded, within ±200) whose white reads
/// `kelvin` at the recipe's `tint`, for a format with measured Kelvin; an
/// error for the others (a RAF converts with its description's fitted
/// scale).
#[wasm_bindgen(js_name = "rawTemperatureForKelvin")]
pub fn raw_temperature_for_kelvin(format: &str, params_json: &str, kelvin: f32, tint: f32) -> Result<f32, JsError> {
    raw::temperature_for_kelvin(format_of(format)?, params_json, kelvin, tint).map_err(err)
}

/// Decode any RAW to its finished look, whole-frame, into a layer (the
/// legacy path, and DNG versions edited before DNG took the RAW path).
/// Returns that decode's JSON with `format` added. A picture wider or
/// taller than an editable layer may be (the GPU's largest texture less
/// two pixels, `commands::layer::TRANSFORM_BORDER`) is reduced to fit:
/// `width` and `height` are then the layer's, and `fullWidth` and
/// `fullHeight` the picture's own.
#[wasm_bindgen(js_name = "decodeAndUploadRawBaked")]
pub fn decode_and_upload_raw_baked(engine: &mut Engine, layer_id: &str, data: &[u8]) -> Result<String, JsError> {
    lopsy_engine::commands::layer::decode_and_upload_raw_baked(&mut engine.inner, layer_id, data).map_err(|e| JsError::new(&e))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A frame with a cast, near-neutral greys, saturated colours, noise
    /// and a clipped highlight, all deterministic.
    fn frame() -> Vec<f32> {
        let mut seed = 0x2545_f491u32;
        let mut next = move || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            (seed as f32) / (u32::MAX as f32)
        };
        (0..4096)
            .flat_map(|i| {
                let v = next();
                let px = match i % 5 {
                    0 => [0.30 * v + 0.05, 0.25 * v + 0.05, 0.18 * v + 0.04],
                    1 => [0.9 * v, 0.2 * v, 0.1 * v],
                    2 => [1.8, 1.95, 1.4],
                    3 => [0.002 * v, 0.003 * v, 0.001 * v],
                    _ => [0.2 + 0.01 * v, 0.17 + 0.01 * v, 0.12 + 0.01 * v],
                };
                [px[0], px[1], px[2], 1.0]
            })
            .collect()
    }

    #[test]
    fn auto_white_balance_leaves_out_clipped_pixels_only_with_three_clip_levels() {
        use lopsy_core::develop_stats::auto_white_balance_clipped;
        let px = frame();
        let bits = |v: &[f32]| v.iter().map(|x| x.to_bits()).collect::<Vec<_>>();
        let clip = [0.25, 0.22, 0.2];
        let clipped = auto_white_balance_clipped(&px, Some(clip));
        assert_eq!(bits(&raw_auto_white_balance(&px, &clip)), bits(&clipped));
        let every = auto_white_balance_clipped(&px, None);
        assert_ne!(bits(&clipped), bits(&every), "the clip levels leave pixels out");
        for clip in [&[][..], &[1.0, 1.0]] {
            assert_eq!(bits(&raw_auto_white_balance(&px, clip)), bits(&every), "{clip:?}");
        }
    }

    #[test]
    fn only_raf_renders_finished_bands() {
        // (An unknown id is an error, which only a wasm target can build.)
        assert!(raw_renders_finished_bands("raf").ok() == Some(true));
        assert!(raw_renders_finished_bands("dng").ok() == Some(false));
        assert!(raw_renders_finished_bands("arw").ok() == Some(false));
    }

    #[test]
    fn a_rendered_band_keeps_its_place_size_and_pixels() {
        let mut band = RawRenderedBand::from(RawBandPixels { x: 3, y: 7, width: 2, height: 1, pixels: vec![0.5; 8] });
        assert_eq!((band.x(), band.y(), band.width(), band.height()), (3, 7, 2, 1));
        assert_eq!(band.take_pixels(), vec![0.5; 8]);
        assert!(band.take_pixels().is_empty());
    }

    fn numbered(x: u32, y: u32, width: u32, height: u32) -> RawRenderedBand {
        let pixels = (0..width * height * 4).map(|i| i as f32).collect();
        RawRenderedBand::from(RawBandPixels { x, y, width, height, pixels })
    }

    /// The band's value at frame pixel (fx, fy), channel c.
    fn at(band: &RawRenderedBand, fx: u32, fy: u32, c: u32) -> f32 {
        band.pixels[(((fy - band.y) * band.width + (fx - band.x)) * 4 + c) as usize]
    }

    #[test]
    fn a_band_cropped_to_a_window_keeps_the_window_part_at_its_place() {
        let whole = numbered(0, 10, 12, 5);
        let mut band = numbered(0, 10, 12, 5);
        assert!(band.crop_to(3, 12, 4, 20));
        assert_eq!((band.x(), band.y(), band.width(), band.height()), (3, 12, 4, 3));
        assert_eq!(band.pixels.len(), 4 * 3 * 4);
        for fy in 12..15 {
            for fx in 3..7 {
                for c in 0..4 {
                    assert_eq!(at(&band, fx, fy, c), at(&whole, fx, fy, c), "({fx}, {fy}) {c}");
                }
            }
        }
    }

    #[test]
    fn a_band_inside_its_window_or_cut_to_whole_rows_keeps_its_pixels() {
        let whole = numbered(2, 0, 6, 8);
        let mut inside = numbered(2, 0, 6, 8);
        assert!(inside.crop_to(0, 0, 100, 100));
        assert_eq!(inside.pixels, whole.pixels);
        let mut rows = numbered(2, 0, 6, 8);
        assert!(rows.crop_to(0, 3, 100, 2));
        assert_eq!((rows.x(), rows.y(), rows.width(), rows.height()), (2, 3, 6, 2));
        assert_eq!(rows.pixels, whole.pixels[3 * 6 * 4..5 * 6 * 4]);
    }

    #[test]
    fn a_band_outside_its_window_keeps_nothing() {
        let mut band = numbered(0, 0, 4, 4);
        assert!(!band.crop_to(4, 0, 3, 3));
        assert_eq!((band.width(), band.height()), (0, 0));
        assert!(band.take_pixels().is_empty());
    }

    #[test]
    fn halves_are_the_floats_rounded_to_even() {
        let mut band = RawRenderedBand::from(RawBandPixels { x: 0, y: 0, width: 1, height: 1, pixels: vec![0.1, 1.0, 70000.0, -0.25] });
        assert_eq!(band.take_halves(), vec![0x2e66, 0x3c00, 0x7c00, 0xb400]);
    }
}

/// What a camera profile file (`.dcp`) is, as JSON (`lopsy_core::dcp::
/// ProfileDescription`: `name`, `cameraModel`, `copyright`, `embedPolicy`,
/// `illuminants`, `hasHueSatMap`, `hasLookTable`, `baseCurve`,
/// `baselineExposureOffset`, `calibration`), or an error with a sentence
/// saying why it is not one.
#[wasm_bindgen(js_name = "cameraProfileDescribe")]
pub fn camera_profile_describe(bytes: &[u8]) -> Result<String, JsError> {
    lopsy_core::dcp::describe_json(bytes).map_err(err)
}

/// Whether a profile for the camera `profile_model` (its
/// `cameraModel`) is for a photo whose camera is `photo_model`.
#[wasm_bindgen(js_name = "cameraProfileMatches")]
pub fn camera_profile_matches(profile_model: &str, photo_model: &str) -> bool {
    lopsy_core::dcp::camera_matches(profile_model, photo_model)
}

/// Whether a profile whose description's `embedPolicy` is `embed_policy`
/// may be used on a photo of the RAW format `format` (a description's
/// `format`): on a DNG always, on another file only when the profile says
/// "no restrictions" (`lopsy_core::dcp::policy_allows`).
#[wasm_bindgen(js_name = "cameraProfileUsableOn")]
pub fn camera_profile_usable_on(embed_policy: u32, format: &str) -> bool {
    lopsy_core::dcp::policy_allows(embed_policy, format)
}

/// The exposure, in stops, at which the base curve `curve` renders a
/// photo's median where its opening look does: `opening_ev` and
/// `opening_curve` are the camera entry's, and `matched_median` the
/// description's `matchedMedian` (`lopsy_core::raw::look::
/// exposure_for_curve`). For a curve that comes after the file is
/// prepared, a camera profile's.
#[wasm_bindgen(js_name = "rawExposureForCurve")]
pub fn raw_exposure_for_curve(opening_curve: &[f32], opening_ev: f32, matched_median: f32, curve: &[f32]) -> f32 {
    lopsy_core::raw::look::exposure_for_curve(opening_curve, opening_ev, matched_median, curve)
}

/// The RAW step's white balance through a camera profile's colour (its
/// description's `calibration`, as JSON) for a photo whose decode applied
/// `as_shot_gain`: JSON `{ wbRatio, camToRgb, kelvin, tint, weight }`.
#[wasm_bindgen(js_name = "cameraProfileWhite")]
pub fn camera_profile_white(calibration_json: &str, as_shot_gain: &[f32], temperature: f32, tint: f32) -> Result<String, JsError> {
    let gain: [f32; 3] = as_shot_gain.try_into().map_err(|_| JsError::new("asShotGain must have three values"))?;
    lopsy_core::dcp::white_json(calibration_json, gain, temperature, tint).map_err(err)
}

/// The recipe Temperature whose white reads `kelvin` through a camera
/// profile's colour.
#[wasm_bindgen(js_name = "cameraProfileTemperatureForKelvin")]
pub fn camera_profile_temperature_for_kelvin(calibration_json: &str, as_shot_gain: &[f32], kelvin: f32, tint: f32) -> Result<f32, JsError> {
    let gain: [f32; 3] = as_shot_gain.try_into().map_err(|_| JsError::new("asShotGain must have three values"))?;
    lopsy_core::dcp::temperature_for_kelvin(calibration_json, gain, kelvin, tint).map_err(err)
}
