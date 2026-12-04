use wasm_bindgen::JsCast;
use web_sys::{WebGl2RenderingContext, WebGlTexture};

use crate::gpu::pool_policy::{self, FreeTexture};
use crate::gpu::Channels;
pub use crate::gpu::TextureHandle;

struct TextureEntry {
    texture: WebGlTexture,
    width: u32,
    height: u32,
    /// What was asked for; the storage may hold more ([`TexturePool::storage_format`]).
    channels: Channels,
    in_use: bool,
    /// The pool's release count when it was last released (`pool_policy`).
    released: u64,
    /// Reused and not yet cleared: the first pass that draws into it clears
    /// it as it begins, or skips the clear when it writes every texel
    /// (`pass.rs`, `RawPass::begin`); anything else that takes the texture
    /// ([`TexturePool::get`]: a read, an upload, an attachment, a pass
    /// sampling it) clears it first. A reused texture is usually drawn
    /// over at once, so most clears are never made (review 4.4).
    clear_pending: std::cell::Cell<bool>,
}

/// Floats converted per `tex_sub_image_2d` call when uploading u8 data to a
/// float texture (16 MB of f32).
const UPLOAD_BAND_FLOATS: usize = 4 * 1024 * 1024;

/// The values in an RGBA read of `w`×`h`, counted so they fit a JavaScript
/// typed array's 32-bit length: an error, not a wrapped count (a
/// 32,768-square read wrapped to 0 in 32 bits).
fn rgba_count(w: u32, h: u32) -> Result<usize, String> {
    w.checked_mul(h)
        .and_then(|n| n.checked_mul(4))
        .map(|n| n as usize)
        .ok_or_else(|| format!("a {w}x{h} read is too large"))
}

/// A texture bound to the active unit for the pool's own calls (allocate,
/// upload, set a parameter), unbound when it drops. A pass that renders
/// into a texture left bound here, with a program whose unbound sampler
/// reads that unit, is a feedback loop the driver drops the draw for: a
/// newly allocated stroke texture, still on unit 0, swallowed the first
/// dabs of a stroke that drew before any frame rebound the units (#1921).
struct BoundTexture<'a>(&'a WebGl2RenderingContext);
impl<'a> BoundTexture<'a> {
    fn bind(gl: &'a WebGl2RenderingContext, texture: &WebGlTexture) -> Self {
        gl.bind_texture(WebGl2RenderingContext::TEXTURE_2D, Some(texture));
        Self(gl)
    }
}
impl Drop for BoundTexture<'_> {
    fn drop(&mut self) {
        self.0.bind_texture(WebGl2RenderingContext::TEXTURE_2D, None);
    }
}

pub struct TexturePool {
    /// `None` slots are tombstones for textures that were deleted (evicted
    /// by `pool_policy` at the start of an `acquire`, or by `delete`). New
    /// `acquire` calls reuse tombstones before pushing.
    /// Handles index into this vector and must remain stable, so we never
    /// shift entries — only replace slots in place.
    entries: Vec<Option<TextureEntry>>,
    /// Each slot's generation (`TextureHandle`), bumped by every acquire of
    /// it; kept through a tombstone so a handle to a deleted texture stays
    /// stale once its slot is used again.
    generations: Vec<u32>,
    /// Misuses of a handle seen so far ([`Self::misuse_count`]).
    misuses: std::cell::Cell<u32>,
    /// The framebuffer a pending clear is made through, made the first
    /// time one is.
    clear_fbo: std::cell::OnceCell<Option<web_sys::WebGlFramebuffer>>,
    /// Releases so far: each release stamps its entry with the next value.
    release_count: u64,
    use_float: bool,
    /// Whether `R16F` and `RG16F` can be drawn into here, as
    /// `EXT_color_buffer_float` promises (checked, as `RGBA16F` is): one-
    /// and two-channel textures are four-channel ones otherwise.
    has_small_float: bool,
    /// The GPU's `MAX_TEXTURE_SIZE`. An oversized `tex_storage_2d` call
    /// doesn't throw — it raises a GL error and leaves a texture with no
    /// storage that later uploads/readbacks trip over — so `acquire`
    /// rejects it up front (#934).
    max_size: u32,
    gl: WebGl2RenderingContext,
}

impl TexturePool {
    pub(in crate::gpu) fn new(gl: &WebGl2RenderingContext, use_float: bool, max_size: u32) -> Self {
        let has_small_float = use_float
            && [WebGl2RenderingContext::R16F, WebGl2RenderingContext::RG16F].into_iter().all(|format| Self::is_renderable(gl, format));
        Self {
            entries: Vec::new(),
            generations: Vec::new(),
            misuses: std::cell::Cell::new(0),
            clear_fbo: std::cell::OnceCell::new(),
            release_count: 0,
            use_float,
            has_small_float,
            max_size,
            gl: gl.clone(),
        }
    }

    pub fn max_size(&self) -> u32 {
        self.max_size
    }

    /// Verify RGBA16F is actually renderable on this GPU.
    /// Some browsers report the extension but the FBO is incomplete.
    /// The probe texture is allocated as `acquire` allocates the pool's.
    pub(in crate::gpu) fn verify_float_renderable(gl: &WebGl2RenderingContext) -> bool {
        Self::is_renderable(gl, WebGl2RenderingContext::RGBA16F)
    }

    /// Whether a texture of the sized `format` can be drawn into here.
    fn is_renderable(gl: &WebGl2RenderingContext, format: u32) -> bool {
        let tex = match gl.create_texture() {
            Some(t) => t,
            None => return false,
        };
        gl.bind_texture(WebGl2RenderingContext::TEXTURE_2D, Some(&tex));
        gl.tex_storage_2d(WebGl2RenderingContext::TEXTURE_2D, 1, format, 4, 4);
        let fbo = match gl.create_framebuffer() {
            Some(f) => f,
            None => { gl.delete_texture(Some(&tex)); return false; }
        };
        gl.bind_framebuffer(WebGl2RenderingContext::FRAMEBUFFER, Some(&fbo));
        gl.framebuffer_texture_2d(
            WebGl2RenderingContext::FRAMEBUFFER,
            WebGl2RenderingContext::COLOR_ATTACHMENT0,
            WebGl2RenderingContext::TEXTURE_2D,
            Some(&tex),
            0,
        );
        let status = gl.check_framebuffer_status(WebGl2RenderingContext::FRAMEBUFFER);
        gl.bind_framebuffer(WebGl2RenderingContext::FRAMEBUFFER, None);
        gl.delete_framebuffer(Some(&fbo));
        gl.delete_texture(Some(&tex));
        status == WebGl2RenderingContext::FRAMEBUFFER_COMPLETE
    }

    pub fn use_float(&self) -> bool {
        self.use_float
    }

    /// The sized format of a texture of `channels`, as `tex_storage_2d`
    /// takes it: four 8-bit channels in an 8-bit pool, and four half floats
    /// where one- and two-channel ones cannot be drawn into.
    fn storage_format(&self, channels: Channels) -> u32 {
        match (self.use_float, self.has_small_float, channels) {
            (false, _, _) => WebGl2RenderingContext::RGBA8,
            (true, true, Channels::R) => WebGl2RenderingContext::R16F,
            (true, true, Channels::Rg) => WebGl2RenderingContext::RG16F,
            (true, _, _) => WebGl2RenderingContext::RGBA16F,
        }
    }

    /// Delete every WebGL texture held by the pool. Call once when tearing
    /// down the engine — without this, freeing the Rust-side Engine leaves
    /// the WebGL textures alive in the context until the context itself
    /// dies, which for an SPA may be never.
    pub fn destroy(&mut self) {
        let gl = &self.gl;
        for entry in self.entries.drain(..).flatten() {
            gl.delete_texture(Some(&entry.texture));
        }
        if let Some(Some(fbo)) = self.clear_fbo.take() {
            gl.delete_framebuffer(Some(&fbo));
        }
    }

    /// Total live (non-tombstone) entry count. Test / e2e helper.
    pub fn live_entry_count(&self) -> usize {
        self.entries.iter().filter(|e| e.is_some()).count()
    }

    /// Free-entry count across all sizes. Test / e2e helper.
    pub fn free_entry_count(&self) -> usize {
        self.entries
            .iter()
            .filter_map(|e| e.as_ref())
            .filter(|e| !e.in_use)
            .count()
    }

    /// A transparent `width` by `height` texture of four channels.
    pub fn acquire(&mut self, width: u32, height: u32) -> Result<TextureHandle, String> {
        self.acquire_channels(width, height, Channels::Rgba)
    }

    /// As [`Self::acquire`], with `channels` channels ([`Channels`]). Only
    /// a four-channel texture can be uploaded to or read back.
    pub fn acquire_channels(&mut self, width: u32, height: u32, channels: Channels) -> Result<TextureHandle, String> {
        // Evict the free entries `pool_policy` says to. This runs on every
        // acquire instead of on every release because `release` is called
        // from 100+ sites that don't have a gl context handy. Some delay
        // between "no longer needed" and "actually deleted" is fine — what
        // matters is that the pool can't grow unbounded across resize /
        // crop cycles.
        if width > self.max_size || height > self.max_size {
            return Err(format!(
                "texture {width}x{height} exceeds the GPU limit of {}",
                self.max_size
            ));
        }

        self.evict_excess_free_entries();
        let gl = &self.gl;

        // A free texture of this size and channels, transparent once its
        // pending clear is made or skipped.
        let free = self.entries.iter().position(|slot| {
            slot.as_ref().is_some_and(|entry| !entry.in_use && (entry.width, entry.height, entry.channels) == (width, height, channels))
        });
        if let Some(i) = free {
            if let Some(entry) = self.entries[i].as_mut() {
                entry.in_use = true;
                entry.clear_pending.set(true);
            }
            return Ok(self.hand_out(i));
        }

        // Allocate new texture. Its storage is immutable (`tex_storage_2d`)
        // rather than specified with `tex_image_2d(..., null)`: a texture
        // that can be specified again costs a browser more to keep than
        // one that cannot (WebKit's GPU process held a quarter more for a
        // photo's textures made that way). The texture is therefore never
        // specified again: uploads go through `tex_sub_image_2d`. A zero-sized texture gets no storage, which
        // `tex_storage_2d` refuses; with no level 0 it is incomplete, as a
        // 0x0 level would be.
        let texture = gl.create_texture().ok_or("Failed to create texture")?;
        let _bound = BoundTexture::bind(gl, &texture);
        if width > 0 && height > 0 {
            gl.tex_storage_2d(
                WebGl2RenderingContext::TEXTURE_2D,
                1,
                self.storage_format(channels),
                width as i32,
                height as i32,
            );
        }

        gl.tex_parameteri(
            WebGl2RenderingContext::TEXTURE_2D,
            WebGl2RenderingContext::TEXTURE_MIN_FILTER,
            WebGl2RenderingContext::LINEAR as i32,
        );
        gl.tex_parameteri(
            WebGl2RenderingContext::TEXTURE_2D,
            WebGl2RenderingContext::TEXTURE_MAG_FILTER,
            WebGl2RenderingContext::LINEAR as i32,
        );
        gl.tex_parameteri(
            WebGl2RenderingContext::TEXTURE_2D,
            WebGl2RenderingContext::TEXTURE_WRAP_S,
            WebGl2RenderingContext::CLAMP_TO_EDGE as i32,
        );
        gl.tex_parameteri(
            WebGl2RenderingContext::TEXTURE_2D,
            WebGl2RenderingContext::TEXTURE_WRAP_T,
            WebGl2RenderingContext::CLAMP_TO_EDGE as i32,
        );

        // Unbound before the texture moves into its entry and the slot is handed out (`&mut self`).
        drop(_bound);

        let new_entry = TextureEntry {
            texture,
            width,
            height,
            channels,
            in_use: true,
            released: 0,
            // A new texture starts transparent: nothing to clear.
            clear_pending: std::cell::Cell::new(false),
        };

        // Prefer reusing a tombstone slot so handle indices grow only when
        // the working-set size actually grows.
        let index = match self.entries.iter().position(Option::is_none) {
            Some(i) => {
                self.entries[i] = Some(new_entry);
                i
            }
            None => {
                self.entries.push(Some(new_entry));
                self.generations.push(0);
                self.entries.len() - 1
            }
        };
        Ok(self.hand_out(index))
    }

    /// A handle to slot `index` with a new generation: every handle to it
    /// from before is stale from here.
    fn hand_out(&mut self, index: usize) -> TextureHandle {
        let generation = &mut self.generations[index];
        *generation = generation.wrapping_add(1).max(1);
        TextureHandle::new(index, *generation)
    }

    /// Misuses of a handle so far: a release, delete or read of a handle
    /// already released, or of one whose slot has a new owner. Counted in
    /// every build; a development build also logs each one. Zero in a
    /// correct engine.
    pub fn misuse_count(&self) -> u32 {
        self.misuses.get()
    }

    fn misuse(&self, what: &str, handle: TextureHandle) {
        self.misuses.set(self.misuses.get().saturating_add(1));
        report_misuse(what, handle);
    }

    /// Whether `handle` still names the texture it was handed out for.
    fn is_current(&self, handle: TextureHandle) -> bool {
        self.generations.get(handle.index()) == Some(&handle.generation())
    }

    /// The entry `handle` names, or `None` for a handle whose slot has had
    /// a new owner since (a misuse) or whose texture was deleted.
    fn entry(&self, handle: TextureHandle) -> Option<&TextureEntry> {
        if handle == TextureHandle::NONE {
            return None;
        }
        if !self.is_current(handle) {
            self.misuse("used after its slot was reused", handle);
            return None;
        }
        self.entries.get(handle.index()).and_then(|e| e.as_ref())
    }

    /// Return a texture to the pool. Cheap (no gl parameter, no syscalls).
    /// Excess free entries are reaped at the start of the next `acquire`
    /// by `evict_excess_free_entries`.
    pub fn release(&mut self, handle: TextureHandle) {
        if !self.is_current(handle) {
            self.misuse("released after its slot was reused", handle);
            return;
        }
        if let Some(entry) = self.entries.get_mut(handle.index()).and_then(|e| e.as_mut()) {
            if !entry.in_use {
                self.misuses.set(self.misuses.get().saturating_add(1));
                report_misuse("released twice", handle);
                return;
            }
            entry.in_use = false;
            self.release_count += 1;
            entry.released = self.release_count;
        }
    }

    /// Delete an in-use texture outright instead of returning it to the
    /// pool. For one-off sizes that will never be acquired again — the
    /// textures a float growth replaces (#1019). `release` would keep them
    /// until the pool's bound on free texels (`pool_policy`) reached them,
    /// which while much is in use can be a while; this frees them now.
    pub fn delete(&mut self, handle: TextureHandle) {
        if !self.is_current(handle) {
            self.misuse("deleted after its slot was reused", handle);
            return;
        }
        let Some(entry) = self.entries.get_mut(handle.index()).and_then(Option::take) else { return };
        if !entry.in_use {
            self.misuse("deleted after release", handle);
        }
        self.gl.delete_texture(Some(&entry.texture));
    }

    /// Delete the free entries `pool_policy` says to: above two of a size,
    /// and the least recently released while free texels exceed
    /// `max(FREE_FLOOR_TEXELS, texels in use)`. Called from `acquire` so
    /// the gl context is always available. Free memory is therefore bounded
    /// by what is in use between acquires, however many sizes a document
    /// that crops and resizes repeatedly has been through.
    fn evict_excess_free_entries(&mut self) {
        let mut in_use_texels = 0;
        let mut free = Vec::new();
        for (index, entry) in self.entries.iter().enumerate() {
            let Some(entry) = entry else { continue };
            if entry.in_use {
                in_use_texels += pool_policy::texels(entry.width, entry.height, entry.channels);
            } else {
                free.push(FreeTexture { index, width: entry.width, height: entry.height, channels: entry.channels, released: entry.released });
            }
        }
        for index in pool_policy::free_textures_to_destroy(&free, in_use_texels) {
            // The slot is left `None` (a tombstone) so the next acquire
            // reuses the index rather than growing the vec.
            if let Some(entry) = self.entries[index].take() {
                self.gl.delete_texture(Some(&entry.texture));
            }
        }
    }

    /// The texture, cleared first if a clear is pending: what reads,
    /// copies, uploads or samples it sees it as `acquire` promised.
    pub fn get(&self, handle: TextureHandle) -> Option<&WebGlTexture> {
        let entry = self.entry(handle)?;
        if !entry.in_use {
            self.misuse("read after release", handle);
        }
        self.flush(entry);
        Some(&entry.texture)
    }

    /// The texture a pass draws into, its size, and whether a clear was
    /// pending, which the pass then makes as it begins or skips when it
    /// writes every texel. The pending clear is the caller's from here.
    pub(in crate::gpu) fn target(&self, handle: TextureHandle) -> Option<(&WebGlTexture, (u32, u32), bool)> {
        let entry = self.entry(handle)?;
        if !entry.in_use {
            self.misuse("drawn into after release", handle);
        }
        Some((&entry.texture, (entry.width, entry.height), entry.clear_pending.replace(false)))
    }

    /// `entry`'s pending clear, made now through a framebuffer of the
    /// pool's own. Whatever draw and read framebuffers, viewport, scissor
    /// test, write mask and clear colour were set are set again afterwards,
    /// so a clear made in the middle of other work changes nothing else.
    fn flush(&self, entry: &TextureEntry) {
        if !entry.clear_pending.replace(false) {
            return;
        }
        let gl = &self.gl;
        let Some(fbo) = self.clear_fbo.get_or_init(|| gl.create_framebuffer()).as_ref() else { return };
        let bound = |which| gl.get_parameter(which).ok().and_then(|v| v.dyn_into::<web_sys::WebGlFramebuffer>().ok());
        let (draw, read) = (bound(WebGl2RenderingContext::DRAW_FRAMEBUFFER_BINDING), bound(WebGl2RenderingContext::READ_FRAMEBUFFER_BINDING));
        let viewport = gl.get_parameter(WebGl2RenderingContext::VIEWPORT).ok().and_then(|v| v.dyn_into::<js_sys::Int32Array>().ok());
        let is_scissored = gl.is_enabled(WebGl2RenderingContext::SCISSOR_TEST);
        let mask = gl.get_parameter(WebGl2RenderingContext::COLOR_WRITEMASK).ok().map(|v| js_sys::Array::from(&v));
        let clear_color = gl.get_parameter(WebGl2RenderingContext::COLOR_CLEAR_VALUE).ok().and_then(|v| v.dyn_into::<js_sys::Float32Array>().ok());

        gl.bind_framebuffer(WebGl2RenderingContext::FRAMEBUFFER, Some(fbo));
        gl.framebuffer_texture_2d(
            WebGl2RenderingContext::FRAMEBUFFER,
            WebGl2RenderingContext::COLOR_ATTACHMENT0,
            WebGl2RenderingContext::TEXTURE_2D,
            Some(&entry.texture),
            0,
        );
        if is_scissored {
            gl.disable(WebGl2RenderingContext::SCISSOR_TEST);
        }
        gl.color_mask(true, true, true, true);
        gl.clear_color(0.0, 0.0, 0.0, 0.0);
        gl.clear(WebGl2RenderingContext::COLOR_BUFFER_BIT);
        // Detached, so the pool's framebuffer never keeps a texture alive.
        gl.framebuffer_texture_2d(WebGl2RenderingContext::FRAMEBUFFER, WebGl2RenderingContext::COLOR_ATTACHMENT0, WebGl2RenderingContext::TEXTURE_2D, None, 0);

        gl.bind_framebuffer(WebGl2RenderingContext::DRAW_FRAMEBUFFER, draw.as_ref());
        gl.bind_framebuffer(WebGl2RenderingContext::READ_FRAMEBUFFER, read.as_ref());
        if let Some(v) = viewport.filter(|v| v.length() == 4) {
            gl.viewport(v.get_index(0), v.get_index(1), v.get_index(2), v.get_index(3));
        }
        if is_scissored {
            gl.enable(WebGl2RenderingContext::SCISSOR_TEST);
        }
        if let Some(m) = mask.filter(|m| m.length() == 4) {
            let on = |i| m.get(i).as_bool().unwrap_or(true);
            gl.color_mask(on(0), on(1), on(2), on(3));
        }
        if let Some(c) = clear_color.filter(|c| c.length() == 4) {
            gl.clear_color(c.get_index(0), c.get_index(1), c.get_index(2), c.get_index(3));
        }
    }

    /// The texture an upload writes: only a four-channel one takes RGBA rows.
    fn uploadable(&self, handle: TextureHandle) -> Result<&WebGlTexture, String> {
        let entry = self.entry(handle).ok_or("Texture not found")?;
        if entry.channels != Channels::Rgba {
            return Err("only a four-channel texture can be uploaded to".to_string());
        }
        self.get(handle).ok_or_else(|| "Texture not found".to_string())
    }

    pub fn get_size(&self, handle: TextureHandle) -> Option<(u32, u32)> {
        self.entry(handle).map(|e| (e.width, e.height))
    }

    /// Set NEAREST filtering on a texture (for system textures that are always
    /// sampled at exact texel centers — avoids interpolation precision issues).
    pub fn set_nearest_filter(&self, handle: TextureHandle) {
        let gl = &self.gl;
        if let Some(entry) = self.entry(handle) {
            let _bound = BoundTexture::bind(gl, &entry.texture);
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_MIN_FILTER,
                WebGl2RenderingContext::NEAREST as i32,
            );
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_MAG_FILTER,
                WebGl2RenderingContext::NEAREST as i32,
            );
        }
    }

    /// Make sampling outside [0, 1] tile the texture instead of clamping.
    pub fn set_repeat_wrap(&self, handle: TextureHandle) {
        let gl = &self.gl;
        if let Some(entry) = self.entry(handle) {
            let _bound = BoundTexture::bind(gl, &entry.texture);
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_WRAP_S,
                WebGl2RenderingContext::REPEAT as i32,
            );
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_WRAP_T,
                WebGl2RenderingContext::REPEAT as i32,
            );
        }
    }

    /// Make sampling outside [0, 1] repeat the edge texel. Pooled textures
    /// keep whatever wrap mode their last user set, so a pass that depends
    /// on clamping says so.
    pub fn set_clamp_wrap(&self, handle: TextureHandle) {
        let gl = &self.gl;
        if let Some(entry) = self.entry(handle) {
            let _bound = BoundTexture::bind(gl, &entry.texture);
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_WRAP_S,
                WebGl2RenderingContext::CLAMP_TO_EDGE as i32,
            );
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_WRAP_T,
                WebGl2RenderingContext::CLAMP_TO_EDGE as i32,
            );
        }
    }

    pub fn set_linear_filter(&self, handle: TextureHandle) {
        let gl = &self.gl;
        if let Some(entry) = self.entry(handle) {
            let _bound = BoundTexture::bind(gl, &entry.texture);
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_MIN_FILTER,
                WebGl2RenderingContext::LINEAR as i32,
            );
            gl.tex_parameteri(
                WebGl2RenderingContext::TEXTURE_2D,
                WebGl2RenderingContext::TEXTURE_MAG_FILTER,
                WebGl2RenderingContext::LINEAR as i32,
            );
        }
    }

    /// Upload u8 RGBA data to a texture, converting to f32 if using float textures.
    pub fn upload_rgba(
        &self,
        handle: TextureHandle,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        data: &[u8],
    ) -> Result<(), String> {
        let gl = &self.gl;
        let texture = self.uploadable(handle)?;
        let _bound = BoundTexture::bind(gl, texture);

        if self.use_float {
            // Convert a band of rows at a time: the f32 copy is 4x the u8
            // source, which for a large text raster would be over a gigabyte.
            let row_len = w as usize * 4;
            let band_rows = (UPLOAD_BAND_FLOATS / row_len.max(1)).max(1);
            let mut band: Vec<f32> = Vec::with_capacity(band_rows.min(h as usize) * row_len);
            for (i, rows) in data[..row_len * h as usize].chunks(band_rows * row_len).enumerate() {
                band.clear();
                band.extend(rows.iter().map(|&b| b as f32 / 255.0));
                let band_y = y + (i * band_rows) as i32;
                tex_sub_image_2d_f32(gl, x, band_y, w, (rows.len() / row_len) as u32, &band)?;
            }
        } else {
            gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_u8_array(
                WebGl2RenderingContext::TEXTURE_2D,
                0, x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::UNSIGNED_BYTE,
                Some(data),
            ).map_err(|e| format!("tex_sub_image_2d failed: {:?}", e))?;
        }

        Ok(())
    }

    /// Upload f32 RGBA data directly, avoiding u8→f32 conversion for high-bit-depth sources.
    /// When the pool uses RGBA8 textures, clamps and quantizes to u8.
    pub fn upload_rgba_f32(
        &self,
        handle: TextureHandle,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        data: &[f32],
    ) -> Result<(), String> {
        let gl = &self.gl;
        let texture = self.uploadable(handle)?;
        let _bound = BoundTexture::bind(gl, texture);

        if self.use_float {
            tex_sub_image_2d_f32(gl, x, y, w, h, data)?;
        } else {
            // Quantize f32 → u8 for RGBA8 textures
            let u8_data: Vec<u8> = data.iter().map(|&v| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8).collect();
            gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_u8_array(
                WebGl2RenderingContext::TEXTURE_2D,
                0, x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::UNSIGNED_BYTE,
                Some(&u8_data),
            ).map_err(|e| format!("tex_sub_image_2d failed: {:?}", e))?;
        }

        Ok(())
    }

    /// Upload pixels directly from an HtmlCanvasElement, avoiding the
    /// getImageData unpremultiply round-trip. The texture, the canvas and
    /// `w` × `h` must all be one size: the pool's textures have immutable
    /// storage, so the canvas fills the texture and cannot resize it.
    pub fn upload_canvas(
        &self,
        handle: TextureHandle,
        canvas: &crate::gpu::ExternalImage,
        w: u32,
        h: u32,
    ) -> Result<(), String> {
        let gl = &self.gl;
        let texture = self.uploadable(handle)?;
        let (tw, th) = self.get_size(handle).ok_or("Texture not found")?;
        if (tw, th) != (w, h) || (canvas.width(), canvas.height()) != (w, h) {
            return Err(format!(
                "A {}x{} canvas uploaded as {w}x{h} cannot fill a {tw}x{th} texture: all three must be one size",
                canvas.width(),
                canvas.height()
            ));
        }
        if w == 0 || h == 0 {
            return Ok(());
        }
        let _bound = BoundTexture::bind(gl, texture);

        // UNPACK_PREMULTIPLY_ALPHA_WEBGL = false (default) so the browser
        // hands us straight-alpha data matching what upload_rgba provides.
        gl.pixel_storei(WebGl2RenderingContext::UNPACK_FLIP_Y_WEBGL, 0);

        if self.use_float {
            // The browser converts the canvas's 8-bit values to floats.
            gl.tex_sub_image_2d_with_u32_and_u32_and_html_canvas_element(
                WebGl2RenderingContext::TEXTURE_2D,
                0, 0, 0,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::FLOAT,
                canvas,
            ).map_err(|e| format!("tex_sub_image_2d canvas float failed: {:?}", e))?;
        } else {
            gl.tex_sub_image_2d_with_u32_and_u32_and_html_canvas_element(
                WebGl2RenderingContext::TEXTURE_2D,
                0, 0, 0,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::UNSIGNED_BYTE,
                canvas,
            ).map_err(|e| format!("tex_sub_image_2d canvas failed: {:?}", e))?;
        }

        Ok(())
    }

    /// Read pixels from the currently-bound FBO as u16 RGBA.
    /// Preserves 16-bit precision from RGBA16F textures; losslessly
    /// upscales u8 data on RGBA8 textures.
    pub(in crate::gpu) fn read_rgba_u16(
        &self,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
    ) -> Result<Vec<u16>, String> {
        let gl = &self.gl;
        let count = rgba_count(w, h)?;

        if self.use_float {
            // Read GPU → JS Float32Array (lives on the JS heap, not WASM).
            let f32_buf = js_sys::Float32Array::new_with_length(count as u32);
            gl.read_pixels_with_opt_array_buffer_view(
                x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::FLOAT,
                Some(&f32_buf),
            ).map_err(|e| format!("readPixels float failed: {:?}", e))?;
            // Convert f32→u16 in chunks to avoid a full-size f32 copy in WASM.
            // This keeps peak WASM allocation at Vec<u16> (2 bytes/sample)
            // instead of Vec<f32> + Vec<u16> (6 bytes/sample).
            let mut pixels = vec![0u16; count];
            const CHUNK: usize = 65536;
            let mut f32_chunk = vec![0f32; CHUNK];
            let mut offset = 0;
            while offset < count {
                let len = CHUNK.min(count - offset);
                let view = f32_buf.subarray(offset as u32, (offset + len) as u32);
                view.copy_to(&mut f32_chunk[..len]);
                for i in 0..len {
                    pixels[offset + i] = (f32_chunk[i].clamp(0.0, 1.0) * 65535.0 + 0.5) as u16;
                }
                offset += len;
            }
            Ok(pixels)
        } else {
            let mut u8_pixels = vec![0u8; count];
            gl.read_pixels_with_opt_u8_array(
                x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::UNSIGNED_BYTE,
                Some(&mut u8_pixels),
            ).map_err(|e| format!("readPixels failed: {:?}", e))?;
            let pixels: Vec<u16> = u8_pixels
                .iter()
                .map(|&v| (v as u16) << 8 | v as u16)
                .collect();
            Ok(pixels)
        }
    }

    /// Read pixels from the currently-bound FBO as f32 RGBA, unclamped.
    /// Fails on a pool without float textures, whose values are clipped to
    /// 0..1 at 8 bits (`gpu::require_float_pool`). The rows are read a band
    /// at a time into the result, so a JavaScript copy of the whole read is
    /// never held beside it (a 40-megapixel read is 640 MB as f32).
    pub(in crate::gpu) fn read_rgba_f32(&self, x: i32, y: i32, w: u32, h: u32) -> Result<Vec<f32>, String> {
        crate::gpu::require_float_pool(self.use_float, "A float read")?;
        /// About 16 MB of floats a band.
        const BAND_FLOATS: usize = 4 << 20;
        let row = w as usize * 4;
        let mut pixels = vec![0f32; row * h as usize];
        if row == 0 {
            return Ok(pixels);
        }
        let rows_per_band = (BAND_FLOATS / row).max(1);
        for (band, out) in pixels.chunks_mut(rows_per_band * row).enumerate() {
            let rows = out.len() / row;
            let f32_buf = js_sys::Float32Array::new_with_length(out.len() as u32);
            self.gl.read_pixels_with_opt_array_buffer_view(
                x, y + (band * rows_per_band) as i32,
                w as i32, rows as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::FLOAT,
                Some(&f32_buf),
            ).map_err(|e| format!("readPixels float failed: {:?}", e))?;
            f32_buf.copy_to(out);
        }
        Ok(pixels)
    }

    /// Upload u16 RGBA pixel data, converting to the pool's native format.
    pub fn upload_rgba_u16(
        &self,
        handle: TextureHandle,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        data: &[u16],
    ) -> Result<(), String> {
        let gl = &self.gl;
        let texture = self.uploadable(handle)?;
        let _bound = BoundTexture::bind(gl, texture);

        if self.use_float {
            let f32_data: Vec<f32> = data.iter().map(|&v| v as f32 / 65535.0).collect();
            tex_sub_image_2d_f32(gl, x, y, w, h, &f32_data)?;
        } else {
            let u8_data: Vec<u8> = data.iter().map(|&v| (v >> 8) as u8).collect();
            gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_u8_array(
                WebGl2RenderingContext::TEXTURE_2D,
                0, x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::UNSIGNED_BYTE,
                Some(&u8_data),
            ).map_err(|e| format!("tex_sub_image_2d failed: {:?}", e))?;
        }

        Ok(())
    }

    /// Half floats (`lopsy_core::half` bits): on RGBA16F textures handed to
    /// the driver as they are (`HALF_FLOAT`, no conversion, half the bytes
    /// of a float upload); on RGBA8 textures quantized as
    /// `upload_rgba_f32` quantizes. What the RAW band workers and the
    /// decode worker send (review 6.11).
    pub fn upload_rgba_f16(
        &self,
        handle: TextureHandle,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        data: &[u16],
    ) -> Result<(), String> {
        let gl = &self.gl;
        let texture = self.get(handle).ok_or("Texture not found")?;
        if w == 0 || h == 0 {
            return Ok(());
        }
        let values = w as usize * h as usize * 4;
        if data.len() < values {
            return Err(format!("upload of {w}x{h} was given {} values", data.len()));
        }
        let _bound = BoundTexture::bind(gl, texture);

        if self.use_float {
            // SAFETY: `view` is consumed by the GL call below before any
            // allocation can occur — wasm memory cannot be relocated.
            let view = unsafe { js_sys::Uint16Array::view(&data[..values]) };
            gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_array_buffer_view_and_src_offset(
                WebGl2RenderingContext::TEXTURE_2D,
                0, x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::HALF_FLOAT,
                &view,
                0,
            ).map_err(|e| format!("tex_sub_image_2d half float failed: {:?}", e))?;
        } else {
            let u8_data: Vec<u8> = data[..values]
                .iter()
                .map(|&half| (lopsy_core::half::f16_to_f32(half).clamp(0.0, 1.0) * 255.0 + 0.5) as u8)
                .collect();
            gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_opt_u8_array(
                WebGl2RenderingContext::TEXTURE_2D,
                0, x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::UNSIGNED_BYTE,
                Some(&u8_data),
            ).map_err(|e| format!("tex_sub_image_2d failed: {:?}", e))?;
        }

        Ok(())
    }

    /// Read pixels from the currently-bound FBO as u8 RGBA.
    /// Handles float→u8 conversion when using RGBA16F textures.
    pub(in crate::gpu) fn read_rgba(
        &self,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
    ) -> Result<Vec<u8>, String> {
        let gl = &self.gl;
        let count = rgba_count(w, h)?;

        if self.use_float {
            let f32_buf = js_sys::Float32Array::new_with_length(count as u32);
            gl.read_pixels_with_opt_array_buffer_view(
                x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::FLOAT,
                Some(&f32_buf),
            ).map_err(|e| format!("readPixels float failed: {:?}", e))?;
            let mut f32_data = vec![0f32; count];
            f32_buf.copy_to(&mut f32_data);
            let pixels: Vec<u8> = f32_data
                .iter()
                .map(|&v| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8)
                .collect();
            Ok(pixels)
        } else {
            let mut pixels = vec![0u8; count];
            gl.read_pixels_with_opt_u8_array(
                x, y,
                w as i32, h as i32,
                WebGl2RenderingContext::RGBA,
                WebGl2RenderingContext::UNSIGNED_BYTE,
                Some(&mut pixels),
            ).map_err(|e| format!("readPixels failed: {:?}", e))?;
            Ok(pixels)
        }
    }
}

/// Scoped wrapper around `tex_sub_image_2d` for f32 data.
/// `Float32Array::view` returns a borrow into wasm linear memory; keeping
/// the view's lifetime bounded by a single function body means no
/// intervening allocation can relocate the underlying buffer between view
/// creation and the GL call. Extracting the helper makes the safety
/// guarantee structural rather than commented-only.
fn tex_sub_image_2d_f32(
    gl: &WebGl2RenderingContext,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    data: &[f32],
) -> Result<(), String> {
    // SAFETY: `view` is consumed by the GL call within this function body
    // before any allocation can occur — wasm memory cannot be relocated.
    let view = unsafe { js_sys::Float32Array::view(data) };
    gl.tex_sub_image_2d_with_i32_and_i32_and_u32_and_type_and_array_buffer_view_and_src_offset(
        WebGl2RenderingContext::TEXTURE_2D,
        0, x, y,
        w as i32, h as i32,
        WebGl2RenderingContext::RGBA,
        WebGl2RenderingContext::FLOAT,
        &view,
        0,
    ).map_err(|e| format!("tex_sub_image_2d float failed: {:?}", e))
}

/// A released handle's slot goes straight back into the pool, so the next
/// same-sized `acquire` hands the same texture to a new owner. Anything still
/// holding the old handle then reads or clobbers the new owner's pixels — a
/// silent, history-dependent corruption. Dev builds log it as a console error,
/// which fails any e2e test that hits it.
#[cfg(debug_assertions)]
fn report_misuse(what: &str, handle: TextureHandle) {
    crate::host::log(crate::host::LogLevel::Error, &format!("[texture-pool] handle {handle:?} {what}"));
}

#[cfg(not(debug_assertions))]
fn report_misuse(_what: &str, _handle: TextureHandle) {}
