//! The live frame's image after the scene stages, kept while nothing it
//! is made of changes.
//!
//! With the working space the chain's start (the RAW or input step, the
//! spot fixes, noise reduction, defringe and haze: `develop::chain`) depends
//! only on stage 1 and a few settings, while what a person drags most
//! (Contrast, colour, curves, sharpening, finish) acts after it. So a live
//! frame keeps the scene image in one document-sized texture, with a key of
//! everything it is made of ([`SceneKey`]), and the next live frame with
//! the same key copies it back instead of running those stages again: the
//! eight-pass noise reduction and the four-pass defringe among them.
//!
//! The copy is texel for texel, so a frame from the cache is the frame
//! without it bit for bit. Exports and tiles never use it. It is kept only
//! once a key has held for two frames running, so a drag of a scene
//! setting (Exposure, noise reduction) pays no copy per frame; and only
//! while some scene stage draws, the RAW step or a spot, noise reduction,
//! defringe or haze, and never when the RAW step is the only one: the tone
//! pass runs it itself then (`chain::raw_step_folds`), which costs less
//! than a copy back. A frame that reads the input step's result (Auto white
//! balance's capture) runs the stages.

use lopsy_core::camera_calibration::ProfileControls;
use lopsy_core::defringe::DefringeSettings;
use lopsy_core::detail::{DetailSettings, LocalContrastSettings};
use lopsy_core::raw::settings::RawDevelopSettings;
use lopsy_core::spots::Spot;
use lopsy_core::working_space::SourceEncoding;

use super::masks::StageOneKey;
use crate::engine::EngineInner;
use crate::gpu::texture_pool::TextureHandle;

/// Everything the scene image is made of: stage 1 (the layers, their
/// pixels, the background, the size and region), the RAW step's settings or
/// the input step's encoding, and the settings of the scene stages, each
/// only as far as it draws.
#[derive(Clone, Debug, PartialEq)]
pub struct SceneKey {
    stage_one: StageOneKey,
    raw: Option<(RawDevelopSettings, ProfileControls)>,
    source: SourceEncoding,
    spots: Vec<Spot>,
    /// The noise reduction fields alone: sharpening acts later.
    noise: Option<(f32, f32, f32, f32)>,
    defringe: Option<DefringeSettings>,
    /// Haze and the scale its blur is at: large and small details act later.
    haze: Option<(f32, f32)>,
}

/// The kept scene image and its key.
#[derive(Debug, Default)]
pub struct SceneCache {
    texture: Option<TextureHandle>,
    /// What `texture` holds, while it holds a scene image.
    key: Option<SceneKey>,
    /// The last live frame's key, kept or not: a key seen twice running is
    /// kept.
    seen: Option<SceneKey>,
}

/// The key of the scene image the engine would make now, or `None` when it
/// is not to be cached: no working space, no scene stage drawing, a
/// capture of the input step asked for, or a stage 1 no key describes
/// (`masks::stage_one_is_described`).
pub fn key(engine: &EngineInner) -> Option<SceneKey> {
    let ws = engine.develop.working_space?;
    if engine.develop.neutral_capture.is_some() {
        return None;
    }
    let noise = engine.develop.detail.filter(DetailSettings::reduces_noise).map(|d| (d.nr_luminance, d.nr_color, d.nr_detail, d.pixel_scale));
    let defringe = engine.develop.defringe().filter(|_| super::defringe::draws(engine));
    let haze = engine.develop.local_contrast.filter(lopsy_core::linear_detail::haze_draws).map(|l: LocalContrastSettings| (l.haze, l.pixel_scale));
    let raw = engine.develop.raw.as_ref().map(|r| (r.settings.clone(), r.controls));
    let draws = raw.is_some() || !engine.develop.spots.is_empty() || noise.is_some() || defringe.is_some() || haze.is_some();
    if !draws {
        return None;
    }
    Some(SceneKey {
        stage_one: super::masks::stage_one_key(engine)?,
        raw,
        source: ws.source,
        spots: engine.develop.spots.clone(),
        noise,
        defringe,
        haze,
    })
}

/// The kept scene image copied over the composite, when it was kept for
/// `key` and still fits the document. Whether it was.
pub fn restore(engine: &mut EngineInner, key: &SceneKey) -> bool {
    let cache = &engine.scene_cache;
    let Some(texture) = cache.texture.filter(|_| cache.key.as_ref() == Some(key)) else { return false };
    if engine.texture_pool.get_size(texture) != Some((engine.doc_width, engine.doc_height)) {
        return false;
    }
    crate::document::compositor::copy_into_composite(engine, texture).is_ok()
}

/// The composite, which holds the scene image for `key`, kept if `key` is
/// the one the last live frame had too. A failure keeps nothing.
pub fn offer(engine: &mut EngineInner, key: SceneKey) {
    if engine.scene_cache.seen.as_ref() != Some(&key) {
        engine.scene_cache.seen = Some(key);
        engine.scene_cache.key = None;
        return;
    }
    let size = (engine.doc_width, engine.doc_height);
    let texture = match engine.scene_cache.texture.filter(|&t| engine.texture_pool.get_size(t) == Some(size)) {
        Some(texture) => texture,
        None => {
            forget(engine);
            match engine.texture_pool.acquire(size.0, size.1) {
                Ok(texture) => {
                    engine.texture_pool.set_nearest_filter(texture);
                    engine.scene_cache.texture = Some(texture);
                    texture
                }
                Err(_) => return,
            }
        }
    };
    engine.scene_cache.key = crate::document::compositor::copy_composite_into(engine, texture).is_ok().then_some(key);
}

/// The kept image's texture back to the pool, and nothing kept.
pub fn forget(engine: &mut EngineInner) {
    if let Some(texture) = engine.scene_cache.texture.take() {
        engine.texture_pool.release(texture);
    }
    engine.scene_cache.key = None;
    engine.scene_cache.seen = None;
}

/// Whether a texture is kept (for tests).
pub fn is_kept(engine: &EngineInner) -> bool {
    engine.scene_cache.key.is_some()
}
