//! The develop chain's working space: linear Rec. 2020 float, unclamped,
//! from the RAW step (or, for a photo that is not RAW, the input step) to
//! the output step. A document asks for it with
//! `commands::develop::set_develop_working_space`; without it every stage
//! runs as it always has, and Lopsy never turns it on.
//!
//! The conversions here (`gpu/shaders/develop/working_space.wgsl`, CPU
//! reference `lopsy_core::working_space`) are the input step and the two
//! ends of the display encoding, for the stages that still assume
//! sRGB-encoded values in sRGB primaries. Only an area layer's noise
//! reduction runs between a `ToDisplay` and a `FromDisplay` of the whole
//! composite now (`compositor::area_layer_working_space`); sharpening and
//! finish take the rendered composite and carry it into the encoding and
//! back inside their own passes (`display_matrices`, `display_copy`).

use lopsy_core::working_space::SourceEncoding;
use lopsy_core::colorimetry::{conversion, Gamut};

use crate::develop::tone::mat3;
use crate::gpu::pass::{Blend, Target};
use crate::gpu::uniforms::Mat3;
use crate::engine::EngineInner;
use crate::gpu::params::develop::WorkingSpaceParams;
use crate::gpu::pass::Pass;
use crate::gpu::shader::ShaderProgram;
use crate::gpu::texture_pool::TextureHandle;

/// A document's working space, and the settings of the stages only its
/// chain runs (`DevelopState`): they go when it goes.
#[derive(Clone, Copy, Debug)]
pub struct WorkingSpace {
    /// How the composite is encoded when there is no RAW develop state.
    pub source: SourceEncoding,
    /// The last live frame's rendered image (linear Rec. 2020, before the
    /// output step), document-sized, for the statistics and the float
    /// read; made by the first live frame after `keep_rendered` is set.
    pub rendered: Option<TextureHandle>,
    /// Whether live frames keep their rendered image in `rendered`. The
    /// first statistics read sets it (`compositor::want_rendered`): the
    /// copy is 8 bytes a pixel, about 320 MB for 40 megapixels, which an
    /// engine that only exports never needs.
    pub keep_rendered: bool,
    /// Tone on scene data (`setDevelopParams`' `tone`), in the tone pass. `None` is
    /// the identity.
    pub tone: Option<lopsy_core::scene_tone::ToneSliders>,
    /// Colour and grading on rendered linear data (`setDevelopParams`' `look`), in
    /// the look pass. `None` is the identity.
    pub look: Option<lopsy_core::look::LookSettings>,
    /// Black and white with a mix (`setDevelopParams`' `mono`), in place of the
    /// look pass's colour step. `None` for none.
    pub mono: Option<lopsy_core::bw_mix::MonoMix>,
    /// The curves (`setDevelopParams`' `curves`), in the look pass. `None` for none.
    pub curves: Option<crate::develop::look::CurvesState>,
    /// Edge Fringing (`setDevelopParams`' `defringe`, `develop::defringe`): purple
    /// and green fringes taken out near strong edges on scene data. `None`
    /// runs nothing.
    pub defringe: Option<lopsy_core::defringe::DefringeSettings>,
}

impl WorkingSpace {
    /// A working space for a composite encoded as `source`, with no stage set.
    pub fn new(source: SourceEncoding) -> Self {
        Self { source, rendered: None, keep_rendered: false, tone: None, look: None, mono: None, curves: None, defringe: None }
    }

    /// Its textures back to `pool`: the kept rendered image and the curves.
    pub fn release(self, pool: &mut crate::gpu::texture_pool::TexturePool) {
        for texture in [self.rendered, self.curves.map(|c| c.texture)].into_iter().flatten() {
            pool.release(texture);
        }
    }
}

/// A conversion of the whole composite.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Conversion {
    /// The input step: the encoded photo to linear Rec. 2020, rendered
    /// equal to scene (no tone curve).
    Input(SourceEncoding),
    /// Rendered linear Rec. 2020 to sRGB primaries with the extended sRGB
    /// curve, for the stages that work on encoded values.
    ToDisplay,
    /// The way back from `ToDisplay`.
    FromDisplay,
}

/// The conversion shader's uniforms.
pub fn params(c: Conversion) -> WorkingSpaceParams {
    let (from, to, mode) = match c {
        Conversion::Input(source) => (source.gamut(), Gamut::Rec2020, 0),
        Conversion::ToDisplay => (Gamut::Rec2020, Gamut::Srgb, 1),
        Conversion::FromDisplay => (Gamut::Srgb, Gamut::Rec2020, 0),
    };
    WorkingSpaceParams { matrix: mat3(conversion(from, to)), mode }
}

/// The conversion pass over `source`, with `program` from
/// `engine.shaders.working_space()`.
pub fn pass<'a>(
    engine: &'a EngineInner,
    program: &'a ShaderProgram<WorkingSpaceParams>,
    source: TextureHandle,
    c: Conversion,
) -> Pass<'a, WorkingSpaceParams> {
    engine.pass(program, params(c)).texture("u_tex", source)
}

/// Linear Rec. 2020 to the display encoding's sRGB primaries, and back: the
/// matrices of `ToDisplay` and `FromDisplay`, for a pass that works in the
/// encoding and converts on its own read and write (finish, sharpening).
pub fn display_matrices() -> (Mat3, Mat3) {
    (mat3(conversion(Gamut::Rec2020, Gamut::Srgb)), mat3(conversion(Gamut::Srgb, Gamut::Rec2020)))
}

/// The composite, rendered linear Rec. 2020, in the display encoding
/// (`ToDisplay`) in a pooled texture of its own, for a stage that blurs in
/// the encoding (sharpening); the composite itself is not touched. The
/// caller releases the texture.
pub fn display_copy(engine: &mut EngineInner) -> Result<TextureHandle, String> {
    let program = engine.shaders.working_space()?;
    let (w, h) = (engine.doc_width, engine.doc_height);
    let texture = engine.texture_pool.acquire(w, h)?;
    let drawn = pass(engine, &program, engine.composite_texture, Conversion::ToDisplay)
        .blend(Blend::Off)
        .viewport(0, 0, w as i32, h as i32)
        .draw(Target::Texture(texture));
    if !drawn {
        engine.texture_pool.release(texture);
        return Err("the display encoding did not draw".to_string());
    }
    Ok(texture)
}
