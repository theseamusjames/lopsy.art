// Defringe, its guide: per pixel (v, v, purple weight, green weight) with
// v = log2(max(Y, 0) + floor), the log luminance the windows take the
// largest and smallest of. CPU reference: lopsy_core::defringe::guide_pass.
struct Params {
    // Rec. 2020's luminance weights.
    u_luma: vec3<f32>,
    // lopsy_core::defringe::LOG_FLOOR.
    u_logFloor: f32,
    u_lmsFromRgb: mat3x3<f32>,
    u_labFromLms: mat3x3<f32>,
    u_purple: vec4<f32>,
    u_green: vec4<f32>,
    u_directions: vec4<f32>,
    u_gate: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;

//#include defringe

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let c = textureLoad(u_tex, vec2<i32>(position.xy), 0).rgb;
    let y = dot(c, params.u_luma);
    let v = log2(max(y, 0.0) + params.u_logFloor);
    let lab = defringeLab(c);
    return vec4<f32>(v, v, purpleWeight(lab), greenWeight(lab));
}
