// Defringe, its windows, once across and once down: of (largest, smallest,
// purple, green), the largest of the first and the smallest of the second
// within the edge reach, and the mean of the last two within the share's.
// Every read clamped to the image. CPU reference:
// lopsy_core::defringe::window_pass.
struct Params {
    // 0 across, 1 down.
    u_axis: i32,
    u_edgeRadius: i32,
    u_shareRadius: i32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let size = vec2<i32>(textureDimensions(u_tex, 0));
    let p = vec2<i32>(position.xy);
    var step = vec2<i32>(1, 0);
    if (params.u_axis == 1) {
        step = vec2<i32>(0, 1);
    }
    let r = params.u_edgeRadius;
    let rs = params.u_shareRadius;
    var hi = -3.0e38;
    var lo = 3.0e38;
    var shares = vec2<f32>(0.0);
    for (var d = -rs; d <= rs; d++) {
        let q = textureLoad(u_tex, clamp(p + step * d, vec2<i32>(0), size - 1), 0);
        if (abs(d) <= r) {
            hi = max(hi, q.x);
            lo = min(lo, q.y);
        }
        shares += q.zw;
    }
    return vec4<f32>(hi, lo, shares / f32(2 * rs + 1));
}
