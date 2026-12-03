// A profile's film look on linear Rec. 2020 after its saturation
// (lopsy_core::film_look, the CPU reference; change the two together): the
// base curve on luminance and on each channel in sRGB primaries, mixed,
// then colour by hue in OkLab. The including shader includes base_curve
// and declares, in Params: u_toSrgb and u_fromSrgb (Rec. 2020 to linear
// sRGB and back), u_luma (Rec. 2020), u_curveTop, u_curveSlope and
// u_shoulderHeadroom (the shoulder above the table), u_lmsFromRgb,
// u_rgbFromLms, u_labFromLms and u_lmsFromLab (OkLab from and to Rec.
// 2020), u_lookShape (a, b of the chroma gain by lightness, the per-channel
// mix, 0), u_lookConsts (full chroma, lightness pivot, grey chroma, 0) and
// u_lookTable (the 12 gains, 12 hue shifts, 12 lightness shifts).

// The curve at l: the table below 1, the shoulder above (lopsy_core::tone::
// curve_at).
fn lookCurve(l: f32, size: i32, width: i32) -> f32 {
    if (l > 1.0) {
        let rise = params.u_curveSlope * (l - 1.0);
        return params.u_curveTop + rise / (1.0 + rise / params.u_shoulderHeadroom);
    }
    return curveLookup(l, size, width);
}

// The curve on one channel: linear through 0 below the table's first step.
fn lookChannel(v: f32, size: i32, width: i32) -> f32 {
    let x0 = 1.0 / f32(size - 1);
    if (v <= x0) {
        return v * (lookCurve(x0, size, width) / x0);
    }
    return lookCurve(v, size, width);
}

fn lookCbrt(v: f32) -> f32 {
    let r = pow(abs(v), 1.0 / f32(3.0));
    return select(r, -r, v < 0.0);
}

// The hue table at hue h (degrees): periodic Catmull-Rom over 12 nodes.
fn lookTableAt(h: f32) -> vec3<f32> {
    let t = (h - 360.0 * floor(h / 360.0)) / 30.0;
    let ft = floor(t);
    let i = i32(ft) % 12;
    let f = t - ft;
    return vec3<f32>(lookColumnAt(0, i, f), lookColumnAt(1, i, f), lookColumnAt(2, i, f));
}

// Node `n` (any whole number from 0 up) of column `c` (0 the gains, 1 the
// hue shifts, 2 the lightness shifts), read where the uniform is.
fn lookNode(c: i32, n: i32) -> f32 {
    let idx = c * 12 + n % 12;
    return params.u_lookTable[idx / 4][idx % 4];
}

// Column `c` between nodes i and i + 1, `f` of the way: Catmull-Rom through
// nodes i − 1 to i + 2.
fn lookColumnAt(c: i32, i: i32, f: f32) -> f32 {
    let a = lookNode(c, i + 11);
    let b = lookNode(c, i + 12);
    let cc = lookNode(c, i + 13);
    let d = lookNode(c, i + 14);
    return 0.5 * ((2.0 * b) + (-a + cc) * f + (2.0 * a - 5.0 * b + 4.0 * cc - d) * f * f + (-a + 3.0 * b - 3.0 * cc + d) * f * f * f);
}

// Colour by hue at the profile's Amount `amount` (1 = the look as it is):
// the gain's exponent and the shifts scaled by it (lopsy_core::film_look::
// FilmLook::adjust_lab_at).
fn lookAdjustLab(lab: vec3<f32>, amount: f32) -> vec3<f32> {
    let consts = params.u_lookConsts;
    let shape = params.u_lookShape * amount;
    let c = sqrt(lab.y * lab.y + lab.z * lab.z);
    if (c <= consts.z) {
        return lab;
    }
    let h = degrees(atan2(lab.z, lab.y));
    let t = lookTableAt(h) * amount;
    let dl = clamp(lab.x, 0.0, 1.0) - consts.y;
    let gain = exp(t.x + shape.x * dl + shape.y * dl * dl);
    let w = min(c / consts.x, 1.0);
    let h2 = radians(h + t.y * w);
    let c2 = c * gain;
    return vec3<f32>(lab.x + t.z * w, c2 * cos(h2), c2 * sin(h2));
}

// The look on rgb (linear Rec. 2020, after saturation) at the profile's
// Amount (1 = as it is; the including shader points the curve lookups at
// the curve for that Amount); size < 2 for no curve.
fn filmLook(rgb: vec3<f32>, size: i32, width: i32, amount: f32) -> vec3<f32> {
    var toned = rgb;
    if (size >= 2) {
        let l = dot(rgb, params.u_luma);
        var onLum = vec3<f32>(lookCurve(0.0, size, width));
        if (l > 0.0) {
            onLum = rgb * (lookCurve(l, size, width) / l);
        }
        toned = onLum;
        let m = params.u_lookShape.z;
        if (m > 0.0) {
            let s = params.u_toSrgb * rgb;
            let curved = vec3<f32>(lookChannel(s.r, size, width), lookChannel(s.g, size, width), lookChannel(s.b, size, width));
            let perChannel = params.u_fromSrgb * curved;
            toned = m * perChannel + (1.0 - m) * onLum;
        }
    }
    let lms = params.u_lmsFromRgb * toned;
    let lab = params.u_labFromLms * vec3<f32>(lookCbrt(lms.x), lookCbrt(lms.y), lookCbrt(lms.z));
    let adjusted = params.u_lmsFromLab * lookAdjustLab(lab, amount);
    return params.u_rgbFromLms * (adjusted * adjusted * adjusted);
}
