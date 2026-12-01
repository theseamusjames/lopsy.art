// The print preview on the live frame (never in exports), on rendered
// linear Rec. 2020 just before the output step: each colour looked up in a
// table baked from a printer's ICC profile (lopsy_core::print_preview),
// giving what the print would show; with the warning on, a colour the
// printer cannot make becomes the gamut warning's flat grey. The CPU
// reference is lopsy_core::print_preview::preview_pixel; change the two
// together. Straight alpha, untouched.
//
// The table is n³ texels, red fastest: texel (r, g, b) at x = r + n·g,
// y = b. RGB is the printed colour (linear Rec. 2020), A the gamut measure.
struct Params {
    // Rec. 2020's luminance weights, for the SDR roll-off to white.
    u_luma: vec3<f32>,
    // Grid points on a side.
    u_size: i32,
    // 1: grey what is outside the gamut.
    u_warn: i32,
    // A above this is outside (lopsy_core::print_preview::OUTSIDE).
    u_outside: f32,
    // The warning's colour, linear (GAMUT_WARNING_GREY).
    u_grey: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_table: texture_2d<f32>;

//#include working_space

fn tableAt(r: i32, g: i32, b: i32) -> vec4<f32> {
    return textureLoad(u_table, vec2<i32>(r + params.u_size * g, b), 0);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let src = textureLoad(u_tex, vec2<i32>(position.xy), 0);
    var rgb = src.rgb;
    // The output step's SDR roll-off (knee and peak 1): luminance above
    // white scaled to white. A print has no colour above its paper.
    let y = dot(rgb, params.u_luma);
    if (y > 1.0) {
        rgb = rgb * (1.0 / y);
    }
    let top = f32(params.u_size - 1);
    let c = clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0));
    let p = vec3<f32>(srgbEncodeExt(c.r), srgbEncodeExt(c.g), srgbEncodeExt(c.b)) * top;
    let i = max(min(floor(p), vec3<f32>(top - 1.0)), vec3<f32>(0.0));
    let f = p - i;
    let r = i32(i.r);
    let g = i32(i.g);
    let b = i32(i.b);
    let c00 = mix(tableAt(r, g, b), tableAt(r + 1, g, b), f.r);
    let c10 = mix(tableAt(r, g + 1, b), tableAt(r + 1, g + 1, b), f.r);
    let c01 = mix(tableAt(r, g, b + 1), tableAt(r + 1, g, b + 1), f.r);
    let c11 = mix(tableAt(r, g + 1, b + 1), tableAt(r + 1, g + 1, b + 1), f.r);
    let out = mix(mix(c00, c10, f.g), mix(c01, c11, f.g), f.b);
    if (params.u_warn == 1 && out.a > params.u_outside) {
        return vec4<f32>(vec3<f32>(params.u_grey), src.a);
    }
    return vec4<f32>(out.rgb, src.a);
}
