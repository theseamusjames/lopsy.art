//! wasm-bindgen exports for a photo editor's photo (`lopsy_engine::photo`)
//! and its frame geometry (`lopsy_core::frame_geometry`), the one copy of
//! that maths Photonamous' TypeScript calls (engine/perspective.ts and
//! engine/crop.ts). The geometry exports are pure: no engine, so they work
//! once the module is loaded.
//!
//! A tilt goes as `[gx, gy, s]` and none as an empty array; a crop as
//! `[x, y, width, height]` framed-normalized and none as an empty array.

use lopsy_core::frame_geometry::{self as geometry, Framing, NormRect, Perspective, PixelRect, Point, Tilt};
use lopsy_core::geometry::Rect;
use wasm_bindgen::prelude::*;

use crate::Engine;

fn tilt(values: &[f64]) -> Result<Option<Tilt>, JsError> {
    match values {
        [] => Ok(None),
        [gx, gy, s] if [gx, gy, s].iter().all(|v| v.is_finite()) => Ok(Some(Tilt { gx: *gx, gy: *gy, s: *s })),
        _ => Err(JsError::new("A tilt is three finite numbers, gx, gy and s, or none")),
    }
}

fn rect(values: &[f64]) -> Result<Option<NormRect>, JsError> {
    match values {
        [] => Ok(None),
        [x, y, width, height] => Ok(Some(NormRect { x: *x, y: *y, width: *width, height: *height })),
        _ => Err(JsError::new("A crop is four numbers, x, y, width and height, or none")),
    }
}

fn rect_out(rect: Option<NormRect>) -> Vec<f64> {
    rect.map_or_else(Vec::new, |r| vec![r.x, r.y, r.width, r.height])
}

fn pixels_out(rect: PixelRect) -> Vec<f64> {
    vec![rect.x as f64, rect.y as f64, rect.width as f64, rect.height as f64]
}

/// `frame_geometry::tilt_of`: `[gx, gy, s]`, or empty for none. `rotate`
/// is the quarter turns in degrees (0, 90, 180, 270).
#[wasm_bindgen(js_name = "photoTilt")]
pub fn photo_tilt(vertical: f64, horizontal: f64, focal: f64, rotate: u16, flip_h: bool) -> Vec<f64> {
    geometry::tilt_of(Perspective { vertical, horizontal, focal }, Framing { rotate, flip_h }).map_or_else(Vec::new, |t| vec![t.gx, t.gy, t.s])
}

/// `frame_geometry::perspective_forward` (`forward`) or `perspective_inverse`: row-major 3 × 3.
#[wasm_bindgen(js_name = "photoPerspective")]
pub fn photo_perspective(tilt_values: &[f64], forward: bool, width: f64, height: f64) -> Result<Vec<f64>, JsError> {
    let t = tilt(tilt_values)?;
    Ok(if forward { geometry::perspective_forward(t, width, height) } else { geometry::perspective_inverse(t, width, height) }.to_vec())
}

/// `frame_geometry::geometry_to_source` (`to_source`, T to F) or `geometry_from_source` (F to T): row-major 3 × 3.
#[wasm_bindgen(js_name = "photoHomography")]
pub fn photo_homography(tilt_values: &[f64], angle: f64, width: f64, height: f64, to_source: bool) -> Result<Vec<f64>, JsError> {
    let t = tilt(tilt_values)?;
    Ok(if to_source { geometry::geometry_to_source(t, angle, width, height) } else { geometry::geometry_from_source(t, angle, width, height) }.to_vec())
}

/// `frame_geometry::picture_outline`: `[x0, y0, x1, y1, …]`.
#[wasm_bindgen(js_name = "photoOutline")]
pub fn photo_outline(tilt_values: &[f64], angle: f64, width: f64, height: f64) -> Result<Vec<f64>, JsError> {
    Ok(geometry::picture_outline(tilt(tilt_values)?, angle, width, height).iter().flat_map(|p| [p.x, p.y]).collect())
}

/// `frame_geometry::largest_rect_in` of the polygon `[x0, y0, x1, y1, …]`: a crop, or empty.
#[wasm_bindgen(js_name = "photoLargestRectIn")]
pub fn photo_largest_rect_in(polygon: &[f64], width: f64, height: f64) -> Vec<f64> {
    let points: Vec<Point> = polygon.chunks_exact(2).map(|p| Point { x: p[0], y: p[1] }).collect();
    rect_out(geometry::largest_rect_in(&points, width, height))
}

/// `frame_geometry::inner_rect`.
#[wasm_bindgen(js_name = "photoInnerRect")]
pub fn photo_inner_rect(tilt_values: &[f64], angle: f64, width: f64, height: f64) -> Result<Vec<f64>, JsError> {
    let t = tilt(tilt_values)?.ok_or_else(|| JsError::new("The inner rectangle needs a tilt"))?;
    Ok(rect_out(Some(geometry::inner_rect(t, angle, width, height))))
}

/// `frame_geometry::geometry_crop`: a crop, or empty for the whole frame untouched.
#[wasm_bindgen(js_name = "photoCrop")]
pub fn photo_crop(crop: &[f64], tilt_values: &[f64], angle: f64, width: f64, height: f64) -> Result<Vec<f64>, JsError> {
    Ok(rect_out(geometry::geometry_crop(rect(crop)?, tilt(tilt_values)?, angle, width, height)))
}

/// `frame_geometry::geometry_crop_pixels`: the document in the framed image's pixels, `[x, y, width, height]`.
#[wasm_bindgen(js_name = "photoCropPixels")]
pub fn photo_crop_pixels(crop: &[f64], tilt_values: &[f64], angle: f64, width: f64, height: f64) -> Result<Vec<f64>, JsError> {
    Ok(pixels_out(geometry::geometry_crop_pixels(rect(crop)?, tilt(tilt_values)?, angle, width, height)))
}

/// `frame_geometry::crop_pixels` of one crop.
#[wasm_bindgen(js_name = "photoRectPixels")]
pub fn photo_rect_pixels(x: f64, y: f64, rect_width: f64, rect_height: f64, width: f64, height: f64) -> Vec<f64> {
    pixels_out(geometry::crop_pixels(NormRect { x, y, width: rect_width, height: rect_height }, width, height))
}

/// `frame_geometry::rotated_bounds`: `[x, y, width, height]`.
#[wasm_bindgen(js_name = "photoRotatedBounds")]
pub fn photo_rotated_bounds(width: f64, height: f64, angle: f64) -> Vec<f64> {
    pixels_out(geometry::rotated_bounds(width, height, angle))
}

/// `frame_geometry::inscribed_scale`.
#[wasm_bindgen(js_name = "photoInscribedScale")]
pub fn photo_inscribed_scale(width: f64, height: f64, angle: f64) -> f64 {
    geometry::inscribed_scale(width, height, angle)
}

/// `frame_geometry::inverse_rotation`: column-major 3 × 3.
#[wasm_bindgen(js_name = "photoInverseRotation")]
pub fn photo_inverse_rotation(angle: f64) -> Vec<f32> {
    geometry::inverse_rotation(angle).to_vec()
}

/// `photo::resample`: the photo layer made from its framed image, turned
/// by `angle` and through the lens pass when `lens_json` (a
/// `LensSettings`) is not empty, `gains` its gain map's. Returns the
/// layer's `[x, y, w, h]`.
#[wasm_bindgen(js_name = "resamplePhoto")]
#[allow(clippy::too_many_arguments)]
pub fn resample_photo(engine: &mut Engine, layer_id: &str, angle: f64, has_perspective: bool, lens_json: &str, gains: &[f32], limit: u32) -> Result<Vec<i32>, JsError> {
    let how = lopsy_engine::photo::Resample { angle, has_perspective, lens: (!lens_json.is_empty()).then_some((lens_json, gains)), limit };
    lopsy_engine::photo::resample(&mut engine.inner, layer_id, &how).map(|r| r.to_vec()).map_err(|e| JsError::new(&e))
}

/// `photo::restore`: the framed image back in the photo layer, its kept copy released.
#[wasm_bindgen(js_name = "restorePhoto")]
pub fn restore_photo(engine: &mut Engine, layer_id: &str) -> Result<Vec<i32>, JsError> {
    lopsy_engine::photo::restore(&mut engine.inner, layer_id).map(|r| r.to_vec()).map_err(|e| JsError::new(&e))
}

/// `photo::turn_window`: a tile's layer, holding `window` of the framed
/// image, turned into `target` (both framed pixels). Returns the layer's
/// `[x, y, w, h]`.
#[wasm_bindgen(js_name = "turnPhotoWindow")]
#[allow(clippy::too_many_arguments)]
pub fn turn_photo_window(
    engine: &mut Engine,
    layer_id: &str,
    window: &[i32],
    target: &[i32],
    framed_width: u32,
    framed_height: u32,
    angle: f64,
    lens_json: &str,
    gains: &[f32],
) -> Result<Vec<i32>, JsError> {
    let rect = |v: &[i32]| match *v {
        [x, y, w, h] if w > 0 && h > 0 => Ok(Rect::new(x, y, w as u32, h as u32)),
        _ => Err(JsError::new("A window or target is four integers, x, y, width and height, with a size")),
    };
    let lens = (!lens_json.is_empty()).then_some((lens_json, gains));
    lopsy_engine::photo::turn_window(&mut engine.inner, layer_id, rect(window)?, rect(target)?, (framed_width, framed_height), angle, lens)
        .map(|r| r.to_vec())
        .map_err(|e| JsError::new(&e))
}
