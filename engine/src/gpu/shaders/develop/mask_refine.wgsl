// A smoothed range's first pass (engine/src/develop/masks.rs): the range's
// value per pixel, measured on the reference (u_tex, the stage-1 composite
// through the reference decode), averaged across the row over the texels
// alike the pixel on the guide (u_guide, develop/mask_guide.wgsl), written
// into one channel of a texture by a write mask. The build pass
// (develop/area_mask_build.wgsl) runs the second, down the column. The maths
// is lopsy_core::mask::smooth_range, the CPU reference; change the two
// together. Every read is clamped to the document's texels, as the
// reference is, so a tile whose apron holds the taps is the whole.
struct Params {
    // The component as the build shader packs it: (kind, op, f2, f3),
    // (f4..f7), (σ, ρ, its slot, taps).
    u_component: array<vec4<f32>, 3>,
    u_refCurve: i32,
    u_refGain: f32,
    u_refMatrix: mat3x3<f32>,
    u_lmsFromRgb: mat3x3<f32>,
    u_labFromLms: mat3x3<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_guide: texture_2d<f32>;

//#include working_space
//#include mask_range
//#include mask_guide

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let texel = vec2<i32>(position.xy);
    let c0 = params.u_component[0];
    let c1 = params.u_component[1];
    let c2 = params.u_component[2];
    let taps = i32(c2.w);
    let size = vec2<i32>(textureDimensions(u_guide, 0));
    let p = guideLab(textureLoad(u_guide, texel, 0));
    var sum = 0.0;
    var total = 0.0;
    for (var k = -taps; k <= taps; k++) {
        let q = clamp(texel + vec2<i32>(k, 0), vec2<i32>(0), size - vec2<i32>(1));
        let w = smoothingWeight(k, guideLab(textureLoad(u_guide, q, 0)), p, c2.x, c2.y);
        sum = sum + w * rangeValue(c0, c1, referenceLab(q));
        total = total + w;
    }
    return vec4<f32>(sum / total);
}
