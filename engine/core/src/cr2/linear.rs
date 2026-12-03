//! A Canon CR2 decoded for the develop chain: linear camera RGB at the
//! as-shot white balance on the plane every Bayer format shares
//! (`raw::bayer`). [`prepare_cr2`] reads the stored samples and measures
//! the black and white levels and the colour filter from them
//! (`levels`), and hands them to `raw::bayer::fill`.
//!
//! The develop settings follow a RAF's model: one fixed matrix and white
//! balance as channel gains (`wbRatio`), because a CR2 carries no
//! calibration (see the `cr2` module docs).

use super::{levels, preview_ranges, preview_rgb, read_info, read_mosaic};
use crate::raw::bayer::{fill, BayerFrame, BayerParams, Maker, PreparedBayer};

/// Decode a CR2 to linear camera RGB for the develop chain. An error is a
/// sentence a person can read (an unsupported variant or a damaged file).
pub fn prepare_cr2(data: &[u8]) -> Result<PreparedBayer, String> {
    let info = read_info(data)?;
    let mosaic = read_mosaic(data, &info)?;
    let preview = preview_rgb(data, info.crop);
    let measured = levels::measure(&mosaic, info.width as usize, info.crop, info.bits, info.as_shot_gain, preview.as_ref(), &info.camera_model)?;
    let c = info.crop;
    let frame = BayerFrame {
        maker: Maker::Canon,
        values: &mosaic,
        width: info.width,
        table: None,
        crop: c,
        cfa: measured.cfa,
        black: measured.black,
        white: measured.white,
        as_shot_gain: info.as_shot_gain,
    };
    let (cfa, plane) = fill(&frame)?;
    drop(mosaic);
    let mut debug_log = info.debug_log;
    debug_log.push(format!(
        "[CR2] black {:?} (masked border), white {} ({}), colour filter {:?} from the sensor's corner ({}), {:?} from the crop's",
        measured.black, measured.white, measured.white_source, measured.cfa, measured.cfa_source, cfa
    ));
    let params = BayerParams {
        maker: Maker::Canon,
        width: c.width,
        height: c.height,
        cfa,
        orientation: info.orientation,
        white_level: measured.white,
        as_shot_gain: info.as_shot_gain,
        clip_levels: Some(info.as_shot_gain),
        cam_to_rgb: info.cam_to_rgb,
        colour: info.colour,
        calibration: None,
        camera_model: info.camera_model,
        default_exposure_ev: 0.0,
        highlight_chroma: None,
    };
    Ok(PreparedBayer { params, plane, unhandled: info.unhandled, debug_log, lens: None })
}

/// The aspects the camera's preview may have for a picture of `ow` × `oh`
/// after orientation: Canon stores the preview unturned, so either way
/// round.
pub fn preview_aspects(ow: u32, oh: u32) -> [f64; 2] {
    let a = f64::from(ow) / f64::from(oh.max(1));
    [a, 1.0 / a]
}

/// The camera's embedded preview of the whole picture (`ow` × `oh` after
/// orientation): the largest of the CR2's JPEGs that fits, chosen as
/// `raw::preview::preview_of` does.
pub fn camera_preview(data: &[u8], ow: u32, oh: u32) -> Option<crate::raw::preview::Preview> {
    crate::raw::preview::preview_of(data, &preview_ranges(data), &preview_aspects(ow, oh), ow.max(oh))
}
