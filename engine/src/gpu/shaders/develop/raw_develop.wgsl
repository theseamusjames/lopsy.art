// The RAW develop stage (engine/src/develop/). Turns a composite holding
// linear camera RGB (from rafRenderLinearBand) into gamma-encoded sRGB, in
// the order lopsy_core::raf::develop::develop_reference documents: white
// balance -> camera matrix -> exposure -> saturation -> highlight
// desaturation -> base curve (or the profile's film look in its place,
// include/film_look.wgsl, through linear Rec. 2020) -> sRGB transfer.
// Straight alpha; alpha untouched; negatives clamped to 0; values above 1
// kept.
//
// With the working space on (u_sceneOnly 1) it stops after the exposure, as
// lopsy_core::raf::develop::scene_reference does: u_camToRgb then goes to
// linear Rec. 2020, and the result is scene data, unclamped, for the tone
// step (develop/tone.wgsl).
struct Params {
    // Camera RGB -> linear sRGB.
    u_camToRgb: mat3x3<f32>,
    // Per-channel multipliers relative to the as-shot white balance.
    u_wbRatio: vec3<f32>,
    // 2^exposureEv, computed on the CPU as the reference does.
    u_exposureGain: f32,
    u_saturation: f32,
    // 1 = blend channels above 1.0 toward the maximum.
    u_highlightDesat: i32,
    // Base-curve entries in u_curveLut (0 = no curve) and the LUT texture's
    // width: entry i is texel (i % width, i / width).
    u_curveSize: i32,
    u_curveWidth: i32,
    // 1 = stop at scene data (the working space is on).
    u_sceneOnly: i32,
    // For the film look: Rec. 2020 -> linear sRGB and back, Rec. 2020's
    // luminance weights, and the curve's shoulder (lopsy_core::tone::
    // curve_top, SHOULDER_HEADROOM).
    u_toSrgb: mat3x3<f32>,
    u_fromSrgb: mat3x3<f32>,
    u_luma: vec3<f32>,
    u_curveTop: f32,
    u_curveSlope: f32,
    u_shoulderHeadroom: f32,
    // The profile's film look (include/film_look.wgsl): 1 = on; OkLab from
    // and to linear Rec. 2020; (a, b, per-channel mix, 0); (full chroma,
    // lightness pivot, grey chroma, 0); the hue table.
    u_lookOn: i32,
    u_lmsFromRgb: mat3x3<f32>,
    u_rgbFromLms: mat3x3<f32>,
    u_labFromLms: mat3x3<f32>,
    u_lmsFromLab: mat3x3<f32>,
    u_lookShape: vec4<f32>,
    u_lookConsts: vec4<f32>,
    u_lookTable: array<vec4<f32>, 9>,
    // The calibration's shadows tint (lopsy_core::camera_calibration): the
    // gains at full weight and 1 = on; (full stops, none stops, middle
    // grey, floor). Scene data only.
    u_shadowTint: vec4<f32>,
    u_shadowConsts: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_curveLut: texture_2d<f32>;

//#include base_curve
//#include film_look

fn linearToSrgb(v: f32) -> f32 {
    let c = max(v, 0.0);
    if (c <= 0.0031308) {
        return c * 12.92;
    }
    return 1.055 * pow(c, 1.0 / f32(2.4)) - 0.055;
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let c = textureLoad(u_tex, vec2<i32>(position.xy), 0);
    let luma709 = vec3<f32>(0.2126, 0.7152, 0.0722);

    var rgb = params.u_camToRgb * (c.rgb * params.u_wbRatio);
    rgb = rgb * params.u_exposureGain;
    if (params.u_sceneOnly == 1) {
        if (params.u_shadowTint.w == 1.0) {
            let k = params.u_shadowConsts;
            let stops = log2(max(dot(rgb, params.u_luma), k.w) / k.z);
            let t = clamp((stops - k.x) / (k.y - k.x), 0.0, 1.0);
            let weight = 1.0 - t * t * (3.0 - 2.0 * t);
            rgb = rgb * (vec3<f32>(1.0) + weight * (params.u_shadowTint.xyz - vec3<f32>(1.0)));
        }
        return vec4<f32>(rgb, c.a);
    }

    let sat = params.u_saturation;
    if (abs(sat - 1.0) >= 1e-4) {
        let l = dot(rgb, luma709);
        rgb = vec3<f32>(l) + sat * (rgb - vec3<f32>(l));
    }

    if (params.u_highlightDesat == 1) {
        let m = max(max(rgb.r, rgb.g), rgb.b);
        if (m > 1.0) {
            let t = min((m - 1.0) / 0.5, 1.0);
            rgb = rgb + t * (vec3<f32>(m) - rgb);
        }
    }

    let size = params.u_curveSize;
    if (params.u_lookOn == 1) {
        let look = filmLook(params.u_fromSrgb * rgb, size, params.u_curveWidth, 1.0);
        rgb = max(params.u_toSrgb * look, vec3<f32>(0.0));
    } else if (size >= 2) {
        let width = params.u_curveWidth;
        let lum = dot(rgb, luma709);
        if (lum <= 0.0) {
            rgb = vec3<f32>(curveLookup(0.0, size, width));
        } else {
            let scale = curveLookup(lum, size, width) / lum;
            rgb = max(rgb * scale, vec3<f32>(0.0));
        }
    }

    return vec4<f32>(linearToSrgb(rgb.r), linearToSrgb(rgb.g), linearToSrgb(rgb.b), c.a);
}
