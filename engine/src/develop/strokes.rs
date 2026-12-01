//! Brush strokes rasterized on the GPU as exact coverage, folded in order
//! into one channel of a texture: the GPU side of
//! `lopsy_core::mask::strokes`, its CPU reference. A mask's brush uses it
//! (`develop::masks`); nothing here knows what the strokes are for, so
//! another tool can raster its own strokes the same way.
//!
//! The target is a texture of the document's size whose alpha is 0 and
//! whose channel holds where the fold starts (0 for a new one). For each
//! stroke, in order:
//!
//! 1. its segments, up to 16 a draw (`develop/stroke_segments.wgsl`), with
//!    `Blend::Max` into alpha only, each draw scissored to its points'
//!    bounds: alpha becomes `flow · max cov`, the stroke's coverage `s`;
//! 2. the fold: a solid 1 (a stroke that adds) or 0 (one that erases) with
//!    `Blend::DstAlphaOver` into the channel only, scissored to the
//!    stroke's bounds: `c' = v · s + c · (1 − s)`;
//! 3. alpha back to 0 over the same bounds.
//!
//! Points are in whole-document pixels and the shader evaluates each pixel
//! at its place in the whole (`include/region.wgsl`); a stroke whose bounds
//! miss the document (or the tile) is skipped, and outside a stroke's
//! bounds its coverage is exactly 0, so a tile's raster is the whole's, bit
//! for bit.
//!
//! A stroke that follows edges (`Stroke::edges`) draws step 1 with
//! `develop/stroke_edges.wgsl` instead, reading a guide the caller made
//! (`develop/mask_guide.wgsl`: OkLab of the reference, 3 × 3 texels a
//! pixel), as [`rasterize_following`] is given it; it reads within its
//! radius and two pixels (`strokes::edge_reach`), which a tile's apron
//! holds. Without a guide it draws as one that does not follow edges.

use lopsy_core::geometry::Rect;
use lopsy_core::mask::strokes::{bounds, Stroke};

use crate::engine::EngineInner;
use crate::gpu::params::develop::{SolidParams, StrokeEdgesParams, StrokeSegmentsParams};
use crate::gpu::pass::{Blend, ColorMask, Scissor, Target};
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::uniforms::Vec4Array;

/// Segments one draw of `stroke_segments.wgsl` takes.
pub const SEGMENTS_PER_DRAW: usize = 16;

/// The points of each draw of a stroke: `SEGMENTS_PER_DRAW` segments, so
/// one point more, each draw starting at the last one's end; a one-point
/// stroke is one draw of its dot.
pub fn draws(points: &[[f32; 3]]) -> Vec<&[[f32; 3]]> {
    if points.len() <= 1 {
        return vec![points];
    }
    let mut out = Vec::new();
    let mut start = 0;
    while start + 1 < points.len() {
        let end = (start + SEGMENTS_PER_DRAW).min(points.len() - 1);
        out.push(&points[start..=end]);
        start = end;
    }
    out
}

/// `bounds` (whole-document pixels, `[x0, y0, x1, y1)`) in the document's
/// own texels, clipped to it; `None` when it misses the document.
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

fn segment_params(points: &[[f32; 3]], stroke: &Stroke, region: [f32; 4]) -> StrokeSegmentsParams {
    let mut packed = [0.0f32; (SEGMENTS_PER_DRAW + 1) * 4];
    for (i, p) in points.iter().enumerate() {
        packed[i * 4..i * 4 + 3].copy_from_slice(p);
    }
    StrokeSegmentsParams {
        points: Vec4Array::from_floats(&packed),
        count: points.len() as i32,
        feather: stroke.feather,
        flow: stroke.flow,
        region,
    }
}

fn edge_params(points: &[[f32; 3]], stroke: &Stroke, region: [f32; 4]) -> StrokeEdgesParams {
    let s = segment_params(points, stroke, region);
    StrokeEdgesParams {
        points: s.points,
        count: s.count,
        feather: s.feather,
        flow: s.flow,
        region,
        tolerance: lopsy_core::mask::strokes::EDGE_TOLERANCE,
        soft: lopsy_core::mask::strokes::EDGE_SOFT,
    }
}

/// Fold `strokes` in order into `channel` (0..=2) of `target`, a texture of
/// the document's size whose alpha is 0 (and is again afterwards). Fails
/// only when a shader cannot be compiled or the target is gone. A stroke
/// that follows edges is drawn as one that does not ([`rasterize_following`]).
pub fn rasterize(engine: &EngineInner, target: TextureHandle, channel: usize, strokes: &[Stroke]) -> Result<(), String> {
    rasterize_following(engine, target, channel, strokes, None)
}

/// [`rasterize`], with the strokes that follow edges measured on `guide`
/// (a texture of the document's size, `develop/mask_guide.wgsl`).
pub fn rasterize_following(engine: &EngineInner, target: TextureHandle, channel: usize, strokes: &[Stroke], guide: Option<TextureHandle>) -> Result<(), String> {
    let segments = engine.shaders.stroke_segments()?;
    let edges = if guide.is_some() && strokes.iter().any(|s| s.edges) { Some(engine.shaders.stroke_edges()?) } else { None };
    let solid = engine.shaders.solid()?;
    let region = engine.region_uniform();
    for stroke in strokes {
        let Some(whole) = in_document(engine, bounds(&stroke.points)) else { continue };
        let chunks = draws(&stroke.points);
        match (&edges, guide) {
            (Some(edges), Some(guide)) if stroke.edges => {
                let mut active = engine
                    .pass(edges, edge_params(chunks[0], stroke, region))
                    .texture("u_guide", guide)
                    .blend(Blend::Max)
                    .write_mask(ColorMask::ALPHA)
                    .begin(Target::Texture(target))
                    .ok_or("The brush raster's target is gone")?;
                for chunk in chunks {
                    let Some(rect) = in_document(engine, bounds(chunk)) else { continue };
                    active.set(&edge_params(chunk, stroke, region));
                    active.draw_in(rect);
                }
                active.end();
                engine.gpu().unbind_textures(1);
            }
            _ => {
                let mut active = engine
                    .pass(&segments, segment_params(chunks[0], stroke, region))
                    .blend(Blend::Max)
                    .write_mask(ColorMask::ALPHA)
                    .begin(Target::Texture(target))
                    .ok_or("The brush raster's target is gone")?;
                for chunk in chunks {
                    let Some(rect) = in_document(engine, bounds(chunk)) else { continue };
                    active.set(&segment_params(chunk, stroke, region));
                    active.draw_in(rect);
                }
                active.end();
            }
        }
        let value = if stroke.erase { 0.0 } else { 1.0 };
        engine
            .pass(&solid, SolidParams { value: [value; 4] })
            .blend(Blend::DstAlphaOver)
            .write_mask(ColorMask::channel(channel))
            .scissor(Scissor::Rect(whole))
            .draw(Target::Texture(target));
        engine
            .pass(&solid, SolidParams { value: [0.0; 4] })
            .write_mask(ColorMask::ALPHA)
            .scissor(Scissor::Rect(whole))
            .draw(Target::Texture(target));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_strokes_draws_share_their_ends_and_cover_every_segment_once() {
        let points: Vec<[f32; 3]> = (0..40).map(|i| [i as f32, 0.0, 1.0]).collect();
        let d = draws(&points);
        assert_eq!(d.iter().map(|c| c.len()).collect::<Vec<_>>(), vec![17, 17, 8]);
        assert_eq!(d[0].last(), d[1].first());
        assert_eq!(d.iter().map(|c| c.len() - 1).sum::<usize>(), 39);
        assert_eq!(draws(&points[..1]).len(), 1, "a dot is one draw");
        assert_eq!(draws(&points[..17]).len(), 1);
        assert_eq!(draws(&points[..18]).len(), 2);
    }
}
