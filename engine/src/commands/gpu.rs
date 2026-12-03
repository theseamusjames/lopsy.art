//! What a host asks of the GPU the engine draws with, so it never reaches
//! for the canvas's graphics context itself (the context is private to
//! `gpu/`): whether the work handed to the GPU is done, whether the pool's
//! textures are float, the drawing buffer's size and colour space, and the
//! texture pool's count of misused handles. Losing the device on purpose is
//! `commands::layer::lose_gpu_device`.

use crate::engine::EngineInner;

/// A mark after the work handed to the GPU so far, for
/// [`is_work_done`]; 0 when the GPU cannot say (that work counts as done
/// at once). Release a mark dropped before it is done ([`release_work`]).
pub fn mark_work(engine: &EngineInner) -> u32 {
    engine.gpu_ctx.mark_work().unwrap_or(0)
}

/// Whether the GPU has finished the work before mark `id`. A done mark is
/// released; 0, a released mark and an unknown one are done.
pub fn is_work_done(engine: &EngineInner, id: u32) -> bool {
    id == 0 || engine.gpu_ctx.is_work_done(id)
}

/// Mark `id` dropped before it was done.
pub fn release_work(engine: &EngineInner, id: u32) {
    if id != 0 {
        engine.gpu_ctx.release_work(id);
    }
}

/// Whether the engine's textures are float: what the develop working space
/// and the RAW develop stage need. Always on wgpu; on WebGL where
/// `EXT_color_buffer_float` draws into `RGBA16F`.
pub fn has_float_targets(engine: &EngineInner) -> bool {
    engine.texture_pool.use_float()
}

/// The canvas's drawing buffer, width then height: on WebGL a browser may
/// make it smaller than the canvas asks for.
pub fn drawing_buffer_size(engine: &EngineInner) -> [u32; 2] {
    let (width, height) = engine.gpu_ctx.drawing_buffer_size();
    [width, height]
}

/// Tag the canvas's drawing buffer as Display P3 or sRGB, and say whether
/// it is Display P3 afterwards (a WebGL canvas whose browser refuses keeps
/// sRGB). Then tell the engine with `EngineInner::set_screen_output`, which
/// on wgpu also configures the canvas.
pub fn set_drawing_buffer_space(engine: &EngineInner, is_display_p3: bool) -> bool {
    engine.gpu_ctx.set_drawing_buffer_space(is_display_p3)
}

/// Misused texture handles so far (`gpu::TextureHandle`): zero in a
/// correct engine.
pub fn texture_misuse_count(engine: &EngineInner) -> u32 {
    engine.texture_pool.misuse_count()
}
