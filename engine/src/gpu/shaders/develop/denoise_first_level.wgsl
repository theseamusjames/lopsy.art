// Noise reduction with the working space, its first level
// (include/denoise_level.wgsl): the input is the composite, each tap's RGB
// converted to (Y, C1, C2) with nothing removed yet, and the image compared
// is the guide (denoise_guide.wgsl). CPU reference:
// lopsy_core::denoise::level_pass on first_level_input and guide_pass.

//#include denoise_level

@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_guide: texture_2d<f32>;

fn loadTap(q: vec2<i32>) -> Tap {
    let c = textureLoad(u_tex, q, 0).rgb;
    let y = dot(c, params.u_luma);
    return Tap(vec4<f32>(y, c.r - y, c.b - y, 0.0), textureLoad(u_guide, q, 0).rgb);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    return denoiseLevel(vec2<i32>(position.xy), vec2<i32>(textureDimensions(u_tex, 0)));
}
