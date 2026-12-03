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
