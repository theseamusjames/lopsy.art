//! Uniform structs of the develop shaders (`gpu/shaders/develop/`).

use crate::gpu::uniforms::{uniforms, Mat3, Vec4Array};

uniforms! {
    /// `develop/raw_develop.wgsl`
    pub struct RawDevelopParams {
        pub cam_to_rgb: Mat3,
        pub wb_ratio: [f32; 3],
        pub exposure_gain: f32,
        pub saturation: f32,
        pub highlight_desat: i32,
        pub curve_size: i32,
        pub curve_width: i32,
        pub scene_only: i32,
        pub to_srgb: Mat3,
        pub from_srgb: Mat3,
        pub luma: [f32; 3],
        pub curve_top: f32,
        pub curve_slope: f32,
        pub shoulder_headroom: f32,
        pub look_on: i32,
        pub lms_from_rgb: Mat3,
        pub rgb_from_lms: Mat3,
        pub lab_from_lms: Mat3,
        pub lms_from_lab: Mat3,
        pub look_shape: [f32; 4],
        pub look_consts: [f32; 4],
        pub look_table: Vec4Array<9>,
        pub shadow_tint: [f32; 4],
        pub shadow_consts: [f32; 4],
    }
}

uniforms! {
    /// `develop/color_mixer.wgsl`
    pub struct ColorMixerParams {
        pub values: Vec4Array<6>,
    }
}

uniforms! {
    /// `develop/blur_axis.wgsl`
    pub struct BlurAxisParams {
        pub dir: [f32; 2],
        pub sigma: f32,
        /// Luminance weights in xyz and 1 in w to blur each tap's
        /// luminance (in every channel); all 0 to blur the four channels.
        pub luma: [f32; 4],
    }
}

uniforms! {
    /// `develop/noise_reduce.wgsl`
    pub struct NoiseReduceParams {
        pub luminance: f32,
        pub color: f32,
        pub range_sigma: f32,
        pub keep_negative: i32,
        pub chroma_grid: [f32; 4],
    }
}

uniforms! {
    /// `develop/denoise_guide.wgsl`
    pub struct DenoiseGuideParams {
        pub luma: [f32; 3],
    }
}

uniforms! {
    /// `develop/denoise_first_level.wgsl` and `develop/denoise_level.wgsl`
    /// (`include/denoise_level.wgsl`)
    pub struct DenoiseLevelParams {
        pub step: i32,
        pub camera_from_ycc: Mat3,
        pub noise_a: [f32; 3],
        pub noise_b: [f32; 3],
        pub luma_variance: [f32; 3],
        pub chroma_variance: [f32; 3],
        pub luma_factor: f32,
        pub guard_factor: f32,
        pub chroma_factor: f32,
        pub removal: f32,
        pub floor: f32,
        pub luma: [f32; 3],
        pub chroma_on: f32,
    }
}

uniforms! {
    /// `develop/denoise_finish.wgsl`
    pub struct DenoiseFinishParams {
        pub luma: [f32; 3],
        pub mix: f32,
        pub follow_floor: f32,
        pub follow_min: f32,
        pub follow_max: f32,
        pub follow_epsilon: f32,
    }
}

uniforms! {
    /// `develop/detail_sharpen.wgsl`
    pub struct DetailSharpenParams {
        pub from_display: Mat3,
        pub amount: f32,
        pub edges: f32,
        pub mask_view: i32,
        pub space: i32,
    }
}

uniforms! {
    /// `develop/local_contrast.wgsl`
    pub struct LocalContrastParams {
        pub large_amount: f32,
        pub small_amount: f32,
        pub haze_amount: f32,
        pub small_grid: [f32; 4],
        pub large_grid: [f32; 4],
    }
}

uniforms! {
    /// `develop/luminance_stats.wgsl`
    pub struct LuminanceStatsParams {
        pub luma: [f32; 3],
        pub mode: i32,
        pub floor: f32,
        pub centre: f32,
    }
}

uniforms! {
    /// `develop/local_contrast_log.wgsl`
    pub struct LocalContrastLogParams {
        pub luma: [f32; 3],
        pub large_gain: f32,
        pub small_gain: f32,
        pub large_epsilon: f32,
        pub small_epsilon: f32,
        pub floor: f32,
        pub centre: f32,
        pub small_grid: [f32; 4],
        pub large_grid: [f32; 4],
    }
}

uniforms! {
    /// `develop/haze.wgsl`
    pub struct HazeParams {
        pub haze: f32,
        pub remove: f32,
        pub add: f32,
        pub middle_grey: f32,
        pub veil_grid: [f32; 4],
    }
}

uniforms! {
    /// `develop/areas.wgsl`
    pub struct AreasParams {
        pub areas: Vec4Array<32>,
        pub count: i32,
        pub mode: i32,
        pub overlay: i32,
        pub region: [f32; 4],
    }
}

uniforms! {
    /// `develop/area_layer.wgsl`
    pub struct AreaLayerParams {
        pub area: Vec4Array<4>,
        pub region: [f32; 4],
        pub index: i32,
    }
}

uniforms! {
    /// `develop/solid.wgsl`
    pub struct SolidParams {
        pub value: [f32; 4],
    }
}

uniforms! {
    /// `develop/stroke_segments.wgsl`
    pub struct StrokeSegmentsParams {
        pub points: Vec4Array<17>,
        pub count: i32,
        pub feather: f32,
        pub flow: f32,
        pub region: [f32; 4],
    }
}

uniforms! {
    /// `develop/spot.wgsl`
    pub struct SpotParams {
        pub points: Vec4Array<32>,
        pub samples: Vec4Array<64>,
        pub count: i32,
        pub sample_count: i32,
        pub heal: i32,
        pub diff_row: i32,
        pub radius: f32,
        pub inner: f32,
        pub opacity: f32,
        pub window: f32,
        pub offset: [f32; 2],
        pub region: [f32; 4],
        pub sizes: [f32; 4],
    }
}

uniforms! {
    /// `develop/area_mask_build.wgsl`
    pub struct AreaMaskBuildParams {
        pub components: Vec4Array<24>,
        pub count: i32,
        pub ref_curve: i32,
        pub ref_gain: f32,
        pub ref_matrix: Mat3,
        pub lms_from_rgb: Mat3,
        pub lab_from_lms: Mat3,
        pub region: [f32; 4],
    }
}

uniforms! {
    /// `develop/mask_guide.wgsl`
    pub struct MaskGuideParams {
        pub ref_curve: i32,
        pub ref_gain: f32,
        pub ref_matrix: Mat3,
        pub lms_from_rgb: Mat3,
        pub lab_from_lms: Mat3,
    }
}

uniforms! {
    /// `develop/mask_refine.wgsl`
    pub struct MaskRefineParams {
        pub component: Vec4Array<3>,
        pub ref_curve: i32,
        pub ref_gain: f32,
        pub ref_matrix: Mat3,
        pub lms_from_rgb: Mat3,
        pub lab_from_lms: Mat3,
    }
}

uniforms! {
    /// `develop/stroke_edges.wgsl`
    pub struct StrokeEdgesParams {
        pub points: Vec4Array<17>,
        pub count: i32,
        pub feather: f32,
        pub flow: f32,
        pub region: [f32; 4],
        pub tolerance: f32,
        pub soft: f32,
    }
}

uniforms! {
    /// `develop/clip_warning.wgsl`
    pub struct ClipWarningParams {
        pub shadows: i32,
        pub highlights: i32,
        pub margin: f32,
        pub white: f32,
    }
}

uniforms! {
    /// `develop/gamut_warning.wgsl`
    pub struct GamutWarningParams {
        pub to_proof: Mat3,
        pub luma: [f32; 3],
        pub margin: f32,
        pub floor: f32,
        pub grey: f32,
    }
}

uniforms! {
    /// `develop/print_preview.wgsl`
    pub struct PrintPreviewParams {
        pub luma: [f32; 3],
        pub size: i32,
        pub warn: i32,
        pub outside: f32,
        pub grey: f32,
    }
}

uniforms! {
    /// `develop/finish.wgsl`
    pub struct FinishParams {
        pub to_display: Mat3,
        pub from_display: Mat3,
        pub vignette: [f32; 4],
        pub grain: [f32; 4],
        pub doc_size: [f32; 2],
        pub seed: u32,
        pub region: [f32; 4],
        pub space: i32,
    }
}

uniforms! {
    /// `develop/working_space.wgsl`
    pub struct WorkingSpaceParams {
        pub matrix: Mat3,
        pub mode: i32,
    }
}

uniforms! {
    /// `develop/tone.wgsl`
    pub struct ToneParams {
        pub to_srgb: Mat3,
        pub from_srgb: Mat3,
        pub luma: [f32; 3],
        pub saturation: f32,
        pub curve_size: i32,
        pub curve_width: i32,
        pub curve_top: f32,
        pub curve_slope: f32,
        pub shoulder_headroom: f32,
        pub scene_on: i32,
        pub exposure: f32,
        pub temperature: f32,
        pub tint: f32,
        pub tone: [f32; 4],
        pub blacks: f32,
        pub wb_stops: [f32; 2],
        pub tone_consts: [f32; 4],
        pub knots: Vec4Array<2>,
        pub rows: Vec4Array<12>,
        pub areas: Vec4Array<32>,
        pub area_count: i32,
        pub area_tone: Vec4Array<8>,
        pub region: [f32; 4],
        pub look_on: i32,
        pub lms_from_rgb: Mat3,
        pub rgb_from_lms: Mat3,
        pub lab_from_lms: Mat3,
        pub lms_from_lab: Mat3,
        pub look_shape: [f32; 4],
        pub look_consts: [f32; 4],
        pub look_table: Vec4Array<9>,
        pub profile_amount: f32,
        pub to_prophoto: Mat3,
        pub from_prophoto: Mat3,
        pub hue_sat_dims: [f32; 4],
        pub look_dims: [f32; 4],
        pub table_info: [f32; 4],
        pub raw_step: [f32; 4],
        pub raw_matrix: Mat3,
        pub shadow_tint: [f32; 4],
        pub shadow_consts: [f32; 4],
    }
}

uniforms! {
    /// `develop/look.wgsl`
    pub struct LookParams {
        pub lms_from_rgb: Mat3,
        pub rgb_from_lms: Mat3,
        pub lab_from_lms: Mat3,
        pub lms_from_lab: Mat3,
        pub luma: [f32; 3],
        pub color_on: i32,
        pub vibrance: f32,
        pub saturation: f32,
        pub vib_consts: [f32; 2],
        pub mixer_on: i32,
        pub mixer: Vec4Array<6>,
        pub band_hues: Vec4Array<2>,
        pub mixer_consts: [f32; 4],
        pub grade_on: i32,
        pub grade: Vec4Array<5>,
        pub curve_on: [f32; 4],
        pub curve_width: i32,
        pub curve_size: i32,
        pub curve_ends: Vec4Array<4>,
        pub color_curve_on: [f32; 4],
        pub color_curve_consts: [f32; 4],
        pub areas: Vec4Array<32>,
        pub area_count: i32,
        pub area_vibrance: Vec4Array<2>,
        pub region: [f32; 4],
        pub mono_on: i32,
        pub mono_base: i32,
        pub mono_consts: [f32; 2],
        pub mono_mix: Vec4Array<2>,
    }
}

uniforms! {
    /// `develop/output.wgsl`
    pub struct OutputParams {
        pub to_target: Mat3,
        pub luma: [f32; 3],
        pub target_luma: [f32; 3],
        pub peak: f32,
        pub knee: f32,
        pub gamut_threshold: f32,
        pub transfer: i32,
        pub gamma: f32,
        pub dither: f32,
        pub region: [f32; 4],
    }
}

uniforms! {
    /// `develop/frame.wgsl`
    pub struct FrameParams {
        pub canvas: [f32; 2],
        pub photo: [f32; 4],
        pub border: [f32; 4],
        pub shape: [f32; 4],
        pub background: [f32; 4],
        pub border_color: [f32; 4],
        pub border_uneven: Vec4Array<9>,
        pub seed: u32,
        pub mode: i32,
        pub linear: i32,
    }
}

uniforms! {
    /// `develop/export_photo.wgsl`
    pub struct ExportPhotoParams {
        pub target: [f32; 2],
        pub flip: i32,
        pub photo: [f32; 4],
        pub origin: [f32; 2],
        pub sharpen: [f32; 4],
        pub weights: [f32; 4],
        pub mark: [f32; 4],
        pub mark_opacity: f32,
        pub encoding: i32,
        pub dither: f32,
        pub dither_region: [f32; 4],
    }
}

uniforms! {
    /// `develop/lens.wgsl`
    pub struct LensParams {
        pub to_source: Mat3,
        pub to_lens_x: [f32; 3],
        pub to_lens_y: [f32; 3],
        pub from_lens_x: [f32; 3],
        pub from_lens_y: [f32; 3],
        pub source_size: [f32; 2],
        pub geometry: i32,
        pub same_planes: i32,
        pub gain: i32,
        pub manual: [f32; 3],
        pub plane_scale: [f32; 3],
        pub radial: Vec4Array<3>,
        pub tangential: Vec4Array<3>,
        pub file_gain: Vec4Array<2>,
        pub gain_after_warp: i32,
        pub encoded: i32,
        pub layer_origin: [i32; 2],
        pub source_origin: [i32; 2],
        pub content_origin: [i32; 2],
        pub content_size: [i32; 2],
        pub gain_map_on: i32,
        pub gain_map_after_warp: i32,
        pub grid_size: [i32; 2],
        pub to_grid_x: [f32; 3],
        pub to_grid_y: [f32; 3],
        pub curve: Vec4Array<64>,
        pub curve_inv_step: f32,
        pub curve_warp: i32,
        pub curve_gain: i32,
    }
}

uniforms! {
    /// `develop/defringe_guide.wgsl`
    pub struct DefringeGuideParams {
        pub luma: [f32; 3],
        pub log_floor: f32,
        pub lms_from_rgb: Mat3,
        pub lab_from_lms: Mat3,
        pub purple: [f32; 4],
        pub green: [f32; 4],
        pub directions: [f32; 4],
        pub gate: [f32; 4],
    }
}

uniforms! {
    /// `develop/defringe_window.wgsl`
    pub struct DefringeWindowParams {
        pub axis: i32,
        pub edge_radius: i32,
        pub share_radius: i32,
    }
}

uniforms! {
    /// `develop/defringe_apply.wgsl`
    pub struct DefringeApplyParams {
        pub lms_from_rgb: Mat3,
        pub lab_from_lms: Mat3,
        pub rgb_from_lms: Mat3,
        pub lms_from_lab: Mat3,
        pub purple: [f32; 4],
        pub green: [f32; 4],
        pub directions: [f32; 4],
        pub gate: [f32; 4],
        pub edge: [f32; 4],
        pub pull: [f32; 2],
        pub edge_radius: i32,
    }
}
