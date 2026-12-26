use crate::gpu::uniforms::{uniforms, Mat2};

uniforms! {
    /// `brush/eraser_dab.wgsl`
    pub struct EraserDabParams {
        pub opacity: f32,
        pub center: [f32; 2],
        pub size: f32,
        pub tex_size: [f32; 2],
        pub has_selection: i32,
        pub doc_size: [f32; 2],
        pub layer_offset: [f32; 2],
    }
}

uniforms! {
    /// `brush/pencil_dab.wgsl`
    pub struct PencilDabParams {
        pub color: [f32; 4],
        pub center: [f32; 2],
        pub size: f32,
        pub tex_size: [f32; 2],
        pub has_selection: i32,
        pub doc_size: [f32; 2],
        pub layer_offset: [f32; 2],
    }
}

uniforms! {
    /// `brush/quick_mask_dab.wgsl`
    pub struct QuickMaskDabParams {
        pub size: f32,
        pub hardness: f32,
        pub opacity: f32,
        pub center: [f32; 2],
        pub tex_size: [f32; 2],
        pub mode: i32,
    }
}

uniforms! {
    /// `brush/dodge_burn.wgsl`, `brush/sponge.wgsl` and `brush/eraser_apply.wgsl`: apply a stroke's coverage to the layer.
    pub struct CoverageApplyParams {
        pub mode: i32,
        pub exposure: f32,
    }
}

uniforms! {
    /// `brush/dodge_burn_dab.wgsl`
    pub struct DodgeBurnDabParams {
        pub center: [f32; 2],
        pub size: f32,
        pub hardness: f32,
        pub tex_size: [f32; 2],
        pub exposure: f32,
        pub has_selection: i32,
        pub doc_size: [f32; 2],
        pub layer_offset: [f32; 2],
    }
}

uniforms! {
    /// `brush/smudge_dab.wgsl`
    pub struct SmudgeDabParams {
        pub center: [f32; 2],
        pub prev: [f32; 2],
        pub size: f32,
        pub strength: f32,
        pub tex_size: [f32; 2],
    }
}

uniforms! {
    /// `brush/clone_stamp.wgsl`
    pub struct CloneStampParams {
        pub source_offset: [f32; 2],
        pub center: [f32; 2],
        pub size: f32,
        pub tex_size: [f32; 2],
    }
}

uniforms! {
    /// `brush/healing_dab.wgsl`
    pub struct HealingDabParams {
        pub center: [f32; 2],
        pub size: f32,
        pub tex_size: [f32; 2],
        pub source_offset: [f32; 2],
        pub opacity: f32,
    }
}

uniforms! {
    /// `brush/healing_mean.wgsl`
    pub struct HealingMeanParams {
        pub src_center: [f32; 2],
        pub dst_center: [f32; 2],
        pub radius: f32,
        pub tex_size: [f32; 2],
    }
}

uniforms! {
    /// `brush/stamp_preview.wgsl`
    pub struct StampPreviewParams {
        pub resolution: [f32; 2],
        pub zoom: f32,
        pub pan: [f32; 2],
        pub doc_size: [f32; 2],
        pub cursor: [f32; 2],
        pub source: [f32; 2],
        pub radius: f32,
        pub layer_origin: [f32; 2],
        pub layer_size: [f32; 2],
        pub opacity: f32,
    }
}

uniforms! {
    /// `brush/include/brush_dab_header.wgsl`, shared by the circle, alpha and colour dab shaders.
    pub struct BrushDabParams {
        pub brush_color: [f32; 4],
        pub opacity: f32,
        pub flow: f32,
        pub hardness: f32,
        pub center: [f32; 2],
        pub size: f32,
        pub tex_size: [f32; 2],
        pub has_selection: i32,
        pub doc_size: [f32; 2],
        pub layer_offset: [f32; 2],
        pub angle: f32,
        pub dab_transform: Mat2,
        pub tip_aspect: [f32; 2],
        pub size_jitter: f32,
        pub angle_jitter: f32,
        pub opacity_jitter: f32,
        pub has_brush_texture: i32,
        pub texture_scale: f32,
        pub texture_blend_mode: i32,
        pub brush_texture_size: [f32; 2],
        pub stroke_origin: [f32; 2],
        pub texture_rotation: f32,
        /// `HeightBlend`'s fill, softness, haze and build-up.
        pub height: [f32; 4],
        pub stroke_place: [f32; 2],
        pub strength: f32,
        /// `BrushDab`'s dryness, how far it has come, and its way.
        pub dry: [f32; 4],
        pub full_size: f32,
        /// `BrushDab::lifts`.
        pub lifts: f32,
        /// `tip_warp`: which side is up (0 for the tip as it is), and how its hairs move.
        pub tip_warp: [f32; 4],
        /// `MarkStyle::dry_look`, and 1 where the texture is the paper's.
        pub dry_look: [f32; 2],
        pub is_fine: i32,
        pub edge_variation: f32,
        pub streakiness: f32,
        /// Whether heights count as the picture has them.
        pub has_own_heights: i32,
        /// 1 for a dab's thickness instead of its colour, `MarkStyle::push`, and `BrushDab::lip`.
        pub relief: [f32; 3],
    }
}

uniforms! {
    /// `brush/stroke_light.wgsl`
    pub struct StrokeLightParams {
        pub tex_size: [f32; 2],
        pub relief: f32,
        pub step: f32,
    }
}

uniforms! {
    /// `brush/wet_edge.wgsl`
    pub struct WetEdgeParams {
        pub tex_size: [f32; 2],
        pub width: f32,
        pub strength: f32,
    }
}
