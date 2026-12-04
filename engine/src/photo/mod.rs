//! A photo editor's photo: one raster layer made from a kept copy of the
//! framed image (the oriented photo after Rotate and Flip) by Straighten,
//! perspective and the lens corrections, resampled once each time they
//! change. The host says what it wants (the angle, the perspective's tilt,
//! the lens pass's settings) and this module owns the rest: the kept copy,
//! the size the layer grows to, the transform session it runs through and
//! ending it, and where the layer lands. A tile of a picture larger than
//! the GPU's textures is made the same way from a window of the framed
//! image ([`turn_window`]).
//!
//! The geometry is `lopsy_core::frame_geometry`'s, the one copy the host's
//! own maths calls too: the turned bounds, the inverse turn, and (in the
//! lens pass's settings, `toSource`) the turn and the perspective together.
//!
//! The layer transform it uses is the Move tool's (`layer_transform_gpu`);
//! a session this module opens is always ended before it returns, so a
//! session left open never swallows the document's later placements.

use std::collections::HashMap;

use lopsy_core::frame_geometry::{inverse_rotation, rotated_bounds, PixelRect};
use lopsy_core::geometry::Rect;

use crate::document::layer_manager;
use crate::document::layer_transform_gpu::{self, TransformParams};
use crate::engine::EngineInner;
use crate::gpu::texture_pool::TextureHandle;

/// The framed image a photo layer was made from, kept while the layer holds
/// a resample of it (review 4.13: nothing is kept while the layer is the
/// framed image itself).
#[derive(Default)]
pub struct Photos {
    kept: HashMap<String, Kept>,
}

struct Kept {
    texture: TextureHandle,
    width: u32,
    height: u32,
}

impl Photos {
    /// Whether `layer_id` holds a resample of a kept copy.
    pub fn is_resampled(&self, layer_id: &str) -> bool {
        self.kept.contains_key(layer_id)
    }
}

/// How the layer is made from the framed image.
pub struct Resample<'a> {
    /// Straighten, degrees, clockwise on screen.
    pub angle: f64,
    /// Whether a perspective is in use: the target then holds the framed
    /// rectangle too (a wide frame turned far reaches past the turned
    /// bounds' sides, and the crop is kept in the frame's box).
    pub has_perspective: bool,
    /// The lens pass's settings (`lens::LensSettings`, camelCase JSON,
    /// `toSource` the turn and the perspective, `frame_geometry::
    /// geometry_to_source`) and its gain map's gains; `None` for a plain
    /// turn through the affine layer transform.
    pub lens: Option<(&'a str, &'a [f32])>,
    /// The largest side a layer may be: turned bounds larger than this keep
    /// to the framed rectangle (the document is a crop inside it).
    pub limit: u32,
}

/// Drop a layer's kept copy without touching the layer: the layer is gone
/// or about to be replaced. `layer_manager::remove_layer` calls it.
pub fn forget(engine: &mut EngineInner, layer_id: &str) {
    if let Some(kept) = engine.photos.kept.remove(layer_id) {
        engine.texture_pool.release(kept.texture);
    }
}

/// The framed image back in `layer_id` from its kept copy, placed at the
/// document's origin, and the copy released; nothing to do for a layer that
/// holds the framed image already. Returns the layer's `[x, y, w, h]`.
pub fn restore(engine: &mut EngineInner, layer_id: &str) -> Result<[i32; 4], String> {
    let Some(kept) = engine.photos.kept.remove(layer_id) else {
        let (w, h) = layer_size(engine, layer_id)?;
        place(engine, layer_id, Rect::new(0, 0, w, h));
        return Ok([0, 0, w as i32, h as i32]);
    };
    let copied = copy_into_layer(engine, layer_id, &kept);
    engine.texture_pool.release(kept.texture);
    copied?;
    Ok([0, 0, kept.width as i32, kept.height as i32])
}

/// Make `layer_id` from the framed image: turned by `how.angle` about the
/// framed image's centre, through the lens pass when `how.lens` is given,
/// growing to the turned bounds (or the framed rectangle where the GPU
/// cannot hold them). The framed image is kept for the next change; at 0°
/// with no lens pass the layer is the framed image again and nothing is
/// kept. Returns the layer's `[x, y, w, h]` in the document. On an error
/// the layer holds the framed image, unturned, and the copy is still kept.
pub fn resample(engine: &mut EngineInner, layer_id: &str, how: &Resample) -> Result<[i32; 4], String> {
    if !how.angle.is_finite() {
        return Err("The straighten angle must be a finite number".to_string());
    }
    if how.angle == 0.0 && how.lens.is_none() {
        return restore(engine, layer_id);
    }
    let (width, height) = keep(engine, layer_id)?;
    let framed = PixelRect { x: 0, y: 0, width: i64::from(width), height: i64::from(height) };
    let (w, h) = (f64::from(width), f64::from(height));
    let bounds = match how.lens {
        // At 0° the lens pass writes exactly the framed rectangle.
        Some(_) if how.angle == 0.0 => framed,
        Some(_) if how.has_perspective => rotated_bounds(w, h, how.angle).union(&framed),
        _ => rotated_bounds(w, h, how.angle),
    };
    let limit = i64::from(how.limit.min(engine.texture_pool.max_size()));
    let target = if bounds.width <= limit && bounds.height <= limit { bounds } else { framed };
    let params = match how.lens {
        Some((json, gains)) => lens_params(engine, json, [0, 0], gains)?,
        None => TransformParams::Affine { inv_matrix: inverse_rotation(how.angle), src_center: [w as f32 / 2.0, h as f32 / 2.0], dst_center: [w as f32 / 2.0, h as f32 / 2.0] },
    };
    let drawn = transform(engine, layer_id, Rect::new(0, 0, width, height), target, &params);
    free_params(engine, params);
    if let Err(err) = drawn {
        // The framed image back in the layer, unturned: a pass that failed part-way may have cleared it.
        let _ = keep(engine, layer_id);
        return Err(err);
    }
    bounds_of(engine, layer_id)
}

/// A tile's layer made from the window of the framed image it holds (its
/// texture is that window, framed already): placed over `target` (a whole
/// number of pixels moved, so the layer the transform grows to holds both
/// and stays within the limits) and turned into it as [`resample`] turns
/// the whole about the framed image's centre, or through the lens pass,
/// which is told where the window is in the framed image. `framed` is the
/// whole framed image's size. Returns the layer's `[x, y, w, h]`.
pub fn turn_window(
    engine: &mut EngineInner,
    layer_id: &str,
    window: Rect,
    target: Rect,
    framed: (u32, u32),
    angle: f64,
    lens: Option<(&str, &[f32])>,
) -> Result<[i32; 4], String> {
    if !angle.is_finite() {
        return Err("The straighten angle must be a finite number".to_string());
    }
    let centre = |at: i32, side: u32| f64::from(at) + f64::from(side) / 2.0;
    let dx = js_round(centre(target.x, target.width) - centre(window.x, window.width)) as i32;
    let dy = js_round(centre(target.y, target.height) - centre(window.y, window.height)) as i32;
    place(engine, layer_id, Rect::new(window.x + dx, window.y + dy, window.width, window.height));
    let (fw, fh) = (framed.0 as f32, framed.1 as f32);
    let params = match lens {
        Some((json, gains)) => lens_params(engine, json, [window.x, window.y], gains)?,
        None => TransformParams::Affine {
            inv_matrix: inverse_rotation(angle),
            src_center: [fw / 2.0 + dx as f32, fh / 2.0 + dy as f32],
            dst_center: [fw / 2.0, fh / 2.0],
        },
    };
    let target = PixelRect { x: i64::from(target.x), y: i64::from(target.y), width: i64::from(target.width), height: i64::from(target.height) };
    let drawn = transform(engine, layer_id, Rect::new(0, 0, window.width, window.height), target, &params);
    free_params(engine, params);
    drawn?;
    bounds_of(engine, layer_id)
}

/// `Math.round`'s rounding, as the host placed the window before.
fn js_round(v: f64) -> f64 {
    let f = v.floor();
    if v - f >= 0.5 {
        f + 1.0
    } else {
        f
    }
}

fn layer_size(engine: &EngineInner, layer_id: &str) -> Result<(u32, u32), String> {
    let texture = *engine.layer_textures.get(layer_id).ok_or_else(|| format!("No layer {layer_id} in the document"))?;
    engine.texture_pool.get_size(texture).ok_or_else(|| format!("Layer {layer_id} has no texture"))
}

/// Puts the layer's descriptor at `rect` (its texture is that size).
fn place(engine: &mut EngineInner, layer_id: &str, rect: Rect) {
    if let Some(desc) = engine.layer_stack.iter_mut().find(|l| l.id == layer_id) {
        desc.x = rect.x;
        desc.y = rect.y;
        desc.width = rect.width;
        desc.height = rect.height;
    }
    engine.needs_recomposite = true;
    engine.groups.pre_adj_valid = false;
}

/// The layer's kept copy, made from the layer when it has none (it then
/// holds the framed image), and the layer restored from it when it has one:
/// either way the layer is the framed image at the origin. Returns its size.
fn keep(engine: &mut EngineInner, layer_id: &str) -> Result<(u32, u32), String> {
    if let Some(kept) = engine.photos.kept.get(layer_id) {
        let kept = Kept { texture: kept.texture, width: kept.width, height: kept.height };
        copy_into_layer(engine, layer_id, &kept)?;
        return Ok((kept.width, kept.height));
    }
    let (width, height) = layer_size(engine, layer_id)?;
    let layer = *engine.layer_textures.get(layer_id).ok_or_else(|| format!("No layer {layer_id} in the document"))?;
    let texture = engine.texture_pool.acquire(width, height)?;
    layer_manager::copy_texture_exact(engine, layer, texture, width, height);
    engine.photos.kept.insert(layer_id.to_string(), Kept { texture, width, height });
    place(engine, layer_id, Rect::new(0, 0, width, height));
    Ok((width, height))
}

/// The kept copy into the layer (at its size) and the layer at the origin.
fn copy_into_layer(engine: &mut EngineInner, layer_id: &str, kept: &Kept) -> Result<(), String> {
    let texture = kept.texture;
    let (w, h) = (kept.width, kept.height);
    layer_manager::with_layer_texture(engine, layer_id, w, h, |engine, layer| {
        layer_manager::copy_texture_exact(engine, texture, layer, w, h);
        Ok(())
    })?;
    place(engine, layer_id, Rect::new(0, 0, w, h));
    Ok(())
}

fn lens_params(engine: &mut EngineInner, json: &str, source_origin: [i32; 2], gains: &[f32]) -> Result<TransformParams, String> {
    let pass = lopsy_core::lens::resolve(&crate::commands::develop::lens_settings(json)?)?;
    lopsy_core::lens::check_gains(&pass, gains)?;
    engine.shaders.lens()?;
    let gain_map = match pass.gain_map {
        Some(m) => Some(layer_transform_gpu::gain_map_texture(engine, m.size, gains)?),
        None => None,
    };
    Ok(TransformParams::Lens { pass, source_origin, gain_map })
}

fn free_params(engine: &mut EngineInner, params: TransformParams) {
    if let TransformParams::Lens { gain_map: Some(texture), .. } = params {
        engine.texture_pool.delete(texture);
    }
}

/// One render of the layer's `content` (texture-local) into `target`
/// (document pixels) through `params`, in a transform session that ends
/// whatever happens.
fn transform(engine: &mut EngineInner, layer_id: &str, content: Rect, target: PixelRect, params: &TransformParams) -> Result<(), String> {
    let target = Rect::new(
        i32::try_from(target.x).map_err(|_| "The turned layer is too far from the document".to_string())?,
        i32::try_from(target.y).map_err(|_| "The turned layer is too far from the document".to_string())?,
        u32::try_from(target.width).map_err(|_| "The turned layer is too large".to_string())?,
        u32::try_from(target.height).map_err(|_| "The turned layer is too large".to_string())?,
    );
    let result = (|| {
        layer_transform_gpu::begin_layer_transform(engine, layer_id, content)?;
        layer_transform_gpu::prepare_layer_transform_target(engine, layer_id, target)?;
        layer_transform_gpu::composite_layer_transform(engine, params)
    })();
    // The session ends whatever happened: one left open would swallow every later placement.
    layer_manager::drop_float(engine);
    result
}

fn bounds_of(engine: &EngineInner, layer_id: &str) -> Result<[i32; 4], String> {
    let desc = engine.layer_stack.iter().find(|l| l.id == layer_id).ok_or_else(|| format!("No layer {layer_id} in the document"))?;
    let (w, h) = layer_size(engine, layer_id)?;
    Ok([desc.x, desc.y, w as i32, h as i32])
}
