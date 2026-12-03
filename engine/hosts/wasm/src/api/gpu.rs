//! wasm-bindgen exports for `commands::gpu`: the page asks the engine, not
//! the canvas's graphics context, about the GPU. Each calls the function of
//! the same name there.

use wasm_bindgen::prelude::*;

use crate::Engine;

/// A mark after the work handed to the GPU so far; 0 when the GPU cannot
/// say (`commands::gpu::mark_work`).
#[wasm_bindgen(js_name = "markGpuWork")]
pub fn mark_gpu_work(engine: &Engine) -> u32 {
    lopsy_engine::commands::gpu::mark_work(&engine.inner)
}

/// Whether the work before mark `id` is done; a done mark is released.
#[wasm_bindgen(js_name = "isGpuWorkDone")]
pub fn is_gpu_work_done(engine: &Engine, id: u32) -> bool {
    lopsy_engine::commands::gpu::is_work_done(&engine.inner, id)
}

/// Mark `id` dropped before it was done.
#[wasm_bindgen(js_name = "releaseGpuWork")]
pub fn release_gpu_work(engine: &Engine, id: u32) {
    lopsy_engine::commands::gpu::release_work(&engine.inner, id)
}

/// Whether the engine's textures are float (`commands::gpu::has_float_targets`).
#[wasm_bindgen(js_name = "hasFloatTargets")]
pub fn has_float_targets(engine: &Engine) -> bool {
    lopsy_engine::commands::gpu::has_float_targets(&engine.inner)
}

/// The canvas's drawing buffer, `[width, height]`.
#[wasm_bindgen(js_name = "drawingBufferSize")]
pub fn drawing_buffer_size(engine: &Engine) -> Vec<u32> {
    lopsy_engine::commands::gpu::drawing_buffer_size(&engine.inner).to_vec()
}

/// Tag the drawing buffer as Display P3 (or sRGB); true when it is P3
/// afterwards. Call `setScreenOutput` with the answer.
#[wasm_bindgen(js_name = "setDrawingBufferSpace")]
pub fn set_drawing_buffer_space(engine: &Engine, is_display_p3: bool) -> bool {
    lopsy_engine::commands::gpu::set_drawing_buffer_space(&engine.inner, is_display_p3)
}

/// Misused texture handles so far: zero in a correct engine.
#[wasm_bindgen(js_name = "textureMisuseCount")]
pub fn texture_misuse_count(engine: &Engine) -> u32 {
    lopsy_engine::commands::gpu::texture_misuse_count(&engine.inner)
}
