// One value over the target, for passes that blend or write-mask it: the
// brush raster's fold and the clear of its stroke channel
// (engine/src/develop/strokes.rs).
struct Params {
    u_value: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    return params.u_value;
}
