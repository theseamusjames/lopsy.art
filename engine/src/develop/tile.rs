//! A document that is one tile of a larger picture
//! (`EngineInner::document_region`, `lopsy_core::tile`): the apron a tile
//! needs for the develop chain the document's settings run.
//!
//! A tile is the part kept plus an apron of real pixels around it, clipped
//! to the picture. Every neighbourhood stage clamps at its texture's edge,
//! so near a tile edge that is not the picture's edge its result can differ
//! from the whole's; how far in it can is the sum of the reaches of the
//! neighbourhood stages that run, in order, since each widens what the next
//! reads. The per-stage reaches are `lopsy_core::detail`'s,
//! `linear_detail`'s and, for the document's noise reduction with the
//! working space, `denoise`'s and `defringe`'s; this walks the chain (`chain::LEGACY_STAGES` or `LINEAR_STAGES` and
//! the working space's scene stages) to add up the ones that draw, and adds
//! the export's output sharpening (`lopsy_core::output_sharpen::REACH`),
//! with the spot fixes' reach (`lopsy_core::spots::reach`) first.

use lopsy_core::detail::{self, DetailSettings, LocalContrastSettings};
use lopsy_core::{denoise, linear_detail};

use crate::engine::{AreaLayer, EngineInner};

/// The pixels from a tile edge that is not an edge of the picture inside
/// which an export with the document's current settings can differ from
/// the whole picture's: the reaches of every neighbourhood stage the export
/// chain runs, the areas' layers included, at their own pixel scales. 0
/// when only per-pixel stages run. The same for every export (8-bit,
/// 16-bit, HDR): they differ only in per-pixel stages. The export's output
/// sharpening (`develop::export_photo`) runs after the chain on its result,
/// so its reach adds to theirs; its watermark is placed in the whole
/// picture and needs none.
pub fn apron(engine: &EngineInner) -> u32 {
    let ws = engine.develop.working_space.is_some();
    let reduces = engine.develop.detail.filter(DetailSettings::reduces_noise);
    let sharpens = engine.develop.detail.filter(DetailSettings::sharpens);
    // The spot fixes come first: what they read reaches furthest.
    let mut total = lopsy_core::spots::reach(&engine.develop.spots);
    // The composed masks, built first, on stage 1: what they read round a
    // pixel (a smoothed range, a stroke that follows edges).
    total += crate::develop::masks::reach(engine);
    // With the working space the document's noise reduction is the
    // à-trous filter (`develop::denoise`), without it the old stage.
    total += match reduces {
        Some(d) if ws => denoise::reach(&crate::develop::denoise::document_model(engine, &d)),
        Some(d) => detail::noise_reduction_reach(&d),
        None => 0,
    };
    // Defringe, on scene data after noise reduction (working space only).
    if crate::develop::defringe::draws(engine) {
        total += engine.develop.defringe().map_or(0, |s| lopsy_core::defringe::reach(&s));
    }
    total += local_contrast_apron(engine.develop.local_contrast, ws);
    let count = engine.develop.areas.len().min(engine.develop.area_layers.len());
    for layer in engine.develop.area_layers[..count].iter().flatten() {
        total += area_layer_apron(layer, ws);
    }
    total += sharpens.map_or(0, |d| detail::sharpen_reach(&d));
    // The export's output sharpening, on the picture the chain made.
    total + crate::develop::export_photo::apron(engine)
}

/// Local contrast and haze. With the working space haze (on scene data, or
/// an area layer's on rendered data) and the large and small details are
/// passes of their own, each when it draws; without it one pass reads both
/// blurs whenever any of the three is set.
fn local_contrast_apron(lc: Option<LocalContrastSettings>, ws: bool) -> u32 {
    let Some(s) = lc else { return 0 };
    if !ws {
        return if s.is_active() { detail::local_contrast_reach(&s) } else { 0 };
    }
    let haze = if linear_detail::haze_draws(&s) { linear_detail::haze_reach(&s) } else { 0 };
    let details = if linear_detail::local_contrast_draws(&s) { detail::local_contrast_reach(&s) } else { 0 };
    haze + details
}

/// An area's layer: its own noise reduction, local contrast and haze, and
/// sharpening, as `compositor::apply_area_layers` runs them (its other
/// stages are per pixel, and its mix through the mask is too).
fn area_layer_apron(layer: &AreaLayer, ws: bool) -> u32 {
    if !crate::document::compositor::area_layer_draws(layer, ws) {
        return 0;
    }
    let noise = layer.detail.filter(DetailSettings::reduces_noise).map_or(0, |d| detail::noise_reduction_reach(&d));
    let sharpen = layer.detail.filter(DetailSettings::sharpens).map_or(0, |d| detail::sharpen_reach(&d));
    noise + local_contrast_apron(layer.local_contrast, ws) + sharpen
}
