//! Decodes that run off the page, and the upload that takes what they made
//! (review 6.11, 6.12). Each decode is pure, so a host runs it where it
//! likes (the browser host, in a worker): the baked RAW decode
//! ([`decode_raw_baked`]) and a PNG at its own depth
//! ([`decode_png_picture`]), each as half floats or as floats
//! ([`Picture`]). The page uploads the result band by band with
//! [`upload_layer_pixels_f16_rect`] (or the float upload, for a GPU whose
//! textures are 8-bit), which copies half floats into a float texture as
//! they are.

use lopsy_core::area_resample::{fit_within, AreaScale, PixelRect};
use lopsy_core::half::f32_to_f16;

use crate::document::layer_manager;
use crate::engine::EngineInner;

/// A decoded picture's values: RGBA half floats (`lopsy_core::half` bits),
/// as a float texture stores them, or RGBA f32.
#[derive(Debug, PartialEq)]
pub enum PictureValues {
    F16(Vec<u16>),
    F32(Vec<f32>),
}

/// A decoded picture at the size it goes to the GPU at.
#[derive(Debug, PartialEq)]
pub struct Picture {
    pub width: u32,
    pub height: u32,
    pub values: PictureValues,
}

/// Destination rows reduced (and converted) at a time when a picture is
/// larger than a layer may be: the reduced picture is never held whole as
/// floats beside the decode.
const REDUCED_BAND_ROWS: u32 = 256;

/// `pixels`, an RGBA f32 picture of size `full`, as `halves` or floats,
/// reduced by area (`lopsy_core::area_resample`) to the largest size
/// within `max` on a side, aspect kept, when it is larger.
pub fn fit_picture(pixels: Vec<f32>, full: (u32, u32), max: u32, halves: bool) -> Result<Picture, String> {
    let expected = (full.0 as usize).checked_mul(full.1 as usize).and_then(|n| n.checked_mul(4));
    if expected != Some(pixels.len()) {
        return Err(format!("Expected 4 floats a pixel for a {}x{} picture, got {}", full.0, full.1, pixels.len()));
    }
    let (width, height) = fit_within(full.0, full.1, max.max(1));
    if (width, height) == full {
        let values = if halves { PictureValues::F16(pixels.iter().map(|&v| f32_to_f16(v)).collect()) } else { PictureValues::F32(pixels) };
        return Ok(Picture { width, height, values });
    }
    let scale = AreaScale::new(full.0, full.1, width, height)?;
    let whole = PixelRect::new(0, 0, full.0, full.1);
    let count = width as usize * height as usize * 4;
    let mut values = if halves { PictureValues::F16(Vec::new()) } else { PictureValues::F32(Vec::new()) };
    let reserved = match &mut values {
        PictureValues::F16(v) => v.try_reserve_exact(count),
        PictureValues::F32(v) => v.try_reserve_exact(count),
    };
    reserved.map_err(|e| format!("No memory for the reduced picture: {e}"))?;
    let mut y = 0;
    while y < height {
        let rows = REDUCED_BAND_ROWS.min(height - y);
        let band = scale.reduce(&pixels, whole, PixelRect::new(0, y, width, rows))?;
        match &mut values {
            PictureValues::F16(v) => v.extend(band.iter().map(|&value| f32_to_f16(value))),
            PictureValues::F32(v) => v.extend_from_slice(&band),
        }
        y += rows;
    }
    Ok(Picture { width, height, values })
}

/// Decode any RAW the RAW interface knows (`lopsy_core::raw::sniff`) to its
/// finished look, whole-frame: a DNG with `dng::read_dng`, an ARW with
/// `arw::read_arw`, a Canon CR2 with `cr2::read_cr2`, a Nikon NEF with
/// `nef::read_nef`, a RAF with `raf::read_raf`; then fitted to `max` on a
/// side (an editable layer's limit: the GPU's largest texture less
/// `commands::layer::TRANSFORM_BORDER`) by [`fit_picture`]. The meta's
/// `width` and `height` are the picture's as returned, and `fullWidth` and
/// `fullHeight` (only when it was reduced) its own. Errors are sentences a
/// person can read. Photonamous' legacy path: a GPU without float targets,
/// and a file the RAW interface sends here (`use-baked`).
pub fn decode_raw_baked(data: &[u8], max: u32, halves: bool) -> Result<(BakedMeta, Picture), String> {
    use lopsy_core::raw::RawFormatId;
    if lopsy_core::cr3::is_canon_cr3(data) {
        return Err(lopsy_core::cr3::refusal(data));
    }
    let format = lopsy_core::raw::sniff(data).ok_or("This file is not a RAW format this app reads")?;
    let id = format.as_str();
    let (mut meta, pixels, debug_log) = match format {
        RawFormatId::Dng => {
            let dng = lopsy_core::dng::read_dng(data).map_err(|e| format!("DNG decode failed: {e}"))?;
            (BakedMeta::of_image(id, &dng), dng.pixels, dng.debug_log)
        }
        RawFormatId::Arw => {
            let arw = lopsy_core::arw::read_arw(data)?;
            let meta = BakedMeta {
                camera_model: Some(arw.camera_model.clone()),
                color_approximate: arw.colour.is_approximate(),
                color_note: arw.colour_note().map(str::to_string),
                not_applied: arw.not_applied.clone(),
                preview_exposure_ev: arw.exposure_ev,
                ..BakedMeta::of_image(id, &arw.image)
            };
            (meta, arw.image.pixels, arw.image.debug_log)
        }
        RawFormatId::Cr2 => {
            let cr2 = lopsy_core::cr2::read_cr2(data)?;
            let meta = BakedMeta {
                camera_model: Some(cr2.camera_model.clone()),
                color_approximate: cr2.colour_note().is_some(),
                color_note: cr2.colour_note().map(str::to_string),
                not_applied: cr2.not_applied.clone(),
                preview_exposure_ev: cr2.exposure_ev,
                ..BakedMeta::of_image(id, &cr2.image)
            };
            (meta, cr2.image.pixels, cr2.image.debug_log)
        }
        RawFormatId::Nef => {
            let nef = lopsy_core::nef::read_nef(data)?;
            let meta = BakedMeta {
                camera_model: Some(nef.camera_model.clone()),
                color_approximate: nef.colour_note().is_some(),
                color_note: nef.colour_note().map(str::to_string),
                preview_exposure_ev: nef.exposure_ev,
                ..BakedMeta::of_image(id, &nef.image)
            };
            (meta, nef.image.pixels, nef.image.debug_log)
        }
        RawFormatId::Raf => {
            let img = lopsy_core::raf::read_raf(data).map_err(|e| format!("RAF decode failed: {e}"))?;
            (BakedMeta::plain(id, img.width, img.height), img.pixels, img.debug_log)
        }
    };
    for line in &debug_log {
        crate::host::log(crate::host::LogLevel::Info, line);
    }
    let full = (meta.width, meta.height);
    let picture = fit_picture(pixels, full, max, halves)?;
    if (picture.width, picture.height) != full {
        meta.width = picture.width;
        meta.height = picture.height;
        meta.full_width = Some(full.0);
        meta.full_height = Some(full.1);
    }
    Ok((meta, picture))
}

/// A PNG at its own depth (`lopsy_core::decode::decode_png`: 16 bits stay
/// 16 bits), as `halves` or floats at its own size; `None` when it cannot
/// be read (the host decodes it another way). 8-bit values become
/// `byte / 255`, as the texture pools' 8-bit uploads make them.
pub fn decode_png_picture(data: &[u8], halves: bool) -> Option<Picture> {
    use lopsy_core::decode::DecodedPixels;
    let decoded = lopsy_core::decode::decode_png(data)?;
    let (width, height) = (decoded.width, decoded.height);
    let values = match (decoded.pixels, halves) {
        (DecodedPixels::Rgba8(bytes), true) => {
            let lut: [u16; 256] = std::array::from_fn(|byte| f32_to_f16(byte as f32 / 255.0));
            PictureValues::F16(bytes.iter().map(|&b| lut[b as usize]).collect())
        }
        (DecodedPixels::Rgba8(bytes), false) => PictureValues::F32(bytes.iter().map(|&b| f32::from(b) / 255.0).collect()),
        (DecodedPixels::RgbaF32(floats), true) => PictureValues::F16(floats.iter().map(|&v| f32_to_f16(v)).collect()),
        (DecodedPixels::RgbaF32(floats), false) => PictureValues::F32(floats),
    };
    Some(Picture { width, height, values })
}

/// Upload an RGBA half-float rectangle (`lopsy_core::half` bits, `width ×
/// height × 4` values) into a layer whose texture is (re)allocated at
/// `texture_width`×`texture_height` if it is not that size; the rest of the
/// texture is left as it is, so a picture fills band by band. A float
/// texture takes the values as they are (copied, not converted); an 8-bit
/// texture quantizes them.
#[allow(clippy::too_many_arguments)]
pub fn upload_layer_pixels_f16_rect(
    engine: &mut EngineInner,
    layer_id: &str,
    texture_width: u32,
    texture_height: u32,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    data: &[u16],
) -> Result<(), String> {
    // Checked: a host's numbers must not wrap past the texture's edge.
    let fits = |at: u32, size: u32, whole: u32| at.checked_add(size).is_some_and(|end| end <= whole);
    if !fits(x, width, texture_width) || !fits(y, height, texture_height) {
        return Err(format!("Rect {width}x{height}+{x}+{y} exceeds the {texture_width}x{texture_height} texture"));
    }
    let expected = (width as usize).checked_mul(height as usize).and_then(|n| n.checked_mul(4));
    if expected != Some(data.len()) {
        return Err(format!("Expected 4 halves a pixel for a {width}x{height} rect, got {}", data.len()));
    }
    layer_manager::with_layer_texture(engine, layer_id, texture_width, texture_height, |eng, tex| {
        eng.texture_pool.upload_rgba_f16(tex, x as i32, y as i32, width, height, data)
    })
}

/// What the baked decode says about the picture it made: one shape for
/// every format, sent to the host as camelCase JSON.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BakedMeta {
    /// `"raf"`, `"dng"`, `"arw"`, `"cr2"` or `"nef"` (`RawFormatId`).
    pub format: &'static str,
    /// The picture's size as decoded: its own, or reduced to fit the
    /// GPU's textures (then `full_width` and `full_height` are its own).
    pub width: u32,
    pub height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full_height: Option<u32>,
    /// A DNG's baseline exposure in stops; 0 for the other formats.
    pub baseline_exposure: f64,
    /// A DNG's tone curve as `[x, y]` points; empty for the other formats.
    pub tone_curve: Vec<[f64; 2]>,
    /// The camera's model, from the formats whose reader gives one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub camera_model: Option<String>,
    /// Whether the colour is approximate (no measured colour for the body);
    /// `color_note` is then the sentence to show, when there is one.
    pub color_approximate: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color_note: Option<String>,
    /// Lens data the file records, which the decode does not apply.
    pub not_applied: Vec<String>,
    /// The exposure applied to match the camera's embedded preview, in
    /// stops (0 without one).
    pub preview_exposure_ev: f32,
}

impl BakedMeta {
    /// A picture's meta with nothing but its format and size.
    fn plain(format: &'static str, width: u32, height: u32) -> Self {
        BakedMeta {
            format,
            width,
            height,
            full_width: None,
            full_height: None,
            baseline_exposure: 0.0,
            tone_curve: Vec::new(),
            camera_model: None,
            color_approximate: false,
            color_note: None,
            not_applied: Vec::new(),
            preview_exposure_ev: 0.0,
        }
    }

    /// A DNG-shaped decode's size, baseline exposure and tone curve.
    pub(crate) fn of_image(format: &'static str, img: &lopsy_core::dng::DngImage) -> Self {
        BakedMeta {
            baseline_exposure: img.baseline_exposure,
            tone_curve: img.tone_curve.iter().map(|&(x, y)| [x, y]).collect(),
            ..BakedMeta::plain(format, img.width, img.height)
        }
    }

    pub fn to_json(&self) -> Result<String, String> {
        serde_json::to_string(self).map_err(|e| format!("JSON serialize: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopsy_core::half::f16_to_f32;

    fn ramp(width: u32, height: u32) -> Vec<f32> {
        (0..width * height * 4).map(|i| (i % 97) as f32 / 96.0 * 1.7 - 0.2).collect()
    }

    #[test]
    fn a_picture_that_fits_keeps_its_size_and_values() {
        let px = ramp(5, 3);
        let floats = fit_picture(px.clone(), (5, 3), 5, false).unwrap();
        assert_eq!(floats, Picture { width: 5, height: 3, values: PictureValues::F32(px.clone()) });
        let halves = fit_picture(px.clone(), (5, 3), 8, true).unwrap();
        assert_eq!(halves.values, PictureValues::F16(px.iter().map(|&v| f32_to_f16(v)).collect()));
    }

    #[test]
    fn a_larger_picture_is_reduced_band_by_band_as_the_whole_is() {
        // Taller than one band of destination rows, so bands meet.
        let full = (40, 1300);
        let px = ramp(full.0, full.1);
        let (w, h) = fit_within(full.0, full.1, 600);
        let whole = AreaScale::new(full.0, full.1, w, h)
            .unwrap()
            .reduce(&px, PixelRect::new(0, 0, full.0, full.1), PixelRect::new(0, 0, w, h))
            .unwrap();
        let floats = fit_picture(px.clone(), full, 600, false).unwrap();
        assert_eq!((floats.width, floats.height), (w, h));
        assert_eq!(floats.values, PictureValues::F32(whole.clone()));
        let halves = fit_picture(px, full, 600, true).unwrap();
        assert_eq!(halves.values, PictureValues::F16(whole.iter().map(|&v| f32_to_f16(v)).collect()));
    }

    #[test]
    fn a_picture_of_the_wrong_length_is_refused() {
        assert!(fit_picture(vec![0.0; 7], (1, 2), 8, true).is_err());
    }

    #[test]
    fn a_png_decodes_to_its_values_as_floats_or_halves() {
        let pixels: Vec<u16> = (0..3 * 2 * 4).map(|i| (i * 2731) as u16).collect();
        let png = lopsy_core::export::encode_png_16(&pixels, 3, 2, lopsy_core::color::ColorSpace::Srgb).expect("png");
        let floats = decode_png_picture(&png, false).expect("decodes");
        assert_eq!((floats.width, floats.height), (3, 2));
        let PictureValues::F32(f) = floats.values else { panic!("floats were asked for") };
        assert_eq!(f, pixels.iter().map(|&v| f32::from(v) / 65535.0).collect::<Vec<_>>());
        let halves = decode_png_picture(&png, true).expect("decodes");
        let PictureValues::F16(h) = halves.values else { panic!("halves were asked for") };
        assert_eq!(h.iter().map(|&v| f16_to_f32(v)).collect::<Vec<_>>(), f.iter().map(|&v| f16_to_f32(f32_to_f16(v))).collect::<Vec<_>>());
        assert!(decode_png_picture(b"not a png", true).is_none());
    }

    #[test]
    fn a_file_that_is_not_raw_is_refused_with_a_sentence() {
        let err = decode_raw_baked(b"not a raw file at all", 4096, true).unwrap_err();
        assert!(err.contains("not a RAW format"), "{err}");
    }
}
