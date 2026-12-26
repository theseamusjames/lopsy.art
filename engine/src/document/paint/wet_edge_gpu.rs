//! Wet edges: a stroke that is darker along its rim, as a wash dries.
//!
//! Dabs of a stroke keep the highest of what covers a texel, so no dab can
//! make a middle paler than a rim. This works on the whole stroke instead:
//! what is shown, and in the end merged, is a copy of the stroke's texture
//! with its paint moved outwards (`wet_edge.wgsl`). The stroke's own texture
//! stays as the dabs made it, so painting goes on as without it.
//!
//! A stroke has it if the brush did when it began. Without it nothing here
//! runs, and the stroke is drawn exactly as before there was any of this.

use lopsy_core::dab_rect::DirtyRect;
use lopsy_core::geometry::Rect;

use crate::engine::EngineInner;
use crate::gpu::params::brush::WetEdgeParams;
use crate::gpu::pass::{Blend, Scissor, Target};
use crate::gpu::texture_pool::TextureHandle;

/// How far in the paint gathers, as a share of the largest dab, and in texels.
const WIDTH: f32 = 0.11;
const NARROWEST: f32 = 1.5;
const WIDEST: f32 = 14.0;

/// What a stroke in progress needs for it.
#[derive(Default)]
pub struct WetStroke {
    strength: f32,
    largest: f32,
    /// Where dabs may have painted.
    touched: DirtyRect,
    /// The copy that is shown, the size of the stroke's texture.
    shown: Option<TextureHandle>,
}

/// A stroke on `layer_id` begins, with the brush as it is set now.
pub(super) fn begin(engine: &mut EngineInner, layer_id: &str) {
    forget(engine, layer_id);
    let strength = engine.brush.wet_edge;
    if strength > 0.0 {
        engine.brush.stroke_wet.insert(layer_id.to_string(), WetStroke { strength, ..WetStroke::default() });
    }
}

/// A dab of `size` goes to the texels in `rect`.
pub(super) fn note(engine: &mut EngineInner, layer_id: &str, size: f32, rect: Rect) {
    if let Some(wet) = engine.brush.stroke_wet.get_mut(layer_id) {
        wet.largest = wet.largest.max(size);
        wet.touched.add(Some(rect));
    }
}

/// The stroke in progress on `layer_id` as it is to be seen: its own texture,
/// or the copy with wet edges, made anew.
pub fn shown_stroke(engine: &mut EngineInner, layer_id: &str) -> Option<TextureHandle> {
    let stroke = engine.brush.stroke_textures.get(layer_id).copied()?;
    let Some(wet) = engine.brush.stroke_wet.get(layer_id) else { return Some(stroke) };
    let Some(rect) = wet.touched.get() else { return Some(stroke) };
    let (strength, largest) = (wet.strength, wet.largest);
    let (w, h) = engine.texture_pool.get_size(stroke)?;
    let shown = match wet.shown {
        Some(shown) => shown,
        None => {
            let Ok(shown) = engine.texture_pool.acquire(w, h) else { return Some(stroke) };
            if let Some(wet) = engine.brush.stroke_wet.get_mut(layer_id) {
                wet.shown = Some(shown);
            }
            shown
        }
    };
    let params = WetEdgeParams { tex_size: [w as f32, h as f32], width: (largest * WIDTH).clamp(NARROWEST, WIDEST), strength };
    let is_drawn = engine
        .pass(&engine.shaders.wet_edge, params)
        .texture("u_tex", stroke)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .scissor(Scissor::Rect(rect))
        .draw(Target::Texture(shown));
    Some(if is_drawn { shown } else { stroke })
}

/// The stroke is over: let go of its copy.
pub(super) fn forget(engine: &mut EngineInner, layer_id: &str) {
    if let Some(shown) = engine.brush.stroke_wet.remove(layer_id).and_then(|wet| wet.shown) {
        engine.texture_pool.release(shown);
    }
}

/// Of every layer.
pub fn forget_all(engine: &mut EngineInner) {
    for (_, wet) in engine.brush.stroke_wet.drain() {
        if let Some(shown) = wet.shown {
            engine.texture_pool.release(shown);
        }
    }
}
