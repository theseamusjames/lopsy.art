// What a composed mask measures on the reference (lopsy_core::mask): the
// stage-1 composite `u_tex` through the reference decode, its ranges, and
// the guide a smoothing and a stroke that follows edges compare. A shader
// that includes this includes `working_space` first and declares the
// Params members u_refCurve (1 = the sRGB curve first), u_refGain,
// u_refMatrix (to linear Rec. 2020), u_lmsFromRgb and u_labFromLms
// (lopsy_core::look::oklab_matrices), and the texture u_tex.

fn smoothstepMask(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn cbrtOdd(v: f32) -> f32 {
    let r = pow(abs(v), 1.0 / f32(3.0));
    return select(r, -r, v < 0.0);
}

// The reference's linear Rec. 2020 at `texel` of u_tex (clamped to it, as
// lopsy_core::mask::ReferencePicture clamps), negatives at 0.
fn referenceRgb(texel: vec2<i32>) -> vec3<f32> {
    let size = vec2<i32>(textureDimensions(u_tex, 0));
    var c = textureLoad(u_tex, clamp(texel, vec2<i32>(0), size - vec2<i32>(1)), 0).rgb;
    if (params.u_refCurve == 1) {
        c = vec3<f32>(srgbDecodeExt(c.r), srgbDecodeExt(c.g), srgbDecodeExt(c.b));
    }
    return max((params.u_refMatrix * c) * params.u_refGain, vec3<f32>(0.0));
}

// OkLab of linear Rec. 2020 `rgb`.
fn okLabOf(rgb: vec3<f32>) -> vec3<f32> {
    let lms = params.u_lmsFromRgb * rgb;
    return params.u_labFromLms * vec3<f32>(cbrtOdd(lms.x), cbrtOdd(lms.y), cbrtOdd(lms.z));
}

// lopsy_core::mask::reference_from_oklab: brightness and the chromaticity,
// ab / max(L + 0.05, floor / L²): 0.05 is lopsy_core::mask::CHROMA_OFFSET
// and 0.016704 (0.24² · 0.29) its CHROMA_SHADOW_FLOOR; keep the two
// literals in step with them.
fn rangeLabOf(lab: vec3<f32>) -> vec3<f32> {
    let l2 = lab.x * lab.x;
    let k = l2 / max(l2 * (lab.x + 0.05), f32(0.016704));
    return vec3<f32>(clamp(lab.x, 0.0, 1.0), lab.y * k, lab.z * k);
}

// lopsy_core::mask::reference of the stage-1 pixel at `texel`.
fn referenceLab(texel: vec2<i32>) -> vec3<f32> {
    return rangeLabOf(okLabOf(referenceRgb(texel)));
}

// lopsy_core::mask::brightness_value.
fn brightnessValue(lo: f32, hi: f32, soft: f32, l: f32) -> f32 {
    let s = max(soft, 1e-3);
    var low = 1.0;
    if (lo > 0.0) {
        low = smoothstepMask(lo - s, lo, l);
    }
    var high = 1.0;
    if (hi < 1.0) {
        high = 1.0 - smoothstepMask(hi, hi + s, l);
    }
    return low * high;
}

// lopsy_core::mask::color_value, the component's floats packed as the
// build shader has them: c0 = (kind, op, a0, b0), c1 = (radius, soft, …).
fn colorValue(c0: vec4<f32>, c1: vec4<f32>, ab: vec2<f32>) -> f32 {
    let da = ab.x - c0.z;
    let db = ab.y - c0.w;
    let d = sqrt(da * da + db * db);
    return 1.0 - smoothstepMask(c1.x, c1.x + max(c1.y, 1e-3), d);
}

// lopsy_core::mask::range_value for a brightness (kind 3) or colour range,
// at reference `lab` (referenceLab).
fn rangeValue(c0: vec4<f32>, c1: vec4<f32>, lab: vec3<f32>) -> f32 {
    if (c0.x == 3.0) {
        return brightnessValue(c0.z, c0.w, c1.x, lab.x);
    }
    return colorValue(c0, c1, lab.yz);
}
