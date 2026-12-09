//! The GL state a texture pool's pending clear disturbs, as the backend set
//! it: the bound draw and read framebuffers, the scissor test and the colour
//! write mask. Every call in this backend that changes one goes through
//! here, so [`TexturePool`](super::texture_pool::TexturePool) can put them
//! back after a clear without asking the driver. A `getParameter` or
//! `isEnabled` is a synchronous round trip to the GPU process that waits for
//! every command already queued: after a large brush stroke, one such query
//! blocked the page for 1.4–1.7 s (#2009).
//!
//! Neither the viewport nor the clear colour is here: a clear ignores the
//! viewport, and every clear in this backend sets its colour first.

use std::cell::{Cell, RefCell};

use web_sys::{WebGl2RenderingContext as GL, WebGlFramebuffer};

pub(in crate::gpu) struct GlState {
    gl: GL,
    draw: RefCell<Option<WebGlFramebuffer>>,
    read: RefCell<Option<WebGlFramebuffer>>,
    is_scissored: Cell<bool>,
    write_mask: Cell<[bool; 4]>,
}

impl GlState {
    /// A new context's state: the default framebuffer bound, no scissor
    /// test, every channel written.
    pub(in crate::gpu) fn new(gl: &GL) -> Self {
        Self {
            gl: gl.clone(),
            draw: RefCell::new(None),
            read: RefCell::new(None),
            is_scissored: Cell::new(false),
            write_mask: Cell::new([true; 4]),
        }
    }

    /// `bindFramebuffer`: `FRAMEBUFFER` binds both draw and read.
    pub(in crate::gpu) fn bind_framebuffer(&self, target: u32, fbo: Option<&WebGlFramebuffer>) {
        self.gl.bind_framebuffer(target, fbo);
        if target != GL::READ_FRAMEBUFFER {
            *self.draw.borrow_mut() = fbo.cloned();
        }
        if target != GL::DRAW_FRAMEBUFFER {
            *self.read.borrow_mut() = fbo.cloned();
        }
    }

    /// A framebuffer about to be deleted: deleting a bound one binds the
    /// default in its place, which is what is recorded.
    pub(in crate::gpu) fn forget(&self, fbo: &WebGlFramebuffer) {
        for slot in [&self.draw, &self.read] {
            let mut slot = slot.borrow_mut();
            if slot.as_ref() == Some(fbo) {
                *slot = None;
            }
        }
    }

    pub(in crate::gpu) fn set_scissor_test(&self, on: bool) {
        if on {
            self.gl.enable(GL::SCISSOR_TEST);
        } else {
            self.gl.disable(GL::SCISSOR_TEST);
        }
        self.is_scissored.set(on);
    }

    pub(in crate::gpu) fn color_mask(&self, r: bool, g: bool, b: bool, a: bool) {
        self.gl.color_mask(r, g, b, a);
        self.write_mask.set([r, g, b, a]);
    }

    /// The bound draw and read framebuffers, `None` for the default one.
    pub(in crate::gpu) fn framebuffers(&self) -> (Option<WebGlFramebuffer>, Option<WebGlFramebuffer>) {
        (self.draw.borrow().clone(), self.read.borrow().clone())
    }

    pub(in crate::gpu) fn is_scissored(&self) -> bool {
        self.is_scissored.get()
    }

    pub(in crate::gpu) fn write_mask(&self) -> [bool; 4] {
        self.write_mask.get()
    }
}
