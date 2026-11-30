// The screen's dither, which final_blit.wgsl adds and, when an export's
// photo is drawn (develop/export_photo.wgsl), that pass adds in its place:
// one formula, so the canvas dithers the same either way.
//
// `pixel` is the screen pixel's centre counted up from the bottom, as
// WebGL's fragment position is, so the pattern is the same on both
// backends (WebGPU's own fragment position counts rows down). A tile drawn
// at its own size (`region.z` 1) is seeded by its pixel's place in the
// whole picture, `region.xy` added: a sum of whole numbers and a half that
// is exact, so tiles dither as the whole does. `amount` 1 for an 8-bit
// screen, 0 for none.
fn screenDither(pixel: vec2<f32>, region: vec4<f32>, amount: f32) -> f32 {
    var seed = pixel;
    if (region.z > 0.5) {
        seed = pixel + region.xy;
    }
    let n0 = fract(sin(dot(seed, vec2<f32>(12.9898, 78.233))) * 43758.5453);
    let n1 = fract(sin(dot(seed, vec2<f32>(63.7264, 10.873))) * 28637.1136);
    return (n0 + n1 - 1.0) / 255.0 * amount;
}
