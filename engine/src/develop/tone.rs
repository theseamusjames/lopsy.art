//! The tone pass on the GPU (`gpu/shaders/develop/tone.wgsl`): scene linear
//! Rec. 2020 to rendered linear Rec. 2020. First tone on scene data
//! (`lopsy_core::scene_tone`: the photo's and the areas' exposure, white
//! balance, Contrast, Highlights, Shadows, Whites and Blacks), then the RAW
//! develop settings' saturation, highlight desaturation and base curve, or
//! the profile's film look in the curve's place (`lopsy_core::tone`,
//! `lopsy_core::film_look`). It runs only with the working space: always on a
//! RAW document, and on one that is not RAW when tone on scene data has
//! something to do (there it has no profile part, so rendered equals scene
//! apart from the sliders).

use lopsy_core::areas::{MAX_AREAS, STRIDE};
use lopsy_core::scene_tone::{
    shader_tables, AreaTone, CONTRAST_STOPS, MIDDLE_GREY, MIN_SLOPE, TONE_FLOOR, WB_TEMPERATURE_STOPS, WB_TINT_STOPS,
};
use lopsy_core::film_look::{FilmLook, FULL_CHROMA, GREY_CHROMA, LIGHTNESS_PIVOT};
use lopsy_core::look::oklab_matrices;
use lopsy_core::tone::{curve_top, SHOULDER_HEADROOM};
use lopsy_core::working_space::{conversion, luma, Gamut};

use crate::develop::{camera_profile, RawDevelopState, CURVE_WIDTH};
use crate::engine::EngineInner;
use crate::gpu::params::develop::ToneParams;
use crate::gpu::pass::Pass;
use crate::gpu::shader::ShaderProgram;
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::uniforms::{Mat3, Vec4Array};

/// A row-major matrix as the shader's column-major `mat3x3`.
pub(crate) fn mat3(m: [f32; 9]) -> Mat3 {
    Mat3([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]])
}

/// A film look's uniforms (`include/film_look.wgsl`), shared by the tone
/// pass and the RAW develop pass: `on` is 0 without a look.
pub(crate) struct LookUniforms {
    pub on: i32,
    pub lms_from_rgb: Mat3,
    pub rgb_from_lms: Mat3,
    pub lab_from_lms: Mat3,
    pub lms_from_lab: Mat3,
    pub shape: [f32; 4],
    pub consts: [f32; 4],
    pub table: Vec4Array<9>,
}

pub(crate) fn look_uniforms(look: Option<&FilmLook>) -> LookUniforms {
    let m = oklab_matrices();
    let (on, shape, table) = match look {
        Some(l) => (1, [l.lightness_chroma[0], l.lightness_chroma[1], l.per_channel, 0.0], l.shader_table()),
        None => (0, [0.0; 4], [0.0; lopsy_core::film_look::TABLE_FLOATS]),
    };
    LookUniforms {
        on,
        lms_from_rgb: mat3(m.lms_from_rgb),
        rgb_from_lms: mat3(m.rgb_from_lms),
        lab_from_lms: mat3(m.lab_from_lms),
        lms_from_lab: mat3(m.lms_from_lab),
        shape,
        consts: [FULL_CHROMA, LIGHTNESS_PIVOT, GREY_CHROMA, 0.0],
        table: Vec4Array::from_floats(&table),
    }
}

/// Each area's layer's Whites and Blacks, by the area's index, for the
/// tone map (0 where an area has no layer).
pub fn area_tone(engine: &EngineInner) -> [AreaTone; MAX_AREAS] {
    std::array::from_fn(|i| {
        engine.area_layers.get(i).and_then(Option::as_ref).and_then(|l| l.look.as_ref()).map_or_else(AreaTone::default, |l| l.tone)
    })
}

/// Whether tone on scene data changes anything: the photo's sliders, or
/// any area (an area whose values are all 0 changes nothing, pixel by pixel).
pub fn scene_is_active(engine: &EngineInner) -> bool {
    engine.working_space.is_some()
        && (engine.develop_tone.is_some_and(|t| !t.is_identity()) || engine.areas.as_ref().is_some_and(|a| a.len() >= STRIDE))
}

/// The tone shader's uniforms for `raw` (the profile's part; `None` for a
/// photo that is not RAW) and the engine's tone on scene data.
pub fn params(engine: &EngineInner, raw: Option<&RawDevelopState>) -> ToneParams {
    let look = look_uniforms(raw.and_then(|s| s.settings.look.as_ref()));
    let (saturation, highlight_desat, curve, curve_size) = match raw {
        Some(state) => {
            let s = &state.settings;
            let curve = s.base_curve.as_deref().filter(|c| c.len() >= 2 && state.curve_texture.is_some() && state.curve_size >= 2);
            // The grey-out is off, as in `lopsy_core::raf::develop::tone_settings`:
            // the decode reconstructs clipped channels instead.
            (s.saturation, false, curve, state.curve_size)
        }
        None => (1.0, false, None, 0),
    };
    // The shoulder of the curve at the Amount, which the pass reads (the
    // LUT's green channel, `develop::curve_texels`).
    let amount = raw.map_or(1.0, |s| s.controls.profile_amount);
    let (top, slope) = curve.map_or((1.0, 0.0), |c| curve_top(&lopsy_core::tone::curve_at_amount(c, amount)));
    let tables = active_tables(engine, raw);
    let prophoto = lopsy_core::dcp::prophoto_matrices();
    let sliders = engine.develop_tone.unwrap_or_default();
    let tone = sliders.tone();
    let areas = engine.areas.as_deref().filter(|_| engine.working_space.is_some()).unwrap_or(&[]);
    let (knots, rows) = shader_tables();
    let area_tone: Vec<f32> = area_tone(engine).iter().flat_map(|t| [t.whites, t.blacks, 0.0, 0.0]).collect();
    ToneParams {
        to_srgb: mat3(conversion(Gamut::Rec2020, Gamut::Srgb)),
        from_srgb: mat3(conversion(Gamut::Srgb, Gamut::Rec2020)),
        luma: luma(Gamut::Rec2020),
        saturation,
        highlight_desat: i32::from(highlight_desat),
        curve_size: if curve.is_some() { curve_size as i32 } else { 0 },
        curve_width: CURVE_WIDTH as i32,
        curve_top: top,
        curve_slope: slope,
        shoulder_headroom: SHOULDER_HEADROOM,
        scene_on: i32::from(scene_is_active(engine)),
        exposure: sliders.exposure,
        temperature: sliders.temperature,
        tint: sliders.tint,
        tone: [tone[0], tone[1], tone[2], tone[3]],
        blacks: tone[4],
        wb_stops: [WB_TEMPERATURE_STOPS, WB_TINT_STOPS],
        tone_consts: [CONTRAST_STOPS, MIN_SLOPE, TONE_FLOOR, MIDDLE_GREY],
        knots: Vec4Array::from_floats(&knots),
        rows: Vec4Array::from_floats(&rows),
        areas: Vec4Array::from_floats(areas),
        area_count: (areas.len() / STRIDE) as i32,
        area_tone: Vec4Array::from_floats(&area_tone),
        region: engine.region_uniform(),
        look_on: look.on,
        lms_from_rgb: look.lms_from_rgb,
        rgb_from_lms: look.rgb_from_lms,
        lab_from_lms: look.lab_from_lms,
        lms_from_lab: look.lms_from_lab,
        look_shape: look.shape,
        look_consts: look.consts,
        look_table: look.table,
        profile_amount: amount,
        to_prophoto: mat3(prophoto.0),
        from_prophoto: mat3(prophoto.1),
        hue_sat_dims: camera_profile::dims(tables.and_then(|p| p.tables.hue_sat.as_ref())),
        look_dims: camera_profile::dims(tables.and_then(|p| p.tables.look.as_ref())),
        table_info: [tables.map_or(0.0, |p| p.look_offset as f32), camera_profile::WIDTH as f32, 0.0, 0.0],
        // The hue/saturation map is read before the RAW step's exposure.
        raw_step: [0.0, raw.map_or(1.0, |s| s.settings.exposure_ev.exp2().recip()), 0.0, 0.0],
        raw_matrix: mat3([0.0; 9]),
        shadow_tint: [1.0, 1.0, 1.0, 0.0],
        shadow_consts: [0.0; 4],
    }
}

/// `params` with the RAW step folded in (`u_rawStep`): the RAW pass's own
/// scene uniforms (`develop::params`), its white balance and exposure gain
/// folded into the matrix's columns. One f32 product a channel instead of
/// a pass, a copy and a half-float store between the two.
fn fold_raw_step(mut p: ToneParams, state: &RawDevelopState) -> ToneParams {
    let raw = crate::develop::params(state, true);
    let mut m = raw.cam_to_rgb.0;
    for (col, wb) in raw.wb_ratio.iter().enumerate() {
        for v in &mut m[col * 3..col * 3 + 3] {
            *v *= wb * raw.exposure_gain;
        }
    }
    p.raw_step[0] = 1.0;
    p.raw_matrix = Mat3(m);
    p.shadow_tint = raw.shadow_tint;
    p.shadow_consts = raw.shadow_consts;
    p
}

/// The camera profile's tables when the tone pass runs them: a RAW
/// document's, with its texture on the GPU.
fn active_tables<'a>(engine: &'a EngineInner, raw: Option<&RawDevelopState>) -> Option<&'a camera_profile::CameraProfileState> {
    raw?;
    engine.camera_profile.as_ref().filter(|p| p.texture.is_some_and(|t| engine.gpu().has_texture(t)))
}

/// The tone pass over `source` for a RAW document with `state`, with
/// `program` from `engine.shaders.tone()`.
pub fn pass<'a>(
    engine: &'a EngineInner,
    program: &'a ShaderProgram<ToneParams>,
    source: TextureHandle,
    state: &RawDevelopState,
) -> Pass<'a, ToneParams> {
    pass_for(engine, program, source, Some(state))
}

/// The tone pass over `source`, the profile's part from `raw` (`None` for
/// a photo that is not RAW), with composed areas' built masks
/// (`develop::masks::bind`). Without a curve or the camera profile's
/// tables, those samplers are left unbound: the shader does not read them.
pub fn pass_for<'a>(
    engine: &'a EngineInner,
    program: &'a ShaderProgram<ToneParams>,
    source: TextureHandle,
    raw: Option<&RawDevelopState>,
) -> Pass<'a, ToneParams> {
    pass_with(engine, program, source, raw, params(engine, raw))
}

/// The tone pass for a RAW document with `state` over `source` before the
/// RAW step: linear camera RGB, which the pass takes to scene data itself
/// (`u_rawStep`) as the RAW step would. For when nothing runs between the
/// two (`develop::chain::raw_step_folds`). Not bit-identical with the two
/// passes: the matrix is folded in f32 and nothing is stored in half floats
/// between them.
pub fn pass_with_raw_step<'a>(
    engine: &'a EngineInner,
    program: &'a ShaderProgram<ToneParams>,
    source: TextureHandle,
    state: &RawDevelopState,
) -> Pass<'a, ToneParams> {
    pass_with(engine, program, source, Some(state), fold_raw_step(params(engine, Some(state)), state))
}

fn pass_with<'a>(
    engine: &'a EngineInner,
    program: &'a ShaderProgram<ToneParams>,
    source: TextureHandle,
    raw: Option<&RawDevelopState>,
    params: ToneParams,
) -> Pass<'a, ToneParams> {
    let mut pass = engine.pass(program, params).texture("u_tex", source);
    if let Some(lut) = raw.and_then(|s| s.curve_texture).filter(|&h| engine.gpu().has_texture(h)) {
        pass = pass.texture("u_curveLut", lut);
    }
    let pass = crate::develop::masks::bind(engine, pass);
    match active_tables(engine, raw).and_then(|p| p.texture) {
        Some(t) => pass.texture("u_profileTables", t),
        None => pass,
    }
}
