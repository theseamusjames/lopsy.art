//! A document's develop state (`EngineInner::develop`): everything the
//! develop chain reads that a host sets for one photo, apart from Lopsy's
//! image adjustments. It is grouped so that it is reset in one place
//! (`DevelopState::reset`), and so that what only the working space's
//! chain reads lives inside the working space (`WorkingSpace`'s tone,
//! look, monochrome mix, curves and Edge Fringing): turning the working
//! space off drops them, and they cannot be set without it.
//!
//! What a host sets as a way of viewing, kept across documents (the HDR
//! view, the screen's colour space, the print preview), stays on
//! `EngineInner`.

use lopsy_core::areas::Area;

use crate::develop::camera_profile::CameraProfileState;
use crate::develop::look::CurvesState;
use crate::develop::masks::MaskState;
use crate::develop::working_space::WorkingSpace;
use crate::develop::RawDevelopState;
use crate::engine::AreaLayer;
use crate::gpu::texture_pool::{TextureHandle, TexturePool};

/// The develop state of a document. `Default` is a document with none: no
/// stage runs.
#[derive(Default)]
pub struct DevelopState {
    /// The RAW develop stage (`develop/`), applied to the composite before
    /// the image adjustments. `None` leaves the composite untouched.
    pub raw: Option<RawDevelopState>,
    /// A camera profile the user added (`setDevelopCameraProfile`,
    /// `develop::camera_profile`): its tables on the GPU for the tone pass
    /// of a RAW document. `None` runs no table.
    pub camera_profile: Option<CameraProfileState>,
    /// The develop chain's working space (`develop::working_space`): with
    /// it, the composite is linear Rec. 2020 from the RAW or input step to
    /// the output step, and its own stages' settings are held in it.
    /// `None` (always in Lopsy) leaves every stage as it was.
    pub working_space: Option<WorkingSpace>,
    /// Color by hue without the working space (`develop/color_mixer.wgsl`):
    /// 24 values, applied after the image adjustments. `None` runs nothing.
    pub color_mixer: Option<[f32; lopsy_core::color_mixer::VALUES_LEN]>,
    /// Sharpening and noise reduction (`develop::detail`). `None` runs neither.
    pub detail: Option<lopsy_core::detail::DetailSettings>,
    /// Haze and local contrast (`develop::detail`). `None` runs neither.
    pub local_contrast: Option<lopsy_core::detail::LocalContrastSettings>,
    /// Shaped vignette and grain (`lopsy_core::finish`), last in the chain.
    pub finish: Option<lopsy_core::finish::FinishSettings>,
    /// Areas (`lopsy_core::areas`), clamped, at most `MAX_AREAS`; empty
    /// runs no pass.
    pub areas: Vec<Area>,
    /// Each area's own further settings, by its place in `areas`: the
    /// area's layer (`compositor::apply_area_layers`). `None`, or one with
    /// nothing set, draws no layer.
    pub area_layers: Vec<Option<AreaLayer>>,
    /// Composed areas' masks (kind 2 in `areas`): what `setImageAreaMask`
    /// set and the textures they are built into (`develop::masks`).
    pub masks: MaskState,
    /// Spot fixes (`commands::spots`, `develop::spots`), laid over the
    /// photo in order right after the RAW or input step; empty changes
    /// nothing.
    pub spots: Vec<lopsy_core::spots::Spot>,
    /// The area whose mask the live frame shows in red. Never in exports.
    pub area_overlay: Option<usize>,
    /// (shadows, highlights) clipping warnings on the live frame only.
    pub clipping_warning: (bool, bool),
    /// The proof space of the gamut warning, live frame only: sRGB or
    /// Display P3, independent of the screen's; `None` for off.
    pub gamut_warning: Option<lopsy_core::output::OutputTarget>,
    /// Show the sharpening edge mask in place of the live frame.
    pub detail_mask_view: bool,
    /// While `commands::develop::read_scene_statistics` renders a frame: the
    /// small float texture the chain box-downscales the scene image into,
    /// before the tone pass. `None` otherwise.
    pub scene_capture: Option<TextureHandle>,
    /// While `commands::develop::read_scene_neutral` renders a frame: the
    /// small float texture the chain box-downscales the image into straight
    /// after the input step, before any stage or slider. `None` otherwise.
    pub neutral_capture: Option<TextureHandle>,
}

impl DevelopState {
    /// No develop state: every texture it holds goes back to `pool` (the
    /// masks' are deleted), and every stage is off, the working space too.
    pub fn reset(&mut self, pool: &mut TexturePool) {
        if let Some(curve) = self.raw.take().and_then(|d| d.curve_texture) {
            pool.release(curve);
        }
        if let Some(tables) = self.camera_profile.take().and_then(|p| p.texture) {
            pool.release(tables);
        }
        if let Some(ws) = self.working_space.take() {
            ws.release(pool);
        }
        self.clear_area_layers(pool);
        self.masks.reset(pool);
        for texture in [self.scene_capture.take(), self.neutral_capture.take()].into_iter().flatten() {
            pool.release(texture);
        }
        *self = Self::default();
    }

    /// Area `index`'s layer off: its curves textures go back to the pool.
    pub fn clear_area_layer(&mut self, index: usize, pool: &mut TexturePool) {
        if let Some(layer) = self.area_layers.get_mut(index).and_then(Option::take) {
            if let Some(tex) = layer.adjustments.curves_texture {
                pool.release(tex);
            }
            if let Some(curves) = layer.look_curves {
                pool.release(curves.texture);
            }
        }
    }

    /// Every area's layer off.
    pub fn clear_area_layers(&mut self, pool: &mut TexturePool) {
        for index in 0..self.area_layers.len() {
            self.clear_area_layer(index, pool);
        }
        self.area_layers.clear();
    }

    /// The working space's tone on scene data (`setDevelopParams`' `tone`); `None`
    /// without the working space or at the identity.
    pub fn tone(&self) -> Option<lopsy_core::scene_tone::ToneSliders> {
        self.working_space.as_ref().and_then(|ws| ws.tone)
    }

    /// The working space's colour and grading (`setDevelopParams`' `look`).
    pub fn look(&self) -> Option<lopsy_core::look::LookSettings> {
        self.working_space.as_ref().and_then(|ws| ws.look)
    }

    /// The working space's black and white mix (`setDevelopParams`' `mono`).
    pub fn mono(&self) -> Option<lopsy_core::bw_mix::MonoMix> {
        self.working_space.as_ref().and_then(|ws| ws.mono)
    }

    /// The working space's curves (`setDevelopParams`' `curves`).
    pub fn curves(&self) -> Option<CurvesState> {
        self.working_space.as_ref().and_then(|ws| ws.curves)
    }

    /// The working space's Edge Fringing (`setDevelopParams`' `defringe`).
    pub fn defringe(&self) -> Option<lopsy_core::defringe::DefringeSettings> {
        self.working_space.as_ref().and_then(|ws| ws.defringe)
    }

    /// The working space, for a setter of a stage only it runs: an error
    /// naming `what` without it, so the 8-bit chain's state and the linear
    /// chain's are never set at once.
    pub fn linear_mut(&mut self, what: &str) -> Result<&mut WorkingSpace, String> {
        self.working_space.as_mut().ok_or_else(|| format!("{what} needs the develop working space"))
    }

    /// The areas in `lopsy_core::areas`' wire layout, clamped: what the
    /// shaders' `u_areas` take.
    pub fn area_values(&self) -> Vec<f32> {
        lopsy_core::areas::area_values(&self.areas)
    }
}
