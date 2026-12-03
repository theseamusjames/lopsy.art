//! A Sony ARW decoded for the develop chain: linear camera RGB at the
//! as-shot white balance on the plane every Bayer format shares
//! (`raw::bayer`). [`prepare_arw`] reads the stored samples, the file's
//! linearization, Sony's black and white levels and the crop, and hands
//! them to `raw::bayer::fill`; the lens tables are read here too.
//!
//! The develop settings follow a RAF's model, not a DNG's: one fixed
//! matrix (white-balanced camera RGB → linear sRGB) and white balance as
//! channel gains (`wbRatio`), because an ARW carries no two-illuminant
//! calibration, unless the body has measured colour. See the `arw` module
//! docs for where the matrix comes from and why its colour is approximate.

use super::{read_info, read_mosaic};
use crate::raw::bayer::{fill, BayerFrame, BayerParams, Maker, PreparedBayer};

/// Decode an ARW to linear camera RGB for the develop chain. An error is a
/// sentence a person can read (an unsupported variant or a damaged file).
pub fn prepare_arw(data: &[u8]) -> Result<PreparedBayer, String> {
    let stored = read_info(data)?;
    let mosaic = read_mosaic(data, &stored)?;
    let c = stored.crop;
    let frame = BayerFrame {
        maker: Maker::Sony,
        values: &mosaic.values,
        width: stored.width,
        table: mosaic.table.as_deref(),
        crop: c,
        cfa: stored.cfa,
        black: stored.black,
        white: stored.white,
        as_shot_gain: stored.as_shot_gain,
    };
    let (cfa, plane) = fill(&frame)?;
    let params = BayerParams {
        maker: Maker::Sony,
        width: c.width,
        height: c.height,
        cfa,
        orientation: stored.orientation,
        white_level: stored.white,
        as_shot_gain: stored.as_shot_gain,
        clip_levels: Some(stored.as_shot_gain),
        cam_to_rgb: stored.cam_to_rgb,
        colour: stored.colour,
        calibration: stored.calibration,
        camera_model: stored.camera_model,
        default_exposure_ev: 0.0,
        highlight_chroma: None,
    };
    let (mut unhandled, mut debug_log) = (stored.unhandled, stored.debug_log);
    let lens = super::lens::describe(&stored.lens_tables, c.width, c.height, stored.orientation, &mut debug_log);
    if lens.is_none() && stored.lens_tables.any() {
        unhandled.push("lens data (tags 0x7031–0x7037) this decoder could not read".into());
    }
    Ok(PreparedBayer { params, plane, unhandled, debug_log, lens })
}
