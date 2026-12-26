use lopsy_core::dab_rect::{dab_rect, DirtyRect};
use lopsy_core::geometry::Rect;
use crate::document::paint::coverage_stroke_gpu::{self as coverage, CoverageTool};
use crate::document::paint::stroke_finish_gpu as finish;
use crate::document::paint::wash_gpu as wash;
use crate::engine::EngineInner;
use crate::gpu::pass::{Blend, Target};
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::params::brush::{BrushDabParams, EraserDabParams, PencilDabParams};
use crate::gpu::uniforms::Mat2;
use crate::gpu::params::composite::CompositeParams;

/// `handle`, if it still names a live texture.
fn live_texture(engine: &EngineInner, handle: Option<TextureHandle>) -> Option<TextureHandle> {
    handle.filter(|&h| engine.texture_pool.contains(h))
}

fn layer_offset(engine: &EngineInner, layer_id: &str) -> (f32, f32) {
    engine.layer_stack.iter()
        .find(|l| l.id == layer_id)
        .map(|l| (l.x as f32, l.y as f32))
        .unwrap_or((0.0, 0.0))
}

/// A number that is far from that of the stroke before, on the same layer.
fn stroke_seed(layer_id: &str, number: u32) -> u32 {
    let layer = layer_id.bytes().fold(0x9E37_79B9_u32, |hash, byte| (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193));
    let mut seed = layer ^ number.wrapping_mul(0x9E37_79B1);
    for by in [0x85EB_CA6B_u32, 0xC2B2_AE35] {
        seed = (seed ^ (seed >> 15)).wrapping_mul(by);
    }
    seed ^ (seed >> 16)
}

pub fn begin_stroke(engine: &mut EngineInner, layer_id: &str) -> Result<(), String> {
    // An eraser stroke that never reached `end_stroke` is baked, not lost.
    coverage::end_stroke(engine, layer_id, CoverageTool::Eraser);
    engine.ensure_layer_full_size(layer_id)?;

    // Track whether this stroke should apply the brush texture during compositing.
    // Only brush strokes use texture; pencil/eraser override this to false.
    engine.brush.stroke_use_brush_texture.insert(
        layer_id.to_string(),
        engine.brush.has_texture,
    );

    // Each stroke turns its texture its own way, and one drawn again in the
    // same order the same: by the layer and the stroke's number.
    engine.brush.stroke_number = engine.brush.stroke_number.wrapping_add(1);
    let seed = stroke_seed(layer_id, engine.brush.stroke_number);
    engine.brush.stroke_texture_rotation = (seed as f32 / u32::MAX as f32) * std::f32::consts::TAU;
    engine.brush.stroke_texture_origin_set = false;
    finish::begin(engine, layer_id);
    let reopened = wash::reopen(engine, layer_id);

    // Create a stroke texture matching the layer size
    if let Some(&layer_tex) = engine.layer_textures.get(layer_id) {
        let (w, h) = engine.texture_pool.get_size(layer_tex).unwrap_or((1, 1));
        let stroke_tex = match reopened {
            Some(texture) => texture,
            None => engine.texture_pool.acquire(w, h)?,
        };
        engine.brush.stroke_textures.insert(layer_id.to_string(), stroke_tex);

        if engine.brush.stroke_fbo.is_none() {
            let fbo = engine.fbo_pool.create()?;
            engine.brush.stroke_fbo = Some(fbo);
        }

        if let (Some(fbo), Some(tex)) = (engine.brush.stroke_fbo, engine.texture_pool.get(stroke_tex)) {
            engine.fbo_pool.attach_texture(fbo, tex);
            engine.fbo_pool.unbind();
        }
    }
    Ok(())
}

/// Pre-allocate the GPU resources that `begin_stroke` would otherwise
/// allocate at the start of a stroke, so the first stroke on a large canvas
/// doesn't pay a visible texture-allocation hesitation. Idempotent — safe to
/// call repeatedly. No-op when there is already an active stroke for this
/// layer.
pub fn prewarm_stroke(engine: &mut EngineInner, layer_id: &str) -> Result<(), String> {
    // If a stroke is already in progress, the resources are already live —
    // don't disturb them.
    if engine.brush.stroke_textures.contains_key(layer_id) {
        return Ok(());
    }

    engine.ensure_layer_full_size(layer_id)?;

    if engine.brush.stroke_fbo.is_none() {
        let fbo = engine.fbo_pool.create()?;
        engine.brush.stroke_fbo = Some(fbo);
    }

    if let Some(&layer_tex) = engine.layer_textures.get(layer_id) {
        if let Some((w, h)) = engine.texture_pool.get_size(layer_tex) {
            if w > 0 && h > 0 {
                // Acquire a stroke-sized texture and release it immediately
                // so a freshly-sized texture sits in the pool ready for the
                // next `begin_stroke` call.
                let warm = engine.texture_pool.acquire(w, h)?;
                engine.texture_pool.release(warm);
            }
        }
    }

    Ok(())
}

pub fn apply_dab(
    engine: &mut EngineInner,
    layer_id: &str,
    cx: f64, cy: f64,
    size: f32, hardness: f32,
    r: f32, g: f32, b: f32, a: f32,
    opacity: f32, flow: f32,
    size_jitter: f32, angle_jitter: f32, opacity_jitter: f32,
) {
    apply_dab_batch(engine, layer_id, &[cx, cy], size, hardness, r, g, b, a, opacity, flow, size_jitter, angle_jitter, opacity_jitter);
}

pub fn apply_dab_batch(
    engine: &mut EngineInner,
    layer_id: &str,
    points: &[f64],
    size: f32, hardness: f32,
    r: f32, g: f32, b: f32, a: f32,
    opacity: f32, flow: f32,
    size_jitter: f32, angle_jitter: f32, opacity_jitter: f32,
) {
    // Track brush opacity for this stroke so end_stroke and the compositor can use it
    engine.brush.stroke_opacity.insert(layer_id.to_string(), opacity);

    let ink = DabInk { color: [r, g, b, a], flow, size_jitter, angle_jitter, opacity_jitter };
    let angle = engine.brush.angle;
    let dabs = points.chunks_exact(2).map(|p| BrushDab { x: p[0] as f32, y: p[1] as f32, size, hardness, opacity, angle, ..BrushDab::default() });
    paint_dabs(engine, layer_id, &ink, dabs);
}

/// One dab with its own dynamics, for a host whose pen changes them from
/// dab to dab (pressure, tilt, azimuth).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BrushDab {
    /// The centre, in the layer texture's texels.
    pub x: f32,
    pub y: f32,
    /// Diameter in texels.
    pub size: f32,
    /// 0 (soft) to 1.
    pub hardness: f32,
    /// 0 to 1. Overlapping dabs of one stroke keep the highest, not the sum.
    pub opacity: f32,
    /// Radians the brush tip is turned anticlockwise; a round brush has none.
    pub angle: f32,
    /// How far the brush has run out of paint, 0 to 1: it leaves streaks and
    /// the peaks of the paper, then nothing.
    pub dryness: f32,
    /// For a brush that runs dry: how far the stroke has come, in texels, and
    /// which way it goes, in radians clockwise from the right.
    pub travelled: f32,
    pub heading: f32,
    /// And the size of the brush, whatever this dab's is, in texels.
    pub full_size: f32,
    /// For a brush whose paint is thick: how much of a lip it leaves here, 0 to 1,
    /// or how sharply it turns, 0 to -1.
    pub lip: f32,
    /// 1 where the brush lifts, else 0. One that runs dry ends its tracks there in the
    /// shape of its tip.
    pub lifts: f32,
}

impl BrushDab {
    fn dry(&self) -> [f32; 4] {
        let (y, x) = self.heading.sin_cos();
        [self.dryness, self.travelled, x, y]
    }
}

/// What every dab of a run is drawn with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DabInk {
    /// Straight-alpha RGB and alpha.
    pub color: [f32; 4],
    pub flow: f32,
    pub size_jitter: f32,
    pub angle_jitter: f32,
    pub opacity_jitter: f32,
}

/// Paint `dabs` on the layer's stroke in progress (`begin_stroke`), or on
/// the layer itself without one: one GPU pass however much the dabs differ,
/// where a batch of `apply_dab_batch` shares one size and opacity.
pub fn paint_dabs(engine: &mut EngineInner, layer_id: &str, ink: &DabInk, dabs: impl IntoIterator<Item = BrushDab>) {
    // Get stroke texture (or layer texture if no active stroke)
    let stroke_tex = engine.brush.stroke_textures.get(layer_id).copied();
    let target_tex = stroke_tex.or_else(|| engine.layer_textures.get(layer_id).copied());
    let Some(tex_handle) = target_tex else { return };

    // Dab accumulation blending.
    // Alpha/circle brushes: MAX blending — each pixel takes the highest
    // alpha from any overlapping dab, preventing opacity compounding.
    // Color brushes: premultiplied alpha "over" compositing — overlapping
    // rotated dabs layer correctly instead of per-channel MAX which would
    // create phantom colors (e.g. blue + orange → pink).
    let is_color_tip = engine.brush.has_tip && engine.brush.tip_is_color;
    let blend = if is_color_tip { Blend::PremulOver } else { Blend::Max };
    let Some(height) = finish::height_plane(engine, layer_id) else {
        draw_dabs(engine, layer_id, tex_handle, ink, blend, is_color_tip, dabs);
        engine.mark_layer_dirty(layer_id);
        return;
    };
    let dabs: Vec<BrushDab> = dabs.into_iter().collect();
    draw_dabs(engine, layer_id, tex_handle, ink, blend, is_color_tip, dabs.iter().copied());
    // The same tip, whole, for how thick the paint lies.
    let whole = DabInk { flow: 1.0, opacity_jitter: 0.0, ..*ink };
    draw_dabs_as(engine, layer_id, height, &whole, Blend::Max, is_color_tip, Drawn::Thickness, dabs.into_iter().map(|d| BrushDab { opacity: 1.0, ..d }));
    engine.mark_layer_dirty(layer_id);
}

/// The texels of a `w` by `h` texture a dab may write; `None` when it
/// misses the texture.
///
/// The bounding half-extent uses sqrt(2)/2 * size so rotated custom
/// brush tips (whose sampled region is a rotated unit square scaled by
/// size) fit inside. +2 px covers the smoothstep edge feather and any
/// sub-pixel drift from the float→int conversion. Jitter only shrinks a
/// dab, never grows it past its size.
pub fn dab_scissor(dab: &BrushDab, w: u32, h: u32) -> Option<Rect> {
    let half_extent = (dab.size * 0.5 * std::f32::consts::SQRT_2).ceil() as i32 + 2;
    let x0 = (dab.x.floor() as i32).saturating_sub(half_extent).max(0);
    let y0 = (dab.y.floor() as i32).saturating_sub(half_extent).max(0);
    let x1 = (dab.x.ceil() as i32).saturating_add(half_extent).min(w as i32);
    let y1 = (dab.y.ceil() as i32).saturating_add(half_extent).min(h as i32);
    (x1 > x0 && y1 > y0).then(|| Rect::new(x0, y0, (x1 - x0) as u32, (y1 - y0) as u32))
}

/// What of a dab is drawn.
#[derive(Clone, Copy, PartialEq)]
enum Drawn {
    Paint,
    Thickness,
}

/// Draw `dabs` with the brush's tip and texture into `target`, a texture
/// the size of the layer's.
fn draw_dabs(
    engine: &mut EngineInner,
    layer_id: &str,
    target: TextureHandle,
    ink: &DabInk,
    blend: Blend,
    is_color_tip: bool,
    dabs: impl IntoIterator<Item = BrushDab>,
) {
    draw_dabs_as(engine, layer_id, target, ink, blend, is_color_tip, Drawn::Paint, dabs);
}

fn draw_dabs_as(
    engine: &mut EngineInner,
    layer_id: &str,
    target: TextureHandle,
    ink: &DabInk,
    blend: Blend,
    is_color_tip: bool,
    drawn: Drawn,
    dabs: impl IntoIterator<Item = BrushDab>,
) {
    let mut dabs = dabs.into_iter().peekable();
    let Some(&first) = dabs.peek() else { return };
    let (w, h) = engine.texture_pool.get_size(target).unwrap_or((1, 1));

    // Set stroke origin from first dab position if not yet set
    if !engine.brush.stroke_texture_origin_set {
        engine.brush.stroke_texture_origin = (first.x, first.y);
        engine.brush.stroke_texture_origin_set = true;
    }

    let shader = if is_color_tip {
        &engine.shaders.brush_dab_color
    } else if engine.brush.has_tip {
        &engine.shaders.brush_dab_alpha
    } else {
        &engine.shaders.brush_dab_circle
    };

    let has_selection = engine.selection_mask_texture.is_some();
    // Layer offset for selection mask coordinate mapping
    let (layer_ox, layer_oy) = layer_offset(engine, layer_id);
    let use_brush_tip = engine.brush.has_tip && engine.brush.tip_texture.is_some();
    let tip_aspect = if use_brush_tip && engine.brush.tip_width > 0 && engine.brush.tip_height > 0 {
        let max_dim = engine.brush.tip_width.max(engine.brush.tip_height) as f32;
        (engine.brush.tip_width as f32 / max_dim, engine.brush.tip_height as f32 / max_dim)
    } else {
        (1.0, 1.0)
    };
    let [m00, m01, m10, m11] = engine.brush.dab_transform;
    let use_brush_texture = engine.brush.has_texture && engine.brush.texture.is_some();

    let (stroke_origin, texture_rotation) = grain_place(engine, (layer_ox, layer_oy));

    // No stamp texture needed — computed analytically in shader
    let base = BrushDabParams {
        brush_color: ink.color,
        opacity: first.opacity,
        flow: ink.flow,
        hardness: first.hardness,
        center: [first.x, first.y],
        size: first.size,
        tex_size: [w as f32, h as f32],
        has_selection: i32::from(has_selection),
        doc_size: [engine.doc_width as f32, engine.doc_height as f32],
        layer_offset: [layer_ox, layer_oy],
        angle: if use_brush_tip { first.angle } else { 0.0 },
        // GLSL mat2 is column-major.
        dab_transform: Mat2([m00, m10, m01, m11]),
        tip_aspect: [tip_aspect.0, tip_aspect.1],
        size_jitter: ink.size_jitter,
        angle_jitter: ink.angle_jitter,
        opacity_jitter: ink.opacity_jitter,
        has_brush_texture: i32::from(use_brush_texture),
        texture_scale: engine.brush.texture_scale,
        texture_blend_mode: engine.brush.texture_blend_mode as i32,
        brush_texture_size: [engine.brush.texture_width as f32, engine.brush.texture_height as f32],
        stroke_origin,
        texture_rotation,
        height: engine.brush.height_blend.packed(),
        stroke_place: stroke_place(engine.brush.stroke_number),
        strength: engine.brush.strength,
        dry: first.dry(),
        full_size: first.full_size.max(1.0),
        lifts: 0.0,
        tip_warp: tip_warp(engine.brush.tip_variation, engine.brush.stroke_number),
        dry_look: [engine.brush.marks.dry_look, f32::from(use_brush_texture && engine.brush.is_texture_of_paper)],
        is_fine: i32::from(engine.brush.marks.is_fine),
        edge_variation: engine.brush.marks.edge_variation,
        streakiness: engine.brush.marks.streakiness,
        has_own_heights: i32::from(engine.brush.marks.has_own_heights),
        relief: [f32::from(drawn == Drawn::Thickness), engine.brush.marks.push, first.lip],
    };
    let mut pass = engine.pass(shader, base);
    if let Some(mask) = live_texture(engine, engine.selection_mask_texture) {
        pass = pass.texture("u_selectionMask", mask);
    }
    // Custom brush tip texture (for alpha and color variants)
    if use_brush_tip {
        if let Some(tip) = live_texture(engine, engine.brush.tip_texture) {
            pass = pass.texture("u_brushTip", tip);
        }
    }
    if use_brush_texture {
        if let Some(tex) = live_texture(engine, engine.brush.texture) {
            pass = pass.texture("u_brushTexture", tex);
        }
    }

    // Scissor each dab to its bounding box so the fragment shader only
    // runs on the pixels it will actually write. Without this, every dab
    // runs the FS on the full stroke texture (e.g. 2550x3300 for a letter
    // canvas) and discards >99.98% of invocations for a typical brush size.
    let Some(mut pass) = pass.blend(blend).begin(Target::Texture(target)) else { return };
    let (mut painted, mut largest, mut full_size) = (DirtyRect::default(), 0.0_f32, 0.0_f32);
    for dab in dabs {
        let Some(rect) = dab_scissor(&dab, w, h) else { continue };
        pass.set(&BrushDabParams {
            center: [dab.x, dab.y],
            size: dab.size,
            hardness: dab.hardness,
            opacity: dab.opacity,
            angle: if use_brush_tip { dab.angle } else { 0.0 },
            dry: dab.dry(),
            full_size: dab.full_size.max(1.0),
            lifts: dab.lifts,
            relief: [base.relief[0], base.relief[1], dab.lip],
            ..base
        });
        pass.draw_in(rect);
        painted.add(Some(rect));
        largest = largest.max(dab.size);
        full_size = full_size.max(dab.full_size);
    }
    pass.end();
    if let Some(rect) = painted.get() {
        finish::note(engine, layer_id, largest, full_size, rect);
    }
}

/// How a texture that is the paper's height takes paint (blend mode 3), each
/// 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HeightBlend {
    /// How much of the paper full coverage covers, from the peaks down.
    pub fill: f32,
    /// Half of the span of heights over which paint thins to nothing.
    pub softness: f32,
    /// The share of the paint that lies in the pits too.
    pub haze: f32,
    /// How differently each stroke meets the paper: strokes over each other
    /// then fill what one alone leaves bare. An overlaid texture has this too.
    pub build_up: f32,
}

impl Default for HeightBlend {
    fn default() -> Self {
        HeightBlend { fill: 1.0, softness: 0.12, haze: 0.0, build_up: 0.0 }
    }
}

impl HeightBlend {
    /// In range, and with an edge the shader can divide by.
    fn packed(self) -> [f32; 4] {
        let within = |v: f32, min: f32, max: f32, or: f32| if v.is_finite() { v.clamp(min, max) } else { or };
        let usual = HeightBlend::default();
        [
            within(self.fill, 0.0, 1.0, usual.fill),
            within(self.softness, 0.005, 1.0, usual.softness),
            within(self.haze, 0.0, 1.0, usual.haze),
            within(self.build_up, 0.0, 1.0, usual.build_up),
        ]
    }
}

/// How a brush marks, beyond its tip, its texture and its dabs. All of it is off
/// by default, and then a stroke is what it is without any.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct MarkStyle {
    /// How the last of the paint looks, 0 to 1: 0 is ink, whose tracks stay
    /// whole and strong; 1 thick paint, in fine, broken, paler scratches.
    pub dry_look: f32,
    /// Lines under two pixels thin and pale, instead of staying a pixel and a
    /// half wide and climbing in steps.
    pub is_fine: bool,
    /// A texture that starts with each stroke does so at a place of the stroke's
    /// own, not at its middle.
    pub is_grain_anywhere: bool,
    /// How unevenly each stroke's tip ends along the stroke, 0 to 1, and so where
    /// it is set down and where it lifts. For a tip that is a picture.
    pub edge_variation: f32,
    /// How much less paint some hairs carry than others, 0 to 1, so that a stroke
    /// is streaked along its way. A dab has to say its heading.
    pub streakiness: f32,
    /// For blend mode 3: a texture's heights are its brightness, not their rank,
    /// so that one with a few pits in a flat field stays one.
    pub has_own_heights: bool,
    /// How thick the paint lies, 0 (flat) to 1: light falls on it from the upper
    /// left. For strokes that begin from now on, whose dabs say their heading.
    pub body: f32,
    /// How much the tool pushes the paint aside, 0 for a brush's furrows to 1 for a
    /// knife: a smooth middle between two ridges.
    pub push: f32,
    /// Strokes laid before the last has dried merge with it (`wash_gpu`).
    pub is_wash: bool,
}

impl MarkStyle {
    /// From what a host sends: its numbers in the order of the fields. Those it
    /// leaves out, or that make no sense, are off.
    pub fn from_numbers(numbers: &[f64]) -> Self {
        let share = |i: usize| numbers.get(i).copied().filter(|v| v.is_finite()).unwrap_or(0.0).clamp(0.0, 1.0) as f32;
        MarkStyle { dry_look: share(0), is_fine: share(1) >= 0.5, is_grain_anywhere: share(2) >= 0.5, edge_variation: share(3), streakiness: share(4), has_own_heights: share(5) >= 0.5, body: share(6), push: share(7), is_wash: share(8) >= 0.5 }
    }
}

/// How stroke `number` changes the tip across its height, which is across the
/// stroke for a tip that turns with it, so that strokes over each other do not
/// lay their streaks in the same places: turned over or not, a push of the
/// middle to one side, and a squeeze towards it or away. Neither folds the tip:
/// together they move no hair past another.
fn tip_warp(variation: f32, number: u32) -> [f32; 4] {
    if variation <= 0.0 {
        return [0.0; 4];
    }
    let seed = stroke_seed("tip", number);
    let part = |shift: u32| ((seed >> shift) & 0x3ff) as f32 / 1023.0 * 2.0 - 1.0;
    let side = if seed >> 31 == 0 { 1.0 } else { -1.0 };
    [side, part(0) * 0.55 * variation, part(10) * 0.055 * variation, 0.0]
}

/// What sets stroke `number` apart from the last ones, each 0 to 1: where in
/// the texture, in tiles, it finds the other height it meets, and which hairs
/// of its brush run dry first.
fn stroke_place(number: u32) -> [f32; 2] {
    // The two-dimensional golden ratio's steps, which spread evenly.
    [0.754_877_7, 0.569_840_3].map(|step| (0.5 + f64::from(number % 4096) * step).fract() as f32)
}

/// Where the brush's texture has its origin, in the layer's texels, and how
/// far it is turned: at the stroke's first dab and by the stroke's angle; or,
/// if it is the paper's, at the document's corner and not at all, so that
/// every stroke, on every layer, finds the same grain in the same place.
fn grain_place(engine: &EngineInner, layer_offset: (f32, f32)) -> ([f32; 2], f32) {
    if engine.brush.is_texture_of_paper {
        return ([-layer_offset.0, -layer_offset.1], 0.0);
    }
    let (mut x, mut y) = engine.brush.stroke_texture_origin;
    if engine.brush.marks.is_grain_anywhere {
        let [across, down] = stroke_place(engine.brush.stroke_number);
        x += across * engine.brush.texture_width as f32 * engine.brush.texture_scale;
        y += down * engine.brush.texture_height as f32 * engine.brush.texture_scale;
    }
    ([x, y], engine.brush.stroke_texture_rotation)
}

/// Render a pencil line as hard, aliased square dabs entirely on the GPU.
///
/// The previous implementation read the full selection mask back to the CPU on
/// every call and built/uploaded a pixel buffer per interpolated point, which
/// made strokes on large canvases unusably slow. This mirrors `apply_dab_batch`:
/// the dabs are drawn with a dedicated shader (scissored to each block) and the
/// selection mask is sampled on the GPU, so nothing leaves the GPU.
pub fn draw_pencil_line(
    engine: &mut EngineInner,
    layer_id: &str,
    x0: f64, y0: f64, x1: f64, y1: f64,
    r: f32, g: f32, b: f32, a: f32, size: f32,
) {
    if size <= 0.0 { return; }

    if !engine.brush.stroke_textures.contains_key(layer_id) {
        if begin_stroke(engine, layer_id).is_err() { return; }
    }
    // Pencil strokes never use the brush texture during compositing.
    engine.brush.stroke_use_brush_texture.insert(layer_id.to_string(), false);
    // Nor is anything done to them as a whole.
    finish::forget(engine, layer_id);

    let Some(&stroke_tex) = engine.brush.stroke_textures.get(layer_id) else { return };
    let (w, h) = engine.texture_pool.get_size(stroke_tex).unwrap_or((1, 1));

    let points = lopsy_core::brush::interpolate_points(x0, y0, x1, y1, 1.0);
    if points.len() < 2 { return; }

    // Break any accidental feedback loop (see apply_dab_batch).

    let has_selection = engine.selection_mask_texture.is_some();
    let (layer_ox, layer_oy) = layer_offset(engine, layer_id);

    let params = PencilDabParams {
        color: [r, g, b, a],
        center: [points[0] as f32, points[1] as f32],
        size,
        tex_size: [w as f32, h as f32],
        has_selection: i32::from(has_selection),
        doc_size: [engine.doc_width as f32, engine.doc_height as f32],
        layer_offset: [layer_ox, layer_oy],
    };
    let mut pass = engine.pass(&engine.shaders.pencil_dab, params);
    if let Some(mask) = live_texture(engine, engine.selection_mask_texture) {
        pass = pass.texture("u_selectionMask", mask);
    }
    // MAX blending so overlapping dabs along the stroke don't compound alpha.
    let pass = pass.blend(Blend::Max);

    // Scissor each dab to its block so the fragment shader only runs over the
    // pixels it writes, not the whole stroke texture.
    let tex_w_i = w as i32;
    let tex_h_i = h as i32;
    let half = (size / 2.0).floor() as i32;
    let block = size.ceil() as i32;

    if let Some(mut dabs) = pass.begin(Target::Texture(stroke_tex)) {
        for chunk in points.chunks(2) {
            if chunk.len() < 2 { break; }
            let cx = chunk[0] as f32;
            let cy = chunk[1] as f32;

            let lo_x = (cx.floor() as i32 - half).max(0);
            let lo_y = (cy.floor() as i32 - half).max(0);
            let hi_x = (cx.floor() as i32 - half + block).min(tex_w_i);
            let hi_y = (cy.floor() as i32 - half + block).min(tex_h_i);
            if hi_x <= lo_x || hi_y <= lo_y { continue; }

            dabs.set(&PencilDabParams { center: [cx, cy], ..params });
            dabs.draw_in(Rect::new(lo_x, lo_y, (hi_x - lo_x) as u32, (hi_y - lo_y) as u32));
        }
        dabs.end();
    }

    engine.mark_layer_dirty(layer_id);
    engine.needs_recomposite = true;
}

pub fn apply_eraser_dab(
    engine: &mut EngineInner,
    layer_id: &str,
    cx: f64, cy: f64,
    size: f32, hardness: f32, opacity: f32,
) {
    apply_eraser_dab_batch(engine, layer_id, &[cx, cy], size, hardness, opacity);
}

/// Erase along `points`. Inside a stroke (between `begin_stroke` and
/// `end_stroke`) each dab MAX-accumulates `stamp × opacity` into the
/// stroke's coverage (`coverage_stroke_gpu`, `CoverageTool::Eraser`), and
/// the layer is erased by that coverage once, at `end_stroke`: overlapping
/// dabs never erase a texel by more than the Opacity, as the brush never
/// paints past it. Outside a stroke the batch is its own stroke.
pub fn apply_eraser_dab_batch(
    engine: &mut EngineInner,
    layer_id: &str,
    points: &[f64],
    size: f32, hardness: f32, opacity: f32,
) {
    let has_coverage = coverage::coverage_texture(engine, layer_id, CoverageTool::Eraser).is_some();
    let in_stroke = has_coverage || engine.brush.stroke_textures.contains_key(layer_id);
    if !has_coverage {
        // The eraser draws into coverage, not the brush's stroke texture
        // `begin_stroke` made for it.
        if let Some(stroke_tex) = engine.brush.stroke_textures.remove(layer_id) {
            engine.texture_pool.release(stroke_tex);
        }
        engine.brush.stroke_use_brush_texture.remove(layer_id);
        if coverage::begin_stroke(engine, layer_id, 0, CoverageTool::Eraser).is_err() {
            return;
        }
    }

    accumulate_eraser_dabs(engine, layer_id, points, size, hardness, opacity);

    if !in_stroke {
        coverage::end_stroke(engine, layer_id, CoverageTool::Eraser);
    }
}

fn accumulate_eraser_dabs(
    engine: &mut EngineInner,
    layer_id: &str,
    points: &[f64],
    size: f32, hardness: f32, opacity: f32,
) {
    let Some(coverage_tex) = coverage::coverage_texture(engine, layer_id, CoverageTool::Eraser) else {
        return;
    };
    if !engine.texture_pool.contains(coverage_tex) {
        return;
    }
    let (w, h) = engine.texture_pool.get_size(coverage_tex).unwrap_or((1, 1));

    let stamp_size = size.ceil() as u32;
    if stamp_size == 0 { return; }
    let stamp = lopsy_core::brush::generate_brush_stamp(stamp_size, hardness);
    let mut stamp_rgba = vec![0u8; (stamp_size * stamp_size * 4) as usize];
    for i in 0..(stamp_size * stamp_size) as usize {
        let v = if i < stamp.len() { (stamp[i] * 255.0) as u8 } else { 0 };
        stamp_rgba[i * 4] = v;
        stamp_rgba[i * 4 + 1] = 0;
        stamp_rgba[i * 4 + 2] = 0;
        stamp_rgba[i * 4 + 3] = 255;
    }

    let stamp_tex = match engine.texture_pool.acquire(stamp_size, stamp_size) {
        Ok(h) => h,
        Err(_) => return,
    };
    let _ = engine.texture_pool.upload_rgba(stamp_tex, 0, 0, stamp_size, stamp_size, &stamp_rgba);

    let has_sel = engine.selection_mask_texture.is_some();
    let (layer_ox, layer_oy) = layer_offset(engine, layer_id);
    let params = EraserDabParams {
        opacity,
        center: match points {
            [x, y, ..] => [*x as f32, *y as f32],
            _ => [0.0, 0.0],
        },
        size,
        tex_size: [w as f32, h as f32],
        has_selection: i32::from(has_sel),
        doc_size: [engine.doc_width as f32, engine.doc_height as f32],
        layer_offset: [layer_ox, layer_oy],
    };

    let mut touched = DirtyRect::default();
    {
        let mut pass = engine.pass(&engine.shaders.eraser_dab, params)
            .texture("u_stampTex", stamp_tex);
        if let Some(mask) = live_texture(engine, engine.selection_mask_texture) {
            pass = pass.texture("u_selectionMask", mask);
        }
        if let Some(mut dabs) = pass.blend(Blend::Max).begin(Target::Texture(coverage_tex)) {
            for chunk in points.chunks_exact(2) {
                let (cx, cy) = (chunk[0] as f32, chunk[1] as f32);
                let Some(rect) = dab_rect(cx, cy, size, w, h) else { continue };
                touched.add(Some(rect));
                dabs.set(&EraserDabParams { center: [cx, cy], ..params });
                dabs.draw_in(rect);
            }
            dabs.end();
        }
    }

    engine.texture_pool.release(stamp_tex);
    coverage::note_touched(engine, layer_id, touched.get());
}

pub fn end_stroke(engine: &mut EngineInner, layer_id: &str) {
    coverage::end_stroke(engine, layer_id, CoverageTool::Eraser);
    let content = engine.layer_content_gen(layer_id);
    let _stroke_opacity = engine.brush.stroke_opacity.remove(layer_id).unwrap_or(1.0);

    engine.brush.stroke_use_brush_texture.remove(layer_id);
    let shown = finish::shown_stroke(engine, layer_id);
    let Some(stroke_tex) = engine.brush.stroke_textures.remove(layer_id) else {
        finish::forget(engine, layer_id);
        engine.mark_layer_dirty(layer_id);
        // There was no stroke to end.
        wash::same_content(engine, layer_id, content);
        return;
    };
    let shown = shown.unwrap_or(stroke_tex);
    let under = wash::lift_under(engine, layer_id);
    merge_stroke_texture(engine, layer_id, shown);
    if let Some(under) = under {
        wash::keep(engine, layer_id, stroke_tex, under);
        return;
    }
    finish::forget(engine, layer_id);
    engine.texture_pool.release(stroke_tex);
}

/// Composite a premultiplied, layer-sized stroke texture over the layer,
/// and mark the layer dirty.
fn merge_stroke_texture(engine: &mut EngineInner, layer_id: &str, stroke_tex: TextureHandle) {
    if let Some(&layer_tex_handle) = engine.layer_textures.get(layer_id) {
        if engine.texture_pool.contains(stroke_tex)
            && engine.texture_pool.contains(layer_tex_handle)
        {
            let (w, h) = engine.texture_pool.get_size(layer_tex_handle).unwrap_or((1, 1));

            // The composite → blit round-trip needs an intermediate texture at
            // least as large as the layer. The shared scratch texture is only
            // doc-sized, so allocate a temporary when the layer has been
            // expanded beyond the doc (e.g. after alignment of a layer that
            // had been expanded to full doc size).
            let scratch_size = engine.texture_pool.get_size(engine.scratch_texture_a).unwrap_or((1, 1));
            let needs_temp = scratch_size.0 < w || scratch_size.1 < h;
            let intermediate_tex = if needs_temp {
                match engine.texture_pool.acquire(w, h) {
                    Ok(t) => {
                        engine.texture_pool.set_nearest_filter(t);
                        t
                    }
                    Err(_) => {
                        engine.mark_layer_dirty(layer_id);
                        return;
                    }
                }
            } else {
                engine.scratch_texture_a
            };

            if engine.texture_pool.contains(intermediate_tex) {
                // Composite: stroke OVER layer → intermediate
                let _ = engine.pass(&engine.shaders.composite, CompositeParams { opacity: 1.0 })
                    .texture("u_srcTex", stroke_tex)
                    .texture("u_dstTex", layer_tex_handle)
                    .blend(Blend::Off)
                    .viewport(0, 0, w as i32, h as i32)
                    .draw(Target::Texture(intermediate_tex));

                // Blit intermediate → layer
                let _ = engine.pass(&engine.shaders.blit, ())
                    .texture("u_tex", intermediate_tex)
                    .viewport(0, 0, w as i32, h as i32)
                    .draw(Target::Texture(layer_tex_handle));
            }

            if needs_temp {
                engine.texture_pool.release(intermediate_tex);
            }
        }
    }

    engine.mark_layer_dirty(layer_id);
}

/// Composite a straight-alpha RGBA patch over a layer, with its top-left at
/// document position (`x`, `y`). The layer is first expanded to cover the
/// document (as a brush stroke does); the part of the patch outside the
/// layer texture is dropped. Only the patch crosses the bridge, so stroking
/// a path costs its bounding box, not a full-layer readback and re-upload
/// (#1292). Unlike a brush stroke, no brush tip or selection applies.
pub fn composite_patch_onto_layer(
    engine: &mut EngineInner,
    layer_id: &str,
    data: &[u8],
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) -> Result<(), String> {
    if w == 0 || h == 0 || data.len() < (w * h * 4) as usize {
        return Err("patch data does not match its size".into());
    }
    engine.ensure_layer_full_size(layer_id)?;
    let layer_tex = *engine.layer_textures.get(layer_id).ok_or("layer has no texture")?;
    let (lw, lh) = engine.texture_pool.get_size(layer_tex).unwrap_or((1, 1));
    let (lx, ly) = engine.layer_stack.iter()
        .find(|l| l.id == layer_id)
        .map(|l| (l.x, l.y))
        .unwrap_or((0, 0));

    // Clip the patch to the layer texture, in texture-local pixels.
    let x0 = (x - lx).max(0);
    let y0 = (y - ly).max(0);
    let x1 = (x - lx + w as i32).min(lw as i32);
    let y1 = (y - ly + h as i32).min(lh as i32);
    if x1 <= x0 || y1 <= y0 {
        return Ok(());
    }
    let cw = (x1 - x0) as usize;
    let ch = (y1 - y0) as usize;
    let src_x = (x0 - (x - lx)) as usize;
    let src_y = (y0 - (y - ly)) as usize;
    let mut premultiplied = Vec::with_capacity(cw * ch * 4);
    for row in 0..ch {
        let start = ((src_y + row) * w as usize + src_x) * 4;
        for px in data[start..start + cw * 4].chunks_exact(4) {
            let a = px[3] as u32;
            premultiplied.push(((px[0] as u32 * a + 127) / 255) as u8);
            premultiplied.push(((px[1] as u32 * a + 127) / 255) as u8);
            premultiplied.push(((px[2] as u32 * a + 127) / 255) as u8);
            premultiplied.push(px[3]);
        }
    }

    let stroke_tex = engine.texture_pool.acquire(lw, lh)?;
    if let Err(e) = engine.texture_pool.upload_rgba(stroke_tex, x0, y0, cw as u32, ch as u32, &premultiplied) {
        engine.texture_pool.release(stroke_tex);
        return Err(e);
    }
    merge_stroke_texture(engine, layer_id, stroke_tex);
    engine.texture_pool.release(stroke_tex);
    Ok(())
}
