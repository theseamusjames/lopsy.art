//! Defringe (stage 2f): the GPU side of `lopsy_core::defringe`, whose
//! module notes give the method. It runs on the scene linear composite
//! after noise reduction and before haze and the tone pass
//! (`compositor::scene_stages`), with the working space only.
//!
//! The passes: the guide (`defringe_guide.wgsl`: log luminance and each
//! band's fringe weight) into one pooled texture; the window across
//! (`defringe_window.wgsl`) into a second; the window down back into the
//! first, the guide being needed no more; then the correction
//! (`defringe_apply.wgsl`) from the composite and the windows into scratch
//! A, copied back over the composite. Two document-size pooled textures,
//! both returned on every path. Every read is `textureLoad` at an integer
//! texel, clamped to the image, and nothing depends on a pixel's place, so
//! a tile with [`lopsy_core::defringe::reach`] pixels of apron equals the
//! whole bit for bit.

use lopsy_core::defringe::{self, DefringeSettings};
use lopsy_core::look::oklab_matrices;
use lopsy_core::working_space::{luma, Gamut};

use super::detail::{log_error, scratch_to_composite};
use super::tone::mat3;
use crate::engine::EngineInner;
use crate::gpu::params::develop::{DefringeApplyParams, DefringeGuideParams, DefringeWindowParams};
use crate::gpu::pass::{Blend, Target};
use crate::gpu::texture_pool::TextureHandle;

/// Whether the stage draws: the working space on and either amount above 0.
pub fn draws(engine: &EngineInner) -> bool {
    engine.working_space.is_some() && engine.defringe.is_some_and(|s| s.draws())
}

/// Defringe over the composite, when it draws.
pub fn apply(engine: &mut EngineInner) {
    if !draws(engine) {
        return;
    }
    let Some(s) = engine.defringe else { return };
    if let Err(e) = run(engine, &s) {
        log_error("Defringe", &e);
    }
}

fn run(engine: &mut EngineInner, s: &DefringeSettings) -> Result<(), String> {
    let (w, h) = (engine.doc_width, engine.doc_height);
    let first = engine.texture_pool.acquire(w, h)?;
    let second = match engine.texture_pool.acquire(w, h) {
        Ok(t) => t,
        Err(e) => {
            engine.texture_pool.release(first);
            return Err(e);
        }
    };
    let result = passes(engine, s, first, second);
    engine.texture_pool.release(first);
    engine.texture_pool.release(second);
    result
}

fn drawn(is_drawn: bool, what: &str) -> Result<(), String> {
    if is_drawn { Ok(()) } else { Err(format!("{what} did not draw")) }
}

/// What the guide and the correction share: the bands, their directions
/// and the chroma gate.
struct Bands {
    purple: [f32; 4],
    green: [f32; 4],
    directions: [f32; 4],
    gate: [f32; 4],
}

fn bands(s: &DefringeSettings) -> Bands {
    let (p, g) = (s.purple.direction(), s.green.direction());
    Bands {
        purple: s.purple.uniform(),
        green: s.green.uniform(),
        directions: [p[0], p[1], g[0], g[1]],
        gate: [defringe::SAT_LO, defringe::SAT_HI, defringe::L_FLOOR, 0.0],
    }
}

/// Every pass, with `a` and `b` the two pooled textures.
fn passes(engine: &EngineInner, s: &DefringeSettings, a: TextureHandle, b: TextureHandle) -> Result<(), String> {
    let (w, h) = (engine.doc_width as i32, engine.doc_height as i32);
    let m = oklab_matrices();
    let bands = bands(s);

    let guide = engine.shaders.defringe_guide()?;
    let params = DefringeGuideParams {
        luma: luma(Gamut::Rec2020),
        log_floor: defringe::LOG_FLOOR,
        lms_from_rgb: mat3(m.lms_from_rgb),
        lab_from_lms: mat3(m.lab_from_lms),
        purple: bands.purple,
        green: bands.green,
        directions: bands.directions,
        gate: bands.gate,
    };
    let is_drawn = engine
        .pass(&guide, params)
        .texture("u_tex", engine.composite_texture)
        .blend(Blend::Off)
        .viewport(0, 0, w, h)
        .draw(Target::Texture(a));
    engine.gpu().unbind_textures(1);
    drawn(is_drawn, "the guide")?;

    let window = engine.shaders.defringe_window()?;
    for (axis, src, dst) in [(0, a, b), (1, b, a)] {
        let params = DefringeWindowParams { axis, edge_radius: s.edge_radius() as i32, share_radius: s.share_radius() as i32 };
        let is_drawn = engine
            .pass(&window, params)
            .texture("u_tex", src)
            .blend(Blend::Off)
            .viewport(0, 0, w, h)
            .draw(Target::Texture(dst));
        engine.gpu().unbind_textures(1);
        drawn(is_drawn, "a window")?;
    }

    let apply = engine.shaders.defringe_apply()?;
    let params = DefringeApplyParams {
        lms_from_rgb: mat3(m.lms_from_rgb),
        lab_from_lms: mat3(m.lab_from_lms),
        rgb_from_lms: mat3(m.rgb_from_lms),
        lms_from_lab: mat3(m.lms_from_lab),
        purple: bands.purple,
        green: bands.green,
        directions: bands.directions,
        gate: bands.gate,
        edge: [defringe::EDGE_LO, defringe::EDGE_HI, defringe::SHARE_LO, defringe::SHARE_HI],
        pull: [defringe::PULL, defringe::NEIGHBOUR_FULL],
        edge_radius: s.edge_radius() as i32,
    };
    let is_drawn = engine
        .pass(&apply, params)
        .texture("u_tex", engine.composite_texture)
        .texture("u_window", a)
        .blend(Blend::Off)
        .viewport(0, 0, w, h)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    engine.gpu().unbind_textures(2);
    drawn(is_drawn, "the correction")?;
    scratch_to_composite(engine);
    Ok(())
}
