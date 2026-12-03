//! The spot stage (S in the stage table, `develop/mod.rs`): spot fixes laid
//! over the composite right after the RAW or input step, on scene data
//! with the working space. The maths is `lopsy_core::spots`, its CPU
//! reference.
//!
//! The composite is copied texel for texel into scratch A, the image before
//! any spot; then each spot in order is one draw of `develop/spot.wgsl`
//! reading scratch A, scissored to the spot's bounds and laid onto the
//! composite with `Blend::OverKeepAlpha` (`rgb = value · a + current ·
//! (1 − a)`, alpha kept), so later spots lay over earlier ones and none
//! reads another's fix. A spot whose bounds miss the document is not
//! drawn. Positions are whole-document pixels; the shader evaluates each
//! pixel at its place in the whole and clamps every read to the whole
//! picture, so a tile carrying `lopsy_core::spots::reach` round it is the
//! whole's (`develop::tile::apron` adds it).

use lopsy_core::geometry::Rect;
use lopsy_core::spots::{Spot, SpotMode, GPU_POINTS, SAMPLES};

use crate::engine::EngineInner;
use crate::gpu::params::develop::SpotParams;
use crate::gpu::pass::{Blend, Target};
use crate::gpu::uniforms::Vec4Array;

/// Whether the stage draws: any spot set.
pub fn draws(engine: &EngineInner) -> bool {
    !engine.spots.is_empty()
}

/// The whole picture's size: the region's, or the document's own.
pub fn whole_size(engine: &EngineInner) -> (u32, u32) {
    engine.document_region.map_or((engine.doc_width, engine.doc_height), |r| (r.whole_width, r.whole_height))
}

/// `[x0, y0, x1, y1)` (whole pixels) in the document's own texels, clipped
/// to it; `None` when it misses the document.
fn in_document(engine: &EngineInner, b: [i64; 4]) -> Option<Rect> {
    let (ox, oy) = engine.region_origin();
    let (ox, oy) = (ox as i64, oy as i64);
    let (w, h) = (i64::from(engine.doc_width), i64::from(engine.doc_height));
    let x0 = (b[0] - ox).max(0);
    let y0 = (b[1] - oy).max(0);
    let x1 = (b[2] - ox).min(w);
    let y1 = (b[3] - oy).min(h);
    (x1 > x0 && y1 > y0).then(|| Rect::new(x0 as i32, y0 as i32, (x1 - x0) as u32, (y1 - y0) as u32))
}

/// Pairs packed two a vec4, as the shader reads them.
fn pairs<const N: usize>(points: &[[f32; 2]]) -> Vec4Array<N> {
    let mut packed = vec![0.0f32; N * 4];
    for (i, p) in points.iter().take(N * 2).enumerate() {
        packed[i * 2] = p[0];
        packed[i * 2 + 1] = p[1];
    }
    Vec4Array::from_floats(&packed)
}

/// Each heal spot's boundary samples (`Spot::samples`), kept from the
/// frame that worked them out until the spots or the whole picture's size
/// change. A brushed heal's are its points' rings checked against every
/// point, too much to work out again for every spot on every frame.
#[derive(Debug, Default)]
pub struct SampleCache {
    spots: Vec<Spot>,
    whole: (u32, u32),
    samples: Vec<Vec<[f32; 2]>>,
}

impl SampleCache {
    /// The samples for `spots` in a picture of `whole` pixels, worked out
    /// again only when either differs from the last call's.
    fn refresh(&mut self, spots: &[Spot], whole: (u32, u32)) {
        if self.whole == whole && self.spots == spots {
            return;
        }
        self.samples = spots.iter().map(|s| heal_samples(s, whole)).collect();
        self.spots = spots.to_vec();
        self.whole = whole;
    }
}

fn heal_samples(spot: &Spot, whole: (u32, u32)) -> Vec<[f32; 2]> {
    if spot.mode == SpotMode::Heal { spot.samples(whole) } else { Vec::new() }
}

/// The uniforms that draw `spot` in a picture of `whole` pixels.
pub fn params(spot: &Spot, whole: (u32, u32), region: [f32; 4], doc: (u32, u32)) -> SpotParams {
    params_with(spot, &heal_samples(spot, whole), whole, region, doc)
}

/// [`params`] with the spot's samples already worked out.
fn params_with(spot: &Spot, samples: &[[f32; 2]], whole: (u32, u32), region: [f32; 4], doc: (u32, u32)) -> SpotParams {
    SpotParams {
        points: pairs::<{ GPU_POINTS / 2 }>(&spot.points),
        samples: pairs::<{ SAMPLES / 2 }>(samples),
        count: spot.points.len().min(GPU_POINTS) as i32,
        sample_count: samples.len().min(SAMPLES) as i32,
        heal: i32::from(spot.mode == SpotMode::Heal),
        radius: spot.radius,
        inner: spot.inner_edge(),
        opacity: spot.opacity,
        window: spot.window(),
        offset: [spot.offset[0] as f32, spot.offset[1] as f32],
        region,
        sizes: [whole.0 as f32, whole.1 as f32, doc.0 as f32, doc.1 as f32],
    }
}

/// The stage over the composite in place; nothing without a spot.
pub fn apply(engine: &mut EngineInner) -> Result<(), String> {
    if !draws(engine) {
        return Ok(());
    }
    let whole = whole_size(engine);
    let mut cache = std::mem::take(&mut engine.spot_samples);
    cache.refresh(&engine.spots, whole);
    engine.spot_samples = cache;
    let engine: &EngineInner = engine;
    let program = engine.shaders.spot()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    // The image before any spot, which every spot reads.
    let is_copied = engine
        .pass(&engine.shaders.copy_exact, ())
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .texture("u_tex", engine.composite_texture)
        .draw(Target::Framebuffer(engine.scratch_fbo_a));
    if !is_copied {
        return Err("the image before the spots could not be copied".to_string());
    }
    let region = engine.region_uniform();
    let samples = &engine.spot_samples.samples;
    let Some(mut active) = engine
        .pass(&program, params_with(&engine.spots[0], &samples[0], whole, region, (w, h)))
        .texture("u_tex", engine.scratch_texture_a)
        .blend(Blend::OverKeepAlpha)
        .begin(Target::Texture(engine.composite_texture))
    else {
        return Err("the spots' pass could not begin (a texture is gone)".to_string());
    };
    for (spot, samples) in engine.spots.iter().zip(samples) {
        let Some(rect) = in_document(engine, spot.bounds()) else { continue };
        active.set(&params_with(spot, samples, whole, region, (w, h)));
        active.draw_in(rect);
    }
    active.end();
    Ok(())
}
