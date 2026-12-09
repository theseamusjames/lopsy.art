use std::rc::Rc;

use web_sys::{WebGl2RenderingContext, WebGlFramebuffer, WebGlTexture};

use super::state::GlState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct FramebufferHandle(pub usize);

struct FboEntry {
    fbo: WebGlFramebuffer,
}

pub struct FramebufferPool {
    entries: Vec<FboEntry>,
    gl: WebGl2RenderingContext,
    /// What is bound, kept for the texture pool's pending clears (`state.rs`).
    state: Rc<GlState>,
}

impl FramebufferPool {
    pub(in crate::gpu) fn new(gl: &WebGl2RenderingContext, state: Rc<GlState>) -> Self {
        Self { entries: Vec::new(), gl: gl.clone(), state }
    }

    /// The context's recorded state, through which every bind, scissor
    /// test and write mask of this backend is set.
    pub(in crate::gpu) fn state(&self) -> &GlState {
        &self.state
    }

    pub fn create(&mut self) -> Result<FramebufferHandle, String> {
        let gl = &self.gl;
        let fbo = gl.create_framebuffer().ok_or("Failed to create framebuffer")?;
        let handle = FramebufferHandle(self.entries.len());
        self.entries.push(FboEntry { fbo });
        Ok(handle)
    }

    pub fn attach_texture(
        &self,
        handle: FramebufferHandle,
        texture: &WebGlTexture,
    ) {
        let gl = &self.gl;
        if let Some(entry) = self.entries.get(handle.0) {
            self.state.bind_framebuffer(WebGl2RenderingContext::FRAMEBUFFER, Some(&entry.fbo));
            gl.framebuffer_texture_2d(
                WebGl2RenderingContext::FRAMEBUFFER,
                WebGl2RenderingContext::COLOR_ATTACHMENT0,
                WebGl2RenderingContext::TEXTURE_2D,
                Some(texture),
                0,
            );
        }
    }

    pub(in crate::gpu) fn bind(&self, handle: FramebufferHandle) {
        if let Some(entry) = self.entries.get(handle.0) {
            self.state.bind_framebuffer(WebGl2RenderingContext::FRAMEBUFFER, Some(&entry.fbo));
        }
    }

    /// Copy the `(x, y, width, height)` region of `src`'s colour attachment
    /// to `dst_origin` in `dst`'s, texel for texel. Leaves both bound (read
    /// and draw); callers rebind or `unbind` afterwards.
    pub(in crate::gpu) fn blit_region(
        &self,
        src: FramebufferHandle,
        dst: FramebufferHandle,
        region: (i32, i32, i32, i32),
        dst_origin: (i32, i32),
    ) {
        let gl = &self.gl;
        let (Some(src), Some(dst)) = (self.entries.get(src.0), self.entries.get(dst.0)) else { return };
        let (x, y, w, h) = region;
        let (dx, dy) = dst_origin;
        self.state.bind_framebuffer(WebGl2RenderingContext::READ_FRAMEBUFFER, Some(&src.fbo));
        self.state.bind_framebuffer(WebGl2RenderingContext::DRAW_FRAMEBUFFER, Some(&dst.fbo));
        gl.blit_framebuffer(
            x, y, x + w, y + h,
            dx, dy, dx + w, dy + h,
            WebGl2RenderingContext::COLOR_BUFFER_BIT,
            WebGl2RenderingContext::NEAREST,
        );
    }

    pub fn unbind(&self) {
        self.state.bind_framebuffer(WebGl2RenderingContext::FRAMEBUFFER, None);
    }

    pub fn release(&mut self, handle: FramebufferHandle) {
        let gl = &self.gl;
        if let Some(entry) = self.entries.get(handle.0) {
            self.state.forget(&entry.fbo);
            gl.delete_framebuffer(Some(&entry.fbo));
        }
    }

    /// Delete every FBO held by the pool. Call once when tearing down the
    /// engine so WebGL reclaims all FBO memory without waiting for the
    /// context itself to be destroyed.
    pub fn destroy(&mut self) {
        let gl = &self.gl;
        for entry in self.entries.drain(..) {
            self.state.forget(&entry.fbo);
            gl.delete_framebuffer(Some(&entry.fbo));
        }
    }
}
