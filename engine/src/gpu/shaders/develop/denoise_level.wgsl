// Noise reduction with the working space, every level after the first
// (include/denoise_level.wgsl): one texture, the level before's output
// (Y, C1, C2, removed), is both the input and the image compared. CPU
// reference: lopsy_core::denoise::level_pass.

//#include denoise_level

@group(0) @binding(1) var u_tex: texture_2d<f32>;

fn loadTap(q: vec2<i32>) -> Tap {
    let t = textureLoad(u_tex, q, 0);
    return Tap(t, t.xyz);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    return denoiseLevel(vec2<i32>(position.xy), vec2<i32>(textureDimensions(u_tex, 0)));
}
