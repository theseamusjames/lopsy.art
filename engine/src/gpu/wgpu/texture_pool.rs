use std::cell::Cell;

use lopsy_core::half::f32_to_f16;

use crate::gpu::pool_policy::{self, FreeTexture};
use crate::gpu::Channels;
pub use crate::gpu::TextureHandle;

/// A pooled texture of four channels is `rgba16float`; of fewer,
/// `rg16float` or `r16float` ([`format`]). WebGPU guarantees each can be
/// rendered to, blended and filtered.
pub(in crate::gpu) const FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
const BYTES_PER_TEXEL: u32 = 8;

/// The texture format of a pooled texture of `channels`.
fn format(channels: Channels) -> wgpu::TextureFormat {
    match channels {
        Channels::Rgba => FORMAT,
        Channels::Rg => wgpu::TextureFormat::Rg16Float,
        Channels::R => wgpu::TextureFormat::R16Float,
    }
}

/// Values per `write_texture` call (32 MB of half floats): an upload is
/// converted, or for half floats copied, a band at a time.
const UPLOAD_BAND_VALUES: usize = 4 * 1024 * 1024;

/// How a texture is sampled. WebGL keeps this on the texture; here the
/// pool remembers it and a pass picks the matching sampler.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
struct Sampling {
    is_nearest: bool,
    is_repeat: bool,
}

struct TextureEntry {
    texture: wgpu::Texture,
    view: wgpu::TextureView,
    width: u32,
    height: u32,
    channels: Channels,
    in_use: bool,
    /// The pool's release count when it was last released (`pool_policy`).
    released: u64,
    sampling: Cell<Sampling>,
    /// Reused and not yet cleared: the first render pass that draws into
    /// it clears it as it begins (`LoadOp::Clear`), and anything else that
    /// touches it (a read, an upload, a copy, a pass sampling it) clears it
    /// first ([`TexturePool::flush`]). A reused texture is usually drawn
    /// over at once, so this saves a submit of its own.
    clear_pending: Cell<bool>,
}

pub struct TexturePool {
    /// `None` slots are tombstones for deleted textures. Handles index into
    /// this vector, so entries are replaced in place and never shifted.
    entries: Vec<Option<TextureEntry>>,
    /// Each slot's generation (`TextureHandle`), bumped by every acquire of
    /// it; kept through a tombstone so a handle to a deleted texture stays
    /// stale once its slot is used again.
    generations: Vec<u32>,
    /// Misuses of a handle seen so far ([`Self::misuse_count`]).
    misuses: Cell<u32>,
    /// Releases so far: each release stamps its entry with the next value.
    release_count: u64,
    max_size: u32,
    device: wgpu::Device,
    queue: wgpu::Queue,
    /// Indexed by [`sampler_index`].
    samplers: [wgpu::Sampler; 4],
    /// `byte / 255` as a half float, for 8-bit uploads.
    half_from_byte: [u16; 256],
}

fn sampler_index(sampling: Sampling) -> usize {
    sampling.is_nearest as usize | (sampling.is_repeat as usize) << 1
}

fn make_sampler(device: &wgpu::Device, sampling: Sampling) -> wgpu::Sampler {
    let filter = if sampling.is_nearest { wgpu::FilterMode::Nearest } else { wgpu::FilterMode::Linear };
    let wrap = if sampling.is_repeat { wgpu::AddressMode::Repeat } else { wgpu::AddressMode::ClampToEdge };
    device.create_sampler(&wgpu::SamplerDescriptor {
        address_mode_u: wrap,
        address_mode_v: wrap,
        mag_filter: filter,
        min_filter: filter,
        ..Default::default()
    })
}

impl TexturePool {
    pub(in crate::gpu) fn new(device: &wgpu::Device, queue: &wgpu::Queue, max_size: u32) -> Self {
        let sampler = |is_nearest, is_repeat| make_sampler(device, Sampling { is_nearest, is_repeat });
        Self {
            entries: Vec::new(),
            generations: Vec::new(),
            misuses: Cell::new(0),
            release_count: 0,
            max_size,
            device: device.clone(),
            queue: queue.clone(),
            samplers: [sampler(false, false), sampler(true, false), sampler(false, true), sampler(true, true)],
            half_from_byte: std::array::from_fn(|byte| f32_to_f16(byte as f32 / 255.0)),
        }
    }

    pub fn max_size(&self) -> u32 {
        self.max_size
    }

    pub fn use_float(&self) -> bool {
        true
    }

    pub fn destroy(&mut self) {
        for entry in self.entries.drain(..).flatten() {
            entry.texture.destroy();
        }
    }

    /// Total live (non-tombstone) entry count. Test / e2e helper.
    pub fn live_entry_count(&self) -> usize {
        self.entries.iter().filter(|e| e.is_some()).count()
    }

    /// Free-entry count across all sizes. Test / e2e helper.
    pub fn free_entry_count(&self) -> usize {
        self.entries.iter().flatten().filter(|e| !e.in_use).count()
    }

    /// A transparent `width` by `height` texture of four channels: a free
    /// one of that size if the pool holds one, a new one otherwise. A
    /// reused texture keeps the filter and wrap its last user set, as a
    /// WebGL texture does.
    pub fn acquire(&mut self, width: u32, height: u32) -> Result<TextureHandle, String> {
        self.acquire_channels(width, height, Channels::Rgba)
    }

    /// As [`Self::acquire`], with `channels` channels ([`Channels`]). Only
    /// a four-channel texture can be uploaded to or read back.
    pub fn acquire_channels(&mut self, width: u32, height: u32, channels: Channels) -> Result<TextureHandle, String> {
        if width > self.max_size || height > self.max_size {
            return Err(format!("texture {width}x{height} exceeds the GPU limit of {}", self.max_size));
        }
        self.evict_excess_free_entries();

        let free = self.entries.iter().position(|slot| {
            slot.as_ref().is_some_and(|entry| !entry.in_use && (entry.width, entry.height, entry.channels) == (width, height, channels))
        });
        if let Some(index) = free {
            if let Some(entry) = self.entries[index].as_mut() {
                entry.in_use = true;
                entry.clear_pending.set(true);
            }
            return Ok(self.hand_out(index));
        }

        // A zero-sized texture is not allowed; the engine's sizes are the
        // ones it recorded, so only the allocation is padded.
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width: width.max(1), height: height.max(1), depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: format(channels),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC
                | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        // A new texture starts transparent: nothing to clear.
        let entry = Some(TextureEntry {
            texture,
            view,
            width,
            height,
            channels,
            in_use: true,
            released: 0,
            sampling: Cell::default(),
            clear_pending: Cell::new(false),
        });
        let index = match self.entries.iter().position(Option::is_none) {
            Some(index) => {
                self.entries[index] = entry;
                index
            }
            None => {
                self.entries.push(entry);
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

    /// Return a texture to the pool. Excess free entries are destroyed at
    /// the start of the next `acquire` (`pool_policy`).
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

    /// Destroy an in-use texture outright instead of returning it to the
    /// pool, for one-off sizes that will never be acquired again: frees it
    /// now, where `release` would keep it until the pool's bound on free
    /// texels reached it.
    pub fn delete(&mut self, handle: TextureHandle) {
        if !self.is_current(handle) {
            self.misuse("deleted after its slot was reused", handle);
            return;
        }
        let Some(entry) = self.entries.get_mut(handle.index()).and_then(Option::take) else { return };
        if !entry.in_use {
            self.misuse("deleted after release", handle);
        }
        entry.texture.destroy();
    }

    /// Destroy the free entries `pool_policy` says to: above two of a size,
    /// and the least recently released while free texels exceed
    /// `max(FREE_FLOOR_TEXELS, texels in use)`. Free memory is therefore
    /// bounded by what is in use, however many sizes have been seen.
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
            if let Some(entry) = self.entries[index].take() {
                entry.texture.destroy();
            }
        }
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

    /// Whether `handle` names a live texture. Unlike [`Self::get`] it never
    /// makes a pending clear, so an existence check costs nothing on the
    /// GPU: the pass that then writes the texture makes the clear, or skips
    /// it when it writes every texel (#2009).
    pub fn contains(&self, handle: TextureHandle) -> bool {
        let Some(entry) = self.entry(handle) else { return false };
        if !entry.in_use {
            self.misuse("read after release", handle);
        }
        true
    }

    /// [`Self::contains`] as an `Option`, for `?` and `ok_or`.
    pub fn live(&self, handle: TextureHandle) -> Option<()> {
        self.contains(handle).then_some(())
    }

    /// The texture, cleared first if a clear is pending: what is read,
    /// copied or uploaded through it sees the texture as `acquire` promised.
    pub fn get(&self, handle: TextureHandle) -> Option<&wgpu::Texture> {
        let entry = self.entry(handle)?;
        if !entry.in_use {
            self.misuse("read after release", handle);
        }
        self.flush(entry);
        Some(&entry.texture)
    }

    pub fn get_size(&self, handle: TextureHandle) -> Option<(u32, u32)> {
        self.entry(handle).map(|e| (e.width, e.height))
    }

    /// The view a pass samples, cleared first if a clear is pending.
    pub(in crate::gpu) fn view(&self, handle: TextureHandle) -> Option<&wgpu::TextureView> {
        let entry = self.entry(handle)?;
        self.flush(entry);
        Some(&entry.view)
    }

    /// The texture and view a render pass draws into, and whether a clear
    /// was pending, which the pass then does as it begins. The pending
    /// clear is the caller's from here.
    pub(in crate::gpu) fn target(&self, handle: TextureHandle) -> Option<(&wgpu::Texture, &wgpu::TextureView, bool)> {
        let entry = self.entry(handle)?;
        Some((&entry.texture, &entry.view, entry.clear_pending.replace(false)))
    }

    /// `entry`'s pending clear, done now.
    fn flush(&self, entry: &TextureEntry) {
        if entry.clear_pending.replace(false) {
            clear(&self.device, &self.queue, &entry.view);
        }
    }

    /// The sampler that reads `handle` the way its filter and wrap say.
    pub(in crate::gpu) fn sampler(&self, handle: TextureHandle) -> &wgpu::Sampler {
        let sampling = self.entry(handle).map(|e| e.sampling.get()).unwrap_or_default();
        &self.samplers[sampler_index(sampling)]
    }

    /// A sampler for a texture the pool does not hold: nearest, clamped.
    pub(in crate::gpu) fn nearest_sampler(&self) -> &wgpu::Sampler {
        &self.samplers[sampler_index(Sampling { is_nearest: true, is_repeat: false })]
    }

    fn update_sampling(&self, handle: TextureHandle, change: impl FnOnce(&mut Sampling)) {
        if let Some(entry) = self.entry(handle) {
            let mut sampling = entry.sampling.get();
            change(&mut sampling);
            entry.sampling.set(sampling);
        }
    }

    pub fn set_nearest_filter(&self, handle: TextureHandle) {
        self.update_sampling(handle, |s| s.is_nearest = true);
    }

    pub fn set_linear_filter(&self, handle: TextureHandle) {
        self.update_sampling(handle, |s| s.is_nearest = false);
    }

    pub fn set_repeat_wrap(&self, handle: TextureHandle) {
        self.update_sampling(handle, |s| s.is_repeat = true);
    }

    pub fn set_clamp_wrap(&self, handle: TextureHandle) {
        self.update_sampling(handle, |s| s.is_repeat = false);
    }

    pub fn upload_rgba(&self, handle: TextureHandle, x: i32, y: i32, w: u32, h: u32, data: &[u8]) -> Result<(), String> {
        let lut = &self.half_from_byte;
        self.upload_as_halves(handle, x, y, w, h, data, |byte| lut[byte as usize])
    }

    pub fn upload_rgba_f32(&self, handle: TextureHandle, x: i32, y: i32, w: u32, h: u32, data: &[f32]) -> Result<(), String> {
        self.upload_as_halves(handle, x, y, w, h, data, f32_to_f16)
    }

    pub fn upload_rgba_u16(&self, handle: TextureHandle, x: i32, y: i32, w: u32, h: u32, data: &[u16]) -> Result<(), String> {
        self.upload_as_halves(handle, x, y, w, h, data, |v| f32_to_f16(v as f32 / 65535.0))
    }

    /// Half floats (`lopsy_core::half` bits), which the texture stores as
    /// they are: copied, not converted. What the RAW band workers and the
    /// decode worker send (review 6.11).
    pub fn upload_rgba_f16(&self, handle: TextureHandle, x: i32, y: i32, w: u32, h: u32, data: &[u16]) -> Result<(), String> {
        self.upload_as_halves(handle, x, y, w, h, data, |half| half)
    }

    /// Write `w` by `h` RGBA texels at `(x, y)`, converting each value to
    /// the half float the texture stores (`to_half`; the identity for half
    /// floats). Large uploads go up in bands so the converted copy stays
    /// small.
    fn upload_as_halves<T: Copy>(
        &self,
        handle: TextureHandle,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        data: &[T],
        to_half: impl Fn(T) -> u16,
    ) -> Result<(), String> {
        let entry = self.entry(handle).ok_or("Texture not found")?;
        if entry.channels != Channels::Rgba {
            return Err("only a four-channel texture can be uploaded to".to_string());
        }
        // An upload may cover part of it: the rest must be cleared first.
        self.flush(entry);
        if w == 0 || h == 0 {
            return Ok(());
        }
        let row_values = w as usize * 4;
        if data.len() < row_values * h as usize {
            return Err(format!("upload of {w}x{h} was given {} values", data.len()));
        }
        let fits = x >= 0 && y >= 0 && x as u32 + w <= entry.texture.width() && y as u32 + h <= entry.texture.height();
        if !fits {
            return Err(format!("upload of {w}x{h} at ({x}, {y}) does not fit a {}x{} texture", entry.width, entry.height));
        }

        let band_rows = (UPLOAD_BAND_VALUES / row_values).max(1);
        let mut band: Vec<u8> = Vec::with_capacity(band_rows.min(h as usize) * row_values * 2);
        for (i, rows) in data[..row_values * h as usize].chunks(band_rows * row_values).enumerate() {
            band.clear();
            band.extend(rows.iter().flat_map(|&value| to_half(value).to_le_bytes()));
            self.queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &entry.texture,
                    mip_level: 0,
                    origin: wgpu::Origin3d { x: x as u32, y: y as u32 + (i * band_rows) as u32, z: 0 },
                    aspect: wgpu::TextureAspect::All,
                },
                &band,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(w * BYTES_PER_TEXEL), rows_per_image: None },
                wgpu::Extent3d { width: w, height: (rows.len() / row_values) as u32, depth_or_array_layers: 1 },
            );
        }
        Ok(())
    }

    /// Fill the texture from a canvas, top row first and not premultiplied,
    /// as the WebGL upload does.
    #[cfg(target_arch = "wasm32")]
    pub fn upload_canvas(&self, handle: TextureHandle, canvas: &crate::gpu::ExternalImage, _w: u32, _h: u32) -> Result<(), String> {
        let entry = self.entry(handle).ok_or("Texture not found")?;
        // An upload may cover part of it: the rest must be cleared first.
        self.flush(entry);
        let width = canvas.width().min(entry.texture.width());
        let height = canvas.height().min(entry.texture.height());
        if width == 0 || height == 0 {
            return Ok(());
        }
        self.queue.copy_external_image_to_texture(
            &wgpu::CopyExternalImageSourceInfo {
                source: wgpu::ExternalImageSource::HTMLCanvasElement(canvas.clone()),
                origin: wgpu::Origin2d::ZERO,
                flip_y: false,
            },
            wgpu::CopyExternalImageDestInfo {
                texture: &entry.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
                color_space: wgpu::PredefinedColorSpace::Srgb,
                premultiplied_alpha: false,
            },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        Ok(())
    }

    /// A canvas exists only in the browser.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn upload_canvas(&self, _handle: TextureHandle, _canvas: &crate::gpu::ExternalImage, _w: u32, _h: u32) -> Result<(), String> {
        Err("A canvas can only be uploaded in the browser".into())
    }
}

/// Make `view`'s texture transparent.
fn clear(device: &wgpu::Device, queue: &wgpu::Queue, view: &wgpu::TextureView) {
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: None,
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view,
            depth_slice: None,
            resolve_target: None,
            ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store },
        })],
        depth_stencil_attachment: None,
        timestamp_writes: None,
        occlusion_query_set: None,
        multiview_mask: None,
    });
    queue.submit([encoder.finish()]);
}

#[cfg(debug_assertions)]
fn report_misuse(what: &str, handle: TextureHandle) {
    crate::host::log(crate::host::LogLevel::Error, &format!("[texture-pool] handle {handle:?} {what}"));
}

#[cfg(not(debug_assertions))]
fn report_misuse(_what: &str, _handle: TextureHandle) {}
