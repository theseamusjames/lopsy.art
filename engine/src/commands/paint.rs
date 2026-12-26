//! Paint-tool API: brush, eraser, pencil, and the custom brush tip state.
//! Plus dab-based tools that share the paint pipeline — dodge/burn, smudge,
//! and clone stamp.
//!
//! Each function is a thin `#[wasm_bindgen]` wrapper around one of the
//! `*_gpu` modules. Moving them out of lib.rs doesn't change any call
//! site — it just groups the paint surface in one place.


use crate::engine::EngineInner;
use crate::gpu::read::Read;
use crate::gpu::texture_pool::TextureHandle;
use crate::task::Cx;
use crate::{document::paint::brush_gpu, document::paint::clone_stamp_gpu, document::paint::dodge_burn_gpu, document::paint::healing_brush_gpu, document::mask_paint_gpu, document::paint::smudge_gpu, document::paint::sponge_gpu};

/// The most sub-brush tips (symmetry copies) the cache holds.
pub const MAX_SUB_BRUSH_TIPS: u32 = 256;

/// The texels of a `width`×`height` brush image a host sent, checked: at
/// most the GPU's texture size a side, so the count (and the buffers made
/// from it, four bytes a texel at most) cannot wrap.
fn tip_texels(engine: &EngineInner, width: u32, height: u32) -> Result<usize, String> {
    let max = engine.texture_pool.max_size();
    if width > max || height > max {
        return Err(format!("A {width}x{height} brush image is larger than the GPU's textures"));
    }
    (width as usize)
        .checked_mul(height as usize)
        .filter(|n| n.checked_mul(4).is_some())
        .ok_or_else(|| format!("A {width}x{height} brush image is too large"))
}

/// A sub-brush tip's slot, checked against [`MAX_SUB_BRUSH_TIPS`] so a host's
/// index cannot grow the cache without bound.
fn sub_tip_slot(index: u32) -> Result<usize, String> {
    if index >= MAX_SUB_BRUSH_TIPS {
        return Err(format!("Sub-brush tip {index} is past the last ({})", MAX_SUB_BRUSH_TIPS - 1));
    }
    Ok(index as usize)
}

// ============================================================
// Brush / Paint Operations
// ============================================================

pub fn begin_stroke(engine: &mut EngineInner, layer_id: &str) -> Result<(), String> {
    brush_gpu::begin_stroke(&mut *engine, layer_id)
}

pub fn prewarm_stroke(engine: &mut EngineInner, layer_id: &str) -> Result<(), String> {
    brush_gpu::prewarm_stroke(&mut *engine, layer_id)
}

/// Composite a straight-alpha RGBA patch over a layer at document position
/// (`x`, `y`) — Stroke Path's GPU write (#1292).
pub fn composite_patch_onto_layer(
    engine: &mut EngineInner, layer_id: &str,
    data: &[u8], x: i32, y: i32, width: u32, height: u32,
) -> Result<(), String> {
    brush_gpu::composite_patch_onto_layer(&mut *engine, layer_id, data, x, y, width, height)
        
}

pub fn apply_brush_dab(
    engine: &mut EngineInner, layer_id: &str,
    cx: f64, cy: f64,
    stamp_size: f32, hardness: f32,
    r: f32, g: f32, b: f32, a: f32,
    opacity: f32, flow: f32,
    size_jitter: f32, angle_jitter: f32, opacity_jitter: f32,
) {
    brush_gpu::apply_dab(&mut *engine, layer_id, cx, cy, stamp_size, hardness, r, g, b, a, opacity, flow, size_jitter, angle_jitter, opacity_jitter);
}

pub fn apply_brush_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64],
    stamp_size: f32, hardness: f32,
    r: f32, g: f32, b: f32, a: f32,
    opacity: f32, flow: f32,
    size_jitter: f32, angle_jitter: f32, opacity_jitter: f32,
) {
    brush_gpu::apply_dab_batch(&mut *engine, layer_id, points, stamp_size, hardness, r, g, b, a, opacity, flow, size_jitter, angle_jitter, opacity_jitter);
}

/// How many numbers [`apply_brush_dab_run`] has for a dab.
pub const DAB_NUMBERS: usize = 11;

/// Paint dabs that each have a size, hardness, opacity and angle of their own,
/// for a stroke whose pen changes them on the way. `dabs` has
/// [`DAB_NUMBERS`] for each, in `BrushDab`'s order. A symmetry copy is drawn
/// through `set_brush_dab_transform`, as a batch's is.
pub fn apply_brush_dab_run(
    engine: &mut EngineInner, layer_id: &str, dabs: &[f64], color: [f32; 4], size_jitter: f32, angle_jitter: f32, opacity_jitter: f32,
) {
    let ink = brush_gpu::DabInk { color, flow: 1.0, size_jitter, angle_jitter, opacity_jitter };
    let dabs = dabs.chunks_exact(DAB_NUMBERS).filter(|d| d.iter().all(|v| v.is_finite())).map(|d| brush_gpu::BrushDab {
        x: d[0] as f32, y: d[1] as f32, size: d[2] as f32, hardness: d[3] as f32, opacity: d[4] as f32, angle: d[5] as f32,
        dryness: d[6] as f32, travelled: d[7] as f32, heading: d[8] as f32, full_size: d[9] as f32, lip: d[10] as f32,
    });
    brush_gpu::paint_dabs(engine, layer_id, &ink, dabs);
}

pub fn apply_eraser_dab(
    engine: &mut EngineInner, layer_id: &str,
    cx: f64, cy: f64, stamp_size: f32, hardness: f32, opacity: f32,
) {
    brush_gpu::apply_eraser_dab(&mut *engine, layer_id, cx, cy, stamp_size, hardness, opacity);
}

pub fn apply_eraser_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64], stamp_size: f32, hardness: f32, opacity: f32,
) {
    brush_gpu::apply_eraser_dab_batch(&mut *engine, layer_id, points, stamp_size, hardness, opacity);
}

pub fn draw_pencil_line(
    engine: &mut EngineInner, layer_id: &str,
    x0: f64, y0: f64, x1: f64, y1: f64,
    r: f32, g: f32, b: f32, a: f32, size: f32,
) {
    brush_gpu::draw_pencil_line(&mut *engine, layer_id, x0, y0, x1, y1, r, g, b, a, size);
}

pub fn end_stroke(engine: &mut EngineInner, layer_id: &str) {
    brush_gpu::end_stroke(&mut *engine, layer_id);
}

pub fn upload_brush_tip(engine: &mut EngineInner, data: &[u8], width: u32, height: u32) -> Result<(), String> {
    let pixel_count = tip_texels(engine, width, height)?;
    let mut sharp = vec![0u8; pixel_count];
    for i in 0..pixel_count {
        sharp[i] = if i < data.len() { data[i] } else { 0 };
    }
    // Inner-glow approach: invert alpha → blur → normalize → store.
    let blur_radius = (width.min(height) / 2).max(1);
    let mut inverted = vec![0u8; pixel_count];
    for i in 0..pixel_count {
        inverted[i] = 255 - sharp[i];
    }
    lopsy_core::filters::blur::gaussian_blur_gray(&mut inverted, width, height, blur_radius);
    // Normalize glow within the shape to use the full [0,255] range,
    // so there's always a strong gradient from edge (255) to center (0).
    let mut min_val = 255u8;
    let mut max_val = 0u8;
    for i in 0..pixel_count {
        if sharp[i] > 5 {
            min_val = min_val.min(inverted[i]);
            max_val = max_val.max(inverted[i]);
        }
    }
    if max_val > min_val {
        for i in 0..pixel_count {
            if sharp[i] > 5 {
                let t = (inverted[i] as f32 - min_val as f32) / (max_val as f32 - min_val as f32);
                inverted[i] = (t.sqrt() * 255.0).round() as u8;
            } else {
                inverted[i] = 255;
            }
        }
    }
    let mut rgba = vec![0u8; pixel_count * 4];
    for i in 0..pixel_count {
        rgba[i * 4] = sharp[i];
        rgba[i * 4 + 1] = inverted[i];
        rgba[i * 4 + 2] = 0;
        rgba[i * 4 + 3] = 255;
    }
    if let Some(old) = engine.brush.tip_texture.take() {
        engine.texture_pool.release(old);
    }
    let tex = engine.texture_pool.acquire(width, height)
        ?;
    engine.texture_pool.upload_rgba(tex, 0, 0, width, height, &rgba)
        ?;
    engine.brush.tip_texture = Some(tex);
    engine.brush.tip_width = width;
    engine.brush.tip_height = height;
    Ok(())
}

pub fn upload_brush_tip_rgba(engine: &mut EngineInner, data: &[u8], width: u32, height: u32) -> Result<(), String> {
    let pixel_count = tip_texels(engine, width, height)?;
    let expected_len = pixel_count * 4;
    if data.len() < expected_len {
        return Err("RGBA brush tip data too short".to_string());
    }
    // Premultiply alpha
    let mut rgba = vec![0u8; expected_len];
    for i in 0..pixel_count {
        let off = i * 4;
        let a = data[off + 3] as f32 / 255.0;
        rgba[off] = (data[off] as f32 * a + 0.5) as u8;
        rgba[off + 1] = (data[off + 1] as f32 * a + 0.5) as u8;
        rgba[off + 2] = (data[off + 2] as f32 * a + 0.5) as u8;
        rgba[off + 3] = data[off + 3];
    }
    if let Some(old) = engine.brush.tip_texture.take() {
        engine.texture_pool.release(old);
    }
    let tex = engine.texture_pool.acquire(width, height)
        ?;
    engine.texture_pool.upload_rgba(tex, 0, 0, width, height, &rgba)
        ?;
    engine.brush.tip_texture = Some(tex);
    engine.brush.tip_width = width;
    engine.brush.tip_height = height;
    engine.brush.tip_is_color = true;
    Ok(())
}

pub fn clear_brush_tip(engine: &mut EngineInner) {
    if let Some(tex) = engine.brush.tip_texture.take() {
        engine.texture_pool.release(tex);
    }
    engine.brush.tip_width = 0;
    engine.brush.tip_height = 0;
    engine.brush.has_tip = false;
    engine.brush.tip_is_color = false;
}

pub fn set_brush_tip_state(engine: &mut EngineInner, has_tip: bool, angle: f32, is_color: bool) {
    engine.brush.has_tip = has_tip;
    engine.brush.angle = angle;
    engine.brush.tip_is_color = is_color;
}

/// Set the per-dab sample transform used by the brush dab shaders (row-major
/// `[[m00, m01], [m10, m11]]`). Identity for the primary stroke; a symmetry
/// copy passes the inverse of its linear map so the tip is reflected or
/// rotated along with the dab position.
pub fn set_brush_dab_transform(engine: &mut EngineInner, m00: f32, m01: f32, m10: f32, m11: f32) {
    engine.brush.dab_transform = [m00, m01, m10, m11];
}

pub fn cache_sub_brush_tip(engine: &mut EngineInner, index: u32, data: &[u8], width: u32, height: u32) -> Result<(), String> {
    let idx = sub_tip_slot(index)?;
    while engine.brush.sub_brush_tips.len() <= idx {
        engine.brush.sub_brush_tips.push(None);
    }
    if let Some((old_handle, _, _, _)) = engine.brush.sub_brush_tips[idx].take() {
        engine.texture_pool.release(old_handle);
    }
    let pixel_count = tip_texels(engine, width, height)?;
    let mut sharp = vec![0u8; pixel_count];
    for i in 0..pixel_count {
        sharp[i] = if i < data.len() { data[i] } else { 0 };
    }
    let blur_radius = (width.min(height) / 2).max(1);
    let mut inverted = vec![0u8; pixel_count];
    for i in 0..pixel_count {
        inverted[i] = 255 - sharp[i];
    }
    lopsy_core::filters::blur::gaussian_blur_gray(&mut inverted, width, height, blur_radius);
    let mut min_val = 255u8;
    let mut max_val = 0u8;
    for i in 0..pixel_count {
        if sharp[i] > 5 {
            min_val = min_val.min(inverted[i]);
            max_val = max_val.max(inverted[i]);
        }
    }
    if max_val > min_val {
        for i in 0..pixel_count {
            if sharp[i] > 5 {
                let t = (inverted[i] as f32 - min_val as f32) / (max_val as f32 - min_val as f32);
                inverted[i] = (t.sqrt() * 255.0).round() as u8;
            } else {
                inverted[i] = 255;
            }
        }
    }
    let mut rgba = vec![0u8; pixel_count * 4];
    for i in 0..pixel_count {
        rgba[i * 4] = sharp[i];
        rgba[i * 4 + 1] = inverted[i];
        rgba[i * 4 + 2] = 0;
        rgba[i * 4 + 3] = 255;
    }
    let tex = engine.texture_pool.acquire(width, height)
        ?;
    engine.texture_pool.upload_rgba(tex, 0, 0, width, height, &rgba)
        ?;
    engine.brush.sub_brush_tips[idx] = Some((tex, width, height, false));
    Ok(())
}

pub fn cache_sub_brush_tip_rgba(engine: &mut EngineInner, index: u32, data: &[u8], width: u32, height: u32) -> Result<(), String> {
    let idx = sub_tip_slot(index)?;
    while engine.brush.sub_brush_tips.len() <= idx {
        engine.brush.sub_brush_tips.push(None);
    }
    if let Some((old_handle, _, _, _)) = engine.brush.sub_brush_tips[idx].take() {
        engine.texture_pool.release(old_handle);
    }
    let pixel_count = tip_texels(engine, width, height)?;
    let expected_len = pixel_count * 4;
    if data.len() < expected_len {
        return Err("RGBA sub-brush tip data too short".to_string());
    }
    let mut rgba = vec![0u8; expected_len];
    for i in 0..pixel_count {
        let off = i * 4;
        let a = data[off + 3] as f32 / 255.0;
        rgba[off] = (data[off] as f32 * a + 0.5) as u8;
        rgba[off + 1] = (data[off + 1] as f32 * a + 0.5) as u8;
        rgba[off + 2] = (data[off + 2] as f32 * a + 0.5) as u8;
        rgba[off + 3] = data[off + 3];
    }
    let tex = engine.texture_pool.acquire(width, height)
        ?;
    engine.texture_pool.upload_rgba(tex, 0, 0, width, height, &rgba)
        ?;
    engine.brush.sub_brush_tips[idx] = Some((tex, width, height, true));
    Ok(())
}

pub fn activate_sub_brush_tip(engine: &mut EngineInner, index: u32, angle: f32, is_color: bool) {
    if engine.brush.saved_primary_tip.is_none() {
        engine.brush.saved_primary_tip = Some((
            engine.brush.tip_texture.unwrap_or(TextureHandle::NONE),
            engine.brush.tip_width,
            engine.brush.tip_height,
            engine.brush.tip_is_color,
        ));
    }
    let idx = index as usize;
    if let Some(Some((tex, w, h, cached_is_color))) = engine.brush.sub_brush_tips.get(idx) {
        engine.brush.tip_texture = Some(*tex);
        engine.brush.tip_width = *w;
        engine.brush.tip_height = *h;
        engine.brush.has_tip = true;
        engine.brush.angle = angle;
        engine.brush.tip_is_color = if is_color { true } else { *cached_is_color };
    } else {
        engine.brush.has_tip = false;
        engine.brush.angle = angle;
        engine.brush.tip_is_color = false;
    }
}

pub fn deactivate_sub_brush_tip(engine: &mut EngineInner) {
    if let Some((tex, w, h, is_color)) = engine.brush.saved_primary_tip.take() {
        if tex == TextureHandle::NONE {
            engine.brush.tip_texture = None;
        } else {
            engine.brush.tip_texture = Some(tex);
        }
        engine.brush.tip_width = w;
        engine.brush.tip_height = h;
        engine.brush.tip_is_color = is_color;
    }
}

pub fn clear_sub_brush_tip_cache(engine: &mut EngineInner) {
    for entry in engine.brush.sub_brush_tips.drain(..) {
        if let Some((handle, _, _, _)) = entry {
            engine.texture_pool.release(handle);
        }
    }
    engine.brush.saved_primary_tip = None;
}

pub fn upload_brush_texture(engine: &mut EngineInner, data: &[u8], width: u32, height: u32) -> Result<(), String> {
    let pixel_count = tip_texels(engine, width, height)?;
    let mut rgba = vec![0u8; pixel_count * 4];
    for i in 0..pixel_count {
        let v = if i < data.len() { data[i] } else { 0 };
        rgba[i * 4] = v;
        rgba[i * 4 + 2] = v;
        rgba[i * 4 + 3] = 255;
    }
    // Green is what the height blend reads.
    let ranks = lopsy_core::brush::height_ranks(&data[..pixel_count.min(data.len())]);
    for (texel, rank) in rgba.chunks_exact_mut(4).zip(ranks) {
        texel[1] = rank;
    }
    if let Some(old) = engine.brush.texture.take() {
        engine.texture_pool.release(old);
    }
    let tex = engine.texture_pool.acquire(width, height)
        ?;
    engine.texture_pool.upload_rgba(tex, 0, 0, width, height, &rgba)
        ?;
    engine.texture_pool.set_repeat_wrap(tex);
    engine.brush.texture = Some(tex);
    engine.brush.texture_width = width;
    engine.brush.texture_height = height;
    engine.brush.texture_mean = data.iter().map(|v| f32::from(*v)).sum::<f32>() / 255.0 / data.len().max(1) as f32;
    Ok(())
}

pub fn clear_brush_texture(engine: &mut EngineInner) {
    if let Some(tex) = engine.brush.texture.take() {
        engine.texture_pool.release(tex);
    }
    engine.brush.texture_width = 0;
    engine.brush.texture_height = 0;
    engine.brush.has_texture = false;
}

pub fn set_brush_texture_state(engine: &mut EngineInner, has_texture: bool, scale: f32, blend_mode: u32) {
    engine.brush.has_texture = has_texture;
    engine.brush.texture_scale = scale;
    engine.brush.texture_blend_mode = blend_mode;
}

/// How a texture that is a height (blend mode 3) takes paint.
pub fn set_brush_height_blend(engine: &mut EngineInner, blend: brush_gpu::HeightBlend) {
    engine.brush.height_blend = blend;
}

/// How differently each stroke has the brush's tip, 0 (as it is) to 1.
pub fn set_brush_tip_variation(engine: &mut EngineInner, variation: f32) {
    engine.brush.tip_variation = if variation.is_finite() { variation.clamp(0.0, 1.0) } else { 0.0 };
}

/// For a brush that lays washes, before a stroke of it begins and before it ends:
/// `key` says what brush and colour it is, as strokes merge only with their own, and
/// `now` the time in milliseconds. It counts for the next of the two alone.
pub fn set_wash_clock(engine: &mut EngineInner, key: u32, now: f64) {
    engine.brush.wash_clock = Some(crate::document::paint::wash_gpu::WashClock { key, now });
}

/// How the brush marks, for the dabs from now on.
pub fn set_brush_marks(engine: &mut EngineInner, marks: brush_gpu::MarkStyle) {
    engine.brush.marks = marks;
}

/// The opacity the brush is set to, 0 to 1, for the dabs from now on. A dab's
/// own is less by what a light touch or a fade takes off, and a texture that
/// is a height makes less coverage of that, not a paler mark.
pub fn set_brush_strength(engine: &mut EngineInner, strength: f32) {
    engine.brush.strength = if strength.is_finite() { strength.clamp(0.0, 1.0) } else { 1.0 };
}

/// What a stroke does with its paper, for strokes that begin from now on:
/// whether the brush's texture lies still under all of them, and how much
/// darker their rims dry, 0 (as painted) to 1.
pub fn set_brush_paper_state(engine: &mut EngineInner, is_texture_of_paper: bool, wet_edge: f32) {
    engine.brush.is_texture_of_paper = is_texture_of_paper;
    engine.brush.wet_edge = if wet_edge.is_finite() { wet_edge.clamp(0.0, 1.0) } else { 0.0 };
}

// Built-in brush tip bitmaps — auto-generated from engine/brushes/*.png
include!(concat!(env!("OUT_DIR"), "/builtin_brushes.rs"));

pub fn get_builtin_brush_tip(name: &str) -> Option<Vec<u8>> {
    get_builtin_brush_tip_generated(name)
}

pub fn list_builtin_brush_tips_js() -> String {
    list_builtin_brush_tips()
}

pub fn generate_brush_stamp(size: u32, hardness: f32) -> Vec<f32> {
    lopsy_core::brush::generate_brush_stamp(size, hardness)
}

pub fn interpolate_points(from_x: f64, from_y: f64, to_x: f64, to_y: f64, spacing: f64) -> Vec<f64> {
    lopsy_core::brush::interpolate_points(from_x, from_y, to_x, to_y, spacing)
}

// ============================================================
// Dodge/Burn
// ============================================================

pub fn begin_dodge_burn_stroke(
    engine: &mut EngineInner, layer_id: &str, mode: u32,
) -> Result<(), String> {
    dodge_burn_gpu::begin_dodge_burn_stroke(&mut *engine, layer_id, mode)
        
}

pub fn apply_dodge_burn_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64], size: f32, hardness: f32, exposure: f32,
) {
    dodge_burn_gpu::apply_dodge_burn_dab_batch(&mut *engine, layer_id, points, size, hardness, exposure);
}

pub fn end_dodge_burn_stroke(engine: &mut EngineInner, layer_id: &str) {
    dodge_burn_gpu::end_dodge_burn_stroke(&mut *engine, layer_id);
}

// ============================================================
// Sponge
// ============================================================

pub fn begin_sponge_stroke(
    engine: &mut EngineInner, layer_id: &str, mode: u32,
) -> Result<(), String> {
    sponge_gpu::begin_sponge_stroke(&mut *engine, layer_id, mode)
        
}

pub fn apply_sponge_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64], size: f32, hardness: f32, strength: f32,
) {
    sponge_gpu::apply_sponge_dab_batch(&mut *engine, layer_id, points, size, hardness, strength);
}

pub fn end_sponge_stroke(engine: &mut EngineInner, layer_id: &str) {
    sponge_gpu::end_sponge_stroke(&mut *engine, layer_id);
}

// ============================================================
// Smudge
// ============================================================

pub fn apply_smudge_dab(
    engine: &mut EngineInner, layer_id: &str,
    cx: f64, cy: f64, prev_x: f64, prev_y: f64,
    size: f32, strength: f32,
) {
    smudge_gpu::apply_smudge_dab(&mut *engine, layer_id, cx, cy, prev_x, prev_y, size, strength);
}

pub fn apply_smudge_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64], size: f32, strength: f32,
) {
    smudge_gpu::apply_smudge_dab_batch(&mut *engine, layer_id, points, size, strength);
}

// ============================================================
// Clone Stamp
// ============================================================

pub fn apply_stamp_dab(
    engine: &mut EngineInner, layer_id: &str,
    dest_x: f64, dest_y: f64,
    source_offset_x: f64, source_offset_y: f64, size: f32,
) {
    clone_stamp_gpu::apply_clone_stamp_dab(&mut *engine, layer_id, dest_x, dest_y, source_offset_x, source_offset_y, size);
}

pub fn apply_stamp_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64], source_offset_x: f64, source_offset_y: f64, size: f32,
) {
    clone_stamp_gpu::apply_clone_stamp_dab_batch(&mut *engine, layer_id, points, source_offset_x, source_offset_y, size);
}

// ============================================================
// Healing Brush
// ============================================================

pub fn apply_healing_dab(
    engine: &mut EngineInner, layer_id: &str,
    dest_x: f64, dest_y: f64,
    source_offset_x: f64, source_offset_y: f64,
    size: f32, opacity: f32,
) {
    healing_brush_gpu::apply_healing_dab(&mut *engine, layer_id, dest_x, dest_y, source_offset_x, source_offset_y, size, opacity);
}

pub fn apply_healing_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64], source_offset_x: f64, source_offset_y: f64,
    size: f32, opacity: f32,
) {
    healing_brush_gpu::apply_healing_dab_batch(&mut *engine, layer_id, points, source_offset_x, source_offset_y, size, opacity);
}

// ============================================================
// Layer Mask GPU Painting
// ============================================================
// All coordinates are document space; see `mask_paint_gpu`.

pub fn paint_mask_dab(
    engine: &mut EngineInner, layer_id: &str,
    cx: f64, cy: f64,
    size: f32, hardness: f32, opacity: f32, mode: u32,
) {
    mask_paint_gpu::paint_mask_dab(&mut *engine, layer_id, cx, cy, size, hardness, opacity, mode);
}

pub fn paint_mask_dab_batch(
    engine: &mut EngineInner, layer_id: &str,
    points: &[f64],
    size: f32, hardness: f32, opacity: f32, mode: u32,
) {
    mask_paint_gpu::paint_mask_dab_batch(&mut *engine, layer_id, points, size, hardness, opacity, mode);
}

pub fn draw_mask_pencil_line(
    engine: &mut EngineInner, layer_id: &str,
    x0: f64, y0: f64, x1: f64, y1: f64,
    a: f32, size: f32, mode: u32,
) {
    mask_paint_gpu::draw_mask_pencil_line(&mut *engine, layer_id, x0, y0, x1, y1, a, size, mode);
}

pub async fn fill_mask(
    cx: Cx, layer_id: String,
    doc_x: i32, doc_y: i32,
    tolerance: u32, contiguous: bool, mode: u32,
) {
    mask_paint_gpu::fill_mask(&cx, &layer_id, doc_x, doc_y, tolerance, contiguous, mode).await;
}

pub fn render_mask_linear_gradient(
    engine: &mut EngineInner, layer_id: &str,
    start_x: f64, start_y: f64, end_x: f64, end_y: f64, stops_json: &str,
) {
    mask_paint_gpu::render_mask_linear_gradient(&mut *engine, layer_id, start_x, start_y, end_x, end_y, stops_json);
}

pub fn render_mask_radial_gradient(
    engine: &mut EngineInner, layer_id: &str,
    cx: f64, cy: f64, radius: f64, stops_json: &str,
) {
    mask_paint_gpu::render_mask_radial_gradient(&mut *engine, layer_id, cx, cy, radius, stops_json);
}

pub fn read_mask_texture(engine: &mut EngineInner, layer_id: &str) -> Read<Option<Vec<u8>>> {
    mask_paint_gpu::read_mask_texture(&mut *engine, layer_id)
}
