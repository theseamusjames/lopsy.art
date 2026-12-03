//! Whole-layer transform of several layers at once.
//!
//! The Move tool's float lifts one layer's selected pixels. Transforming
//! several selected layers together needs one lifted source per layer, all
//! re-rendered through the same matrix (or homography) about one shared
//! pivot. Each layer's opaque content is copied once into its own source
//! texture when the gesture starts; every pointer-move then re-renders each
//! source straight into its layer texture, so successive drags resample the
//! original pixels instead of compounding.
//!
//! The session counts as a float for `has_float` / `drop_float`: anything
//! that bakes the Move tool's float before an edit (a history push, another
//! tool's press, undo) ends it too. The layer textures already hold the
//! transformed result, so ending a session only frees the sources.

use lopsy_core::float_growth::grow_rect_to_cover;
use lopsy_core::geometry::Rect;
use lopsy_core::homography;
use crate::engine::EngineInner;
use crate::gpu::pass::{Blend, Pass, Scissor, Target};
use crate::gpu::params::core::{TransformAffineParams, TransformPerspectiveParams};
use crate::gpu::params::develop::LensParams;
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::uniforms::{Mat3, Vec4Array};

/// One layer taking part in a multi-layer transform.
pub struct LayerTransformSlot {
    pub layer_id: String,
    /// The layer's content at the start of the session, with a transparent
    /// one-texel border so the bilinear edge fades out instead of clamping.
    source: TextureHandle,
    /// Document rect of `source`.
    source_rect: Rect,
    /// Document rect the next render writes (the transformed source bounds).
    target_rect: Rect,
    /// Document rect the last render wrote; None until the first render, which
    /// clears the whole layer texture.
    written_rect: Option<Rect>,
}

/// Where the source pixels go: an affine map about a centre, the
/// homography taking `orig_rect` onto four corners, or the lens pass
/// (`lopsy_core::lens`), which finds each destination pixel's source itself.
pub enum TransformParams {
    Affine { inv_matrix: [f32; 9], src_center: [f32; 2], dst_center: [f32; 2] },
    Perspective { corners: [f32; 8], orig_rect: [f32; 4] },
    /// `source_origin` is the framed source pixel of the lifted content's
    /// texel (0, 0). The host gives it because a tile's layer holds a window
    /// of the source placed anywhere in the document; the source texture's
    /// own document rect only says where its border is. `gain_map` is the
    /// texture of the pass's gain map ([`gain_map_texture`]), when it has
    /// one.
    Lens { pass: lopsy_core::lens::LensPass, source_origin: [i32; 2], gain_map: Option<TextureHandle> },
}

/// Doc-space placement of the texture a transform samples and of the one it
/// writes.
pub struct TransformTargets {
    pub source: TextureHandle,
    pub source_offset: (f32, f32),
    pub source_size: (f32, f32),
    pub layer_offset: (f32, f32),
    pub layer_size: (f32, f32),
    /// Document rect (x, y, w, h) holding the source's pixels. The affine
    /// shader keeps its bilinear taps inside it and gives axis-aligned edges
    /// exact coverage, so an edge on a whole pixel stays solid (#1466).
    pub content_rect: Option<[f32; 4]>,
}

/// How a transform pass draws into its target texture.
pub struct TransformDraw {
    pub target: TextureHandle,
    pub scissor: Scissor,
    /// `None` covers the whole target.
    pub viewport: Option<[i32; 4]>,
    pub clear: Option<[f32; 4]>,
}

/// Run the affine or perspective transform. Returns `false`, having drawn
/// nothing, if the target or the source no longer exists.
pub fn draw_transform(engine: &EngineInner, params: &TransformParams, t: &TransformTargets, draw: &TransformDraw) -> bool {
    let float_size = [t.source_size.0, t.source_size.1];
    let float_offset = [t.source_offset.0, t.source_offset.1];
    let layer_offset = [t.layer_offset.0, t.layer_offset.1];
    let layer_size = [t.layer_size.0, t.layer_size.1];
    match params {
        TransformParams::Affine { inv_matrix, src_center, dst_center } => {
            let pass = engine.pass(&engine.shaders.transform_affine, TransformAffineParams {
                float_size,
                float_offset,
                layer_offset,
                layer_size,
                inv_matrix: Mat3(*inv_matrix),
                src_center: *src_center,
                dst_center: *dst_center,
                src_rect: t.content_rect.unwrap_or([0.0; 4]),
            });
            finish_transform(pass.texture("u_floatTex", t.source), draw)
        }
        TransformParams::Perspective { corners, orig_rect } => {
            let corner = |i: usize| [corners[i * 2] as f64, corners[i * 2 + 1] as f64];
            let quad_to_square = homography::invert(&homography::square_to_quad(
                corner(0), corner(1), corner(2), corner(3),
            ))
            .map(|m| homography::to_gl_column_major(&m))
            // Degenerate quad: w = 0 everywhere, so every fragment is rejected.
            .unwrap_or([0.0; 9]);
            let pass = engine.pass(&engine.shaders.transform_perspective, TransformPerspectiveParams {
                float_size,
                float_offset,
                layer_offset,
                layer_size,
                orig_rect: *orig_rect,
                quad_to_square: Mat3(quad_to_square),
            });
            finish_transform(pass.texture("u_floatTex", t.source), draw)
        }
        TransformParams::Lens { pass, source_origin, gain_map } => {
            let Ok(program) = engine.shaders.lens() else { return false };
            let params = lens_params(pass, *source_origin, t);
            // Without a map the shader does not read u_gainMap; the source
            // stands in for it.
            let map = gain_map.filter(|_| pass.gain_map.is_some()).unwrap_or(t.source);
            finish_transform(engine.pass(&program, params).texture("u_tex", t.source).texture("u_gainMap", map), draw)
        }
    }
}

/// The lens shader's uniforms for `pass` reading `t.source`: the content is
/// `t.content_rect` (inside the source's one-texel border), the destination
/// pixels are the layer's, from its integer origin.
fn lens_params(pass: &lopsy_core::lens::LensPass, source_origin: [i32; 2], t: &TransformTargets) -> LensParams {
    let m = pass.to_source;
    let [cx, cy, cw, ch] = t.content_rect.unwrap_or([t.source_offset.0, t.source_offset.1, t.source_size.0, t.source_size.1]);
    let per_plane = |v: [[f32; 2]; 3]| Vec4Array(v.map(|p| [p[0], p[1], 0.0, 0.0]));
    let k = pass.file_gain;
    let grid = pass.gain_map.map_or([0.0; 6], |m| m.to_grid);
    LensParams {
        // Row-major in the pass, column-major in the shader.
        to_source: Mat3([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]),
        to_lens_x: [pass.to_lens[0], pass.to_lens[1], pass.to_lens[2]],
        to_lens_y: [pass.to_lens[3], pass.to_lens[4], pass.to_lens[5]],
        from_lens_x: [pass.from_lens[0], pass.from_lens[1], pass.from_lens[2]],
        from_lens_y: [pass.from_lens[3], pass.from_lens[4], pass.from_lens[5]],
        source_size: pass.source_size,
        geometry: i32::from(pass.geometry),
        same_planes: i32::from(pass.same_planes),
        gain: i32::from(pass.gain),
        manual: [pass.manual_k, pass.manual_scale, pass.manual_gain],
        plane_scale: pass.plane_scale,
        radial: Vec4Array(pass.radial),
        tangential: per_plane(pass.tangential),
        file_gain: Vec4Array([[k[0], k[1], k[2], k[3]], [k[4], 0.0, 0.0, 0.0]]),
        gain_after_warp: i32::from(pass.gain_after_warp),
        encoded: i32::from(pass.encoded),
        layer_origin: [t.layer_offset.0 as i32, t.layer_offset.1 as i32],
        source_origin,
        content_origin: [(cx - t.source_offset.0) as i32, (cy - t.source_offset.1) as i32],
        content_size: [cw as i32, ch as i32],
        gain_map_on: i32::from(pass.gain_map.is_some()),
        gain_map_after_warp: i32::from(pass.gain_map.is_some_and(|m| m.after_warp)),
        grid_size: pass.gain_map.map_or([1, 1], |m| [m.size[0] as i32, m.size[1] as i32]),
        to_grid_x: [grid[0], grid[1], grid[2]],
        to_grid_y: [grid[3], grid[4], grid[5]],
        // Without curves the shader does not read the table.
        curve: Vec4Array(pass.curve.as_ref().map_or([[1.0; 4]; lopsy_core::lens::CURVE_SAMPLES], |c| c.table)),
        curve_inv_step: pass.curve.as_ref().map_or(0.0, |c| c.inv_step),
        curve_warp: i32::from(pass.curve.as_ref().is_some_and(|c| c.warp)),
        curve_gain: i32::from(pass.curve.as_ref().is_some_and(|c| c.gain)),
    }
}

/// A texture holding a gain map of `size` points (`[cols, rows]`) from its
/// `gains`, three a point: point (i, j) is texel (i, j), each gain divided
/// by `lens::GAIN_TEXEL_SCALE` (exact; the shader multiplies it back). It
/// is made for one draw and deleted after it: a map is a few thousand
/// texels.
pub fn gain_map_texture(engine: &mut EngineInner, size: [u32; 2], gains: &[f32]) -> Result<TextureHandle, String> {
    let [cols, rows] = size;
    if gains.len() != cols as usize * rows as usize * 3 {
        return Err(format!("a {cols} × {rows} gain map needs {} gains, not {}", cols as usize * rows as usize * 3, gains.len()));
    }
    let scale = lopsy_core::lens::GAIN_TEXEL_SCALE;
    let texels: Vec<f32> = gains.chunks_exact(3).flat_map(|g| [g[0] / scale, g[1] / scale, g[2] / scale, 1.0]).collect();
    let texture = engine.texture_pool.acquire(cols, rows)?;
    if let Err(e) = engine.texture_pool.upload_rgba_f32(texture, 0, 0, cols, rows, &texels) {
        engine.texture_pool.delete(texture);
        return Err(e);
    }
    Ok(texture)
}

fn finish_transform<P>(pass: Pass<'_, P>, draw: &TransformDraw) -> bool {
    let pass = pass.blend(Blend::Off).scissor(draw.scissor);
    let pass = match draw.viewport {
        Some([x, y, w, h]) => pass.viewport(x, y, w, h),
        None => pass,
    };
    let pass = match draw.clear {
        Some(color) => pass.clear(color),
        None => pass,
    };
    pass.draw(Target::Texture(draw.target))
}

fn layer_rect(engine: &EngineInner, layer_id: &str) -> Option<(TextureHandle, Rect)> {
    let handle = *engine.layer_textures.get(layer_id)?;
    let (w, h) = engine.texture_pool.get_size(handle)?;
    let desc = engine.layer_stack.iter().find(|l| l.id == layer_id)?;
    Some((handle, Rect::new(desc.x, desc.y, w, h)))
}

/// Whether `layer_id` takes part in the live multi-layer transform.
pub fn is_in_layer_transform(engine: &EngineInner, layer_id: &str) -> bool {
    engine.layer_transform.iter().any(|s| s.layer_id == layer_id)
}

/// Lift `layer_id`'s content into the session. `local` is its texture-local
/// content rect as the host last measured it; nothing is read here. Returns
/// the content's document rect, or None for an empty layer (nothing to
/// transform), which is left out.
pub fn begin_layer_transform(engine: &mut EngineInner, layer_id: &str, local: Rect) -> Result<Option<Rect>, String> {
    if let Some(slot) = engine.layer_transform.iter().find(|s| s.layer_id == layer_id) {
        let r = slot.source_rect;
        return Ok(Some(Rect::new(r.x + 1, r.y + 1, r.width - 2, r.height - 2)));
    }
    let (layer_handle, layer) = layer_rect(engine, layer_id)
        .ok_or_else(|| format!("Layer {layer_id} not found"))?;
    if local.width == 0 || local.height == 0 {
        return Ok(None);
    }
    let (texture_width, texture_height) = engine.texture_pool.get_size(layer_handle).unwrap_or((0, 0));
    if !crate::document::layer_manager::rect_is_within(local, texture_width, texture_height) {
        return Err(format!("Content rect does not fit the texture of layer {layer_id}"));
    }
    let content = Rect::new(layer.x + local.x, layer.y + local.y, local.width, local.height);
    let source_rect = Rect::new(content.x - 1, content.y - 1, content.width + 2, content.height + 2);

    engine.texture_pool.get(layer_handle).ok_or("Layer texture not found")?;
    let source = engine.texture_pool.acquire(source_rect.width, source_rect.height)?;
    engine.texture_pool.get(source).ok_or("Source texture not found")?;
    let (off_x, off_y) = (layer.x - source_rect.x, layer.y - source_rect.y);
    let _ = engine.pass(&engine.shaders.blit, ())
        .texture("u_tex", layer_handle)
        .blend(Blend::Off)
        .clear([0.0, 0.0, 0.0, 0.0])
        // Place the whole layer texture at its offset; GL clips the viewport
        // to the source, leaving the content rect plus its empty border.
        .viewport(off_x, off_y, layer.width as i32, layer.height as i32)
        .draw(Target::Texture(source));

    engine.layer_transform.push(LayerTransformSlot {
        layer_id: layer_id.to_string(),
        source,
        source_rect,
        target_rect: content,
        written_rect: None,
    });
    Ok(Some(content))
}

/// Set where the next render of `layer_id` lands (document rect), growing the
/// layer texture to hold it. Returns the layer's new [x, y, w, h] when it grew.
pub fn prepare_layer_transform_target(
    engine: &mut EngineInner,
    layer_id: &str,
    target: Rect,
) -> Result<Option<[i32; 4]>, String> {
    let (handle, current) = layer_rect(engine, layer_id)
        .ok_or_else(|| format!("Layer {layer_id} not found"))?;
    let slot = engine.layer_transform.iter_mut().find(|s| s.layer_id == layer_id)
        .ok_or_else(|| format!("Layer {layer_id} is not being transformed"))?;
    slot.target_rect = target;
    let Some(grown) = grow_rect_to_cover(current, target, engine.texture_pool.max_size()) else {
        return Ok(None);
    };

    // The next render rewrites everything inside the texture, so the grown
    // texture starts empty and the old one is not copied.
    let new_handle = engine.texture_pool.acquire(grown.width, grown.height)?;
    engine.texture_pool.get(new_handle).ok_or("Grown layer texture not found")?;
    engine.gpu().clear(new_handle, [0.0, 0.0, 0.0, 0.0]);
    // Each growth size is new; pooling the old one would keep it for good (#1019).
    engine.texture_pool.delete(handle);
    engine.layer_textures.insert(layer_id.to_string(), new_handle);
    if let Some(desc) = engine.layer_stack.iter_mut().find(|l| l.id == layer_id) {
        desc.x = grown.x;
        desc.y = grown.y;
        desc.width = grown.width;
        desc.height = grown.height;
    }
    if let Some(slot) = engine.layer_transform.iter_mut().find(|s| s.layer_id == layer_id) {
        slot.written_rect = Some(Rect::new(grown.x, grown.y, 0, 0));
    }
    engine.mark_layer_dirty(layer_id);
    Ok(Some([grown.x, grown.y, grown.width as i32, grown.height as i32]))
}

/// Re-render every layer in the session through `params`. Each layer's
/// texture is cleared where the previous render wrote and redrawn inside its
/// target rect only.
pub fn composite_layer_transform(engine: &mut EngineInner, params: &TransformParams) -> Result<(), String> {
    let count = engine.layer_transform.len();
    for i in 0..count {
        let slot = &engine.layer_transform[i];
        let layer_id = slot.layer_id.clone();
        let Some((layer_handle, layer)) = layer_rect(engine, &layer_id) else { continue };
        if engine.texture_pool.get(layer_handle).is_none() { continue; }
        let source = slot.source;
        if engine.texture_pool.get(source).is_none() { continue; }
        let source_rect = slot.source_rect;
        let target = slot.target_rect;
        let clear_rect = match slot.written_rect {
            Some(written) => written.union(&target),
            None => layer,
        };

        let to_local = |r: Rect| r.intersect(&layer).map(|r| Rect::new(r.x - layer.x, r.y - layer.y, r.width, r.height));
        if let Some(rect) = to_local(clear_rect) {
            engine.gpu().clear_rect(layer_handle, rect, [0.0, 0.0, 0.0, 0.0]);
        }
        if let Some(rect) = to_local(target) {
            draw_transform(engine, params, &TransformTargets {
                source,
                source_offset: (source_rect.x as f32, source_rect.y as f32),
                source_size: (source_rect.width as f32, source_rect.height as f32),
                layer_offset: (layer.x as f32, layer.y as f32),
                layer_size: (layer.width as f32, layer.height as f32),
                content_rect: Some([
                    (source_rect.x + 1) as f32,
                    (source_rect.y + 1) as f32,
                    source_rect.width.saturating_sub(2) as f32,
                    source_rect.height.saturating_sub(2) as f32,
                ]),
            }, &TransformDraw {
                target: layer_handle,
                scissor: Scissor::Rect(rect),
                viewport: Some([0, 0, layer.width as i32, layer.height as i32]),
                clear: None,
            });
        }
        engine.layer_transform[i].written_rect = Some(target);
        engine.mark_layer_dirty(&layer_id);
    }
    Ok(())
}

/// Free every source. The layer textures keep what was last rendered.
pub fn end_layer_transform(engine: &mut EngineInner) {
    for slot in std::mem::take(&mut engine.layer_transform) {
        engine.texture_pool.delete(slot.source);
    }
}
