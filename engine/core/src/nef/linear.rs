//! A Nikon NEF decoded for the develop chain: linear camera RGB at the
//! as-shot white balance on the plane every Bayer format shares
//! (`raw::bayer`). [`prepare_nef`] reads the stored samples, Nikon's black
//! and white levels and the crop (placed by the preview when the file has
//! none, `crop`), and hands them to `raw::bayer::fill`.
//!
//! The develop settings follow a RAF's model: one fixed matrix and white
//! balance as channel gains (`wbRatio`); a NEF carries no calibration.

use super::{read_info, read_mosaic};
use crate::raw::bayer::{fill, BayerFrame, BayerParams, Maker, PreparedBayer};

/// Decode a NEF to linear camera RGB for the develop chain. An error is a
/// sentence a person can read (an unsupported variant or a damaged file).
pub fn prepare_nef(data: &[u8]) -> Result<PreparedBayer, String> {
    let mut stored = read_info(data)?;
    let mosaic = read_mosaic(data, &stored)?;
    super::crop::place_by_preview(data, &mut stored, &mosaic);
    let c = stored.crop;
    let frame = BayerFrame {
        maker: Maker::Nikon,
        values: &mosaic,
        width: stored.width,
        table: None,
        crop: c,
        cfa: stored.cfa,
        black: stored.black,
        white: stored.white,
        as_shot_gain: stored.as_shot_gain,
    };
    let (cfa, plane) = fill(&frame)?;
    let params = BayerParams {
        maker: Maker::Nikon,
        width: c.width,
        height: c.height,
        cfa,
        orientation: stored.orientation,
        white_level: stored.white,
        as_shot_gain: stored.as_shot_gain,
        clip_levels: Some(stored.as_shot_gain),
        cam_to_rgb: stored.cam_to_rgb,
        colour: stored.colour,
        calibration: None,
        camera_model: stored.camera_model,
        default_exposure_ev: 0.0,
        highlight_chroma: None,
    };
    Ok(PreparedBayer { params, plane, unhandled: Vec::new(), debug_log: stored.debug_log, lens: None })
}
