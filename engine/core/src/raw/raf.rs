//! RAF on the RAW interface: delegation to `raf` and `raf::develop` only.
//! The parameters are `RafRenderParams` exactly as `rafPrepare` writes
//! them, and every render is the function the `raf…` exports call.

use super::{KelvinModel, MatrixModel, OpeningLook, PresetSource, RawDescription, RawFormat, RawFormatId, RawPlane, RawWhite, WhiteBalanceModel};
use crate::raf::{self, develop, wb_presets, RafDecodeOpts, RafRenderParams};
use crate::raw::band::{Band, BandPixels};

pub struct Raf;

impl RawFormat for Raf {
    const ID: RawFormatId = RawFormatId::Raf;
    const FINISHED_BANDS: bool = true;
    type Params = RafRenderParams;

    fn prepare(data: &[u8], _look: &OpeningLook) -> Result<RawPlane<RafRenderParams>, String> {
        let prep = raf::prepare_raf(data, RafDecodeOpts::default()).map_err(|e| format!("RAF decode failed: {e}"))?;
        Ok(RawPlane { params: prep.params, plane: prep.mosaic, not_applied: Vec::new(), debug_log: prep.debug_log, lens: prep.lens, matched_median: None })
    }

    fn describe(data: &[u8], prep: &RawPlane<RafRenderParams>, _look: &OpeningLook) -> Result<RawDescription, String> {
        let p = &prep.params;
        let (model, as_shot) = raf::read_wb_info(data)?;
        let (width, height) = p.oriented_size();
        let camera_wb = wb_presets::read_camera_white_balance(data);
        let presets = as_shot.map(|a| wb_presets::recipe_presets(&camera_wb, a)).unwrap_or_default();
        let kelvin = match as_shot.and_then(|a| wb_presets::kelvin_scale(&camera_wb, a)) {
            Some(k) => KelvinModel::Fitted { mired_at_zero: k.mired_at_zero, mired_per_unit: k.mired_per_unit, as_shot_kelvin: k.as_shot_kelvin },
            None => KelvinModel::None,
        };
        Ok(RawDescription {
            format: RawFormatId::Raf,
            as_shot_gain: as_shot.filter(|a| a.iter().all(|v| v.is_finite() && *v > 0.0)).map(|a| a.map(|v| v / a[1])),
            matched_median: None,
            width,
            height,
            plane_width: p.width,
            plane_height: p.height,
            samples_per_pixel: 1,
            clip_levels: p.clip_levels,
            camera_model: model,
            color_note: None,
            not_applied: prep.not_applied.clone(),
            develop_defaults: develop::develop_defaults(p),
            profiles: develop::develop_profiles(p),
            white_balance: WhiteBalanceModel {
                matrix: MatrixModel::Fixed,
                kelvin,
                preset_source: if presets.is_empty() { PresetSource::None } else { PresetSource::Camera },
                presets,
            },
            finished_bands: Self::FINISHED_BANDS,
            monochrome: p.monochrome(),
            lens: prep.lens.clone(),
        })
    }

    fn plane_height(p: &RafRenderParams) -> u32 {
        p.height
    }

    fn orientation(p: &RafRenderParams) -> u16 {
        p.orientation
    }

    fn oriented_size(p: &RafRenderParams) -> (u32, u32) {
        p.oriented_size()
    }

    fn render_linear_band(src: &[f32], p: &RafRenderParams, band: Band) -> Result<BandPixels, String> {
        develop::render_linear_band(src, p, band)
    }

    fn render_binned_linear(plane: &[f32], p: &RafRenderParams, min_long_edge: u32) -> Result<(u32, u32, Vec<f32>), String> {
        develop::render_binned_linear_for(plane, p, min_long_edge)
    }

    fn render_finished_band(src: &[f32], p: &RafRenderParams, band: Band) -> Option<Result<BandPixels, String>> {
        Some(raf::render_band(src, p, band))
    }

    /// The colour filter of the parameters, phase-aligned to the plane's
    /// row 0 and column 0, as the renders read it (`develop`'s
    /// `cfa_period_and_pattern`): 6 × 6 for X-Trans, else its first 2 × 2.
    fn sample_layout(p: &RafRenderParams) -> crate::noise_profile::SampleLayout {
        use crate::noise_profile::SampleLayout;
        match <&[u8; 36]>::try_from(p.cfa.as_slice()) {
            Ok(cfa) if p.is_xtrans => SampleLayout::xtrans(p.width, p.height, cfa),
            _ => {
                let mut cfa = [0u8, 1, 1, 2];
                if p.cfa.len() >= 4 {
                    cfa.copy_from_slice(&p.cfa[..4]);
                }
                SampleLayout::bayer(p.width, p.height, cfa)
            }
        }
    }

    fn white_for_recipe(_p: &RafRenderParams, temperature: f32, tint: f32) -> Result<RawWhite, String> {
        Ok(super::white_balance::fixed_white(temperature, tint))
    }

    fn temperature_for_kelvin(_p: &RafRenderParams, _kelvin: f32, _tint: f32) -> Result<f32, String> {
        Err("A RAF's Kelvin is its description's fitted scale: convert with that".into())
    }
}
