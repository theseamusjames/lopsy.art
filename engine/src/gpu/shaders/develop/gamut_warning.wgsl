// The gamut warning on the live frame (never in exports), on rendered
// linear Rec. 2020 just before the output step: a pixel whose colour the
// proof space cannot hold becomes a flat middle grey, which the output step
// then renders as that grey for whatever the screen is. The test is
// lopsy_core::output::out_of_gamut, the CPU reference; change the two
// together. Straight alpha, untouched.
struct Params {
    // Rec. 2020 -> the proof space's linear RGB.
    u_toProof: mat3x3<f32>,
    // Rec. 2020's luminance weights, for the SDR roll-off to white.
    u_luma: vec3<f32>,
    // How far past the boundary, as a fraction of the largest channel
    // (lopsy_core::output::GAMUT_WARNING_MARGIN).
    u_margin: f32,
    // A largest channel under this renders black and is never marked
    // (GAMUT_WARNING_FLOOR).
    u_floor: f32,
    // The warning's colour, linear (GAMUT_WARNING_GREY).
    u_grey: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let src = textureLoad(u_tex, vec2<i32>(position.xy), 0);
    var rgb = src.rgb;
    // The output step's SDR roll-off (knee and peak 1): luminance above
    // white scaled to white.
    let y = dot(rgb, params.u_luma);
    if (y > 1.0) {
        rgb = rgb * (1.0 / y);
    }
    let t = params.u_toProof * rgb;
    let top = max(max(t.r, t.g), t.b);
    if (top < params.u_floor) {
        return src;
    }
    let limit = 1.0 + params.u_margin;
    let d = (vec3<f32>(top) - t) / top;
    if (top > limit || max(max(d.r, d.g), d.b) > limit) {
        return vec4<f32>(vec3<f32>(params.u_grey), src.a);
    }
    return src;
}
