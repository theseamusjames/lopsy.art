//! Spot fixes (`develop::spots`, `lopsy_core::spots`): what the host sets,
//! and the automatic choice of a spot's source.

use lopsy_core::spots::{self, SearchImage};

use crate::document::{compositor, thumbnail_gpu};
use crate::engine::EngineInner;
use crate::gpu::read::Read;

/// The spots, in the wire format of `lopsy_core::spots::parse_spots`
/// (whole-document pixels), replacing those set: laid over the photo in
/// order right after the RAW or input step. A malformed run is an error
/// and changes nothing; an empty one clears them.
pub fn set_develop_spots(engine: &mut EngineInner, values: &[f32]) -> Result<(), String> {
    engine.develop.spots = spots::parse_spots(values)?;
    engine.needs_recomposite = true;
    Ok(())
}

/// No spots: the stage does not run.
pub fn clear_develop_spots(engine: &mut EngineInner) {
    if !engine.develop.spots.is_empty() {
        engine.develop.spots.clear();
        engine.needs_recomposite = true;
    }
}

/// The most pixels the search reads at full size; past it, it reads the
/// whole document reduced to `SEARCH_EDGE` on its long edge.
const SEARCH_PIXELS: u64 = 1 << 20;
const SEARCH_EDGE: u32 = 1024;

/// The source offset that best fits the one spot in `values` (the wire
/// format; its own offset is ignored), in document pixels:
/// `lopsy_core::spots::find_source` over the document's layers composited
/// at stage 1, before any edit, read at full size round the spot when that
/// is small enough and from the whole document reduced otherwise. `[dx,
/// dy]`, or empty when no place fits. The document is taken as the whole
/// picture (the host reads it without a region). Changes nothing in the
/// document; the next frame rebuilds the live composite.
pub fn find_spot_source(engine: &mut EngineInner, values: &[f32]) -> Read<Vec<f32>> {
    let spot = match spots::parse_spots(values) {
        Ok(mut list) if list.len() == 1 => list.remove(0),
        Ok(_) => return Read::failed("Give exactly one spot".to_string()),
        Err(e) => return Read::failed(e),
    };
    let (w, h) = (engine.doc_width, engine.doc_height);
    if w == 0 || h == 0 {
        return Read::failed("There is no document".to_string());
    }
    if let Err(e) = compositor::composite_layers_only(engine) {
        return Read::failed(e);
    }
    let found = |o: Option<[i32; 2]>| o.map_or_else(Vec::new, |o| vec![o[0] as f32, o[1] as f32]);
    // Everything a candidate's ring can reach.
    let reach = spots::candidate_offsets(&spot).iter().map(|o| o[0].abs().max(o[1].abs())).fold(0.0f32, f32::max) + spot.ring_radius() + 2.0;
    let b = spot.bounds();
    let pad = reach.ceil() as i64;
    let x0 = (b[0] - pad).clamp(0, i64::from(w));
    let y0 = (b[1] - pad).clamp(0, i64::from(h));
    let x1 = (b[2] + pad).clamp(0, i64::from(w));
    let y1 = (b[3] + pad).clamp(0, i64::from(h));
    if x1 <= x0 || y1 <= y0 {
        return Read::ready(Ok(Vec::new()));
    }
    let (rw, rh) = ((x1 - x0) as u32, (y1 - y0) as u32);
    if u64::from(rw) * u64::from(rh) <= SEARCH_PIXELS {
        return engine.gpu().read_rgba_u16(engine.composite_texture, x0 as i32, y0 as i32, rw, rh).map(move |px| {
            let rgb = spots::search_rgb_from_u16(&px);
            let image = SearchImage { rgb: &rgb, width: rw as usize, height: rh as usize, x0: x0 as f32, y0: y0 as f32, scale: 1.0 };
            found(spots::find_source(&image, &spot, (w, h)))
        });
    }
    thumbnail_gpu::read_box_thumbnail(&*engine, engine.composite_texture, w, h, SEARCH_EDGE, thumbnail_gpu::COLOUR).map(move |thumb| {
        let size = |at: usize| thumb.get(at..at + 4).and_then(|b| b.try_into().ok()).map_or(0, u32::from_le_bytes) as usize;
        let (tw, th) = (size(0), size(4));
        let pixels = thumb.get(8..).unwrap_or(&[]);
        if tw == 0 || th == 0 || pixels.len() < tw * th * 4 {
            return Vec::new();
        }
        let rgb: Vec<f32> = pixels.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]].map(|v| (f32::from(v) / 255.0).sqrt())).collect();
        let image = SearchImage { rgb: &rgb, width: tw, height: th, x0: 0.0, y0: 0.0, scale: tw as f32 / w as f32 };
        found(spots::find_source(&image, &spot, (w, h)))
    })
}
