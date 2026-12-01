// Noise reduction with the working space, its guide: the composite as
// luminance and two chroma differences (Y, C1 = R - Y, C2 = B - Y), blurred
// by the 3x3 binomial ([1 2 1] / 4 each way), what the first level
// compares pixels on. Alpha 0. CPU reference:
// lopsy_core::denoise::guide_pass.
struct Params {
    // Rec. 2020's luminance weights.
    u_luma: vec3<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;

fn binomial(d: i32) -> f32 {
    if (d == 0) {
        return 0.5;
    }
    return 0.25;
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let size = vec2<i32>(textureDimensions(u_tex, 0));
    let p = vec2<i32>(position.xy);
    var acc = vec3<f32>(0.0);
    for (var dy = -1; dy <= 1; dy++) {
        for (var dx = -1; dx <= 1; dx++) {
            let q = clamp(p + vec2<i32>(dx, dy), vec2<i32>(0), size - 1);
            let c = textureLoad(u_tex, q, 0).rgb;
            let y = dot(c, params.u_luma);
            acc += binomial(dx) * binomial(dy) * vec3<f32>(y, c.r - y, c.b - y);
        }
    }
    return vec4<f32>(acc, 0.0);
}
