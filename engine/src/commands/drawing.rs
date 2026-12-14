//! Single-layer drawing operations that live in-between the paint loop
//! and the compositor: gradient rendering, shape rasterization, eyedropper
//! sampling, and the path-texture upload helper.
//!
//! Each function is a thin `#[wasm_bindgen]` wrapper over its `*_gpu` or
//! `layer_manager` implementation.


use crate::engine::EngineInner;
use crate::gpu::read::Read;
use crate::{document::paint::gradient_gpu, document::layer_manager, document::paint::shape_gpu};

// ============================================================
// Gradient
// ============================================================

pub fn render_linear_gradient(
    engine: &mut EngineInner, layer_id: &str,
    start_x: f64, start_y: f64, end_x: f64, end_y: f64, stops_json: &str,
) {
    gradient_gpu::render_linear_gradient(&mut *engine, layer_id, start_x, start_y, end_x, end_y, stops_json);
}

pub fn render_radial_gradient(
    engine: &mut EngineInner, layer_id: &str,
    cx: f64, cy: f64, radius: f64, stops_json: &str,
) {
    gradient_gpu::render_radial_gradient(&mut *engine, layer_id, cx, cy, radius, stops_json);
}

pub fn save_gradient_preview(engine: &mut EngineInner, layer_id: &str) {
    gradient_gpu::save_gradient_preview(&mut *engine, layer_id);
}

pub fn end_gradient_preview(engine: &mut EngineInner) {
    gradient_gpu::end_gradient_preview(&mut *engine);
}

pub fn interpolate_gradient(stops_json: &str, t: f64) -> Vec<u8> {
    gradient_gpu::interpolate_gradient(stops_json, t)
}

pub fn compute_linear_gradient_t(px: f64, py: f64, sx: f64, sy: f64, ex: f64, ey: f64) -> f64 {
    let dx = ex - sx;
    let dy = ey - sy;
    let len_sq = dx * dx + dy * dy;
    if len_sq < 1e-10 { return 0.0; }
    ((px - sx) * dx + (py - sy) * dy) / len_sq
}

pub fn compute_radial_gradient_t(px: f64, py: f64, cx: f64, cy: f64, radius: f64) -> f64 {
    let dx = px - cx;
    let dy = py - cy;
    (dx * dx + dy * dy).sqrt() / radius
}

// ============================================================
// Eyedropper
// ============================================================

/// The largest square the readout averages, in pixels a side. The apps ask
/// for at most 15; anything larger from a host is cut to this, so the read
/// and its buffer stay small whatever number arrives.
pub const MAX_SAMPLE_SIZE: u32 = 101;

/// The average colour of the `sample_size` square (1 to `MAX_SAMPLE_SIZE`)
/// centred on (`x`, `y`), over the part of it that is in the document:
/// pixels past the photo's edge are not counted, so the readout at an edge
/// is the photo's colour, not darkened by the outside. Transparent black
/// when the square misses the document. A read that fails is an error,
/// never a colour: with the working space, so is a rendered image that
/// could not be drawn for it (the composite then holds linear data, which
/// would read as the wrong colour).
pub fn sample_color(engine: &mut EngineInner, x: f64, y: f64, sample_size: u32) -> Read<Vec<u8>> {
    crate::document::compositor::want_rendered(engine);
    let size = sample_size.clamp(1, MAX_SAMPLE_SIZE);
    // Far enough outside any document that the arithmetic cannot wrap.
    let at = |v: f64| v.clamp(-1.0e7, 1.0e7) as i32;
    let half = (size / 2) as i32;
    let doc_color_mode = engine.doc_color_mode;
    let doc = lopsy_core::geometry::Rect::new(0, 0, engine.doc_width, engine.doc_height);
    let Some(rect) = lopsy_core::geometry::Rect::new(at(x) - half, at(y) - half, size, size).intersect(&doc) else {
        return Read::ready(Ok(vec![0, 0, 0, 0]));
    };
    // With the develop working space, the image as the output step renders
    // it for sRGB, whatever the screen is (`compositor::statistics_image`).
    let source = match crate::document::compositor::statistics_image(engine, Some(rect)) {
        Some(rendered) => rendered,
        None if engine.develop.working_space.is_some() => return Read::failed("The rendered image could not be drawn for the readout".to_string()),
        None => engine.composite_texture,
    };

    engine
        .gpu()
        .read_rgba(source, rect.x, rect.y, rect.width, rect.height)
        .map(move |pixels| average_sample(pixels, doc_color_mode))
}

/// The largest side `sample_region` reads.
pub const MAX_REGION_SIZE: u32 = 33;

/// The composited pixels of the `size` square (1 to `MAX_REGION_SIZE`)
/// centred on document pixel (`x`, `y`), as `sample_color` reads them but
/// one by one: `size × size` RGBA, 8-bit sRGB, row by row from the top,
/// transparent where the square leaves the document. The Eyedropper's loupe
/// and the brush cursor's tone read it.
pub fn sample_region(engine: &mut EngineInner, x: f64, y: f64, size: u32) -> Read<Vec<u8>> {
    crate::document::compositor::want_rendered(engine);
    let size = size.clamp(1, MAX_REGION_SIZE);
    let at = |v: f64| v.clamp(-1.0e7, 1.0e7) as i32;
    let half = (size / 2) as i32;
    let doc_color_mode = engine.doc_color_mode;
    let square = lopsy_core::geometry::Rect::new(at(x) - half, at(y) - half, size, size);
    let doc = lopsy_core::geometry::Rect::new(0, 0, engine.doc_width, engine.doc_height);
    let empty = vec![0u8; (size * size * 4) as usize];
    let Some(rect) = square.intersect(&doc) else {
        return Read::ready(Ok(empty));
    };
    let source = match crate::document::compositor::statistics_image(engine, Some(rect)) {
        Some(rendered) => rendered,
        None if engine.develop.working_space.is_some() => return Read::failed("The rendered image could not be drawn for the readout".to_string()),
        None => engine.composite_texture,
    };
    engine
        .gpu()
        .read_rgba(source, rect.x, rect.y, rect.width, rect.height)
        .map(move |mut pixels| {
            crate::document::compositor::decode_native_color_mode(doc_color_mode, &mut pixels);
            place_in_square(&pixels, rect, square, empty)
        })
}

/// `pixels` (the `rect` part of `square`) copied into `out`, `square`'s
/// pixels row by row.
fn place_in_square(
    pixels: &[u8],
    rect: lopsy_core::geometry::Rect,
    square: lopsy_core::geometry::Rect,
    mut out: Vec<u8>,
) -> Vec<u8> {
    let row_bytes = rect.width as usize * 4;
    let dx = (rect.x - square.x) as usize;
    let dy = (rect.y - square.y) as usize;
    for row in 0..rect.height as usize {
        let src = row * row_bytes;
        let dst = ((dy + row) * square.width as usize + dx) * 4;
        if let (Some(from), Some(to)) = (pixels.get(src..src + row_bytes), out.get_mut(dst..dst + row_bytes)) {
            to.copy_from_slice(from);
        }
    }
    out
}

fn average_sample(mut pixels: Vec<u8>, doc_color_mode: u32) -> Vec<u8> {
    // Decode before averaging: the transform out of a native mode is
    // non-linear, so averaging encoded values would not match what the
    // user sees under the cursor.
    crate::document::compositor::decode_native_color_mode(doc_color_mode, &mut pixels);

    // Average the sampled pixels
    let count = pixels.len() / 4;
    if count == 0 {
        return vec![0, 0, 0, 255];
    }
    let mut r_sum = 0u64;
    let mut g_sum = 0u64;
    let mut b_sum = 0u64;
    let mut a_sum = 0u64;
    for i in 0..count {
        r_sum += pixels[i * 4] as u64;
        g_sum += pixels[i * 4 + 1] as u64;
        b_sum += pixels[i * 4 + 2] as u64;
        a_sum += pixels[i * 4 + 3] as u64;
    }
    vec![
        (r_sum / count as u64) as u8,
        (g_sum / count as u64) as u8,
        (b_sum / count as u64) as u8,
        (a_sum / count as u64) as u8,
    ]
}

// ============================================================
// Shape Rendering
// ============================================================

pub fn save_shape_preview(engine: &mut EngineInner, layer_id: &str) {
    shape_gpu::save_shape_preview(&mut *engine, layer_id);
}

pub fn end_shape_preview(engine: &mut EngineInner) {
    shape_gpu::end_shape_preview(&mut *engine);
}

pub fn render_shape(
    engine: &mut EngineInner, layer_id: &str,
    shape_type: u32, cx: f64, cy: f64, width: f64, height: f64,
    fill_r: f32, fill_g: f32, fill_b: f32, fill_a: f32,
    stroke_r: f32, stroke_g: f32, stroke_b: f32, stroke_a: f32,
    stroke_width: f32, sides: u32, corner_radius: f32,
) {
    shape_gpu::render_shape(
        &mut *engine, layer_id, shape_type, cx, cy, width, height,
        fill_r, fill_g, fill_b, fill_a,
        stroke_r, stroke_g, stroke_b, stroke_a,
        stroke_width, sides, corner_radius,
    );
}

pub fn render_shape_expanded(
    engine: &mut EngineInner, layer_id: &str,
    shape_type: u32, cx: f64, cy: f64, width: f64, height: f64,
    fill_r: f32, fill_g: f32, fill_b: f32, fill_a: f32,
    stroke_r: f32, stroke_g: f32, stroke_b: f32, stroke_a: f32,
    stroke_width: f32, sides: u32, corner_radius: f32,
) {
    shape_gpu::render_shape_expanded(
        &mut *engine, layer_id, shape_type, cx, cy, width, height,
        fill_r, fill_g, fill_b, fill_a,
        stroke_r, stroke_g, stroke_b, stroke_a,
        stroke_width, sides, corner_radius,
    );
}

// ============================================================
// Path Rendering
// ============================================================

pub fn upload_path_texture(
    engine: &mut EngineInner, layer_id: &str,
    data: &[u8], width: u32, height: u32,
) {
    // Upload path rasterization as the layer's texture data
    let _ = layer_manager::upload_pixels(&mut *engine, layer_id, data, width, height, 0, 0);
}

#[cfg(test)]
mod tests {
    use super::place_in_square;
    use lopsy_core::geometry::Rect;

    #[test]
    fn a_square_past_the_document_corner_keeps_its_pixels_in_place() {
        // A 3 × 3 square centred on (0, 0): only its bottom-right 2 × 2 is
        // inside the document.
        let square = Rect::new(-1, -1, 3, 3);
        let rect = Rect::new(0, 0, 2, 2);
        let pixels: Vec<u8> = (1..=4).flat_map(|v| [v, v, v, 255]).collect();
        let out = place_in_square(&pixels, rect, square, vec![0; 36]);
        let reds: Vec<u8> = out.chunks(4).map(|p| p[0]).collect();
        assert_eq!(reds, vec![0, 0, 0, 0, 1, 2, 0, 3, 4]);
        assert_eq!(out[3], 0, "outside the document is transparent");
    }
}
