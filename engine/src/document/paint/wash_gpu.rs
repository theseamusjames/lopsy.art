//! Washes that merge: strokes laid before the last one has dried, in the same
//! colour and with the same brush, are one wash. They have no seam where they
//! overlap, and a rim only round all of them.
//!
//! ```text
//! a wash stroke ends     merged as any stroke. Kept: its own texture, and what
//!                        of the layer was under it
//! the next one begins    in time, and the layer as the last one left it: what was
//!                        under goes back, and the stroke goes on in that texture
//! it ends                both are merged as one, and kept as one
//! ```
//!
//! So to whoever looks at the layer between two strokes it is finished, and
//! undoing the second leaves the first with a rim of its own. Nothing is seen to
//! change when the time is up: strokes glaze from then on.
//!
//! Two colours do not merge: dabs keep the strongest of each channel, which of
//! two is a third.
//!
//! A host says before a stroke begins and before it ends what brush and colour it
//! is and what time it is (`paint::set_wash_clock`). One that says nothing, or
//! draws a stroke anew, gets strokes that do not merge.

use lopsy_core::geometry::Rect;

use crate::document::paint::stroke_finish_gpu::{self as finish, FinishingStroke};
use crate::engine::EngineInner;
use crate::gpu::pass::{Blend, Target};
use crate::gpu::texture_pool::TextureHandle;

/// How long a wash stays wet after the brush leaves it, in milliseconds.
pub const WET_FOR: f64 = 4000.0;

/// What a host says of the stroke that is about to begin or to end.
#[derive(Clone, Copy, Debug)]
pub struct WashClock {
    /// The same for strokes that may merge: of the brush and the colour.
    pub key: u32,
    /// In milliseconds.
    pub now: f64,
}

/// The layer's content, its size and its place.
type LayerState = (u64, (u32, u32), (i32, i32));

/// The last wash, while it may be wet.
pub struct WetWash {
    layer_id: String,
    key: u32,
    ended: f64,
    /// The layer as it was left.
    left: LayerState,
    stroke: TextureHandle,
    finish: FinishingStroke,
    /// The layer in `area`, without the wash.
    under: TextureHandle,
    area: Rect,
}

fn state(engine: &EngineInner, layer_id: &str) -> Option<LayerState> {
    let texture = *engine.layer_textures.get(layer_id)?;
    let layer = engine.layer_stack.iter().find(|l| l.id == layer_id)?;
    Some((engine.layer_content_gen(layer_id), engine.texture_pool.get_size(texture)?, (layer.x, layer.y)))
}

/// Where the layer will change at once if a stroke begins on it now: in the wash
/// that it goes on with. `None` if it goes on with none.
pub fn area_reopened(engine: &EngineInner, layer_id: &str) -> Option<Rect> {
    let (wash, clock) = (engine.brush.wet_wash.as_ref()?, engine.brush.wash_clock?);
    let is_wet = (0.0..=WET_FOR).contains(&(clock.now - wash.ended));
    let is_same = wash.layer_id == layer_id && wash.key == clock.key && engine.brush.marks.is_wash;
    (is_wet && is_same && state(engine, layer_id) == Some(wash.left)).then_some(wash.area)
}

/// A stroke begins on `layer_id`: go on with the wash that is wet there, and
/// answer its texture. Without one, or with another brush, it has dried.
pub(super) fn reopen(engine: &mut EngineInner, layer_id: &str) -> Option<TextureHandle> {
    let area = area_reopened(engine, layer_id);
    engine.brush.wash_clock = None;
    let (Some(area), Some(&layer)) = (area, engine.layer_textures.get(layer_id)) else {
        dry(engine);
        return None;
    };
    let is_drawn = engine
        .pass(&engine.shaders.blit, ())
        .texture("u_tex", engine.brush.wet_wash.as_ref()?.under)
        .blend(Blend::Off)
        .viewport(area.x, area.y, area.width as i32, area.height as i32)
        .draw(Target::Texture(layer));
    if !is_drawn {
        dry(engine);
        return None;
    }
    let wash = engine.brush.wet_wash.take()?;
    engine.texture_pool.release(wash.under);
    engine.brush.stroke_finish.insert(layer_id.to_string(), wash.finish);
    engine.mark_layer_dirty(layer_id);
    Some(wash.stroke)
}

/// What of the layer is under the stroke that is about to be merged, if that is
/// to stay wet.
pub(super) fn lift_under(engine: &mut EngineInner, layer_id: &str) -> Option<(WashClock, TextureHandle, Rect)> {
    let clock = engine.brush.wash_clock.take()?;
    let area = engine.brush.stroke_finish.get(layer_id).and_then(FinishingStroke::area_of_wash)?;
    let (layer, fbo) = (*engine.layer_textures.get(layer_id)?, engine.brush.stroke_fbo?);
    let under = engine.texture_pool.acquire(area.width, area.height).ok()?;
    engine.texture_pool.set_nearest_filter(under);
    let is_copied = match engine.texture_pool.get(layer) {
        Some(texture) => {
            engine.fbo_pool.attach_texture(fbo, texture);
            let is_copied = engine.gpu().copy_region(fbo, area, under);
            engine.fbo_pool.unbind();
            is_copied
        }
        None => false,
    };
    if !is_copied {
        engine.texture_pool.release(under);
        return None;
    }
    Some((clock, under, area))
}

/// It is merged: keep it, with its texture `stroke`, for the next.
pub(super) fn keep(engine: &mut EngineInner, layer_id: &str, stroke: TextureHandle, (clock, under, area): (WashClock, TextureHandle, Rect)) {
    dry(engine);
    match (finish::set_aside(engine, layer_id), state(engine, layer_id)) {
        (Some(finish), Some(left)) => {
            engine.brush.wet_wash = Some(WetWash { layer_id: layer_id.into(), key: clock.key, ended: clock.now, left, stroke, finish, under, area });
        }
        (finish, _) => {
            let planes = finish.into_iter().flat_map(FinishingStroke::into_planes);
            planes.chain([stroke, under]).for_each(|t| engine.texture_pool.release(t));
        }
    }
}

/// The layer `layer_id` counts as changed, but has the picture it had when its
/// content was `before`: a wash on it is as wet as it was.
pub fn same_content(engine: &mut EngineInner, layer_id: &str, before: u64) {
    let now = engine.layer_content_gen(layer_id);
    if let Some(wash) = engine.brush.wet_wash.as_mut().filter(|w| w.layer_id == layer_id && w.left.0 == before) {
        wash.left.0 = now;
    }
}

/// Nothing merges with the last wash any more: let go of what was kept of it.
pub fn dry(engine: &mut EngineInner) {
    let Some(wash) = engine.brush.wet_wash.take() else { return };
    wash.finish.into_planes().chain([wash.stroke, wash.under]).for_each(|t| engine.texture_pool.release(t));
}
