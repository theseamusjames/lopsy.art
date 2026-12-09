//! The pass layer on WebGL: what a [`Pass`](crate::gpu::pass::Pass) does
//! to the context.
//!
//! Between passes the context is in one known state: blending off, the
//! scissor test off and every colour channel written. A pass that changes
//! any of them puts it back when it ends, and nothing outside this module can touch them, so a pass that
//! needs them off has nothing to set. [`Target::Texture`] unbinds the
//! framebuffer afterwards; [`Target::Framebuffer`] leaves it bound.
//!
//! A pass makes its program current and uploads its uniforms when it is
//! created, which is why one pass is built and drawn before the next starts.

use lopsy_core::geometry::Rect;
use wasm_bindgen::JsCast;
use web_sys::WebGl2RenderingContext as GL;

use super::context::GpuContext;
use super::framebuffer::{FramebufferHandle, FramebufferPool};
use super::program::{LinkedProgram, ParamSink};
use super::read::RgbaTexels;
use super::texture_pool::{TextureHandle, TexturePool};
use crate::gpu::pass::{Blend, ColorMask, ReadFormat, Scissor, Target};
use crate::gpu::read::Read;
use crate::gpu::shader::ShaderProgram;
use crate::gpu::uniforms::Field;

/// The GPU objects a pass draws with, borrowed from the engine.
#[derive(Clone, Copy)]
pub struct GpuRef<'a> {
    gl: &'a GL,
    textures: &'a TexturePool,
    fbos: &'a FramebufferPool,
    /// Reusable framebuffer that [`Target::Texture`] attaches its
    /// destination to.
    render_fbo: FramebufferHandle,
}
impl<'a> GpuRef<'a> {
    pub fn new(ctx: &'a GpuContext, textures: &'a TexturePool, fbos: &'a FramebufferPool, render_fbo: FramebufferHandle) -> Self {
        Self { gl: &ctx.gl, textures, fbos, render_fbo }
    }

    /// Start a pass that runs `program`, with the uniform struct whose
    /// fields are `fields` and whose values `put` hands over.
    pub(in crate::gpu) fn raw_pass(
        self,
        program: &'a LinkedProgram,
        fields: &'static [Field],
        put: &dyn Fn(&mut ParamSink),
    ) -> RawPass<'a> {
        self.gl.use_program(Some(&program.program));
        program.upload(self.gl, fields, put);
        RawPass::new(self, program)
    }

    /// Whether `texture` still names a live texture.
    pub fn has_texture(self, texture: TextureHandle) -> bool {
        self.textures.contains(texture)
    }

    /// Unbind the textures on units `0..count`, leaving unit 0 active. A
    /// texture left bound to a sampler unit while it is also a render target
    /// is a feedback loop, and some drivers then discard the draw, so every
    /// pass unbinds what it bound when it ends (`RawPass` and
    /// `RawActivePass` call this on drop).
    fn unbind_units(self, count: u32) {
        for unit in (0..count).rev() {
            self.gl.active_texture(GL::TEXTURE0 + unit);
            self.gl.bind_texture(GL::TEXTURE_2D, None);
        }
    }

    /// Fill `texture` with `color`. Returns `false` if the texture no longer
    /// exists.
    pub fn clear(self, texture: TextureHandle, color: [f32; 4]) -> bool {
        // Whatever clear was pending, this one replaces it.
        let Some((tex, (w, h), _)) = self.textures.target(texture) else {
            return false;
        };
        self.fbos.attach_texture(self.render_fbo, tex);
        self.fbos.bind(self.render_fbo);
        self.gl.viewport(0, 0, w as i32, h as i32);
        self.gl.clear_color(color[0], color[1], color[2], color[3]);
        self.gl.clear(GL::COLOR_BUFFER_BIT);
        self.fbos.unbind();
        true
    }

    /// Read back `w × h` texels of `texture` starting at `(x, y)` as 16-bit
    /// RGBA.
    pub fn read_rgba_u16(self, texture: TextureHandle, x: i32, y: i32, w: u32, h: u32) -> Read<Vec<u16>> {
        let Some(tex) = self.textures.get(texture) else {
            return Read::failed("Texture not found");
        };
        self.fbos.attach_texture(self.render_fbo, tex);
        self.fbos.bind(self.render_fbo);
        let read = match self.read_texels_later(x, y, w, h) {
            Some(later) => later.map(RgbaTexels::into_u16),
            None => Read::ready(self.textures.read_rgba_u16(x, y, w, h)),
        };
        self.fbos.unbind();
        read
    }

    /// Read back `w × h` texels of `texture` starting at `(x, y)` as 32-bit
    /// float RGBA, unclamped. Fails on a pool without float textures, whose
    /// values are clipped to 0..1 at 8 bits: a caller wants these reads for
    /// what lies outside that.
    pub fn read_rgba_f32(self, texture: TextureHandle, x: i32, y: i32, w: u32, h: u32) -> Read<Vec<f32>> {
        let Some(tex) = self.textures.get(texture) else {
            return Read::failed("Texture not found");
        };
        if let Err(e) = crate::gpu::require_float_pool(self.textures.use_float(), "A float read") {
            return Read::failed(e);
        }
        self.fbos.attach_texture(self.render_fbo, tex);
        self.fbos.bind(self.render_fbo);
        let read = match self.read_texels_later(x, y, w, h) {
            Some(later) => later.and_then(RgbaTexels::into_f32),
            None => Read::ready(self.textures.read_rgba_f32(x, y, w, h)),
        };
        self.fbos.unbind();
        read
    }

    /// Upload `w * h` single-byte values as a temporary R8 texture and run
    /// `program` over it into `dst`, with the bytes bound to `sampler` and
    /// blending off. This is how one-byte-per-texel data reaches a pooled
    /// texture without a CPU expansion to the pool's format.
    pub fn draw_r8_bytes<P>(
        self,
        program: &ShaderProgram<P>,
        sampler: &str,
        bytes: &[u8],
        w: u32,
        h: u32,
        dst: TextureHandle,
    ) -> Result<(), String> {
        let gl = self.gl;
        let Some(dst_tex) = self.textures.get(dst) else {
            return Err("Destination texture not found".into());
        };
        let staging = gl.create_texture().ok_or("Failed to create mask staging texture")?;
        gl.bind_texture(GL::TEXTURE_2D, Some(&staging));
        gl.tex_storage_2d(GL::TEXTURE_2D, 1, GL::R8, w as i32, h as i32);
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_MIN_FILTER, GL::NEAREST as i32);
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_MAG_FILTER, GL::NEAREST as i32);
        gl.pixel_storei(GL::UNPACK_FLIP_Y_WEBGL, 0);
        // Rows of 1-byte texels are not 4-byte aligned unless w is.
        gl.pixel_storei(GL::UNPACK_ALIGNMENT, 1);
        let uploaded = gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_u8_array(
            GL::TEXTURE_2D,
            0, 0, 0,
            w as i32, h as i32,
            GL::RED,
            GL::UNSIGNED_BYTE,
            Some(bytes),
        );
        gl.pixel_storei(GL::UNPACK_ALIGNMENT, 4);
        if uploaded.is_err() {
            gl.delete_texture(Some(&staging));
            return Err("Failed to upload mask bytes".into());
        }

        self.fbos.attach_texture(self.render_fbo, dst_tex);
        self.fbos.bind(self.render_fbo);
        gl.viewport(0, 0, w as i32, h as i32);
        let program = program.linked();
        gl.use_program(Some(&program.program));
        gl.active_texture(GL::TEXTURE0);
        gl.bind_texture(GL::TEXTURE_2D, Some(&staging));
        if let Some(loc) = program.location(gl, sampler) {
            gl.uniform1i(Some(&loc), 0);
        }
        gl.draw_arrays(GL::TRIANGLES, 0, 3);
        self.fbos.unbind();
        gl.delete_texture(Some(&staging));
        Ok(())
    }

    /// Fill `rect` of `texture` (in texels) with `color`, leaving the rest
    /// untouched. Returns `false` if the texture no longer exists.
    pub fn clear_rect(self, texture: TextureHandle, rect: Rect, color: [f32; 4]) -> bool {
        let (Some(tex), Some((w, h))) = (self.textures.get(texture), self.textures.get_size(texture)) else {
            return false;
        };
        let gl = self.gl;
        self.fbos.attach_texture(self.render_fbo, tex);
        self.fbos.bind(self.render_fbo);
        gl.viewport(0, 0, w as i32, h as i32);
        self.fbos.state().set_scissor_test(true);
        gl.scissor(rect.x, rect.y, rect.width as i32, rect.height as i32);
        gl.clear_color(color[0], color[1], color[2], color[3]);
        gl.clear(GL::COLOR_BUFFER_BIT);
        self.fbos.state().set_scissor_test(false);
        self.fbos.unbind();
        true
    }

    /// Copy `region` of `src`'s colour attachment to the origin of `dst`,
    /// texel for texel. Returns `false` if `dst` no longer exists.
    pub fn copy_region(self, src: FramebufferHandle, region: Rect, dst: TextureHandle) -> bool {
        let Some(tex) = self.textures.get(dst) else {
            return false;
        };
        self.fbos.attach_texture(self.render_fbo, tex);
        self.fbos.blit_region(src,
            self.render_fbo,
            (region.x, region.y, region.width as i32, region.height as i32),
            (0, 0),
        );
        self.fbos.unbind();
        true
    }

    /// Show what the frame's screen passes drew. A WebGL canvas shows its
    /// drawing buffer without being asked.
    pub fn finish_frame(self) {}

    /// Whether [`Target::Screen`] is a canvas. A WebGL context is always
    /// made from one.
    pub fn has_screen(self) -> bool {
        true
    }

    /// Size of the canvas [`Target::Screen`] draws to, in device pixels.
    pub fn screen_size(self) -> Result<(i32, i32), String> {
        let canvas = self.gl.canvas().ok_or("WebGL canvas missing")?;
        let canvas: web_sys::HtmlCanvasElement =
            canvas.dyn_into().map_err(|_| "canvas is not HtmlCanvasElement")?;
        Ok((canvas.width() as i32, canvas.height() as i32))
    }

    /// Read back `w × h` texels of `texture` starting at `(x, y)` as RGBA8.
    pub fn read_rgba(self, texture: TextureHandle, x: i32, y: i32, w: u32, h: u32) -> Read<Vec<u8>> {
        let Some(tex) = self.textures.get(texture) else {
            return Read::failed("Texture not found");
        };
        self.fbos.attach_texture(self.render_fbo, tex);
        self.fbos.bind(self.render_fbo);
        let read = match self.read_texels_later(x, y, w, h) {
            Some(later) => later.map(RgbaTexels::into_u8),
            None => Read::ready(self.textures.read_rgba(x, y, w, h)),
        };
        self.fbos.unbind();
        read
    }

    /// Inside `gpu::deferred`, the bound framebuffer's texels read into a
    /// pack buffer behind a fence (`read.rs`); `None` outside it, or when
    /// that read cannot be started, and the caller reads at once.
    fn read_texels_later(self, x: i32, y: i32, w: u32, h: u32) -> Option<Read<RgbaTexels>> {
        if !super::read::is_deferring() {
            return None;
        }
        super::read::read_rgba_later(self.gl, x, y, w, h, self.textures.use_float())
    }
}
/// A [`Pass`](crate::gpu::pass::Pass) without its uniform struct's type, so
/// this code is compiled once and not once per shader.
pub(in crate::gpu) struct RawPass<'a> {
    gpu: GpuRef<'a>,
    program: &'a LinkedProgram,
    next_unit: u32,
    has_missing_texture: bool,
    viewport: Option<[i32; 4]>,
    scissor: Scissor,
    blend: Blend,
    write_mask: ColorMask,
    clear: Option<[f32; 4]>,
    /// Drawn once (`draw`), not set up for several draws (`begin`).
    is_one_draw: bool,
}
impl<'a> RawPass<'a> {
    fn new(gpu: GpuRef<'a>, program: &'a LinkedProgram) -> Self {
        RawPass {
            gpu,
            program,
            next_unit: 0,
            has_missing_texture: false,
            viewport: None,
            scissor: Scissor::Off,
            blend: Blend::Off,
            write_mask: ColorMask::ALL,
            clear: None,
            is_one_draw: false,
        }
    }

    /// Whether this pass writes every texel of a `w` × `h` target whatever
    /// it held: drawn once with no blending, every channel, no scissor, the
    /// whole target as viewport and a shader that never discards; or its
    /// own clear covers it all. A texture's pending clear is then skipped.
    fn overwrites(&self, w: u32, h: u32) -> bool {
        let whole = [0, 0, w as i32, h as i32];
        let is_whole = self.scissor == Scissor::Off && self.write_mask == ColorMask::ALL;
        let draws_all = self.is_one_draw
            && self.blend == Blend::Off
            && !self.program.may_discard
            && self.viewport.is_none_or(|v| v == whole);
        is_whole && (draws_all || self.clear.is_some())
    }

    pub(in crate::gpu) fn viewport(&mut self, x: i32, y: i32, width: i32, height: i32) {
        self.viewport = Some([x, y, width, height]);
    }

    pub(in crate::gpu) fn scissor(&mut self, scissor: Scissor) {
        self.scissor = scissor;
    }

    pub(in crate::gpu) fn blend(&mut self, blend: Blend) {
        self.blend = blend;
    }

    pub(in crate::gpu) fn write_mask(&mut self, mask: ColorMask) {
        self.write_mask = mask;
    }

    pub(in crate::gpu) fn clear(&mut self, color: [f32; 4]) {
        self.clear = Some(color);
    }

    pub(in crate::gpu) fn texture(&mut self, name: &str, texture: TextureHandle) {
        let unit = self.next_unit;
        self.next_unit += 1;
        let gl = self.gpu.gl;
        match self.gpu.textures.get(texture) {
            Some(tex) => {
                gl.active_texture(GL::TEXTURE0 + unit);
                gl.bind_texture(GL::TEXTURE_2D, Some(tex));
                self.program.with_location(gl, name, |loc| gl.uniform1i(Some(loc), unit as i32));
            }
            None => self.has_missing_texture = true,
        }
    }

    pub(in crate::gpu) fn sampler_unit(&self, name: &str, unit: i32) {
        self.program.with_location(self.gpu.gl, name, |loc| self.gpu.gl.uniform1i(Some(loc), unit));
    }

    pub(in crate::gpu) fn read_back(self, format: ReadFormat, w: u32, h: u32) -> Read<Vec<u8>> {
        let is_deferring = super::read::is_deferring();
        let gl = self.gpu.gl;
        let Some((fbo, staging)) = self.draw_to_staging(format, w, h) else {
            return Read::failed("Readback failed");
        };
        let len = (w * h * bytes_per_texel(format)) as usize;
        let (gl_format, ty) = match format {
            ReadFormat::R8 => (GL::RED, GL::UNSIGNED_BYTE),
            ReadFormat::Rgba8 => (GL::RGBA, GL::UNSIGNED_BYTE),
        };
        // With 1-byte texels and a width that is not a multiple of 4, the
        // default PACK_ALIGNMENT of 4 expects padded rows and rejects the
        // tightly sized buffer (#1057).
        if format == ReadFormat::R8 {
            gl.pixel_storei(GL::PACK_ALIGNMENT, 1);
        }
        let read = if is_deferring {
            super::read::read_pixels_later(gl, 0, 0, w, h, gl_format, ty, len)
        } else {
            let mut pixels = vec![0u8; len];
            gl.read_pixels_with_opt_u8_array(0, 0, w as i32, h as i32, gl_format, ty, Some(&mut pixels))
                .is_ok()
                .then(|| Read::ready(Ok(pixels)))
        };
        if format == ReadFormat::R8 {
            gl.pixel_storei(GL::PACK_ALIGNMENT, 4);
        }

        // The pack buffer copy is queued ahead of these deletes, so the
        // staging objects can go now either way.
        self.gpu.fbos.state().bind_framebuffer(GL::FRAMEBUFFER, None);
        gl.delete_framebuffer(Some(&fbo));
        gl.delete_texture(Some(&staging));

        read.unwrap_or_else(|| Read::failed("Readback failed"))
    }

    /// Draw the pass into a new `w`×`h` 8-bit texture, left bound as the
    /// framebuffer's colour attachment for the read.
    fn draw_to_staging(&self, format: ReadFormat, w: u32, h: u32) -> Option<(web_sys::WebGlFramebuffer, web_sys::WebGlTexture)> {
        if self.has_missing_texture {
            return None;
        }
        let gl = self.gpu.gl;

        // Set the staging texture up on a unit the pass does not sample
        // from, then unbind it: it must not sit on a sampler unit while it
        // is the render target.
        gl.active_texture(GL::TEXTURE0 + self.next_unit);
        let staging = gl.create_texture()?;
        gl.bind_texture(GL::TEXTURE_2D, Some(&staging));
        let internal = match format {
            ReadFormat::R8 => GL::R8,
            ReadFormat::Rgba8 => GL::RGBA8,
        };
        gl.tex_storage_2d(GL::TEXTURE_2D, 1, internal, w as i32, h as i32);
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_MIN_FILTER, GL::NEAREST as i32);
        gl.tex_parameteri(GL::TEXTURE_2D, GL::TEXTURE_MAG_FILTER, GL::NEAREST as i32);
        gl.bind_texture(GL::TEXTURE_2D, None);
        gl.active_texture(GL::TEXTURE0);

        let Some(fbo) = gl.create_framebuffer() else {
            gl.delete_texture(Some(&staging));
            return None;
        };
        self.gpu.fbos.state().bind_framebuffer(GL::FRAMEBUFFER, Some(&fbo));
        gl.framebuffer_texture_2d(GL::FRAMEBUFFER, GL::COLOR_ATTACHMENT0, GL::TEXTURE_2D, Some(&staging), 0);
        gl.viewport(0, 0, w as i32, h as i32);
        gl.draw_arrays(GL::TRIANGLES, 0, 3);
        Some((fbo, staging))
    }

    pub(in crate::gpu) fn draw(mut self, target: Target) -> bool {
        self.is_one_draw = true;
        match self.begin(target) {
            Some(active) => {
                active.draw();
                true
            }
            None => false,
        }
    }

    /// Set the pass up on `target`. On `None` the textures the pass bound
    /// are unbound as it drops; on success the active pass takes them over
    /// and unbinds them when it ends.
    pub(in crate::gpu) fn begin(mut self, target: Target) -> Option<RawActivePass<'a>> {
        if self.has_missing_texture {
            return None;
        }
        let GpuRef { gl, textures, fbos, render_fbo } = self.gpu;

        let default_viewport = match target {
            Target::Texture(handle) => {
                let (tex, (w, h), is_clear_pending) = textures.target(handle)?;
                fbos.attach_texture(render_fbo, tex);
                fbos.bind(render_fbo);
                // Before the scissor and write mask below, so it clears the
                // whole texture.
                if is_clear_pending && !self.overwrites(w, h) {
                    gl.clear_color(0.0, 0.0, 0.0, 0.0);
                    gl.clear(GL::COLOR_BUFFER_BIT);
                }
                Some([0, 0, w as i32, h as i32])
            }
            Target::Framebuffer(fbo) => {
                fbos.bind(fbo);
                None
            }
            Target::Screen => {
                fbos.unbind();
                None
            }
        };
        if let Some([x, y, w, h]) = self.viewport.or(default_viewport) {
            gl.viewport(x, y, w, h);
        }

        let mut is_scissor_enabled = false;
        match self.scissor {
            Scissor::Off => {}
            Scissor::Rect(rect) => {
                fbos.state().set_scissor_test(true);
                gl.scissor(rect.x, rect.y, rect.width as i32, rect.height as i32);
                is_scissor_enabled = true;
            }
        }

        match self.blend {
            Blend::Off => {}
            Blend::PremulOver => {
                gl.enable(GL::BLEND);
                gl.blend_equation(GL::FUNC_ADD);
                gl.blend_func(GL::ONE, GL::ONE_MINUS_SRC_ALPHA);
            }
            Blend::Max => {
                gl.enable(GL::BLEND);
                gl.blend_equation(GL::MAX);
            }
            Blend::OverKeepAlpha => {
                gl.enable(GL::BLEND);
                gl.blend_equation(GL::FUNC_ADD);
                gl.blend_func_separate(GL::SRC_ALPHA, GL::ONE_MINUS_SRC_ALPHA, GL::ZERO, GL::ONE);
            }
            Blend::DstAlphaOver => {
                gl.enable(GL::BLEND);
                gl.blend_equation(GL::FUNC_ADD);
                gl.blend_func_separate(GL::DST_ALPHA, GL::ONE_MINUS_DST_ALPHA, GL::ZERO, GL::ONE);
            }
        }

        // The mask limits the clear below as well as the draws.
        let m = self.write_mask;
        if m != ColorMask::ALL {
            fbos.state().color_mask(m.r, m.g, m.b, m.a);
        }

        if let Some([r, g, b, a]) = self.clear {
            gl.clear_color(r, g, b, a);
            gl.clear(GL::COLOR_BUFFER_BIT);
        }

        Some(RawActivePass {
            gpu: self.gpu,
            program: self.program,
            target,
            blend: self.blend,
            write_mask: self.write_mask,
            is_scissor_enabled,
            units: std::mem::take(&mut self.next_unit),
        })
    }
}

impl Drop for RawPass<'_> {
    /// A pass that never began (a missing texture or target, or a read
    /// back) unbinds the textures it bound.
    fn drop(&mut self) {
        self.gpu.unbind_units(self.next_unit);
    }
}
/// A pass that has been set up and can draw repeatedly.
pub(in crate::gpu) struct RawActivePass<'a> {
    gpu: GpuRef<'a>,
    program: &'a LinkedProgram,
    target: Target,
    blend: Blend,
    write_mask: ColorMask,
    is_scissor_enabled: bool,
    /// Texture units `0..units` hold the pass's textures.
    units: u32,
}
impl RawActivePass<'_> {
    /// Change the pass's uniforms for its next draws.
    pub(in crate::gpu) fn set(&self, fields: &'static [Field], put: &dyn Fn(&mut ParamSink)) {
        self.program.upload(self.gpu.gl, fields, put);
    }

    pub(in crate::gpu) fn draw(&self) {
        self.gpu.gl.draw_arrays(GL::TRIANGLES, 0, 3);
    }

    pub(in crate::gpu) fn draw_in(&mut self, rect: Rect) {
        let gl = self.gpu.gl;
        if !self.is_scissor_enabled {
            self.gpu.fbos.state().set_scissor_test(true);
            self.is_scissor_enabled = true;
        }
        gl.scissor(rect.x, rect.y, rect.width as i32, rect.height as i32);
        gl.draw_arrays(GL::TRIANGLES, 0, 3);
    }
}

impl Drop for RawActivePass<'_> {
    /// Restores the between-passes state however the pass ends, so an early
    /// return cannot leave blending or the scissor test on.
    fn drop(&mut self) {
        let gl = self.gpu.gl;
        if enables_blending(self.blend) {
            gl.disable(GL::BLEND);
            gl.blend_equation(GL::FUNC_ADD);
            gl.blend_func(GL::ONE, GL::ZERO);
        }
        if self.is_scissor_enabled {
            self.gpu.fbos.state().set_scissor_test(false);
        }
        if self.write_mask != ColorMask::ALL {
            self.gpu.fbos.state().color_mask(true, true, true, true);
        }
        if matches!(self.target, Target::Texture(_)) {
            self.gpu.fbos.unbind();
        }
        self.gpu.unbind_units(self.units);
    }
}

fn enables_blending(blend: Blend) -> bool {
    matches!(blend, Blend::PremulOver | Blend::Max | Blend::OverKeepAlpha | Blend::DstAlphaOver)
}

fn bytes_per_texel(format: ReadFormat) -> u32 {
    match format {
        ReadFormat::R8 => 1,
        ReadFormat::Rgba8 => 4,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_compositing_modes_enable_blending() {
        assert!(!enables_blending(Blend::Off));
        assert!(enables_blending(Blend::PremulOver));
        assert!(enables_blending(Blend::Max));
        assert!(enables_blending(Blend::OverKeepAlpha));
        assert!(enables_blending(Blend::DstAlphaOver));
    }
}
