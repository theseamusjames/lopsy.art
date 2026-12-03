//! Decodes off the page and the upload that takes what they made
//! (`lopsy_engine::commands::decode`, review 6.11 and 6.12). A worker
//! calls `decodeRawBaked` or `decodePngPicture`, which touch no GPU, and
//! sends the [`DecodedPicture`]'s values to the page; the page uploads them
//! band by band with `uploadLayerPixelsF16Rect` (half floats, copied into a
//! float texture as they are) or `uploadLayerPixelsF32Rect` (floats, for a
//! GPU whose textures are 8-bit).

use wasm_bindgen::prelude::*;

use lopsy_engine::commands::decode::{self, Picture, PictureValues};

use crate::Engine;

/// A decoded picture: its size as it goes to the GPU, what the decode said
/// of it (`metaJson`, the baked decode's), and its RGBA values as half
/// floats (`isHalves`, `takeHalves`) or floats (`takePixels`), moved out
/// once.
#[wasm_bindgen]
pub struct DecodedPicture {
    width: u32,
    height: u32,
    meta_json: Option<String>,
    values: PictureValues,
}

impl DecodedPicture {
    fn of(picture: Picture, meta_json: Option<String>) -> Self {
        DecodedPicture { width: picture.width, height: picture.height, meta_json, values: picture.values }
    }
}

#[wasm_bindgen]
impl DecodedPicture {
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.width
    }

    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.height
    }

    /// The baked decode's meta as JSON (`commands::decode::BakedMeta`);
    /// undefined for a PNG.
    #[wasm_bindgen(getter, js_name = "metaJson")]
    pub fn meta_json(&self) -> Option<String> {
        self.meta_json.clone()
    }

    /// Whether the values are half floats (`takeHalves`) rather than floats (`takePixels`).
    #[wasm_bindgen(getter, js_name = "isHalves")]
    pub fn is_halves(&self) -> bool {
        matches!(self.values, PictureValues::F16(_))
    }

    /// Moves the half floats out; empty when the values are floats.
    #[wasm_bindgen(js_name = "takeHalves")]
    pub fn take_halves(&mut self) -> Vec<u16> {
        match &mut self.values {
            PictureValues::F16(v) => std::mem::take(v),
            PictureValues::F32(_) => Vec::new(),
        }
    }

    /// Moves the floats out; empty when the values are half floats.
    #[wasm_bindgen(js_name = "takePixels")]
    pub fn take_pixels(&mut self) -> Vec<f32> {
        match &mut self.values {
            PictureValues::F32(v) => std::mem::take(v),
            PictureValues::F16(_) => Vec::new(),
        }
    }
}

/// The baked decode of a RAW file (`commands::decode::decode_raw_baked`),
/// reduced to fit `maxSide` on a side (an editable layer's limit), as half
/// floats with `halves`, otherwise floats. An error is a sentence a person
/// can read.
#[wasm_bindgen(js_name = "decodeRawBaked")]
pub fn decode_raw_baked(data: &[u8], max_side: u32, halves: bool) -> Result<DecodedPicture, JsError> {
    let (meta, picture) = decode::decode_raw_baked(data, max_side, halves).map_err(|e| JsError::new(&e))?;
    let meta_json = meta.to_json().map_err(|e| JsError::new(&e))?;
    Ok(DecodedPicture::of(picture, Some(meta_json)))
}

/// A PNG at its own size and depth (16 bits stay 16 bits;
/// `commands::decode::decode_png_picture`), as half floats with `halves`,
/// otherwise floats; undefined when it cannot be read.
#[wasm_bindgen(js_name = "decodePngPicture")]
pub fn decode_png_picture(data: &[u8], halves: bool) -> Option<DecodedPicture> {
    decode::decode_png_picture(data, halves).map(|picture| DecodedPicture::of(picture, None))
}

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
