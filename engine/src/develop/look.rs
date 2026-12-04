//! The look pass on the GPU (`gpu/shaders/develop/look.wgsl`): Saturation,
//! Vibrance, Color by hue, colour grading and curves on rendered linear
//! Rec. 2020, then the colour curves (hue by hue, saturation by hue,
//! lightness by hue, saturation by lightness) in OkLCh, with the working
//! space only. `lopsy_core::look` is the maths
//! and its CPU reference. The document's look also blends each area's
//! Saturation and its layer's Vibrance through the area's mask; an area's
//! layer runs the pass again with its own Color by hue, grade and curves
//! over a copy of the image (`compositor::apply_area_layers`). Black and
//! white with a mix (`setDevelopMonochrome`, `lopsy_core::bw_mix`) is the
//! document's run only: it replaces the colour step there.

use lopsy_core::areas::MAX_AREAS;
use lopsy_core::bw_mix::{FULL_CHROMA as MONO_FULL_CHROMA, MAX_STOPS as MONO_MAX_STOPS};
use lopsy_core::color_mixer::{BAND_HUES, HUE_SHIFT_MAX_DEG, LUM_FULL_CHROMA, LUM_SHIFT_MAX};
use lopsy_core::look::{
    oklab_matrices, LookSettings, COLOR_CURVE_FULL_CHROMA, COLOR_CURVE_GREY_CHROMA, CURVE_ENTRIES, HUE_CURVE_SHIFT_DEG, HUE_CURVE_STOPS,
    VIBRANCE_CHROMA, VIBRANCE_STRENGTH,
};
use lopsy_core::scene_tone::AreaTone;
use lopsy_core::working_space::{luma, Gamut};

use crate::develop::tone::mat3;
use crate::develop::CURVE_WIDTH;
use crate::engine::EngineInner;
use crate::gpu::params::develop::LookParams;
use crate::gpu::pass::Pass;
use crate::gpu::shader::ShaderProgram;
use crate::gpu::texture_pool::TextureHandle;
use crate::gpu::uniforms::Vec4Array;

/// A set of curves on the GPU: the four point curves in the R, G, B and A
/// channels of one texture (master, red, green, blue), entry `i` at texel
/// `(i % CURVE_WIDTH, i / CURVE_WIDTH)`, the four colour curves (hue by
/// hue, saturation by hue, lightness by hue, saturation by lightness) in
/// the rows below them, entry `i` at texel `(i % CURVE_WIDTH, CURVE_ROWS +
/// i / CURVE_WIDTH)`, which of the eight change anything, and the point
/// curves' ends (`curve_ends`).
#[derive(Clone, Copy, Debug)]
pub struct CurvesState {
    pub texture: TextureHandle,
    pub on: [bool; 8],
    pub ends: [f32; 16],
    /// The points the tables were sampled from (`lopsy_core::curve::Curves::key`),
    /// when they were given as points: the same points again change nothing.
    pub key: Option<u64>,
}

/// The four point curves' ends from their f32 tables (the first
/// `4 × CURVE_ENTRIES` of `tables`), as `u_curveEnds`' four rows: the
/// values at 0, the slopes below 0, the values at 1 and the slopes above
/// 1, one channel (master, red, green, blue) to a component. The texture
/// holds half floats, whose last two entries give the slope above white
/// far off (`lopsy_core::look::curve_ends`).
pub fn curve_ends(tables: &[f32]) -> [f32; 16] {
    let mut ends = [0.0; 16];
    for ch in 0..4 {
        let e = lopsy_core::look::curve_ends(&tables[ch * CURVE_ENTRIES..(ch + 1) * CURVE_ENTRIES]);
        for (row, v) in e.into_iter().enumerate() {
            ends[row * 4 + ch] = v;
        }
    }
    ends
}

/// What an area's layer adds to the develop chain with the working space
/// (`setDevelopAreaLook`): Whites and Blacks for the tone map and Vibrance
/// for the look, both blended through the area's mask in the document's
/// own passes, and its Color by hue and grade (`settings`, its Saturation
/// unused) for its own run of the look pass.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct AreaLook {
    pub tone: AreaTone,
    pub settings: LookSettings,
}

impl AreaLook {
    /// Whether the area's own run of the look pass changes anything.
    pub fn runs_look(&self) -> bool {
        self.settings.has_mixer() || self.settings.grading.is_some()
    }
}

/// The tables (`setDevelopCurves`' four or eight) as the texture's RGBA
/// f32 texels: 256 × 32, the colour curves neutral when only four are given.
pub fn curve_texels(tables: &[f32]) -> Vec<f32> {
    let mut texels = Vec::with_capacity(CURVE_ENTRIES * 8);
    for set in 0..2 {
        for i in 0..CURVE_ENTRIES {
            for k in 0..4 {
                let at = (set * 4 + k) * CURVE_ENTRIES + i;
                texels.push(tables.get(at).copied().unwrap_or(lopsy_core::look::COLOR_CURVE_NEUTRAL));
            }
        }
    }
    texels
}

/// The rows of one set of four tables.
pub const CURVE_ROWS: u32 = (CURVE_ENTRIES as u32) / CURVE_WIDTH;
/// The texture's height: the point curves, then the colour curves.
pub const CURVE_TEXTURE_ROWS: u32 = 2 * CURVE_ROWS;

/// Each area's layer's Vibrance, by the area's index.
fn area_vibrance(engine: &EngineInner) -> [f32; MAX_AREAS] {
    std::array::from_fn(|i| {
        engine.develop.area_layers.get(i).and_then(Option::as_ref).and_then(|l| l.look.as_ref()).map_or(0.0, |l| l.settings.vibrance)
    })
}

/// What one run of the look pass is given.
pub struct LookRun<'a> {
    pub settings: LookSettings,
    pub curves: Option<CurvesState>,
    /// The areas, for their Saturation and their layers' Vibrance;
    /// empty for an area layer's own run.
    pub areas: &'a [lopsy_core::areas::Area],
    pub area_vibrance: [f32; MAX_AREAS],
}

impl LookRun<'_> {
    fn color_on(&self) -> bool {
        let s = &self.settings;
        if s.mono.is_some() {
            return true;
        }
        let areas = self.areas.iter().enumerate().any(|(i, a)| a.saturation != 0.0 || self.area_vibrance[i] != 0.0);
        s.vibrance != 0.0 || s.saturation != 0.0 || s.has_mixer() || areas
    }

    /// Whether the pass changes anything.
    pub fn draws(&self) -> bool {
        self.color_on() || self.settings.grading.is_some() || self.curves.is_some_and(|c| c.on.iter().any(|&o| o))
    }
}

/// The document's own run: its look, its curves, its areas.
pub fn document_run(engine: &EngineInner) -> LookRun<'_> {
    LookRun {
        settings: LookSettings { mono: engine.develop.mono(), ..engine.develop.look().unwrap_or_default() },
        curves: engine.develop.curves(),
        areas: &engine.develop.areas,
        area_vibrance: area_vibrance(engine),
    }
}

/// An area layer's own run: its Color by hue, grade and curves, no areas.
pub fn area_run(look: Option<AreaLook>, curves: Option<CurvesState>) -> LookRun<'static> {
    let settings = look.map_or_else(LookSettings::default, |l| LookSettings { vibrance: 0.0, saturation: 0.0, mono: None, ..l.settings });
    LookRun { settings, curves, areas: &[], area_vibrance: [0.0; MAX_AREAS] }
}

pub fn params(run: &LookRun) -> LookParams {
    let m = oklab_matrices();
    let s = &run.settings;
    let curves_on = run.curves.map_or([false; 8], |c| c.on);
    let on = |k: usize| if curves_on[k] { 1.0 } else { 0.0 };
    LookParams {
        lms_from_rgb: mat3(m.lms_from_rgb),
        rgb_from_lms: mat3(m.rgb_from_lms),
        lab_from_lms: mat3(m.lab_from_lms),
        lms_from_lab: mat3(m.lms_from_lab),
        luma: luma(Gamut::Rec2020),
        color_on: i32::from(run.color_on()),
        vibrance: s.vibrance,
        saturation: s.saturation,
        vib_consts: [VIBRANCE_STRENGTH, VIBRANCE_CHROMA],
        mixer_on: i32::from(s.has_mixer()),
        mixer: Vec4Array::from_floats(&s.mixer),
        band_hues: Vec4Array::from_floats(&BAND_HUES),
        mixer_consts: [HUE_SHIFT_MAX_DEG, LUM_SHIFT_MAX, LUM_FULL_CHROMA, 0.0],
        grade_on: i32::from(s.grading.is_some()),
        grade: Vec4Array::from_floats(&s.grading.unwrap_or([0.0; 18])),
        curve_on: [on(0), on(1), on(2), on(3)],
        curve_width: CURVE_WIDTH as i32,
        curve_size: CURVE_ENTRIES as i32,
        curve_ends: Vec4Array::from_floats(&run.curves.map_or([0.0; 16], |c| c.ends)),
        color_curve_on: [on(4), on(5), on(6), on(7)],
        color_curve_consts: [HUE_CURVE_SHIFT_DEG, HUE_CURVE_STOPS, COLOR_CURVE_GREY_CHROMA, COLOR_CURVE_FULL_CHROMA],
        areas: Vec4Array::from_floats(&lopsy_core::areas::area_values(run.areas)),
        area_count: run.areas.len() as i32,
        area_vibrance: Vec4Array::from_floats(&run.area_vibrance),
        region: lopsy_core::tile::NO_REGION,
        mono_on: i32::from(s.mono.is_some()),
        mono_base: s.mono.map_or(0, |m| m.base_flag()),
        mono_consts: [MONO_MAX_STOPS, MONO_FULL_CHROMA],
        mono_mix: Vec4Array::from_floats(&s.mono.map_or([0.0; 8], |m| m.mix)),
    }
}

/// The look pass over `source`, with `program` from `engine.shaders.look()`,
/// and composed areas' built masks (`develop::masks::bind`). Without
/// curves the curves sampler is left unbound: the shader does not read it.
pub fn pass<'a>(
    engine: &'a EngineInner,
    program: &'a ShaderProgram<LookParams>,
    source: TextureHandle,
    run: &LookRun,
) -> Pass<'a, LookParams> {
    let lut = run.curves.map(|c| c.texture).filter(|&h| engine.gpu().has_texture(h));
    let mut uniforms = LookParams { region: engine.region_uniform(), ..params(run) };
    if lut.is_none() {
        uniforms.curve_on = [0.0; 4];
        uniforms.color_curve_on = [0.0; 4];
    }
    let mut pass = engine.pass(program, uniforms).texture("u_tex", source);
    if let Some(lut) = lut {
        pass = pass.texture("u_curves", lut);
    }
    crate::develop::masks::bind(engine, pass)
}
