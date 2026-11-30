//! The 16-bit TIFF and PNG exports (`exportTiff16`, `exportPng16`) in two
//! halves, so the file can be encoded away from the engine: the read
//! (`readExportU16`, sized by `exportU16Size`) on the engine, and the
//! encoders (`encodeTiff16`, `encodePng16`), which touch neither the engine
//! nor the GPU and so run in any instance of the module, a worker's
//! included. The read then the encode with the same `color_space` give the
//! joined export's file byte for byte (`commands::export`).

use wasm_bindgen::prelude::*;

use crate::readback::{read, readback_export};
use crate::Engine;

readback_export! {
    /// The 16-bit RGBA pixels `exportTiff16(cs)` and `exportPng16(cs)`
    /// encode, unencoded: a `Uint16Array` of `exportU16Size`'s width ×
    /// height × 4, rows from the top, straight alpha. The export frame and
    /// the export's photo, when set, are drawn as for those. It
    /// re-composites, so it waits its turn.
    #[wasm_bindgen(js_name = "readExportU16")]
    pub fn read_export_u16(engine, color_space: u8) -> Result<Vec<u16>> {
        read(lopsy_engine::commands::export::read_export_u16(engine, color_space))
    }
}

/// `[width, height]` of `readExportU16`'s picture as the engine stands now:
/// the document's, or with an export frame set the frame's canvas.
#[wasm_bindgen(js_name = "exportU16Size")]
pub fn export_u16_size(engine: &Engine) -> Vec<u32> {
    let (w, h) = lopsy_engine::commands::export::export_u16_size(&engine.inner);
    vec![w, h]
}

/// `readExportU16`'s pixels (a `Uint16Array` of `width × height × 4`) as
/// `exportTiff16(color_space)`'s file: 16-bit RGBA, Deflate, the space's
/// ICC profile. `color_space` 1 is Display P3, 2 Rec. 2020, anything else
/// sRGB, as `exportTiff16` reads it.
#[wasm_bindgen(js_name = "encodeTiff16")]
pub fn encode_tiff_16(pixels: &[u16], width: u32, height: u32, color_space: u8) -> Result<Vec<u8>, JsError> {
    lopsy_engine::commands::export::encode_tiff_16(pixels, width, height, color_space).map_err(|e| JsError::new(&e))
}

/// `readExportU16`'s pixels as `exportPng16(color_space)`'s file: a 16-bit
/// PNG tagged as that space. `color_space` as `encodeTiff16`.
#[wasm_bindgen(js_name = "encodePng16")]
pub fn encode_png_16(pixels: &[u16], width: u32, height: u32, color_space: u8) -> Result<Vec<u8>, JsError> {
    lopsy_engine::commands::export::encode_png_16(pixels, width, height, color_space).map_err(|e| JsError::new(&e))
}
