use std::cell::RefCell;

use web_sys::{HtmlCanvasElement, WebGl2RenderingContext, WebGlSync};
use wasm_bindgen::JsCast;

use super::framebuffer::FramebufferPool;
use super::program::Linker;
use super::texture_pool::TexturePool;
use crate::gpu::loss::LossWatch;
use crate::gpu::WorkMarks;

pub struct GpuContext {
    /// The WebGL context. Nothing outside `gpu/` can reach it: feature code
    /// draws through `gpu::pass` and allocates through the pools.
    pub(in crate::gpu) gl: WebGl2RenderingContext,
    pub has_half_float: bool,
    pub has_float_blend: bool,
    /// Only the engine's id is used here: a lost WebGL context is the
    /// canvas's to announce, as `webglcontextlost`.
    loss: LossWatch,
    /// Fences after the work a host waits on ([`Self::mark_work`]).
    work: RefCell<WorkMarks<WebGlSync>>,
}

impl GpuContext {
    pub fn new(canvas: &HtmlCanvasElement) -> Result<Self, String> {
        let gl = canvas
            .get_context("webgl2")
            .map_err(|e| format!("getContext failed: {:?}", e))?
            .ok_or("WebGL 2 not supported")?
            .dyn_into::<WebGl2RenderingContext>()
            .map_err(|_| "Failed to cast to WebGl2RenderingContext")?;

        // Check for float texture extensions
        let has_half_float_ext = gl
            .get_extension("EXT_color_buffer_half_float")
            .ok()
            .flatten()
            .is_some();

        // EXT_color_buffer_float also makes RGBA16F renderable in WebGL2
        let has_float_ext = gl
            .get_extension("EXT_color_buffer_float")
            .ok()
            .flatten()
            .is_some();

        // Verify the FBO is actually complete with RGBA16F — some GPUs report
        // the extension but don't render correctly to float FBOs.
        let has_half_float = (has_half_float_ext || has_float_ext)
            && TexturePool::verify_float_renderable(&gl);

        let has_float_blend = gl
            .get_extension("EXT_float_blend")
            .ok()
            .flatten()
            .is_some();

        crate::host::log(
            crate::host::LogLevel::Info,
            &format!(
                "[Lopsy GPU] RGBA16F: ext_half={} ext_float={} fbo_ok={} → use_float={}  float_blend={}",
                has_half_float_ext, has_float_ext,
                has_half_float, has_half_float, has_float_blend
            ),
        );

        Ok(Self {
            loss: LossWatch::new(),
            work: RefCell::default(),
            gl,
            has_half_float,
            has_float_blend,
        })
    }

    /// The page sets `drawingBufferColorSpace` on a WebGL canvas itself,
    /// and the drawing buffer is 8 bits a channel: never HDR.
    pub fn set_screen_output(&self, _is_display_p3: bool, _wants_hdr: bool) -> bool {
        false
    }

    /// Whether the canvas keeps values above 1.0.
    pub fn is_screen_hdr(&self) -> bool {
        false
    }

    /// The engine's id. WebGL never announces a loss itself, but the page
    /// asks every engine for its id the same way on either backend.
    pub fn engine_id(&self) -> u32 {
        self.loss.engine_id()
    }

    /// Lose the context as a crash would, through the
    /// `WEBGL_lose_context` extension: the canvas then fires
    /// `webglcontextlost`. False where the extension is missing.
    pub fn lose_device(&self) -> bool {
        let Some(extension) = self.gl.get_extension("WEBGL_lose_context").ok().flatten() else { return false };
        let lose = js_sys::Reflect::get(&extension, &"loseContext".into()).ok().and_then(|f| f.dyn_into::<js_sys::Function>().ok());
        lose.is_some_and(|lose| lose.call0(&extension).is_ok())
    }

    /// Tag the drawing buffer as Display P3 or sRGB
    /// (`drawingBufferColorSpace`), and say whether it is Display P3
    /// afterwards: a browser without the setting, or one that refuses it,
    /// keeps sRGB.
    pub fn set_drawing_buffer_space(&self, is_display_p3: bool) -> bool {
        let key = wasm_bindgen::JsValue::from_str("drawingBufferColorSpace");
        let space = if is_display_p3 { "display-p3" } else { "srgb" };
        // A refusal leaves the buffer as it was.
        let _ = js_sys::Reflect::set(&self.gl, &key, &space.into());
        js_sys::Reflect::get(&self.gl, &key).ok().and_then(|v| v.as_string()).as_deref() == Some("display-p3")
    }

    /// A mark after the work handed to the GPU so far, whose id
    /// [`Self::is_work_done`] answers for: a fence, flushed so it reaches
    /// the GPU. `None` when no fence can be made (the work then counts as
    /// done at once).
    pub fn mark_work(&self) -> Option<u32> {
        let sync = self.gl.fence_sync(WebGl2RenderingContext::SYNC_GPU_COMMANDS_COMPLETE, 0)?;
        // Without a flush the fence may never reach the GPU.
        self.gl.flush();
        Some(self.work.borrow_mut().insert(sync))
    }

    /// Whether the GPU has finished the work before mark `id`. A mark that
    /// is done, released or unknown is done; a lost context reports every
    /// fence signalled. A done mark is released.
    pub fn is_work_done(&self, id: u32) -> bool {
        let is_signalled = match self.work.borrow().get(id) {
            None => return true,
            Some(sync) => {
                self.gl.get_sync_parameter(sync, WebGl2RenderingContext::SYNC_STATUS).as_f64()
                    == Some(f64::from(WebGl2RenderingContext::SIGNALED))
            }
        };
        if is_signalled {
            self.release_work(id);
        }
        is_signalled
    }

    /// Mark `id` dropped before it was done: its fence freed.
    pub fn release_work(&self, id: u32) {
        if let Some(sync) = self.work.borrow_mut().remove(id) {
            self.gl.delete_sync(Some(&sync));
        }
    }

    /// The canvas's drawing buffer, which a browser may make smaller than
    /// the canvas asks for.
    pub fn drawing_buffer_size(&self) -> (u32, u32) {
        (self.gl.drawing_buffer_width().max(0) as u32, self.gl.drawing_buffer_height().max(0) as u32)
    }

    /// The texture and framebuffer pools for this context.
    pub fn create_pools(&self) -> (TexturePool, FramebufferPool) {
        // One record of the bound framebuffers, scissor and write mask, shared by both pools (`state.rs`).
        let state = std::rc::Rc::new(super::state::GlState::new(&self.gl));
        (
            TexturePool::new(&self.gl, self.has_half_float, self.max_texture_size(), state.clone()),
            FramebufferPool::new(&self.gl, state),
        )
    }

    /// What compiles this context's shaders.
    pub(in crate::gpu) fn linker(&self) -> Linker {
        Linker::new(&self.gl)
    }

    /// Largest texture edge the context accepts, or `u32::MAX` if it does
    /// not say.
    pub fn max_texture_size(&self) -> u32 {
        self.gl
            .get_parameter(WebGl2RenderingContext::MAX_TEXTURE_SIZE)
            .ok()
            .and_then(|v| v.as_f64())
            .map(|v| v as u32)
            .filter(|&v| v > 0)
            .unwrap_or(u32::MAX)
    }
}
