//! What is done to a brush stroke as a whole, after its dabs, in this order:
//!
//! - wet edges: it is darker along its rim, as a wash dries (`wet_edge.wgsl`);
//! - light on thick paint (`stroke_light.wgsl`), by a second texture of how thick
//!   it lies, which the dabs are drawn into as well. The light is in the colour
//!   that is merged; the layer keeps no thickness.
//!
//! Dabs of a stroke keep the highest of what covers a texel, so no dab can
//! make a middle paler than a rim. This works on the whole stroke instead:
//! what is shown, and in the end merged, is a copy of the stroke's texture,
//! made by one pass after another. The stroke's own texture stays as the dabs
//! made it, so painting goes on as without it.
//!
//! Only what dabs have changed since the last frame, and as far round it as a
//! pass looks, is made again: a long stroke costs no more than a short one.
//!
//! A stroke has a pass if the brush did when it began. Without any nothing here
//! runs, and the stroke is drawn exactly as before there was any of this.

use lopsy_core::dab_rect::DirtyRect;
use lopsy_core::geometry::Rect;

use crate::engine::EngineInner;
use crate::gpu::params::brush::{StrokeLightParams, WetEdgeParams};
use crate::gpu::pass::{Blend, Scissor, Target};
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::Channels;

/// How far in the paint gathers, as a share of the largest dab, and in texels.
const WIDTH: f32 = 0.11;
const NARROWEST: f32 = 1.5;
const WIDEST: f32 = 14.0;
/// How high the thickest paint stands, as a share of the brush's size, and in
/// texels.
const RELIEF: f32 = 0.11;
const LOWEST: f32 = 1.0;
const HIGHEST: f32 = 12.0;
/// Heights are compared a texel apart, and further for a brush over this size.
const FINE_UP_TO: f32 = 120.0;

/// What a stroke in progress needs for it.
#[derive(Default)]
pub struct FinishingStroke {
    wet_edge: f32,
    body: f32,
    is_wash: bool,
    largest: f32,
    full_size: f32,
    /// How far in the paint gathered when it was last drawn: with another
    /// width all of it is another picture.
    drawn_width: f32,
    /// Where dabs may have painted, and where since the last frame.
    touched: DirtyRect,
    pending: DirtyRect,
    /// The copy with wet edges, the size of the stroke's texture.
    wet: Option<TextureHandle>,
    /// How thick the paint lies, one channel, and the copy with light on it.
    height: Option<TextureHandle>,
    lit: Option<TextureHandle>,
}

/// A stroke on `layer_id` begins, with the brush as it is set now.
pub fn begin(engine: &mut EngineInner, layer_id: &str) {
    forget(engine, layer_id);
    let (wet_edge, body, is_wash) = (engine.brush.wet_edge, engine.brush.marks.body, engine.brush.marks.is_wash);
    if wet_edge > 0.0 || body > 0.0 || is_wash {
        engine.brush.stroke_finish.insert(layer_id.to_string(), FinishingStroke { wet_edge, body, is_wash, ..FinishingStroke::default() });
    }
}

/// Where the dabs of the stroke on `layer_id` are to say how thick they lie; `None`
/// if its paint is flat. A host that takes dabs back has to do so there as well.
pub fn height_plane(engine: &mut EngineInner, layer_id: &str) -> Option<TextureHandle> {
    let stroke = *engine.brush.stroke_textures.get(layer_id)?;
    let size = engine.texture_pool.get_size(stroke)?;
    let mut height = engine.brush.stroke_finish.get(layer_id).filter(|f| f.body > 0.0)?.height;
    let made = plane(engine, &mut height, size, Channels::R);
    if let Some(finish) = engine.brush.stroke_finish.get_mut(layer_id) {
        finish.height = height;
    }
    made
}

/// Dabs of up to `size`, of a brush of `full_size`, go to the texels in `rect`.
pub(super) fn note(engine: &mut EngineInner, layer_id: &str, size: f32, full_size: f32, rect: Rect) {
    if let Some(finish) = engine.brush.stroke_finish.get_mut(layer_id) {
        finish.largest = finish.largest.max(size);
        finish.full_size = finish.full_size.max(full_size);
        finish.touched.add(Some(rect));
        finish.pending.add(Some(rect));
    }
}

/// The largest dab so far of the stroke on `layer_id`, for a host that will take
/// back what it draws next: a rim is as wide as the largest dab has it.
pub fn largest_dab(engine: &EngineInner, layer_id: &str) -> f32 {
    engine.brush.stroke_finish.get(layer_id).map_or(0.0, |finish| finish.largest)
}

/// Dabs after `largest_dab` said `largest` were taken back.
pub fn take_back_largest(engine: &mut EngineInner, layer_id: &str, largest: f32) {
    if let Some(finish) = engine.brush.stroke_finish.get_mut(layer_id) {
        finish.largest = largest;
    }
}

/// The stroke's own texture has changed in `rect` other than by a dab: a host
/// took some of it back.
pub fn touch(engine: &mut EngineInner, layer_id: &str, rect: Rect) {
    if let Some(finish) = engine.brush.stroke_finish.get_mut(layer_id) {
        finish.touched.add(Some(rect));
        finish.pending.add(Some(rect));
    }
}

/// `rect` and `by` texels round it, within a texture of `size`.
fn grown(rect: Rect, by: f32, (w, h): (u32, u32)) -> Rect {
    let by = by.ceil() as i32;
    let (x0, y0) = ((rect.x - by).max(0), (rect.y - by).max(0));
    let x1 = (rect.x + rect.width as i32 + by).min(w as i32);
    let y1 = (rect.y + rect.height as i32 + by).min(h as i32);
    Rect::new(x0, y0, (x1 - x0).max(0) as u32, (y1 - y0).max(0) as u32)
}

/// The stroke in progress on `layer_id` as it is to be seen: its own texture,
/// or the copy the passes make of it, brought up to date.
pub fn shown_stroke(engine: &mut EngineInner, layer_id: &str) -> Option<TextureHandle> {
    let stroke = engine.brush.stroke_textures.get(layer_id).copied()?;
    let Some(mut finish) = engine.brush.stroke_finish.remove(layer_id) else { return Some(stroke) };
    let shown = finish.draw(engine, stroke).unwrap_or(stroke);
    engine.brush.stroke_finish.insert(layer_id.to_string(), finish);
    Some(shown)
}

impl FinishingStroke {
    fn draw(&mut self, engine: &mut EngineInner, stroke: TextureHandle) -> Option<TextureHandle> {
        let touched = self.touched.get()?;
        let size = engine.texture_pool.get_size(stroke)?;
        if self.wet_edge <= 0.0 && self.body <= 0.0 {
            return Some(stroke);
        }
        // A wash that a larger dab goes on with keeps the rim it has.
        let width = (if self.is_wash { self.full_size } else { self.largest } * WIDTH).clamp(NARROWEST, WIDEST);
        if width != self.drawn_width {
            self.pending.add(Some(touched));
        }
        let Some(changed) = self.pending.get() else { return self.lit.or(self.wet) };
        let (mut shown, mut rect) = (stroke, changed);
        if self.wet_edge > 0.0 {
            rect = grown(rect, width + 1.0, size);
            let target = plane(engine, &mut self.wet, size, Channels::Rgba)?;
            let params = WetEdgeParams { tex_size: [size.0 as f32, size.1 as f32], width, strength: self.wet_edge };
            let is_drawn = engine
                .pass(&engine.shaders.wet_edge, params)
                .texture("u_tex", stroke)
                .blend(Blend::Off)
                .viewport(0, 0, size.0 as i32, size.1 as i32)
                .scissor(Scissor::Rect(rect))
                .draw(Target::Texture(target));
            if !is_drawn {
                return None;
            }
            shown = target;
        }
        if let (true, Some(height)) = (self.body > 0.0, self.height) {
            let step = (self.full_size / FINE_UP_TO).clamp(1.0, 3.0);
            rect = grown(rect, step + 1.0, size);
            let target = plane(engine, &mut self.lit, size, Channels::Rgba)?;
            let relief = self.body * (self.full_size * RELIEF).clamp(LOWEST, HIGHEST);
            let is_drawn = engine
                .pass(&engine.shaders.stroke_light, StrokeLightParams { tex_size: [size.0 as f32, size.1 as f32], relief, step })
                .texture("u_tex", shown)
                .texture("u_height", height)
                .blend(Blend::Off)
                .viewport(0, 0, size.0 as i32, size.1 as i32)
                .scissor(Scissor::Rect(rect))
                .draw(Target::Texture(target));
            if !is_drawn {
                return None;
            }
            shown = target;
        }
        self.pending = DirtyRect::default();
        self.drawn_width = width;
        Some(shown)
    }

    /// Where a wash has marked; `None` for a stroke that is no wash or none yet.
    pub(super) fn area_of_wash(&self) -> Option<Rect> {
        self.touched.get().filter(|_| self.is_wash)
    }

    pub(super) fn into_planes(self) -> impl Iterator<Item = TextureHandle> {
        [self.wet, self.height, self.lit].into_iter().flatten()
    }
}

/// The texture in `slot`, made if there is none yet.
fn plane(engine: &mut EngineInner, slot: &mut Option<TextureHandle>, (w, h): (u32, u32), channels: Channels) -> Option<TextureHandle> {
    if slot.is_none() {
        *slot = engine.texture_pool.acquire_channels(w, h, channels).ok();
    }
    *slot
}

/// The stroke is over, but may go on: take what is needed for that, and let go of
/// the copies, which are made again.
pub(super) fn set_aside(engine: &mut EngineInner, layer_id: &str) -> Option<FinishingStroke> {
    let mut finish = engine.brush.stroke_finish.remove(layer_id)?;
    for texture in [finish.wet.take(), finish.lit.take()].into_iter().flatten() {
        engine.texture_pool.release(texture);
    }
    finish.pending = finish.touched;
    Some(finish)
}

/// The stroke is over: let go of all it had here.
pub fn forget(engine: &mut EngineInner, layer_id: &str) {
    let finish = engine.brush.stroke_finish.remove(layer_id);
    for texture in finish.into_iter().flat_map(FinishingStroke::into_planes) {
        engine.texture_pool.release(texture);
    }
}

/// Of every layer.
pub fn forget_all(engine: &mut EngineInner) {
    let layers: Vec<String> = engine.brush.stroke_finish.keys().cloned().collect();
    layers.iter().for_each(|layer_id| forget(engine, layer_id));
}
