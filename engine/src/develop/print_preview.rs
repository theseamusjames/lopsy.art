//! The print preview on the GPU (`gpu/shaders/develop/print_preview.wgsl`):
//! a screen-only view of the live frame through a printer's ICC profile,
//! and the printer's gamut warning. `lopsy_core::icc` reads the profile and
//! `lopsy_core::print_preview` bakes the table and is the CPU reference.
//! Drawn by `compositor::apply_print_preview` on the live frame only, just
//! before the gamut warning and the output step, after the rendered image
//! is kept for the statistics; no export path draws it.

use lopsy_core::print_preview::{PreviewTable, OUTSIDE};
use lopsy_core::working_space::{luma, Gamut};

use crate::engine::EngineInner;
use crate::gpu::params::develop::PrintPreviewParams;
use crate::gpu::texture_pool::TextureHandle;

/// A baked table on the GPU, and whether the view and its warning are shown.
#[derive(Clone, Copy, Debug)]
pub struct PrintPreview {
    pub texture: TextureHandle,
    pub size: i32,
    pub is_shown: bool,
    pub warns: bool,
}

/// The pass's uniforms for a table of `size` points a side.
pub fn params(size: i32, warn: bool) -> PrintPreviewParams {
    PrintPreviewParams {
        luma: luma(Gamut::Rec2020),
        size,
        warn: i32::from(warn),
        outside: OUTSIDE,
        grey: lopsy_core::output::GAMUT_WARNING_GREY,
    }
}

/// Uploads `table` into a texture of its own (reusing `existing` when it
/// is still there), released on failure.
pub fn upload(engine: &mut EngineInner, existing: Option<TextureHandle>, table: &PreviewTable) -> Result<TextureHandle, String> {
    let (w, h) = (table.width(), table.height());
    let reusable = existing.filter(|&t| engine.texture_pool.get_size(t) == Some((w, h)));
    if let Some(old) = existing.filter(|&t| Some(t) != reusable && engine.texture_pool.get(t).is_some()) {
        engine.texture_pool.release(old);
    }
    let texture = match reusable {
        Some(t) => t,
        None => engine.texture_pool.acquire(w, h)?,
    };
    if let Err(e) = engine.texture_pool.upload_rgba_f32(texture, 0, 0, w, h, &table.texels) {
        engine.texture_pool.release(texture);
        return Err(e);
    }
    Ok(texture)
}
