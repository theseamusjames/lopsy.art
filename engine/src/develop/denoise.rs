//! The document's noise reduction with the working space (stage 2n): the
//! GPU side of `lopsy_core::denoise`, whose module notes give the method,
//! the noise model and what each slider does. It runs on the scene linear
//! composite before haze and the tone pass (`compositor::scene_stages`),
//! with no display encoding round it. Without the working space, and for an
//! area's layer, noise reduction is [`super::detail::apply_noise_reduction`].
//!
//! The passes: the guide (`denoise_guide.wgsl`) into one pooled texture;
//! the first level (`denoise_first_level.wgsl`) from the composite and the
//! guide into a second; then each later level (`denoise_level.wgsl`)
//! ping-pongs between the two, the guide's texture being free after the
//! first; then the finish (`denoise_finish.wgsl`) from the composite and
//! the last level into scratch A, copied back over the composite, the
//! smoothed chroma scaled to follow each pixel's luminance. At most
//! two document-size pooled textures are held at once, and both go back to
//! the pool on every path. Every read is `textureLoad` at an integer texel,
//! clamped to the image, so a tile with [`lopsy_core::denoise::reach`]
//! pixels of apron equals the whole bit for bit.

use lopsy_core::denoise::{self, DenoiseModel, Level, Strengths};
use lopsy_core::detail::DetailSettings;
use lopsy_core::working_space::{luma, Gamut};

use super::detail::{log_error, scratch_to_composite};
use super::tone::mat3;
use crate::engine::EngineInner;
use crate::gpu::params::develop::{DenoiseFinishParams, DenoiseGuideParams, DenoiseLevelParams};
use crate::gpu::pass::{Blend, Target};
use crate::gpu::texture_pool::TextureHandle;

/// The noise model of the document for `s`: its RAW develop settings'
/// profile and matrix when it has them, the nominal profile in working RGB
/// otherwise (`denoise::document_model`). The stage and the tile apron
/// (`develop::tile::apron`) both build it here.
pub fn document_model(engine: &EngineInner, s: &DetailSettings) -> DenoiseModel {
    denoise::document_model(engine.raw_develop.as_ref().map(|r| &r.settings), s.pixel_scale)
}

/// Noise reduction over the composite, when the document's detail settings
/// reduce noise and the model keeps a level. With the working space only.
pub fn apply(engine: &mut EngineInner) {
    let Some(s) = engine.detail.filter(DetailSettings::reduces_noise) else { return };
    if let Err(e) = run(engine, &s) {
        log_error("Noise reduction", &e);
    }
}

fn run(engine: &mut EngineInner, s: &DetailSettings) -> Result<(), String> {
    let model = document_model(engine, s);
    if model.levels.is_empty() {
        return Ok(());
    }
    let (w, h) = (engine.doc_width, engine.doc_height);
    let first = engine.texture_pool.acquire(w, h)?;
    let second = match engine.texture_pool.acquire(w, h) {
        Ok(t) => t,
        Err(e) => {
            engine.texture_pool.release(first);
            return Err(e);
        }
    };
    let result = passes(engine, s, &model, first, second);
    engine.texture_pool.release(first);
    engine.texture_pool.release(second);
    result
}

fn drawn(is_drawn: bool, what: &str) -> Result<(), String> {
    if is_drawn { Ok(()) } else { Err(format!("{what} did not draw")) }
}

/// Every pass, with `a` and `b` the two pooled textures.
fn passes(engine: &EngineInner, s: &DetailSettings, model: &DenoiseModel, a: TextureHandle, b: TextureHandle) -> Result<(), String> {
    let (w, h) = (engine.doc_width as i32, engine.doc_height as i32);
    let weights = luma(Gamut::Rec2020);
    let st = denoise::strengths(s);
    let camera = mat3(denoise::ycc_to_camera(model));

    let guide = engine.shaders.denoise_guide()?;
    let is_drawn = engine
        .pass(&guide, DenoiseGuideParams { luma: weights })
        .texture("u_tex", engine.composite_texture)
        .blend(Blend::Off)
        .viewport(0, 0, w, h)
        .draw(Target::Texture(a));
    engine.gpu().unbind_textures(1);
    drawn(is_drawn, "the guide")?;

    let level_params = |level: &Level| level_params(level, model, &st, camera, weights);
    let program = engine.shaders.denoise_first_level()?;
    let is_drawn = engine
        .pass(&program, level_params(&model.levels[0]))
        .texture("u_tex", engine.composite_texture)
        .texture("u_guide", a)
        .blend(Blend::Off)
        .viewport(0, 0, w, h)
        .draw(Target::Texture(b));
    engine.gpu().unbind_textures(2);
    drawn(is_drawn, "the first level")?;

    let (mut last, mut next) = (b, a);
    if model.levels.len() > 1 {
        let program = engine.shaders.denoise_level()?;
        for level in &model.levels[1..] {
            let is_drawn = engine
                .pass(&program, level_params(level))
                .texture("u_tex", last)
                .blend(Blend::Off)
                .viewport(0, 0, w, h)
                .draw(Target::Texture(next));
            engine.gpu().unbind_textures(1);
            drawn(is_drawn, "a level")?;
            (last, next) = (next, last);
        }
    }

    let finish = engine.shaders.denoise_finish()?;
    let is_drawn = engine
        .pass(
            &finish,
            DenoiseFinishParams {
                luma: weights,
                mix: st.mix,
                follow_floor: model.follow_floor,
                follow_min: denoise::CHROMA_FOLLOW_MIN,
                follow_max: denoise::CHROMA_FOLLOW_MAX,
                follow_epsilon: denoise::FOLLOW_EPSILON,
            },
        )
        .texture("u_tex", engine.composite_texture)
        .texture("u_levels", last)
        .blend(Blend::Off)
        .viewport(0, 0, w, h)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    engine.gpu().unbind_textures(2);
    drawn(is_drawn, "the finish")?;
    scratch_to_composite(engine);
    Ok(())
}

/// A level's uniforms (`include/denoise_level.wgsl`).
fn level_params(level: &Level, model: &DenoiseModel, st: &Strengths, camera: crate::gpu::uniforms::Mat3, luma: [f32; 3]) -> DenoiseLevelParams {
    DenoiseLevelParams {
        step: level.step as i32,
        camera_from_ycc: camera,
        noise_a: model.a,
        noise_b: model.b,
        luma_variance: level.luma,
        chroma_variance: level.chroma,
        luma_factor: st.luma_factor,
        guard_factor: st.guard_factor,
        chroma_factor: st.chroma_factor,
        removal: st.removal[level.index],
        floor: denoise::VARIANCE_FLOOR,
        luma,
    }
}
