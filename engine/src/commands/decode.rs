//! The upload that takes what the page's decode workers made (review
//! 6.11): RAW bands as half floats, which a float texture stores as they
//! are, so the page copies them in without converting.

use crate::document::layer_manager;
use crate::engine::EngineInner;

/// Upload an RGBA half-float rectangle (`lopsy_core::half` bits, `width ×
/// height × 4` values) into a layer whose texture is (re)allocated at
/// `texture_width`×`texture_height` if it is not that size; the rest of the
/// texture is left as it is, so a picture fills band by band. A float
/// texture takes the values as they are (copied, not converted); an 8-bit
/// texture quantizes them.
#[allow(clippy::too_many_arguments)]
pub fn upload_layer_pixels_f16_rect(
    engine: &mut EngineInner,
    layer_id: &str,
    texture_width: u32,
    texture_height: u32,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    data: &[u16],
) -> Result<(), String> {
    // Checked: a host's numbers must not wrap past the texture's edge.
    let fits = |at: u32, size: u32, whole: u32| at.checked_add(size).is_some_and(|end| end <= whole);
    if !fits(x, width, texture_width) || !fits(y, height, texture_height) {
        return Err(format!("Rect {width}x{height}+{x}+{y} exceeds the {texture_width}x{texture_height} texture"));
    }
    let expected = (width as usize).checked_mul(height as usize).and_then(|n| n.checked_mul(4));
    if expected != Some(data.len()) {
        return Err(format!("Expected 4 halves a pixel for a {width}x{height} rect, got {}", data.len()));
    }
    layer_manager::with_layer_texture(engine, layer_id, texture_width, texture_height, |eng, tex| {
        eng.texture_pool.upload_rgba_f16(tex, x as i32, y as i32, width, height, data)
    })
}
