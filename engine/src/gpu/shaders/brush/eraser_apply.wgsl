// An eraser stroke's coverage taken off the layer's alpha:
// `a × (1 − coverage × exposure)`, colour kept.
struct Params {
    u_mode: i32,
    u_exposure: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_layerTex: texture_2d<f32>;
@group(0) @binding(2) var u_layerTex_sampler: sampler;
@group(0) @binding(3) var u_stampTex: texture_2d<f32>;
@group(0) @binding(4) var u_stampTex_sampler: sampler;

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let c = textureSample(u_layerTex, u_layerTex_sampler, uv);
    let coverage = textureSample(u_stampTex, u_stampTex_sampler, uv).r;
    let erase = clamp(coverage * params.u_exposure, 0.0, 1.0);
    return vec4<f32>(c.rgb, c.a * (1.0 - erase));
}
