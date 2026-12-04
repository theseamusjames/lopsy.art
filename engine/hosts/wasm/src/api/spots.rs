//! wasm-bindgen exports for `commands::spots`: spot fixes.

use wasm_bindgen::prelude::*;

use crate::readback::{deferred_readback_export, read};
use crate::Engine;

/// The spot fixes, replacing those set: a run of spots, each `[kind, mode,
/// opacity, feather, dx, dy, radius, n]` then `n × [x, y]` in whole-document
/// pixels (kind 0 a circle, its centre; 1 a brushed shape, its stroke; mode
/// 0 clone, 1 heal; opacity and feather 0..1; `lopsy_core::spots`). Throws
/// on a malformed run, changing nothing; an empty one clears them.
#[wasm_bindgen(js_name = "setDevelopSpots")]
pub fn set_develop_spots(engine: &mut Engine, values: &[f32]) -> Result<(), JsError> {
    lopsy_engine::commands::spots::set_develop_spots(&mut engine.inner, values).map_err(|e| JsError::new(&e))
}

/// No spot fixes.
#[wasm_bindgen(js_name = "clearDevelopSpots")]
pub fn clear_develop_spots(engine: &mut Engine) {
    lopsy_engine::commands::spots::clear_develop_spots(&mut engine.inner);
}

deferred_readback_export! {
    /// The source offset `[dx, dy]` (document pixels) that best fits the
    /// one spot in `values` (`setDevelopSpots`' layout; its own offset is
    /// ignored), chosen on the photo before any edit; empty when no place
    /// fits. Changes nothing in the document. Wrap with `'any-time'`.
    #[wasm_bindgen(js_name = "findSpotSource")]
    pub fn find_spot_source(engine, values: Vec<f32>) -> Result<Vec<f32>> {
        read(lopsy_engine::commands::spots::find_spot_source(engine, &values))
    }
}
