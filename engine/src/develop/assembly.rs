//! An export read in parts. The export's pictures are rendered once and
//! held on the GPU (`hold`), then read a rectangle at a time (`read_u16`,
//! `read_f32`, `read_u8`) and let go (`release`). The host hands each part
//! to an encoder that assembles the whole picture away from the engine
//! (Photonamous' encode worker, `ExportPicture` in the wasm host), so the
//! engine's memory, which never shrinks in the browser, only ever holds one
//! part: a strip of an export that fits the GPU, or a tile's kept part of
//! one made in tiles (review 6.8, 6.9).
//!
//! An HDR gain-map file holds its two pictures (HDR and 8-bit sRGB) from
//! one run of the chain: the output step is drawn twice from one rendered
//! image (`compositor::hold_export_pictures`).

use lopsy_core::geometry::Rect;
use lopsy_core::output::OutputTarget;

use crate::document::compositor::{self, ExportOutput, HeldPicture};
use crate::engine::EngineInner;
use crate::gpu::read::Read;

/// What a picture is.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AssemblyKind {
    /// The 16-bit export (`readExportU16`'s), in a file's colour space: its
    /// code, 0 sRGB, 1 Display P3, 2 Rec. 2020, 3 Adobe RGB (1998)
    /// compatible, 4 ROMM RGB (`OutputTarget::from_code`).
    Sixteen(u8),
    /// The HDR picture (`readHdrOutputF32`'s), linear Rec. 2020 up to a peak.
    Hdr(f32),
    /// The 8-bit sRGB export (`compositeForExport`'s), a gain map's SDR picture.
    Eight,
}

impl AssemblyKind {
    /// The kind from its code: 0 sixteen-bit (`value` the file's colour space
    /// code), 1 HDR (`value` the peak), 2 eight-bit sRGB.
    pub fn from_code(kind: u8, value: f32) -> Result<Self, String> {
        match kind {
            0 if (0.0..=255.0).contains(&value) && value.fract() == 0.0 && OutputTarget::from_code(value as u8).is_ok() => {
                Ok(AssemblyKind::Sixteen(value as u8))
            }
            1 if value.is_finite() && value > 0.0 => Ok(AssemblyKind::Hdr(value)),
            2 => Ok(AssemblyKind::Eight),
            _ => Err(format!("{kind} is not a kind of export picture")),
        }
    }

    /// The output step the picture is rendered through.
    fn output(self) -> Result<ExportOutput, String> {
        Ok(match self {
            AssemblyKind::Sixteen(space) => ExportOutput { target: OutputTarget::from_code(space)?, is_8bit: false, peak: 1.0 },
            AssemblyKind::Hdr(peak) => ExportOutput { target: OutputTarget::LinearRec2020, is_8bit: false, peak },
            AssemblyKind::Eight => ExportOutput { target: OutputTarget::Srgb, is_8bit: true, peak: 1.0 },
        })
    }

    /// Whether the chain applies the image adjustments for it: the 16-bit
    /// export does, as `composite_for_export_u16_to`; the others do not.
    fn with_adjustments(self) -> bool {
        matches!(self, AssemblyKind::Sixteen(_))
    }
}

/// The pictures an export holds while it is read in parts, in the order
/// `hold` was given their kinds.
#[derive(Default)]
pub struct ExportAssembly {
    held: Vec<(AssemblyKind, HeldPicture)>,
}

/// Renders the export's pictures of `kinds` at `width × height` (the
/// document's size, or smaller: reduced as the sized reads reduce) from one
/// run of the chain and holds them, in place of any held before. Returns
/// the pictures' size: `width × height`, or with an export frame set the
/// frame's canvas. A document that is a tile (`document_region`) holds the
/// tile's pictures; its parts are read in the tile's own pixels. Kinds that
/// differ in whether the chain applies the image adjustments (the 16-bit
/// export with another) cannot share a run, and are refused.
pub fn hold(engine: &mut EngineInner, kinds: &[AssemblyKind], width: u32, height: u32) -> Result<(u32, u32), String> {
    release(engine);
    let Some(first) = kinds.first() else {
        return Err("An export holds at least one picture".to_string());
    };
    let with_adjustments = first.with_adjustments();
    if kinds.iter().any(|k| k.with_adjustments() != with_adjustments) {
        return Err("The 16-bit export is held on its own".to_string());
    }
    let outputs = kinds.iter().map(|k| k.output()).collect::<Result<Vec<_>, _>>()?;
    let held = compositor::hold_export_pictures(engine, &outputs, with_adjustments, (width, height))?;
    let size = held.first().map_or((width, height), |p| (p.width, p.height));
    engine.export_assembly.held = kinds.iter().copied().zip(held).collect();
    Ok(size)
}

/// Lets go of every held picture.
pub fn release(engine: &mut EngineInner) {
    for (_, picture) in std::mem::take(&mut engine.export_assembly.held) {
        engine.texture_pool.release(picture.texture);
    }
}

/// The held picture `index`, checked to be of the kind a read takes and to
/// contain `rect`.
fn held(engine: &EngineInner, index: u32, rect: Rect, is_kind: fn(AssemblyKind) -> bool) -> Result<HeldPicture, String> {
    let (kind, picture) = *engine.export_assembly.held.get(index as usize).ok_or("No such export picture is held")?;
    if !is_kind(kind) {
        return Err(format!("The held export picture {index} is not read that way"));
    }
    let inside = rect.x >= 0
        && rect.y >= 0
        && rect.width > 0
        && rect.height > 0
        && rect.x as u64 + u64::from(rect.width) <= u64::from(picture.width)
        && rect.y as u64 + u64::from(rect.height) <= u64::from(picture.height);
    if !inside {
        return Err(format!("A part at ({}, {}), {}×{}, leaves the {}×{} picture", rect.x, rect.y, rect.width, rect.height, picture.width, picture.height));
    }
    Ok(picture)
}

/// `rect` of the held 16-bit picture `index`: RGBA u16, rows from the top.
pub fn read_u16(engine: &EngineInner, index: u32, rect: Rect) -> Read<Vec<u16>> {
    match held(engine, index, rect, |k| matches!(k, AssemblyKind::Sixteen(_))) {
        Ok(p) => engine.gpu().read_rgba_u16(p.texture, rect.x, rect.y, rect.width, rect.height),
        Err(e) => Read::failed(e),
    }
}

/// `rect` of the held HDR picture `index`: RGBA f32, rows from the top.
pub fn read_f32(engine: &EngineInner, index: u32, rect: Rect) -> Read<Vec<f32>> {
    match held(engine, index, rect, |k| matches!(k, AssemblyKind::Hdr(_))) {
        Ok(p) => engine.gpu().read_rgba_f32(p.texture, rect.x, rect.y, rect.width, rect.height),
        Err(e) => Read::failed(e),
    }
}

/// `rect` of the held 8-bit picture `index`: RGBA8 sRGB, rows from the top.
pub fn read_u8(engine: &EngineInner, index: u32, rect: Rect) -> Read<Vec<u8>> {
    match held(engine, index, rect, |k| matches!(k, AssemblyKind::Eight)) {
        Ok(p) => engine.gpu().read_rgba(p.texture, rect.x, rect.y, rect.width, rect.height),
        Err(e) => Read::failed(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sixteen_bit_picture_is_in_any_file_space_an_export_takes() {
        for code in 0..=4u8 {
            assert_eq!(AssemblyKind::from_code(0, f32::from(code)), Ok(AssemblyKind::Sixteen(code)));
        }
        for value in [5.0, 1.5, -1.0, 300.0, f32::NAN] {
            assert!(AssemblyKind::from_code(0, value).is_err(), "{value}");
        }
    }
}
