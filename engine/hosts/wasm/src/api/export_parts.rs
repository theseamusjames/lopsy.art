//! Exports read in parts and assembled away from the engine (review 6.8,
//! 6.9). Two halves:
//!
//! - On the engine: `holdExport` renders the export's pictures once and
//!   holds them on the GPU; `readHeldExportU16`, `readHeldExportF32` and
//!   `readHeldExportU8` read a rectangle of one (a strip of a whole export,
//!   or a tile's kept part); `releaseHeldExport` lets them go. The engine's
//!   memory holds one part at a time (`lopsy_engine::develop::assembly`).
//! - Anywhere, a worker's instance of the module included: an
//!   `ExportPicture` takes the parts (`write`) and encodes the whole
//!   (`encodePng16`, `encodeTiff16`, `encodePqPng`, `gainMap`). In a
//!   worker, its memory goes back to the browser when the worker ends.
//!
//! The files are the ones the joined exports make from the same pixels:
//! `exportPng16`, `exportTiff16` (and their `To` forms), `encodePqPng` and
//! `computeGainMap`.

use wasm_bindgen::prelude::*;

use lopsy_core::geometry::Rect;
use lopsy_core::tile::Assembly;
use lopsy_engine::develop::assembly::{self, AssemblyKind};

use super::hdr_export::GainMapResult;
use crate::readback::{read, readback_export};
use crate::Engine;

/// Renders the export's pictures of `kinds` (one code each: 0 the 16-bit
/// export in colour space `values[i]`, 1 the HDR picture at peak
/// `values[i]`, 2 the 8-bit sRGB export) at `width × height` (the
/// document's size or smaller) from one run of the chain, and holds them
/// on the GPU until `releaseHeldExport` or the next hold. The export frame
/// and photo, when set, are drawn as for the whole reads. Returns
/// `[width, height]` of the pictures: the frame's canvas when a frame is
/// set. A tile's document holds the tile's pictures. The next frame
/// rebuilds the live composite.
#[wasm_bindgen(js_name = "holdExport")]
pub fn hold_export(engine: &mut Engine, kinds: &[u8], values: &[f32], width: u32, height: u32) -> Result<Vec<u32>, JsError> {
    if kinds.len() != values.len() {
        return Err(JsError::new("holdExport takes one value for each kind"));
    }
    let kinds = kinds
        .iter()
        .zip(values)
        .map(|(&kind, &value)| AssemblyKind::from_code(kind, value))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| JsError::new(&e))?;
    let (w, h) = assembly::hold(&mut engine.inner, &kinds, width, height).map_err(|e| JsError::new(&e))?;
    Ok(vec![w, h])
}

/// Lets go of the pictures `holdExport` held.
#[wasm_bindgen(js_name = "releaseHeldExport")]
pub fn release_held_export(engine: &mut Engine) {
    assembly::release(&mut engine.inner);
}

readback_export! {
    /// The rectangle `x, y, width × height` of held 16-bit picture `index`:
    /// a `Uint16Array` of RGBA, rows from the top, straight alpha.
    #[wasm_bindgen(js_name = "readHeldExportU16")]
    pub fn read_held_export_u16(engine, index: u32, x: i32, y: i32, width: u32, height: u32) -> Result<Vec<u16>> {
        read(assembly::read_u16(engine, index, Rect::new(x, y, width, height)))
    }
}

readback_export! {
    /// As `readHeldExportU16`, of a held HDR picture: a `Float32Array` of
    /// linear Rec. 2020 RGBA, 1.0 = SDR white.
    #[wasm_bindgen(js_name = "readHeldExportF32")]
    pub fn read_held_export_f32(engine, index: u32, x: i32, y: i32, width: u32, height: u32) -> Result<Vec<f32>> {
        read(assembly::read_f32(engine, index, Rect::new(x, y, width, height)))
    }
}

readback_export! {
    /// As `readHeldExportU16`, of a held 8-bit picture: a `Uint8Array` of
    /// RGBA8 sRGB.
    #[wasm_bindgen(js_name = "readHeldExportU8")]
    pub fn read_held_export_u8(engine, index: u32, x: i32, y: i32, width: u32, height: u32) -> Result<Vec<u8>> {
        read(assembly::read_u8(engine, index, Rect::new(x, y, width, height)))
    }
}

enum Pixels {
    Sixteen(Assembly<u16>),
    Hdr(Assembly<f32>),
    Eight(Assembly<u8>),
}

/// A whole picture assembled from the parts an export read, then encoded.
/// Each part is written once; a picture is encoded only once every pixel
/// has been written. Encoding frees the picture (the object is spent).
#[wasm_bindgen]
pub struct ExportPicture {
    pixels: Pixels,
}

fn js(e: String) -> JsError {
    JsError::new(&e)
}

#[wasm_bindgen]
impl ExportPicture {
    /// A `width × height` picture of kind `kind` (0 16-bit, 1 HDR f32, 2
    /// 8-bit), as `holdExport` numbers them. Fails when the memory cannot
    /// be had.
    #[wasm_bindgen(constructor)]
    pub fn new(kind: u8, width: u32, height: u32) -> Result<ExportPicture, JsError> {
        let pixels = match kind {
            0 => Pixels::Sixteen(Assembly::new(width, height).map_err(js)?),
            1 => Pixels::Hdr(Assembly::new(width, height).map_err(js)?),
            2 => Pixels::Eight(Assembly::new(width, height).map_err(js)?),
            _ => return Err(JsError::new(&format!("{kind} is not a kind of export picture"))),
        };
        Ok(ExportPicture { pixels })
    }

    /// Writes a 16-bit part (`readHeldExportU16`'s) at `x, y`.
    #[wasm_bindgen(js_name = "writeU16")]
    pub fn write_u16(&mut self, x: i32, y: i32, width: u32, height: u32, pixels: &[u16]) -> Result<(), JsError> {
        match &mut self.pixels {
            Pixels::Sixteen(a) => a.write(Rect::new(x, y, width, height), pixels).map_err(js),
            _ => Err(JsError::new("This picture does not take 16-bit parts")),
        }
    }

    /// Writes an HDR part (`readHeldExportF32`'s) at `x, y`.
    #[wasm_bindgen(js_name = "writeF32")]
    pub fn write_f32(&mut self, x: i32, y: i32, width: u32, height: u32, pixels: &[f32]) -> Result<(), JsError> {
        match &mut self.pixels {
            Pixels::Hdr(a) => a.write(Rect::new(x, y, width, height), pixels).map_err(js),
            _ => Err(JsError::new("This picture does not take HDR parts")),
        }
    }

    /// Writes an 8-bit part (`readHeldExportU8`'s) at `x, y`.
    #[wasm_bindgen(js_name = "writeU8")]
    pub fn write_u8(&mut self, x: i32, y: i32, width: u32, height: u32, pixels: &[u8]) -> Result<(), JsError> {
        match &mut self.pixels {
            Pixels::Eight(a) => a.write(Rect::new(x, y, width, height), pixels).map_err(js),
            _ => Err(JsError::new("This picture does not take 8-bit parts")),
        }
    }

    /// The 16-bit picture as `exportPng16(file_space)`'s file; with a
    /// `pixel_space` other than `file_space` (an engine without the working
    /// space), as `exportPng16To(pixel_space, file_space)`'s.
    #[wasm_bindgen(js_name = "encodePng16")]
    pub fn encode_png_16(self, pixel_space: u8, file_space: u8) -> Result<Vec<u8>, JsError> {
        let (w, h, pixels) = self.sixteen()?;
        if pixel_space == file_space {
            lopsy_engine::commands::export::encode_png_16(&pixels, w, h, file_space).map_err(js)
        } else {
            lopsy_engine::commands::export::encode_png_16_to(pixels, w, h, pixel_space, file_space).map_err(js)
        }
    }

    /// As `encodePng16`, as `exportTiff16`'s (or `exportTiff16To`'s) file.
    #[wasm_bindgen(js_name = "encodeTiff16")]
    pub fn encode_tiff_16(self, pixel_space: u8, file_space: u8) -> Result<Vec<u8>, JsError> {
        let (w, h, pixels) = self.sixteen()?;
        if pixel_space == file_space {
            lopsy_engine::commands::export::encode_tiff_16(&pixels, w, h, file_space).map_err(js)
        } else {
            lopsy_engine::commands::export::encode_tiff_16_to(pixels, w, h, pixel_space, file_space).map_err(js)
        }
    }

    /// The HDR picture as `encodePqPng`'s file.
    #[wasm_bindgen(js_name = "encodePqPng")]
    pub fn encode_pq_png(self, sdr_white_nits: f32) -> Result<Vec<u8>, JsError> {
        let Pixels::Hdr(a) = self.pixels else {
            return Err(JsError::new("This picture is not an HDR one"));
        };
        let (w, h) = (a.width, a.height);
        lopsy_core::hdr_png::encode_pq_png(&a.into_pixels().map_err(js)?, w, h, sdr_white_nits).map_err(js)
    }

    /// `computeGainMap` of `hdr` (an HDR picture) over `sdr` (an 8-bit one
    /// of the same size, in `sdr_space`), spending both.
    #[wasm_bindgen(js_name = "gainMap")]
    pub fn gain_map(hdr: ExportPicture, sdr: ExportPicture, sdr_space: u8, scale: u32) -> Result<GainMapResult, JsError> {
        let (Pixels::Hdr(hdr), Pixels::Eight(sdr)) = (hdr.pixels, sdr.pixels) else {
            return Err(JsError::new("A gain map is of an HDR picture over an 8-bit one"));
        };
        if (hdr.width, hdr.height) != (sdr.width, sdr.height) {
            return Err(JsError::new("The HDR and 8-bit pictures are not the same size"));
        }
        let (w, h) = (hdr.width, hdr.height);
        let hdr = hdr.into_pixels().map_err(js)?;
        let sdr = sdr.into_pixels().map_err(js)?;
        super::hdr_export::compute_gain_map(&hdr, &sdr, w, h, sdr_space, scale)
    }
}

impl ExportPicture {
    fn sixteen(self) -> Result<(u32, u32, Vec<u16>), JsError> {
        let Pixels::Sixteen(a) = self.pixels else {
            return Err(JsError::new("This picture is not a 16-bit one"));
        };
        let (w, h) = (a.width, a.height);
        Ok((w, h, a.into_pixels().map_err(js)?))
    }
}
