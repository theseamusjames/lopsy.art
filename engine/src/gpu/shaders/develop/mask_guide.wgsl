// A composed mask's guide (engine/src/develop/masks.rs): for each pixel,
// OkLab of the mean of the 3 × 3 reference texels round it (the stage-1
// composite u_tex through the reference decode, clamped at its edges), what
// a smoothed range weighs its neighbours by and a stroke that follows edges
// compares. Stored as (L, a + 0.5, b + 0.5, 1) so an 8-bit target holds it
// (include/mask_guide.wgsl reads it back). The maths is
// lopsy_core::mask::ReferencePicture::mean_lab; change the two together.
struct Params {
    u_refCurve: i32,
    u_refGain: f32,
    u_refMatrix: mat3x3<f32>,
    u_lmsFromRgb: mat3x3<f32>,
    u_labFromLms: mat3x3<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;

//#include working_space
//#include mask_range

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let texel = vec2<i32>(position.xy);
    var sum = vec3<f32>(0.0);
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            sum = sum + referenceRgb(texel + vec2<i32>(dx, dy));
        }
    }
    let lab = okLabOf(sum / 9.0);
    return vec4<f32>(lab.x, lab.y + 0.5, lab.z + 0.5, 1.0);
}
