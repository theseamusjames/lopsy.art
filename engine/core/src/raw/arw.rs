//! Sony ARW on the RAW interface, through `raw::bayer`. A body with
//! measured colour takes the DNG colour method (matrix per white, measured
//! Kelvin, CIE illuminant presets); any other has a fixed matrix, no Kelvin
//! and no presets. The lens tables (`arw::lens`) are the description's
//! `lens`.

use super::bayer::{BayerReader, PreparedBayer};
use super::preview::Preview;
use super::RawFormatId;

pub struct Arw;

impl BayerReader for Arw {
    const ID: RawFormatId = RawFormatId::Arw;

    fn prepare(data: &[u8]) -> Result<PreparedBayer, String> {
        crate::arw::linear::prepare_arw(data)
    }

    fn camera_preview(data: &[u8], ow: u32, oh: u32) -> Option<Preview> {
        crate::raw::preview::whole_picture_preview(data, ow, oh)
    }
}
