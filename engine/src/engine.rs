use std::collections::HashMap;

use lopsy_core::geometry::ViewportState;
use lopsy_core::layer::LayerDesc;

use crate::gpu::context::GpuContext;
use crate::gpu::framebuffer::{FramebufferHandle, FramebufferPool};
use crate::gpu::pass::{Blend, GpuRef, Pass, ReadFormat};
use crate::gpu::read::Read;
use crate::gpu::shader::{ShaderProgram, ShaderPrograms};
use crate::gpu::uniforms::Uniforms;
use crate::imaging::{Imaging, Scratch, ScratchTarget};
use crate::gpu::texture_pool::{TextureHandle, TexturePool};

/// Magnetic-lasso state: a precomputed Sobel edge field that the snap
/// routine reads to pull candidate segments toward strong edges. Lifetime
/// is bracketed by `magneticLassoBegin` / `magneticLassoEnd`; in between
/// it lives here so repeated snaps don't recompute the field.
#[derive(Default)]
pub struct MagneticLassoState {
    pub edges: Option<Vec<u8>>,
    pub width: u32,
    pub height: u32,
}

impl MagneticLassoState {
    pub fn clear(&mut self) {
        self.edges = None;
        self.width = 0;
        self.height = 0;
    }
}

/// Per-group adjustment state: the same scalar adjustments as the global
/// pipeline, scoped to a specific group's content during compositing.
pub struct GroupAdjustment {
    pub adjustments: ImageAdjustmentState,
    pub child_ids: Vec<String>,
}

/// Pixels copied or cut from a layer, held on the GPU until pasted.
pub struct ClipboardState {
    pub texture: Option<TextureHandle>,
    pub width: u32,
    pub height: u32,
    pub offset_x: i32,
    pub offset_y: i32,
}

/// The floating selection the Move tool lifts off a layer, and the transform being applied to it.
pub struct FloatState {
    pub texture: Option<TextureHandle>,
    pub base_texture: Option<TextureHandle>,
    pub layer_id: Option<String>,
    pub width: u32,
    pub height: u32,
    pub layer_x: i32,
    pub layer_y: i32,
    pub transform_mode: u8, // 0=none, 1=affine, 2=perspective
    pub transform_inv_matrix: [f32; 9],
    pub transform_center: [f32; 2],
    pub transform_corners: [f32; 8],
    pub transform_orig_rect: [f32; 4],
    /// Document rect of the float's source pixels (x, y, w, h) for the affine
    /// path; w = 0 when unknown.
    pub transform_src_rect: [f32; 4],
}

/// Pre-edit copies of a layer kept while a shape, filter or gradient is previewed live.
pub struct PreviewState {
    pub shape_texture: Option<TextureHandle>,
    pub shape_layer_id: Option<String>,
    pub shape_x: i32,
    pub shape_y: i32,
    pub shape_w: u32,
    pub shape_h: u32,
    pub filter_texture: Option<TextureHandle>,
    pub filter_layer_id: Option<String>,
    pub gradient_texture: Option<TextureHandle>,
    pub gradient_layer_id: Option<String>,
}

/// What is drawn over the document, and how the document is shown: grid, rulers, guides, cursors, seamless tiling and the channel mask.
pub struct OverlayState {
    pub grid_visible: bool,
    pub grid_size: f32,
    pub rulers_visible: bool,
    pub transform_overlay: Option<String>,
    pub gradient_guide: Option<[f64; 4]>,
    pub lasso_points: Option<Vec<f64>>,
    pub crop_rect: Option<[f64; 4]>,
    pub brush_cursor: Option<[f64; 3]>,
    pub path_overlay: Option<String>,
    pub seamless_pattern: bool,
    pub seamless_dim: bool,
    /// When true (and seamless_pattern is on), layer compositing wraps
    /// modularly at the document edges — content that overhangs one side
    /// reappears on the opposite side. The layer texture itself is untouched
    /// so repeated moves keep transforming the original content, not the
    /// already-wrapped result.
    pub seamless_wrap: bool,
    pub channel_mask: [f32; 4],
    pub selection_time: f64,
    /// Clone Stamp / Healing Brush source preview disc drawn over the
    /// screen after the final blit (`stamp_preview_gpu.rs`).
    pub stamp_preview: Option<crate::document::paint::stamp_preview_gpu::StampPreview>,
}

/// Adjustments attached to layer groups, and the scratch targets and caches their children composite through.
pub struct GroupState {
    /// Per-group adjustments — keyed by group layer ID. Each entry holds the
    /// adjustment scalars/LUTs plus a list of child layer IDs (in stack order)
    /// so the compositor can scope the adjustment pass to only those layers.
    pub adjustments: HashMap<String, GroupAdjustment>,
    /// Scratch (texture, FBO) pairs for group-scoped adjustments, indexed by
    /// nesting depth (0 = outermost currently-open adjusted group) rather
    /// than a single slot — a group nested inside another adjusted group
    /// gets its own scratch instead of colliding with its ancestor's (#857).
    /// Allocated lazily and resized on demand; kept for the engine's
    /// lifetime like the other persistent FBOs.
    pub scratch_levels: Vec<(TextureHandle, FramebufferHandle)>,
    /// Pre-adjustment group scratch cache: for each adjusted group (keyed by
    /// group id), caches the composited children so that when only
    /// adjustment values change (not the children), the compositor can skip
    /// re-blending all children and just re-apply the adjustment shader to
    /// this cached texture. `group_pre_adj_valid` is the global "nothing has
    /// changed since these caches were built" flag; individual entries are
    /// only trusted while it's true. Nested groups (an adjusted group that
    /// is itself an ancestor or descendant of another adjusted group) never
    /// populate or read this cache — see `nested_group_ids` in compositor.rs.
    pub pre_adj_cache: HashMap<String, TextureHandle>,
    pub pre_adj_valid: bool,
}

/// The brush being painted with (tip, texture, dab transform) and the strokes in progress.
pub struct BrushState {
    pub stroke_textures: HashMap<String, TextureHandle>,
    pub stroke_opacity: HashMap<String, f32>,
    pub stroke_use_brush_texture: HashMap<String, bool>,
    pub stroke_fbo: Option<FramebufferHandle>,
    /// Dodge/burn per-stroke coverage texture: a scalar strength field
    /// (RGBA, all four channels equal) MAX-accumulated across dabs so
    /// overlapping dabs within one stroke don't compound. Baked into the
    /// layer on `end_dodge_burn_stroke` via the dodge_burn shader with
    /// `u_exposure = 1.0`.
    pub stroke_dodge_textures: HashMap<String, TextureHandle>,
    /// Per-frame compositor preview: the result of applying the coverage
    /// texture to the layer, so the user sees their in-progress stroke
    /// without touching the source pixels.
    pub stroke_dodge_preview_textures: HashMap<String, TextureHandle>,
    /// 0 = dodge, 1 = burn — captured on `begin_dodge_burn_stroke` so the
    /// compositor preview and bake share the mode.
    pub stroke_dodge_modes: HashMap<String, u32>,
    pub stroke_sponge_textures: HashMap<String, TextureHandle>,
    pub stroke_sponge_preview_textures: HashMap<String, TextureHandle>,
    pub stroke_sponge_modes: HashMap<String, u32>,
    pub tip_texture: Option<TextureHandle>,
    pub tip_width: u32,
    pub tip_height: u32,
    pub has_tip: bool,
    pub tip_is_color: bool,
    pub angle: f32,
    /// Row-major 2x2 map from a dab's local offset to the tip-space offset
    /// it samples. Symmetry copies set it to the inverse of their
    /// reflection/rotation so each copy carries a mirrored/rotated tip.
    pub dab_transform: [f32; 4],
    pub sub_brush_tips: Vec<Option<(TextureHandle, u32, u32, bool)>>,
    pub saved_primary_tip: Option<(TextureHandle, u32, u32, bool)>,
    pub stroke_texture_origin: (f32, f32),
    pub stroke_texture_rotation: f32,
    pub stroke_texture_origin_set: bool,
    pub texture: Option<TextureHandle>,
    pub texture_width: u32,
    pub texture_height: u32,
    pub has_texture: bool,
    pub texture_scale: f32,
    pub texture_blend_mode: u32,
}

pub use crate::imaging::adjustments::ImageAdjustmentState;

/// What one area's layer runs the image through, with the area's own
/// settings: the document's develop stages again, each `None` (or at its
/// defaults) unless the area was given it. Of `adjustments` an area sets
/// whites, blacks, vibrance, the curves LUT and colour grading.
#[derive(Clone, Default)]
pub struct AreaLayer {
    pub adjustments: ImageAdjustmentState,
    pub color_mixer: Option<[f32; lopsy_core::color_mixer::VALUES_LEN]>,
    pub detail: Option<lopsy_core::detail::DetailSettings>,
    pub local_contrast: Option<lopsy_core::detail::LocalContrastSettings>,
    pub finish: Option<lopsy_core::finish::FinishSettings>,
    /// With the working space: Whites, Blacks and Vibrance blended through
    /// the mask, and Color by hue and a grade run over a copy
    /// (`setDevelopAreaLook`). The `adjustments` and `color_mixer` above
    /// are not used then.
    pub look: Option<crate::develop::look::AreaLook>,
    /// With the working space: the area's curves (`setDevelopAreaCurves`).
    pub look_curves: Option<crate::develop::look::CurvesState>,
}

pub struct EngineInner {
    pub gpu_ctx: GpuContext,
    pub shaders: ShaderPrograms,
    pub texture_pool: TexturePool,
    pub fbo_pool: FramebufferPool,
    pub layer_textures: HashMap<String, TextureHandle>,
    pub layer_masks: HashMap<String, TextureHandle>,
    pub layer_stack: Vec<LayerDesc>,
    pub composite_fbo: FramebufferHandle,
    pub scratch_fbo_a: FramebufferHandle,
    pub scratch_fbo_b: FramebufferHandle,
    /// Reusable FBO that `Target::Texture` passes attach their destination
    /// to, so no FBO is created and deleted per draw.
    pub render_fbo: FramebufferHandle,
    pub composite_texture: TextureHandle,
    pub scratch_texture_a: TextureHandle,
    pub scratch_texture_b: TextureHandle,
    pub viewport: ViewportState,
    pub doc_width: u32,
    pub doc_height: u32,
    /// Where the document lies in a larger picture, when it is one tile of
    /// it (`commands::develop::set_document_region`, `lopsy_core::tile`):
    /// the layers' positions, the areas, Finish and the seeds stay in the
    /// whole picture's coordinates and the engine moves them. `None` (the
    /// default) is a document that is the whole picture. A new document
    /// size clears it.
    pub document_region: Option<lopsy_core::tile::Region>,
    /// Whole pictures being put together from tiles' exports for the
    /// encoders (`develop::assembly`); empty unless an export is assembling.
    pub export_assembly: crate::develop::assembly::ExportAssembly,
    /// The frame an export or its preview is drawn in
    /// (`commands::develop::set_export_frame`, `develop::frame`): over the
    /// canvas after the final blit, and round every picture an export reads.
    /// None (the default) changes nothing.
    pub export_frame: Option<lopsy_core::frame::Frame>,
    /// What an export's photo gets at its exported size, before the frame
    /// (`commands::develop::set_export_sharpen`, `set_export_watermark`,
    /// `develop::export_photo`): output sharpening and a watermark, on the
    /// canvas and in every export read. None (the default) changes nothing.
    /// The watermark's texture is the engine's until it is cleared.
    pub export_photo: Option<crate::develop::export_photo::ExportPhoto>,
    /// The screen shows the document as its region of the whole picture
    /// (`commands::develop::set_screen_region`): the viewport is the whole
    /// picture's, and the final blit shifts it to the region. Off (the
    /// default), a region is an export's tile.
    pub screen_region: bool,
    /// The screen keeps the frame it shows (`commands::develop::hold_screen`):
    /// renders draw everything but the final blit, which waits for the
    /// first render after the hold ends. Off by default.
    pub is_screen_held: bool,
    /// The composite texture holds a picture `compositor::render_picture`
    /// drew for `show_picture` and nothing has replaced since: anything
    /// that composites again (`compositor::begin_composite`: a frame, an
    /// export, a picker's read), a draw on the screen and a resized
    /// document all end it.
    pub is_picture_waiting: bool,
    /// What the composite holds as the develop chain goes
    /// (`develop::chain`): set by each step that changes it, and checked
    /// where each step begins in debug builds.
    pub composite_space: crate::develop::chain::CompositeSpace,
    /// The heal spots' boundary samples, kept until the spots or the whole
    /// picture's size change (`develop::spots::SampleCache`).
    pub spot_samples: crate::develop::spots::SampleCache,
    /// The live frame's image after the scene stages, while nothing it is
    /// made of changes (`develop::scene_cache`).
    pub scene_cache: crate::develop::scene_cache::SceneCache,
    pub bg_color: [f32; 4],
    /// Document color mode: 0 = RGB (also grayscale/indexed, which are
    /// RGBA-constrained), 1 = Lab, 2 = CMYK. Drives the display-decode branch
    /// in blend/final_blit shaders. Native Lab/CMYK phases give it teeth;
    /// mode 0 is passthrough.
    pub doc_color_mode: u32,
    pub needs_recomposite: bool,
    /// Only the final blit is stale (viewport or another screen-space
    /// uniform changed); the composite texture is current. Anything that
    /// writes the composite texture outside `composite` must set
    /// `needs_recomposite` instead.
    pub needs_present: bool,
    // Selection
    pub selection_mask_texture: Option<TextureHandle>,
    pub quick_mask_texture: Option<TextureHandle>,
    /// Quick mask and marquee as they were when a quick-mask marquee move
    /// began; every frame of the move re-derives the quick mask from them.
    pub quick_mask_move_base: Option<TextureHandle>,
    pub quick_mask_move_marquee: Option<TextureHandle>,
    /// Set while a filter runs on a layer mask (see `filter_gpu::begin_mask_filter_target`).
    pub mask_filter_target: Option<crate::document::filter_gpu::MaskFilterTarget>,
    // Liquify persistent displacement texture (lives for the session)
    pub liquify_disp_texture: Option<TextureHandle>,
    // Multi-layer transform session (see layer_transform_gpu)
    pub layer_transform: Vec<crate::document::layer_transform_gpu::LayerTransformSlot>,
    /// Per-document image adjustments — exposure/contrast/highlights/
    /// shadows/whites/blacks/vignette/saturation/vibrance plus curves and
    /// levels LUTs. Applied on the compositor's final pass, not baked into
    /// pixels.
    pub adjustments: ImageAdjustmentState,
    /// The RAW develop stage (`develop/`), applied to the composite before
    /// `adjustments`. `None` (the default) leaves the composite untouched.
    pub raw_develop: Option<crate::develop::RawDevelopState>,
    /// A camera profile the user added (`setDevelopCameraProfile`,
    /// `develop::camera_profile`): its tables on the GPU for the tone pass
    /// of a RAW document. `None` (the default) runs no table.
    pub camera_profile: Option<crate::develop::camera_profile::CameraProfileState>,
    /// The develop chain's working space (`develop::working_space`): with
    /// it, the composite is linear Rec. 2020 from the RAW or input step to
    /// the output step. `None` (the default, and always in Lopsy) leaves
    /// every stage as it was.
    pub working_space: Option<crate::develop::working_space::WorkingSpace>,
    /// Whether the screen's pixels are Display P3, as the host last said
    /// through `set_screen_output`. Only the working space's output step
    /// reads it.
    pub screen_is_display_p3: bool,
    /// While an export is drawn on the canvas in a space no canvas can be
    /// tagged with (an Adobe RGB (1998)-compatible JPEG), the file's space,
    /// which the live frame's output step renders for in place of the
    /// screen's: the host tags the canvas sRGB, so its numbers are copied
    /// out unconverted, and tags the file (`set_canvas_file_output`).
    /// `None` (the default) is the screen's space.
    pub canvas_file_output: Option<lopsy_core::output::OutputTarget>,
    /// The HDR view of the working space's live frame: whether it is on and
    /// its peak. It acts only while the screen is HDR
    /// (`develop::output::live_settings`). A way of viewing, so a new
    /// document keeps it.
    pub develop_hdr: crate::develop::output::HdrView,
    /// Color by hue (`develop/color_mixer.wgsl`): 24 values, applied after
    /// `adjustments`. `None` (the default) leaves the composite untouched.
    pub color_mixer: Option<[f32; lopsy_core::color_mixer::VALUES_LEN]>,
    /// Sharpening and noise reduction (`develop::detail`). `None` (the
    /// default) runs neither.
    pub detail: Option<lopsy_core::detail::DetailSettings>,
    /// Haze and local contrast (`develop::detail`). `None` by default.
    pub local_contrast: Option<lopsy_core::detail::LocalContrastSettings>,
    /// Areas (`lopsy_core::areas`): the clamped floats, `STRIDE` per area.
    /// `None` (the default) runs no pass.
    pub areas: Option<Vec<f32>>,
    /// Spot fixes (`commands::spots`, `develop::spots`), laid over the
    /// photo in order right after the RAW or input step; empty (the
    /// default) changes nothing.
    pub spots: Vec<lopsy_core::spots::Spot>,
    /// Defringe (`commands::develop::set_develop_defringe`,
    /// `develop::defringe`): purple and green fringes taken out near strong
    /// edges on scene data, with the working space only. `None` (the
    /// default) runs nothing.
    pub defringe: Option<lopsy_core::defringe::DefringeSettings>,
    /// Each area's own further settings, by its place in `areas`: the
    /// area's layer (`compositor::apply_area_layers`). `None`, or one with
    /// nothing set, draws no layer. Empty by default.
    pub area_layers: Vec<Option<AreaLayer>>,
    /// Composed areas' masks (kind 2 in `areas`): what `setImageAreaMask`
    /// set and the textures they are built into (`develop::masks`). Empty
    /// by default.
    pub masks: crate::develop::masks::MaskState,
    /// With the working space: tone on scene data (`setDevelopTone`), in the
    /// tone pass. `None` (the default) is the identity.
    pub develop_tone: Option<lopsy_core::scene_tone::ToneSliders>,
    /// With the working space: colour and grading on rendered linear data
    /// (`setDevelopLook`), in the look pass. `None` by default.
    pub develop_look: Option<lopsy_core::look::LookSettings>,
    /// With the working space: black and white with a mix
    /// (`setDevelopMonochrome`), in place of the look pass's colour step.
    /// `None` by default.
    pub develop_mono: Option<lopsy_core::bw_mix::MonoMix>,
    /// With the working space: the curves (`setDevelopCurves`), in the look
    /// pass. `None` by default.
    pub develop_curves: Option<crate::develop::look::CurvesState>,
    /// While `commands::develop::read_scene_statistics` renders a frame: the
    /// small float texture the chain box-downscales the scene image into,
    /// before the tone pass. `None` otherwise.
    pub scene_capture: Option<TextureHandle>,
    /// While `commands::develop::read_scene_neutral` renders a frame: the
    /// small float texture the chain box-downscales the image into straight
    /// after the input step, before any stage or slider. `None` otherwise.
    pub neutral_capture: Option<TextureHandle>,
    /// The area whose mask the live frame shows in red, or −1. Never in exports.
    pub area_overlay: i32,
    /// (shadows, highlights) clipping warnings on the live frame only.
    pub clipping_warning: (bool, bool),
    /// The proof space of the gamut warning, live frame only: sRGB or
    /// Display P3, independent of the screen's; `None` for off.
    pub gamut_warning: Option<lopsy_core::output::OutputTarget>,
    /// The print preview (`setPrintPreview`), live frame only: a table
    /// baked from a printer's profile, kept while the view is off.
    pub print_preview: Option<crate::develop::print_preview::PrintPreview>,
    /// The last printer's profile `setPrintPreview` read, with its bytes:
    /// a change of intent or of the paper and ink switches bakes it again
    /// without reading the same file again.
    pub print_profile: Option<(Vec<u8>, lopsy_core::icc::Profile)>,
    /// Show the sharpening edge mask in place of the live frame.
    pub detail_mask_view: bool,
    /// Shaped vignette and grain (`lopsy_core::finish`), last in the develop
    /// chain. `None` by default.
    pub finish: Option<lopsy_core::finish::FinishSettings>,
    /// Mask editing — skip mask clipping, show blue overlay instead.
    pub mask_edit_layer_id: Option<String>,
    /// Magnetic lasso session (doc-sized Sobel edge field; present only
    /// while the tool is actively tracing).
    pub mlasso: MagneticLassoState,
    // Text rendering
    pub text_renderer: Option<crate::document::text::text_gpu::TextRendererState>,
    // Undo snapshot texture store — GPU-side texture copies for instant
    // snapshots via blit (~1ms) instead of readback+compress (~100ms).
    pub snapshot_textures: Vec<Option<SnapshotTexture>>,
    pub snapshot_free_list: Vec<u32>,
    /// Per-layer content generation: a fresh value from
    /// `next_content_gen` every time `mark_layer_dirty` reports the layer's
    /// pixels or mask changed. Never reused, so a layer deleted and
    /// re-added can't match an old cache key.
    pub layer_content_gen: HashMap<String, u64>,
    pub next_content_gen: u64,
    /// The live compositor's cache of each layer's effect images; see
    /// `effect_cache_gpu.rs`.
    pub effect_cache: crate::document::effect_cache_gpu::EffectCache,
    /// 2×1 target the Healing Brush renders its source / destination region
    /// means into, created on first use (`healing_brush_gpu.rs`).
    pub healing_mean_target: Option<(TextureHandle, FramebufferHandle)>,
    /// Texels touched by the in-progress Dodge / Burn or Sponge stroke on
    /// each layer (`coverage_stroke_gpu.rs`).
    pub coverage_strokes: HashMap<String, crate::document::paint::coverage_stroke_gpu::CoverageStroke>,
    pub clipboard: ClipboardState,
    pub float: FloatState,
    pub previews: PreviewState,
    pub overlays: OverlayState,
    pub groups: GroupState,
    pub brush: BrushState,
}

pub struct SnapshotTexture {
    pub handle: TextureHandle,
    pub width: u32,
    pub height: u32,
}

impl EngineInner {
    /// Area `index`'s layer off: its curves texture goes back to the pool.
    pub fn clear_area_layer(&mut self, index: usize) {
        if let Some(layer) = self.area_layers.get_mut(index).and_then(Option::take) {
            if let Some(tex) = layer.adjustments.curves_texture {
                self.texture_pool.release(tex);
            }
            if let Some(curves) = layer.look_curves {
                self.texture_pool.release(curves.texture);
            }
        }
    }

    /// Every area's layer off.
    pub fn clear_area_layers(&mut self) {
        for index in 0..self.area_layers.len() {
            self.clear_area_layer(index);
        }
        self.area_layers.clear();
    }

    pub fn new(gpu_ctx: GpuContext, shaders: ShaderPrograms) -> Result<Self, String> {
        let (mut texture_pool, mut fbo_pool) = gpu_ctx.create_pools();

        // Default document size — will be resized
        let doc_w = 1u32;
        let doc_h = 1u32;

        let composite_texture = texture_pool.acquire(doc_w, doc_h)?;
        let scratch_texture_a = texture_pool.acquire(doc_w, doc_h)?;
        let scratch_texture_b = texture_pool.acquire(doc_w, doc_h)?;

        // System textures use NEAREST — they are always sampled 1:1 at exact texel centers
        texture_pool.set_nearest_filter(composite_texture);
        texture_pool.set_nearest_filter(scratch_texture_a);
        texture_pool.set_nearest_filter(scratch_texture_b);

        let composite_fbo = fbo_pool.create()?;
        let scratch_fbo_a = fbo_pool.create()?;
        let scratch_fbo_b = fbo_pool.create()?;
        let render_fbo = fbo_pool.create()?;

        fbo_pool.attach_texture(composite_fbo, texture_pool.get(composite_texture).ok_or("texture pool handle invalid")?);
        fbo_pool.attach_texture(scratch_fbo_a, texture_pool.get(scratch_texture_a).ok_or("texture pool handle invalid")?);
        fbo_pool.attach_texture(scratch_fbo_b, texture_pool.get(scratch_texture_b).ok_or("texture pool handle invalid")?);

        Ok(Self {
            gpu_ctx,
            shaders,
            texture_pool,
            fbo_pool,
            layer_textures: HashMap::new(),
            layer_masks: HashMap::new(),
            layer_stack: Vec::new(),
            composite_fbo,
            scratch_fbo_a,
            scratch_fbo_b,
            render_fbo,
            composite_texture,
            scratch_texture_a,
            scratch_texture_b,
            viewport: ViewportState::new(1.0, 0.0, 0.0, 1.0, 1.0),
            doc_width: doc_w,
            doc_height: doc_h,
            document_region: None,
            export_assembly: Default::default(),
            export_frame: None,
            export_photo: None,
            screen_region: false,
            is_screen_held: false,
            is_picture_waiting: false,
            composite_space: crate::develop::chain::CompositeSpace::Layers,
            spot_samples: Default::default(),
            scene_cache: Default::default(),
            bg_color: [1.0, 1.0, 1.0, 1.0],
            doc_color_mode: 0,
            needs_recomposite: true,
            needs_present: true,
            selection_mask_texture: None,
            quick_mask_texture: None,
            quick_mask_move_base: None,
            quick_mask_move_marquee: None,
            mask_filter_target: None,
            liquify_disp_texture: None,
            layer_transform: Vec::new(),
            adjustments: ImageAdjustmentState::default(),
            raw_develop: None,
            camera_profile: None,
            working_space: None,
            screen_is_display_p3: false,
            canvas_file_output: None,
            develop_hdr: crate::develop::output::HdrView::default(),
            color_mixer: None,
            detail: None,
            local_contrast: None,
            areas: None,
            spots: Vec::new(),
            defringe: None,
            area_layers: Vec::new(),
            masks: Default::default(),
            develop_tone: None,
            develop_look: None,
            develop_mono: None,
            develop_curves: None,
            scene_capture: None,
            neutral_capture: None,
            area_overlay: -1,
            clipping_warning: (false, false),
            gamut_warning: None,
            print_preview: None,
            print_profile: None,
            detail_mask_view: false,
            finish: None,
            mask_edit_layer_id: None,
            mlasso: MagneticLassoState::default(),
            text_renderer: None,
            snapshot_textures: Vec::new(),
            snapshot_free_list: Vec::new(),
            layer_content_gen: HashMap::new(),
            next_content_gen: 1,
            effect_cache: crate::document::effect_cache_gpu::new_cache(),
            healing_mean_target: None,
            coverage_strokes: HashMap::new(),
            clipboard: ClipboardState {
                texture: None,
                width: 0,
                height: 0,
                offset_x: 0,
                offset_y: 0,
            },
            float: FloatState {
                texture: None,
                base_texture: None,
                layer_id: None,
                width: 0,
                height: 0,
                layer_x: 0,
                layer_y: 0,
                transform_mode: 0,
                transform_inv_matrix: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0],
                transform_center: [0.0, 0.0],
                transform_corners: [0.0; 8],
                transform_orig_rect: [0.0; 4],
                transform_src_rect: [0.0; 4],
            },
            previews: PreviewState {
                shape_texture: None,
                shape_layer_id: None,
                shape_x: 0,
                shape_y: 0,
                shape_w: 0,
                shape_h: 0,
                filter_texture: None,
                filter_layer_id: None,
                gradient_texture: None,
                gradient_layer_id: None,
            },
            overlays: OverlayState {
                grid_visible: false,
                grid_size: 1.0,
                rulers_visible: false,
                transform_overlay: None,
                gradient_guide: None,
                lasso_points: None,
                crop_rect: None,
                brush_cursor: None,
                path_overlay: None,
                seamless_pattern: false,
                seamless_dim: true,
                seamless_wrap: false,
                channel_mask: [1.0, 1.0, 1.0, 1.0],
                selection_time: 0.0,
                stamp_preview: None,
            },
            groups: GroupState {
                adjustments: HashMap::new(),
                scratch_levels: Vec::new(),
                pre_adj_cache: HashMap::new(),
                pre_adj_valid: false,
            },
            brush: BrushState {
                stroke_textures: HashMap::new(),
                stroke_opacity: HashMap::new(),
                stroke_use_brush_texture: HashMap::new(),
                stroke_fbo: None,
                stroke_dodge_textures: HashMap::new(),
                stroke_dodge_preview_textures: HashMap::new(),
                stroke_dodge_modes: HashMap::new(),
                stroke_sponge_textures: HashMap::new(),
                stroke_sponge_preview_textures: HashMap::new(),
                stroke_sponge_modes: HashMap::new(),
                tip_texture: None,
                tip_width: 0,
                tip_height: 0,
                has_tip: false,
                tip_is_color: false,
                angle: 0.0,
                dab_transform: [1.0, 0.0, 0.0, 1.0],
                sub_brush_tips: Vec::new(),
                saved_primary_tip: None,
                stroke_texture_origin: (0.0, 0.0),
                stroke_texture_rotation: 0.0,
                stroke_texture_origin_set: false,
                texture: None,
                texture_width: 0,
                texture_height: 0,
                has_texture: false,
                texture_scale: 1.0,
                texture_blend_mode: 0,
            },
        })
    }

    /// Resize the document: its composite and scratch textures are released
    /// and acquired again at the new size. When the new size cannot be had
    /// (larger than the GPU's textures, or no memory for them) the error is
    /// returned and the document keeps its old size, with textures of that
    /// size again, so the engine stays usable.
    pub fn set_document_size(&mut self, width: u32, height: u32) -> Result<(), String> {
        // Released before the new ones are acquired, so a document resized
        // to its own size reuses its textures rather than holding two sets.
        self.texture_pool.release(self.composite_texture);
        self.texture_pool.release(self.scratch_texture_a);
        self.texture_pool.release(self.scratch_texture_b);
        self.is_picture_waiting = false;
        // Built at the old size; the masks set stay for the new one.
        self.masks.release_textures(&mut self.texture_pool);

        let textures = match self.acquire_document_textures(width, height) {
            Ok(textures) => textures,
            Err(err) => {
                let (old_w, old_h) = (self.doc_width, self.doc_height);
                [self.composite_texture, self.scratch_texture_a, self.scratch_texture_b] = self.acquire_document_textures(old_w, old_h)?;
                self.attach_document_textures()?;
                self.needs_recomposite = true;
                return Err(err);
            }
        };
        self.doc_width = width;
        self.doc_height = height;
        self.document_region = None;
        [self.composite_texture, self.scratch_texture_a, self.scratch_texture_b] = textures;
        self.attach_document_textures()?;
        self.needs_recomposite = true;
        Ok(())
    }

    /// The shaders' `u_region` for the document's region
    /// (`lopsy_core::tile::NO_REGION` without one).
    pub fn region_uniform(&self) -> [f32; 4] {
        lopsy_core::tile::region_uniform(self.document_region)
    }

    /// The document's top-left pixel in the whole picture: (0, 0) without a
    /// region.
    pub fn region_origin(&self) -> (f32, f32) {
        self.document_region.map_or((0.0, 0.0), |r| (r.x as f32, r.y as f32))
    }

    /// The part of `bounds` (`[x0, y0, x1, y1]` in the whole picture's
    /// pixels, ends exclusive) inside the document, in the document's
    /// pixels; `None` when none of it is. The heal spots' and the mask
    /// strokes' one test of what to draw.
    pub(crate) fn in_document(&self, bounds: [i64; 4]) -> Option<lopsy_core::geometry::Rect> {
        let (ox, oy) = self.region_origin();
        let (ox, oy) = (ox as i64, oy as i64);
        let (w, h) = (i64::from(self.doc_width), i64::from(self.doc_height));
        let x0 = (bounds[0] - ox).max(0);
        let y0 = (bounds[1] - oy).max(0);
        let x1 = (bounds[2] - ox).min(w);
        let y1 = (bounds[3] - oy).min(h);
        (x1 > x0 && y1 > y0).then(|| lopsy_core::geometry::Rect::new(x0 as i32, y0 as i32, (x1 - x0) as u32, (y1 - y0) as u32))
    }

    /// The composite and two scratch textures at `width`×`height`; on a
    /// failure, none (any acquired is released).
    fn acquire_document_textures(&mut self, width: u32, height: u32) -> Result<[TextureHandle; 3], String> {
        let mut acquired = Vec::with_capacity(3);
        for _ in 0..3 {
            match self.texture_pool.acquire(width, height) {
                Ok(handle) => acquired.push(handle),
                Err(err) => {
                    for handle in acquired {
                        self.texture_pool.release(handle);
                    }
                    return Err(err);
                }
            }
        }
        Ok([acquired[0], acquired[1], acquired[2]])
    }

    /// Point the document's framebuffers at its composite and scratch textures.
    fn attach_document_textures(&mut self) -> Result<(), String> {
        // System textures use NEAREST — always sampled 1:1
        self.texture_pool.set_nearest_filter(self.composite_texture);
        self.texture_pool.set_nearest_filter(self.scratch_texture_a);
        self.texture_pool.set_nearest_filter(self.scratch_texture_b);

        self.fbo_pool.attach_texture(self.composite_fbo,
            self.texture_pool.get(self.composite_texture).ok_or("texture pool handle invalid")?,
        );
        self.fbo_pool.attach_texture(self.scratch_fbo_a,
            self.texture_pool.get(self.scratch_texture_a).ok_or("texture pool handle invalid")?,
        );
        self.fbo_pool.attach_texture(self.scratch_fbo_b,
            self.texture_pool.get(self.scratch_texture_b).ok_or("texture pool handle invalid")?,
        );
        Ok(())
    }

    /// Refuses a value that is not a finite number, changing nothing.
    pub fn set_viewport(&mut self, zoom: f64, pan_x: f64, pan_y: f64, screen_w: f64, screen_h: f64) -> Result<(), String> {
        if ![zoom, pan_x, pan_y, screen_w, screen_h].iter().all(|v| v.is_finite()) {
            return Err("Viewport values must be finite numbers".to_string());
        }
        self.viewport = ViewportState::new(zoom, pan_x, pan_y, screen_w, screen_h);
        self.needs_present = true;
        Ok(())
    }

    /// Tell the screen whether its pixels are Display P3, and whether
    /// values above 1.0 should show brighter than white (HDR). Returns
    /// whether the screen is HDR afterwards: never on WebGL, where the host
    /// sets the colour space on the canvas itself and the canvas is 8-bit.
    /// On both, the develop working space's output step renders the live
    /// frame for the colour space said here.
    pub fn set_screen_output(&mut self, is_display_p3: bool, wants_hdr: bool) -> bool {
        // The document's adjustments keep or clip what goes above white
        // by whether the screen is HDR, so the composite is rebuilt.
        self.needs_recomposite = true;
        self.screen_is_display_p3 = is_display_p3;
        self.gpu_ctx.set_screen_output(is_display_p3, wants_hdr)
    }

    /// Whether the screen really is HDR: the surface the engine configured
    /// keeps values above 1.0. False on WebGL, with no canvas, and on a wgpu
    /// canvas that could not be made float, whatever the host asked for.
    pub fn screen_is_hdr(&self) -> bool {
        self.gpu_ctx.is_screen_hdr()
    }

    /// Refuses a value that is not a finite number, changing nothing.
    pub fn set_background_color(&mut self, r: f32, g: f32, b: f32, a: f32) -> Result<(), String> {
        crate::commands::adjustment::finite("Background colour", &[r, g, b, a])?;
        self.bg_color = [r, g, b, a];
        self.needs_recomposite = true;
        Ok(())
    }

    pub fn set_document_color_mode(&mut self, mode: u32) {
        if self.doc_color_mode == mode {
            return;
        }
        self.doc_color_mode = mode;
        self.needs_recomposite = true;
    }

    /// Report that `layer_id`'s pixels or mask changed. Every layer and
    /// mask texture writer calls this with the id it wrote; the effect cache
    /// relies on it to know a layer's cached effects are stale, and the
    /// composed masks to know a range measured on stage 1 is
    /// (`develop::masks`).
    pub fn mark_layer_dirty(&mut self, layer_id: &str) {
        self.needs_recomposite = true;
        self.groups.pre_adj_valid = false;
        let generation = self.next_content_gen;
        self.next_content_gen += 1;
        match self.layer_content_gen.get_mut(layer_id) {
            Some(g) => *g = generation,
            None => {
                self.layer_content_gen.insert(layer_id.to_string(), generation);
            }
        }
    }

    pub fn layer_content_gen(&self, layer_id: &str) -> u64 {
        self.layer_content_gen.get(layer_id).copied().unwrap_or(0)
    }

    /// Expand a lazy 1x1 layer texture to full document size.
    /// Called before any GPU operation that writes to the layer texture
    /// (gradient, shape, brush stroke). No-op if already full size.
    pub fn ensure_layer_full_size(&mut self, layer_id: &str) -> Result<(), String> {
        self.ensure_layer_covers(layer_id, 0, 0, self.doc_width as i32, self.doc_height as i32)
    }

    /// Expand the layer texture so it covers the union of its current content,
    /// the document area, and the additional rectangle `(extra_min_x..extra_max_x,
    /// extra_min_y..extra_max_y)`. No-op if the texture already covers all three.
    pub fn ensure_layer_covers(
        &mut self,
        layer_id: &str,
        extra_min_x: i32,
        extra_min_y: i32,
        extra_max_x: i32,
        extra_max_y: i32,
    ) -> Result<(), String> {
        let layer_tex = match self.layer_textures.get(layer_id) {
            Some(&t) => t,
            None => return Ok(()),
        };
        let (lw, lh) = self.texture_pool.get_size(layer_tex).unwrap_or((1, 1));

        let (layer_x, layer_y) = self.layer_stack.iter()
            .find(|l| l.id == layer_id)
            .map(|l| (l.x, l.y))
            .unwrap_or((0, 0));

        let min_x = 0i32.min(layer_x).min(extra_min_x);
        let min_y = 0i32.min(layer_y).min(extra_min_y);
        let max_x = (self.doc_width as i32).max(layer_x + lw as i32).max(extra_max_x);
        let max_y = (self.doc_height as i32).max(layer_y + lh as i32).max(extra_max_y);
        let new_w = (max_x - min_x) as u32;
        let new_h = (max_y - min_y) as u32;

        // Filter passes (filter_gpu.rs, api/filter/*.rs) bind scratch_fbo_a/b
        // and set the viewport to the layer's *current* texture size right
        // after calling this function. Size the scratch textures to match
        // the layer so a layer expanded past doc bounds (content hanging off
        // a canvas edge) is never rendered into a scratch FBO smaller than
        // the viewport — that silently clips/misaligns the output (#862).
        self.ensure_scratch_size(new_w, new_h)?;

        if layer_x <= min_x && layer_y <= min_y
            && layer_x + lw as i32 >= max_x
            && layer_y + lh as i32 >= max_y
        {
            return Ok(());
        }

        // A GPU blit keeps the growth off the CPU: a readback here was a
        // synchronous full-texture FLOAT read plus a lossy 8-bit re-upload
        // on the first stroke after every Move (#1380).
        let new_tex = if self.texture_pool.get(layer_tex).is_some() && lw > 0 && lh > 0 {
            crate::document::layer_manager::copy_into_larger_texture(
                self, layer_tex, lw, lh, new_w, new_h, layer_x - min_x, layer_y - min_y,
            )?
        } else {
            self.texture_pool.acquire(new_w, new_h)?
        };

        let old = self.layer_textures.insert(layer_id.to_string(), new_tex);
        if let Some(old_tex) = old {
            self.texture_pool.release(old_tex);
        }
        if let Some(layer) = self.layer_stack.iter_mut().find(|l| l.id == layer_id) {
            layer.x = min_x;
            layer.y = min_y;
            layer.width = new_w;
            layer.height = new_h;
        }
        self.mark_layer_dirty(layer_id);
        Ok(())
    }

    /// Make `scratch_texture_a`/`scratch_texture_b` (and their FBOs) exactly
    /// `w`×`h`. Nearly every scratch user renders at a `w`×`h` viewport and
    /// then copies the scratch back with a full-quad blit whose UVs span the
    /// *whole* scratch texture, so the scratch must match the pass's
    /// viewport exactly — larger is as wrong as smaller. A layer grown past
    /// doc bounds needs layer-sized scratch for its filter/dab passes
    /// (#862), while the compositor needs doc-sized scratch every frame:
    /// leaving it layer-sized squashed the whole composite into the doc
    /// viewport (#907). Callers size it for their own pass; resizing is a
    /// texture-pool swap, and a no-op when the size already matches.
    pub(crate) fn ensure_scratch_size(&mut self, w: u32, h: u32) -> Result<(), String> {
        let (sw, sh) = self.texture_pool.get_size(self.scratch_texture_a).unwrap_or((0, 0));
        if sw == w && sh == h {
            return Ok(());
        }
        let new_w = w.max(1);
        let new_h = h.max(1);

        self.texture_pool.release(self.scratch_texture_a);
        self.texture_pool.release(self.scratch_texture_b);
        self.scratch_texture_a = self.texture_pool.acquire(new_w, new_h)?;
        self.scratch_texture_b = self.texture_pool.acquire(new_w, new_h)?;

        // System textures use NEAREST — always sampled 1:1
        self.texture_pool.set_nearest_filter(self.scratch_texture_a);
        self.texture_pool.set_nearest_filter(self.scratch_texture_b);

        self.fbo_pool.attach_texture(self.scratch_fbo_a,
            self.texture_pool.get(self.scratch_texture_a).ok_or("texture pool handle invalid")?,
        );
        self.fbo_pool.attach_texture(self.scratch_fbo_b,
            self.texture_pool.get(self.scratch_texture_b).ok_or("texture pool handle invalid")?,
        );
        Ok(())
    }

    /// Release all layer textures, masks, stroke textures, selection,
    /// clipboard, float, brush tip, and shape preview. Resets the engine
    /// to a clean state without destroying the WebGL context. The develop
    /// state goes with it, the working space and the export's sharpening
    /// and watermark (its texture freed) included: an engine that
    /// wants the working space after a clear sets it again
    /// (`commands::develop::set_develop_working_space`).
    pub fn clear_all_layers(&mut self) {
        // Layer textures
        for (_, tex) in self.layer_textures.drain() {
            self.texture_pool.release(tex);
        }
        // Layer masks
        for (_, tex) in self.layer_masks.drain() {
            self.texture_pool.release(tex);
        }
        crate::document::effect_cache_gpu::clear(self);
        self.layer_content_gen.clear();
        // Stroke textures
        for (_, tex) in self.brush.stroke_textures.drain() {
            self.texture_pool.release(tex);
        }
        self.brush.stroke_opacity.clear();
        if let Some(fbo) = self.brush.stroke_fbo.take() {
            self.fbo_pool.release(fbo);
        }
        // Dodge/burn stroke state
        for (_, tex) in self.brush.stroke_dodge_textures.drain() {
            self.texture_pool.release(tex);
        }
        for (_, tex) in self.brush.stroke_dodge_preview_textures.drain() {
            self.texture_pool.release(tex);
        }
        self.brush.stroke_dodge_modes.clear();
        for (_, tex) in self.brush.stroke_sponge_textures.drain() {
            self.texture_pool.release(tex);
        }
        for (_, tex) in self.brush.stroke_sponge_preview_textures.drain() {
            self.texture_pool.release(tex);
        }
        self.brush.stroke_sponge_modes.clear();
        self.coverage_strokes.clear();
        self.overlays.stamp_preview = None;
        // Brush tip
        if let Some(tex) = self.brush.tip_texture.take() {
            self.texture_pool.release(tex);
        }
        self.brush.has_tip = false;
        // Brush texture
        if let Some(tex) = self.brush.texture.take() {
            self.texture_pool.release(tex);
        }
        self.brush.has_texture = false;
        // Selection mask
        if let Some(tex) = self.selection_mask_texture.take() {
            self.texture_pool.release(tex);
        }
        // Quick mask
        if let Some(tex) = self.quick_mask_texture.take() {
            self.texture_pool.release(tex);
        }
        crate::document::quick_mask_gpu::end_quick_mask_move(self);
        // Shape preview
        if let Some(tex) = self.previews.shape_texture.take() {
            self.texture_pool.release(tex);
        }
        self.previews.shape_layer_id = None;
        // Filter preview
        if let Some(tex) = self.previews.filter_texture.take() {
            self.texture_pool.release(tex);
        }
        self.previews.filter_layer_id = None;
        // Liquify displacement
        if let Some(tex) = self.liquify_disp_texture.take() {
            self.texture_pool.release(tex);
        }
        // Gradient preview
        if let Some(tex) = self.previews.gradient_texture.take() {
            self.texture_pool.release(tex);
        }
        self.previews.gradient_layer_id = None;
        // Clipboard
        if let Some(tex) = self.clipboard.texture.take() {
            self.texture_pool.release(tex);
        }
        self.clipboard.width = 0;
        self.clipboard.height = 0;
        self.clipboard.offset_x = 0;
        self.clipboard.offset_y = 0;
        // Float
        if let Some(tex) = self.float.texture.take() {
            self.texture_pool.release(tex);
        }
        if let Some(tex) = self.float.base_texture.take() {
            self.texture_pool.release(tex);
        }
        self.float.layer_id = None;
        self.float.width = 0;
        self.float.height = 0;
        self.float.layer_x = 0;
        self.float.layer_y = 0;
        self.float.transform_mode = 0;
        crate::document::layer_transform_gpu::end_layer_transform(self);
        // Layer stack and overlays
        self.layer_stack.clear();
        self.overlays.transform_overlay = None;
        self.overlays.gradient_guide = None;
        self.overlays.lasso_points = None;
        self.overlays.crop_rect = None;
        self.overlays.brush_cursor = None;
        self.overlays.path_overlay = None;
        self.mask_edit_layer_id = None;
        self.mlasso.edges = None;
        self.mlasso.width = 0;
        self.mlasso.height = 0;
        self.groups.adjustments.clear();
        // Image adjustments
        self.adjustments.exposure = 0.0;
        self.adjustments.contrast = 0.0;
        self.adjustments.highlights = 0.0;
        self.adjustments.shadows = 0.0;
        self.adjustments.whites = 0.0;
        self.adjustments.blacks = 0.0;
        self.adjustments.vignette = 0.0;
        self.adjustments.saturation = 0.0;
        self.adjustments.vibrance = 0.0;
        if let Some(tex) = self.adjustments.curves_texture.take() {
            self.texture_pool.release(tex);
        }
        self.adjustments.has_curves = false;
        self.adjustments.hue_shift = 0.0;
        self.adjustments.hsl_saturation = 0.0;
        self.adjustments.lightness = 0.0;
        self.adjustments.cb_shadows = [0.0; 3];
        self.adjustments.cb_midtones = [0.0; 3];
        self.adjustments.cb_highlights = [0.0; 3];
        self.adjustments.pf_color = [1.0; 3];
        self.adjustments.pf_density = 0.0;
        self.adjustments.pf_preserve_luminosity = true;
        self.adjustments.bw_enabled = false;
        self.adjustments.cm_enabled = false;
        self.adjustments.invert = false;
        if let Some(tex) = self.adjustments.gradient_map_texture.take() {
            self.texture_pool.release(tex);
        }
        self.adjustments.has_gradient_map = false;
        if let Some(curve) = self.raw_develop.take().and_then(|d| d.curve_texture) {
            self.texture_pool.release(curve);
        }
        if let Some(tables) = self.camera_profile.take().and_then(|p| p.texture) {
            self.texture_pool.release(tables);
        }
        if let Some(rendered) = self.working_space.take().and_then(|w| w.rendered) {
            self.texture_pool.release(rendered);
        }
        self.color_mixer = None;
        self.detail = None;
        self.local_contrast = None;
        self.defringe = None;
        self.areas = None;
        self.clear_area_layers();
        self.masks.reset(&mut self.texture_pool);
        self.develop_tone = None;
        self.develop_look = None;
        self.develop_mono = None;
        if let Some(curves) = self.develop_curves.take() {
            self.texture_pool.release(curves.texture);
        }
        if let Some(mark) = self.export_photo.take().and_then(|p| p.mark) {
            self.texture_pool.release(mark.texture);
        }
        self.area_overlay = -1;
        self.finish = None;
        self.detail_mask_view = false;
        self.clipping_warning = (false, false);
        self.gamut_warning = None;
        crate::commands::adjustment::reset_image_color_grading(&mut self.adjustments);
        self.needs_recomposite = true;
        // Clear text renderer layer state so stale text layouts don't persist
        // across document switches.
        if let Some(tr) = self.text_renderer.as_mut() {
            tr.text_layers.clear();
        }
    }

    pub fn mark_all_dirty(&mut self) {
        self.needs_recomposite = true;
        self.groups.pre_adj_valid = false;
    }

    /// What a stateless imaging operation draws with. See `imaging`.
    pub fn imaging(&self) -> Imaging<'_> {
        Imaging { gpu: self.gpu(), shaders: &self.shaders }
    }

    /// The engine's two scratch targets, for an imaging operation of
    /// several passes. They are the size `ensure_scratch_size` last gave
    /// them: the document's, or a layer's.
    pub fn scratch(&self) -> Scratch {
        Scratch {
            a: ScratchTarget { texture: self.scratch_texture_a, framebuffer: self.scratch_fbo_a },
            b: ScratchTarget { texture: self.scratch_texture_b, framebuffer: self.scratch_fbo_b },
        }
    }

    /// The GPU objects a [`Pass`] draws with.
    pub fn gpu(&self) -> GpuRef<'_> {
        GpuRef::new(&self.gpu_ctx, &self.texture_pool, &self.fbo_pool, self.render_fbo)
    }

    /// Start a pass that runs `program` with `params` as its uniforms. See
    /// `gpu::pass`.
    pub fn pass<'a, P: Uniforms>(&'a self, program: &'a ShaderProgram<P>, params: P) -> Pass<'a, P> {
        self.gpu().pass(program, params)
    }

    /// Upload a one-byte-per-pixel mask into a pooled texture as
    /// (v, v, v, 1). The bytes go up as an R8 texture and a GPU pass expands
    /// them: expanding to RGBA on the CPU and converting to f32 for an
    /// RGBA16F pool moved 16 bytes per texel, ~400 ms per 4K upload (#1381).
    /// `mask_data` shorter than `w * h` is zero-padded.
    pub fn upload_mask_texture(&mut self, mask_data: &[u8], w: u32, h: u32) -> Result<TextureHandle, String> {
        if w > self.texture_pool.max_size() || h > self.texture_pool.max_size() {
            return Err(format!("A {w}x{h} mask is larger than the GPU's textures"));
        }
        let len = (w as usize).checked_mul(h as usize).ok_or("Mask size too large")?;
        let padded;
        let bytes: &[u8] = if mask_data.len() >= len {
            &mask_data[..len]
        } else {
            padded = {
                let mut v = mask_data.to_vec();
                v.resize(len, 0);
                v
            };
            &padded
        };

        let dst = self.texture_pool.acquire(w, h)?;
        if self.texture_pool.get(dst).is_none() {
            self.texture_pool.release(dst);
            return Err("Mask texture not found".into());
        }
        if let Err(e) = self.expand_mask_bytes_into(dst, bytes, w, h) {
            self.texture_pool.release(dst);
            return Err(e);
        }
        Ok(dst)
    }

    /// Write exactly `w * h` one-byte mask values into an existing `w`x`h`
    /// texture as (v, v, v, 1), through an R8 staging texture and the
    /// `mask_expand` pass (#1381). The quick mask reuses its texture for
    /// every upload, so it cannot go through `upload_mask_texture` (#1481).
    pub fn expand_mask_bytes_into(
        &self,
        dst: TextureHandle,
        bytes: &[u8],
        w: u32,
        h: u32,
    ) -> Result<(), String> {
        if Some(bytes.len()) != (w as usize).checked_mul(h as usize) {
            return Err("Mask byte count does not match its size".into());
        }
        self.gpu().draw_r8_bytes(&self.shaders.mask_expand, "u_tex", bytes, w, h, dst)
    }

    /// Read a texture's red channel back as a single-byte-per-pixel
    /// buffer. Blits the source into a temporary R8 target and reads
    /// with `RED / UNSIGNED_BYTE` — 25% of the transfer of a full RGBA
    /// round trip, and no CPU-side strided extract afterwards. Use for
    /// data that is conceptually 8-bit single-channel (mask paint,
    /// quick mask). See #745: the previous RGBA-then-strided-extract
    /// path stalled ~26 s per mask stroke on a 4K document (staging
    /// alloc + 64 MB transfer + a 16 M-iteration cache-hostile CPU
    /// loop). R8 removes all three parts of that cost.
    pub fn read_texture_r8(&self, src: TextureHandle, w: u32, h: u32) -> Read<Vec<u8>> {
        // The blit shader writes vec4(color); the R8 target only keeps the
        // R channel.
        self.pass(&self.shaders.blit, ())
            .texture("u_tex", src)
            .blend(Blend::Off)
            .read_back(ReadFormat::R8, w, h)
    }

    /// Read a texture back as 8-bit RGBA by first blitting it into a
    /// temporary RGBA8 target. readPixels(FLOAT) from an RGBA16F
    /// attachment is the driver's slow path (an 8.4s stall for a 2MP mask
    /// on software GL); one GPU blit plus an UNSIGNED_BYTE read is fast on
    /// every backend. Use for data that is conceptually 8-bit (masks).
    pub fn read_texture_rgba8(&self, src: TextureHandle, w: u32, h: u32) -> Read<Vec<u8>> {
        self.pass(&self.shaders.blit, ())
            .texture("u_tex", src)
            .blend(Blend::Off)
            .read_back(ReadFormat::Rgba8, w, h)
    }
}

impl Drop for EngineInner {
    /// Release every WebGL texture and FBO held by the pools. Without this,
    /// the JS-side `engine.free()` would drop the Rust struct but leave the
    /// underlying GL objects alive in the WebGL context until that context
    /// itself is destroyed (which, for an SPA, may be never).
    fn drop(&mut self) {
        self.texture_pool.destroy();
        self.fbo_pool.destroy();
    }
}
