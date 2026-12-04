//! The engine's GPU layer. Feature code draws through [`pass`] and
//! allocates through the pools; which graphics API that reaches is the
//! backend's business.

pub mod loss;
pub mod params;
pub mod pass;
/// Which free textures the pools keep, shared by both backends.
mod pool_policy;
pub mod read;
pub mod shader;
pub mod uniforms;

// One backend is compiled in, chosen by the `wgpu` cargo feature, so no
// type or signature in the engine carries a backend parameter.
#[cfg_attr(not(feature = "wgpu"), path = "webgl/mod.rs")]
#[cfg_attr(feature = "wgpu", path = "wgpu/mod.rs")]
mod backend;

pub use backend::{context, framebuffer, texture_pool, ExternalImage};

/// What a pending task is waiting for, for the host that resumes it (see
/// `task`).
#[cfg(any(not(feature = "wgpu"), target_arch = "wasm32"))]
pub use backend::read::take_waiting_on;

/// Run a command whose reads may answer later on WebGL too (see
/// `webgl/read.rs`). Every wgpu read answers later already.
pub use backend::read::deferred;

/// A pooled texture: its slot in the pool, and the slot's generation when
/// the pool handed it out. Every acquire of a slot, a reused texture's
/// included, gives it a new generation, so a copy of a handle kept after
/// its release names nothing once the slot has a new owner: the pool
/// answers `None` for it, counts a misuse ([`texture_pool::TexturePool::misuse_count`])
/// and a pass that binds it does not draw, where an index alone named the
/// new owner's pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct TextureHandle {
    index: u32,
    generation: u32,
}

impl TextureHandle {
    /// A handle no pool hands out (generations start at 1), for state that
    /// must hold a handle while it holds no texture.
    pub const NONE: TextureHandle = TextureHandle { index: u32::MAX, generation: 0 };

    pub(in crate::gpu) fn new(index: usize, generation: u32) -> Self {
        TextureHandle { index: index as u32, generation }
    }

    pub(in crate::gpu) fn index(self) -> usize {
        self.index as usize
    }

    pub(in crate::gpu) fn generation(self) -> u32 {
        self.generation
    }

    /// A handle with this slot and generation, for keys in unit tests.
    #[cfg(test)]
    pub(crate) fn for_test(index: usize) -> Self {
        TextureHandle { index: index as u32, generation: 1 }
    }
}

/// A pooled texture that state keeps from one call to the next (a mask, an
/// atlas, a cache): not `Copy`, so it goes back to the pool once, by
/// [`OwnedTexture::release`] or [`OwnedTexture::delete`], which take it.
/// Passes take its [`OwnedTexture::handle`], a copy that is stale once the
/// texture is given back.
#[derive(Debug, PartialEq, Eq)]
#[must_use = "a kept texture goes back to the pool by `release` or `delete`"]
pub struct OwnedTexture(TextureHandle);

impl OwnedTexture {
    /// A texture of `width` × `height` and `channels`, from `pool`.
    pub fn acquire(pool: &mut texture_pool::TexturePool, width: u32, height: u32, channels: Channels) -> Result<Self, String> {
        pool.acquire_channels(width, height, channels).map(OwnedTexture)
    }

    pub fn handle(&self) -> TextureHandle {
        self.0
    }

    /// Back to the pool, for reuse at its size.
    pub fn release(self, pool: &mut texture_pool::TexturePool) {
        pool.release(self.0);
    }

    /// Freed now, for a size nothing will ask for again.
    pub fn delete(self, pool: &mut texture_pool::TexturePool) {
        pool.delete(self.0);
    }
}

/// `f` run with `N` pooled textures of `sizes` (width, height, channels),
/// each released when `f` returns, whatever it returns: the scratch
/// textures of a stage without an unwind of its own on every path. When an
/// acquire fails, those already acquired go back and `f` is not run. `pool`
/// finds the pool in `owner` (the engine), which `f` gets back whole.
pub fn with_textures<E, T, const N: usize>(
    owner: &mut E,
    pool: fn(&mut E) -> &mut texture_pool::TexturePool,
    sizes: [(u32, u32, Channels); N],
    f: impl FnOnce(&mut E, [TextureHandle; N]) -> Result<T, String>,
) -> Result<T, String> {
    let mut handles = [TextureHandle::NONE; N];
    for (i, &(width, height, channels)) in sizes.iter().enumerate() {
        match pool(owner).acquire_channels(width, height, channels) {
            Ok(handle) => handles[i] = handle,
            Err(e) => {
                for &handle in &handles[..i] {
                    pool(owner).release(handle);
                }
                return Err(e);
            }
        }
    }
    let result = f(owner, handles);
    for handle in handles {
        pool(owner).release(handle);
    }
    result
}

/// The marks of work handed to the GPU that a host is waiting on
/// (`GpuContext::mark_work`), each by its id: what the backend keeps to
/// tell when that work is done (a WebGL fence, a flag WebGPU's queue sets).
/// A host holds one or two at a time, so a list is enough.
pub(in crate::gpu) struct WorkMarks<T> {
    next: u32,
    pending: Vec<(u32, T)>,
}

impl<T> Default for WorkMarks<T> {
    fn default() -> Self {
        WorkMarks { next: 0, pending: Vec::new() }
    }
}

impl<T> WorkMarks<T> {
    /// `mark` kept under a new id, never 0 (which says "no mark").
    pub(in crate::gpu) fn insert(&mut self, mark: T) -> u32 {
        self.next = self.next.wrapping_add(1).max(1);
        self.pending.push((self.next, mark));
        self.next
    }

    pub(in crate::gpu) fn get(&self, id: u32) -> Option<&T> {
        self.pending.iter().find(|(i, _)| *i == id).map(|(_, mark)| mark)
    }

    pub(in crate::gpu) fn remove(&mut self, id: u32) -> Option<T> {
        let at = self.pending.iter().position(|(i, _)| *i == id)?;
        Some(self.pending.swap_remove(at).1)
    }
}

/// How many channels a pooled texture holds. Most hold four; a pass that
/// writes only one or two values asks for fewer (sharpening's blurred
/// luminance, the detail statistics and their blurs), which is a half or a
/// quarter of the memory and of what every read of it fetches. Sampled, a
/// texture with fewer channels reads 0 in the missing colour channels and
/// 1 in alpha; a pass that writes four values into it keeps the first ones.
/// A GPU that cannot draw into one- and two-channel float textures, and an
/// 8-bit pool, gives four channels whatever is asked: a pass reads the
/// first channels, which hold the same values either way.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum Channels {
    #[default]
    Rgba,
    Rg,
    R,
}

impl Channels {
    pub const fn count(self) -> u32 {
        match self {
            Channels::Rgba => 4,
            Channels::Rg => 2,
            Channels::R => 1,
        }
    }
}

/// Whether a pool of `use_float` textures can hold unclamped linear data:
/// an error naming `what` for an 8-bit pool (WebGL without
/// `EXT_color_buffer_float`), which clips every value to 0..1 in 1/255
/// steps. The develop working space and the float reads check it, so a
/// file is never written from such values.
pub fn require_float_pool(use_float: bool, what: &str) -> Result<(), String> {
    if use_float {
        Ok(())
    } else {
        Err(format!("{what} needs float textures, which this GPU cannot render to"))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn an_8bit_pool_is_refused_by_name() {
        assert_eq!(super::require_float_pool(true, "x"), Ok(()));
        let e = super::require_float_pool(false, "The develop working space").unwrap_err();
        assert!(e.starts_with("The develop working space needs float textures"), "{e}");
    }
}
