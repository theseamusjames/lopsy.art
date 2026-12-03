//! The upload that takes what the page's decode workers made
//! (`lopsy_engine::commands::decode`, review 6.11): RAW bands as half
//! floats (`RawRenderedBand.takeHalves`), copied into a float texture as
//! they are by `uploadLayerPixelsF16Rect`.

use wasm_bindgen::prelude::*;

use lopsy_engine::commands::decode;

use crate::Engine;

/// Half floats into a rectangle of the layer's texture
/// (`commands::decode::upload_layer_pixels_f16_rect`), as
/// `uploadLayerPixelsF32Rect` takes floats.
#[wasm_bindgen(js_name = "uploadLayerPixelsF16Rect")]
#[allow(clippy::too_many_arguments)]
pub fn upload_layer_pixels_f16_rect(
    engine: &mut Engine,
    layer_id: &str,
    texture_width: u32,
    texture_height: u32,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    data: &[u16],
) -> Result<(), JsError> {
    decode::upload_layer_pixels_f16_rect(&mut engine.inner, layer_id, texture_width, texture_height, x, y, width, height, data).map_err(|e| JsError::new(&e))
}
