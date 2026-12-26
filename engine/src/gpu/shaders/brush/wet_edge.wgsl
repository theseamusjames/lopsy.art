// A brush stroke as a wash dries: paint moves out of its middle and settles
// just inside its edge. `u_tex` is the stroke, premultiplied. Where nothing
// was painted nothing is.
struct Params {
    u_texSize: vec2<f32>,
    u_width: f32,
    u_strength: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_tex_sampler: sampler;

const RINGS: i32 = 3;
const SPOKES: i32 = 12;

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let c = textureSampleLevel(u_tex, u_tex_sampler, uv, 0.0);
    if (c.a < 0.002) { return c; }
    // How much of the disc round here is painted, against here itself.
    var sum = 0.0;
    for (var ring = 1; ring <= RINGS; ring++) {
        let reach = params.u_width * f32(ring) / f32(RINGS);
        for (var spoke = 0; spoke < SPOKES; spoke++) {
            let turn = (f32(spoke) + 0.5 * f32(ring)) * 6.2831853 / f32(SPOKES);
            let at = uv + vec2<f32>(cos(turn), sin(turn)) * reach / params.u_texSize;
            sum += textureSampleLevel(u_tex, u_tex_sampler, at, 0.0).a;
        }
    }
    let around = sum / f32(RINGS * SPOKES);
    // A straight edge has half its disc outside.
    let edge = smoothstep(0.0, 1.0, (1.0 - around / c.a) * 2.0);
    let a = min(c.a * (1.0 + params.u_strength * (edge * 1.2 - 0.25)), 1.0);
    return c * (a / c.a);
}
