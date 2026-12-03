//! Nikon NEF on the RAW interface, through `raw::bayer`. A fixed matrix, no
//! Kelvin and no presets, as an ARW without measured colour.

use super::bayer::{BayerReader, PreparedBayer};
use super::preview::Preview;
use super::RawFormatId;

pub struct Nef;

impl BayerReader for Nef {
    const ID: RawFormatId = RawFormatId::Nef;

    fn prepare(data: &[u8]) -> Result<PreparedBayer, String> {
        crate::nef::linear::prepare_nef(data)
    }

    fn camera_preview(data: &[u8], ow: u32, oh: u32) -> Option<Preview> {
        crate::nef::exposure::whole_picture_preview(data, ow, oh)
    }
}
