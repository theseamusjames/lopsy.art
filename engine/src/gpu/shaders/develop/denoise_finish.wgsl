// Noise reduction with the working space, its finish: the luminance the
// levels removed taken off the composite, and the last level's chroma,
// scaled to follow the pixel's own luminance (so grain keeps the surface's
// colour), mixed in, both as differences through the YCC inverse
// (R = Y + C1, B = Y + C2, G = Y - (lr C1 + lb C2) / lg). Nothing clamped;
// alpha kept. CPU reference: lopsy_core::denoise::finish_pass.
struct Params {
    // Rec. 2020's luminance weights.
    u_luma: vec3<f32>,
    // How much of the last level's chroma is mixed in (mu).
    u_mix: f32,
    // The chroma's luminance ratio: its floor (the model's follow_floor),
    // its range (CHROMA_FOLLOW_MIN, CHROMA_FOLLOW_MAX) and the least
    // smoothed luminance plus floor it is taken at (FOLLOW_EPSILON).
    u_followFloor: f32,
    u_followMin: f32,
    u_followMax: f32,
    u_followEpsilon: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
// The last level's output: (Y, C1, C2, removed).
@group(0) @binding(2) var u_levels: texture_2d<f32>;

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let p = vec2<i32>(position.xy);
    let src = textureLoad(u_tex, p, 0);
    let t = textureLoad(u_levels, p, 0);
    let l = params.u_luma;
    let y = dot(src.rgb, l);
    let dY = -t.w;
    let e = params.u_followFloor;
    var g = 1.0;
    if (t.x + e > params.u_followEpsilon) {
        g = clamp((y - t.w + e) / (t.x + e), params.u_followMin, params.u_followMax);
    }
    let dC = params.u_mix * (t.yz * g - vec2<f32>(src.r - y, src.b - y));
    let d = vec3<f32>(dY + dC.x, dY - (l.x * dC.x + l.z * dC.y) / l.y, dY + dC.y);
    return vec4<f32>(src.rgb + d, src.a);
}
