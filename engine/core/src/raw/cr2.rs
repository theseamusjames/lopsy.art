//! Canon CR2 on the RAW interface, through `raw::bayer`. A CR2 carries no
//! calibration, so its matrix is fixed (the body's from `camera_colour`,
//! or none), with no Kelvin and no presets, as a Sony ARW without measured
//! colour.

use super::bayer::{BayerReader, PreparedBayer};
use super::preview::Preview;
use super::RawFormatId;

pub struct Cr2;

impl BayerReader for Cr2 {
    const ID: RawFormatId = RawFormatId::Cr2;

    fn prepare(data: &[u8]) -> Result<PreparedBayer, String> {
        crate::cr2::linear::prepare_cr2(data)
    }

    fn camera_preview(data: &[u8], ow: u32, oh: u32) -> Option<Preview> {
        crate::cr2::linear::camera_preview(data, ow, oh)
    }
}
