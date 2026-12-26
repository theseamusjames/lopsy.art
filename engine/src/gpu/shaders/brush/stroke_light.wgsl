// Light on a brush stroke's paint, from the upper left. `u_tex` is the stroke,
// premultiplied, and `u_height` half of how thick it lies. Flat paint keeps its
// own colour, and none is more or less covered than it was.
struct Params {
    u_texSize: vec2<f32>,
    // Texels a height of 1 stands up.
    u_relief: f32,
    // How far apart heights are compared.
    u_step: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_tex_sampler: sampler;
@group(0) @binding(3) var u_height: texture_2d<f32>;
@group(0) @binding(4) var u_height_sampler: sampler;

const LIGHT: vec3<f32> = vec3<f32>(-0.4657, -0.5433, 0.6985);
// Of the way to white, and to black, where the paint faces the light and away.
const LIT: f32 = 0.6;
const SHADED: f32 = 0.6;

fn heightAt(uv: vec2<f32>, x: f32, y: f32) -> f32 {
    return textureSampleLevel(u_height, u_height_sampler, uv + vec2<f32>(x, y) * params.u_step / params.u_texSize, 0.0).r * 2.0;
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let c = textureSampleLevel(u_tex, u_tex_sampler, uv, 0.0);
    if (c.a < 0.002) { return c; }
    // Sobel's differences, which smooth across: relief finer than that sparkles.
    let nw = heightAt(uv, -1.0, -1.0);
    let ne = heightAt(uv, 1.0, -1.0);
    let sw = heightAt(uv, -1.0, 1.0);
    let se = heightAt(uv, 1.0, 1.0);
    let right = ne + 2.0 * heightAt(uv, 1.0, 0.0) + se - nw - 2.0 * heightAt(uv, -1.0, 0.0) - sw;
    let down = sw + 2.0 * heightAt(uv, 0.0, 1.0) + se - nw - 2.0 * heightAt(uv, 0.0, -1.0) - ne;
    var slope = vec2<f32>(right, down) / 8.0 / params.u_step * params.u_relief;
    let steep = length(slope);
    if (steep < 0.0005) { return c; }
    // No cliffs: a stroke's rim is one.
    slope /= 1.0 + 0.7 * steep;
    let facing = dot(normalize(vec3<f32>(-slope, 1.0)), LIGHT) / LIGHT.z - 1.0;
    if (facing > 0.0) { return vec4<f32>(mix(c.rgb, vec3<f32>(c.a), min(facing * LIT, 0.8)), c.a); }
    return vec4<f32>(c.rgb * (1.0 + max(facing, -1.0) * SHADED), c.a);
}
