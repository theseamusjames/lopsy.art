// Unsharp mask on luminance with an edge mask, for the develop view. The
// same luminance change goes to all three channels, so there are no colour
// halos. CPU reference: lopsy_core::detail::sharpen_reference (and
// sharpen_working_reference for u_space 1).
struct Params {
    // Display encoding (sRGB primaries) to linear Rec. 2020, for u_space 1.
    u_fromDisplay: mat3x3<f32>,
    // amount / 100 (0..1.5).
    u_amount: f32,
    // 0..100.
    u_edges: f32,
    // 1 = output the edge mask as grey instead (live frame only).
    u_maskView: i32,
    // 0: u_tex is the composite, sRGB-encoded, and so is the result,
    // negatives clamped to 0. 1 (the working space): u_tex is the rendered
    // composite in the display encoding (develop::working_space's
    // ToDisplay, drawn into a texture of its own), and the result is
    // decoded back to rendered linear Rec. 2020 here, negatives kept, so a
    // colour outside sRGB comes through and no pass converts the composite
    // back.
    u_space: i32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
// The image's luminance (luma below) after a Gaussian of the sharpening
// radius, at full size, in the red channel (a one-channel texture).
@group(0) @binding(2) var u_blurred: texture_2d<f32>;

//#include working_space

fn luma(c: vec3<f32>) -> f32 {
    return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn blurredLuma(p: vec2<i32>, size: vec2<i32>) -> f32 {
    return textureLoad(u_blurred, clamp(p, vec2<i32>(0), size - 1), 0).r;
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let size = vec2<i32>(textureDimensions(u_tex, 0));
    let p = vec2<i32>(position.xy);
    let src = textureLoad(u_tex, p, 0);
    var mask = 1.0;
    // The gradient's four reads only when the edge mask uses them.
    if (params.u_edges > 0.0) {
        let gx = 0.5 * (blurredLuma(p + vec2<i32>(1, 0), size) - blurredLuma(p - vec2<i32>(1, 0), size));
        let gy = 0.5 * (blurredLuma(p + vec2<i32>(0, 1), size) - blurredLuma(p - vec2<i32>(0, 1), size));
        let mag = sqrt(gx * gx + gy * gy);
        let t = 0.05 * params.u_edges / 100.0;
        let s = clamp((mag - 0.5 * t) / (0.5 * t), 0.0, 1.0);
        mask = s * s * (3.0 - 2.0 * s);
    }
    var rgb = vec3<f32>(mask);
    if (params.u_maskView != 1) {
        let d = params.u_amount * mask * (luma(src.rgb) - blurredLuma(p, size));
        rgb = src.rgb + vec3<f32>(d);
    }
    if (params.u_space == 1) {
        let lin = vec3<f32>(srgbDecodeExt(rgb.r), srgbDecodeExt(rgb.g), srgbDecodeExt(rgb.b));
        return vec4<f32>(params.u_fromDisplay * lin, src.a);
    }
    return vec4<f32>(max(rgb, vec3<f32>(0.0)), src.a);
}
