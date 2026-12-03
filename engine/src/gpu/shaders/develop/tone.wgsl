// The develop chain's tone pass: scene linear Rec. 2020 to rendered linear
// Rec. 2020 (engine/src/develop/tone.rs). On a RAW document with nothing
// between the RAW step and this pass, it reads linear camera RGB and runs
// the RAW step's scene part first (u_rawStep). First tone on scene data, the maths
// of lopsy_core::scene_tone: the photo's and the areas' exposure, white
// balance and tone sliders blended per pixel through the areas' masks, a
// gain, and the tone map on luminance in stops. Then the profile's part,
// lopsy_core::tone: saturation, highlight desaturation (in sRGB primaries),
// the base curve on luminance with its shoulder above the table, or in its
// place the profile's film look (lopsy_core::film_look). Change each with
// its reference. Straight alpha, untouched; nothing clamped.
struct Params {
    // Rec. 2020 -> linear sRGB and back, for the highlight desaturation.
    u_toSrgb: mat3x3<f32>,
    u_fromSrgb: mat3x3<f32>,
    // Luminance weights of Rec. 2020.
    u_luma: vec3<f32>,
    u_saturation: f32,
    // 1 = blend sRGB channels above 1.0 toward their maximum.
    u_highlightDesat: i32,
    // Base-curve entries in u_curveLut (0 = no curve) and the LUT texture's
    // width.
    u_curveSize: i32,
    u_curveWidth: i32,
    // The table's last entry and its last segment's slope (lopsy_core::
    // tone::curve_top), and the shoulder's headroom.
    u_curveTop: f32,
    u_curveSlope: f32,
    u_shoulderHeadroom: f32,
    // 0 skips tone on scene data altogether.
    u_sceneOn: i32,
    // The photo's exposure (EV), temperature and tint (recipe units).
    u_exposure: f32,
    u_temperature: f32,
    u_tint: f32,
    // Contrast, highlights, shadows, whites (recipe units); blacks below.
    u_tone: vec4<f32>,
    u_blacks: f32,
    // White balance stops at ±100: temperature, tint.
    u_wbStops: vec2<f32>,
    // Contrast stops, least slope, luminance floor, middle grey.
    u_toneConsts: vec4<f32>,
    // Knot positions in stops (6 of 8 used).
    u_knots: array<vec4<f32>, 2>,
    // Four sliders' knot rows (highlights, shadows, whites, blacks), each
    // 6 floats at −100 then 6 at +100.
    u_rows: array<vec4<f32>, 12>,
    // The areas' 16 floats each (lopsy_core::areas) and how many there are.
    u_areas: array<vec4<f32>, 32>,
    u_areaCount: i32,
    // Each area's layer: (whites, blacks, 0, 0).
    u_areaTone: array<vec4<f32>, 8>,
    // Where the document lies in a larger picture (include/region.wgsl).
    u_region: vec4<f32>,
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
    // How strongly the profile's part applies, 0..2 (lopsy_core::
    // camera_calibration, "Amount"; lopsy_core::tone::ToneSettings::amount):
    // the colour parts blended by it, the curve the one at it (green), a
    // film look's colour by hue scaled. 1 changes nothing.
    u_profileAmount: f32,
    // A camera profile's tables (lopsy_core::dcp, engine develop/
    // camera_profile.rs): linear Rec. 2020 to linear ProPhoto RGB and back;
    // each table's (hue, saturation, value divisions, 1 = sRGB value axis),
    // hue 0 for none; (the look table's first texel, the texture's width).
    u_toProphoto: mat3x3<f32>,
    u_fromProphoto: mat3x3<f32>,
    u_hueSatDims: vec4<f32>,
    u_lookDims: vec4<f32>,
    u_tableInfo: vec4<f32>,
    // The RAW step run here instead of in its own pass (engine develop/
    // tone.rs, pass_with_raw_step): (1 = the source is linear camera RGB,
    // 1 / the RAW step's exposure gain, which the hue/saturation map's
    // value is read at, 0, 0); white balance, the camera matrix and the exposure gain as
    // one matrix to scene linear Rec. 2020; the calibration's shadows
    // tint and its constants, as raw_develop.wgsl has them.
    u_rawStep: vec4<f32>,
    u_rawMatrix: mat3x3<f32>,
    u_shadowTint: vec4<f32>,
    u_shadowConsts: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_curveLut: texture_2d<f32>;
// Composed areas' built masks (include/area_mask.wgsl, areaMaskAt).
@group(0) @binding(3) var u_maskA: texture_2d<f32>;
@group(0) @binding(4) var u_maskB: texture_2d<f32>;
// The camera profile's hue/saturation map, then its look table: one cell a texel.
@group(0) @binding(5) var u_profileTables: texture_2d<f32>;

//#include base_curve
//#include area_mask
//#include region
//#include film_look

// Hue (0..6), saturation and value: lopsy_core::dcp::rgb_to_hsv.
fn hsvOf(c: vec3<f32>) -> vec3<f32> {
    let mx = max(max(c.r, c.g), c.b);
    let mn = min(min(c.r, c.g), c.b);
    let d = mx - mn;
    if (mx <= 0.0 || d <= 0.0) {
        return vec3<f32>(0.0, 0.0, mx);
    }
    var h = 0.0;
    if (mx == c.r) {
        h = (c.g - c.b) / d;
    } else if (mx == c.g) {
        h = 2.0 + (c.b - c.r) / d;
    } else {
        h = 4.0 + (c.r - c.g) / d;
    }
    h = h - 6.0 * floor(h / 6.0);
    return vec3<f32>(h, d / mx, mx);
}

// lopsy_core::dcp::hsv_to_rgb.
fn rgbOfHsv(hIn: f32, s: f32, v: f32) -> vec3<f32> {
    let h = hIn - 6.0 * floor(hIn / 6.0);
    let i = floor(h);
    let f = h - i;
    let p = v * (1.0 - s);
    let q = v * (1.0 - s * f);
    let t = v * (1.0 - s * (1.0 - f));
    let k = i32(i);
    if (k == 0) { return vec3<f32>(v, t, p); }
    if (k == 1) { return vec3<f32>(q, v, p); }
    if (k == 2) { return vec3<f32>(p, v, t); }
    if (k == 3) { return vec3<f32>(p, q, v); }
    if (k == 4) { return vec3<f32>(t, p, v); }
    return vec3<f32>(v, p, q);
}

fn tableCell(dims: vec4<f32>, offset: i32, h: i32, s: i32, v: i32) -> vec3<f32> {
    let hd = i32(dims.x);
    let sd = i32(dims.y);
    let vd = i32(dims.z);
    let hh = ((h % hd) + hd) % hd;
    let ss = clamp(s, 0, sd - 1);
    let vv = clamp(v, 0, vd - 1);
    let i = offset + (vv * hd + hh) * sd + ss;
    let w = i32(params.u_tableInfo.y);
    return textureLoad(u_profileTables, vec2<i32>(i % w, i / w), 0).rgb;
}

// The table's shift and scales, trilinear: lopsy_core::dcp::HsvTable::lookup.
fn tableAt(dims: vec4<f32>, offset: i32, hsv: vec3<f32>) -> vec3<f32> {
    let hf = hsv.x / 6.0 * dims.x;
    let sf = clamp(hsv.y, 0.0, 1.0) * (dims.y - 1.0);
    var v = clamp(hsv.z, 0.0, 1.0);
    if (dims.w == 1.0) {
        if (v <= 0.0031308) {
            v = v * 12.92;
        } else {
            v = 1.055 * pow(v, 1.0 / 2.4) - 0.055;
        }
    }
    let vf = v * (max(dims.z, 1.0) - 1.0);
    let h0 = floor(hf);
    let s0 = floor(sf);
    let v0 = floor(vf);
    let t = vec3<f32>(hf - h0, sf - s0, vf - v0);
    var out = vec3<f32>(0.0);
    for (var dv = 0; dv < 2; dv++) {
        for (var dh = 0; dh < 2; dh++) {
            for (var ds = 0; ds < 2; ds++) {
                let wv = select(1.0 - t.z, t.z, dv == 1);
                let wh = select(1.0 - t.x, t.x, dh == 1);
                let ws = select(1.0 - t.y, t.y, ds == 1);
                out = out + wv * wh * ws * tableCell(dims, offset, i32(h0) + dh, i32(s0) + ds, i32(v0) + dv);
            }
        }
    }
    return out;
}

// One table on linear Rec. 2020, its cell read at value times `valueScale`:
// lopsy_core::dcp::apply_table_at.
fn applyTable(c: vec3<f32>, dims: vec4<f32>, offset: i32, valueScale: f32) -> vec3<f32> {
    let p = params.u_toProphoto * c;
    let hsv = hsvOf(p);
    if (hsv.z <= 0.0) {
        return c;
    }
    let cell = tableAt(dims, offset, vec3<f32>(hsv.xy, hsv.z * valueScale));
    let s = min(hsv.y * cell.y, max(hsv.y, 1.0));
    return params.u_fromProphoto * rgbOfHsv(hsv.x + cell.x / 60.0, s, hsv.z * cell.z);
}

fn toneCurve(l: f32, size: i32, width: i32) -> f32 {
    if (l > 1.0) {
        let rise = params.u_curveSlope * (l - 1.0);
        return params.u_curveTop + rise / (1.0 + rise / params.u_shoulderHeadroom);
    }
    return curveLookup(l, size, width);
}

// The six knots' outputs: knots 0..3 and 4, 5.
struct Knots {
    lo: vec4<f32>,
    hi: vec2<f32>,
}

// `y` moved by slider row `r` (highlights, shadows, whites, blacks) at value
// `v`: its six floats at −100 for a negative value, those at +100 otherwise,
// times |v| / 100. u_rows packs a row's twelve floats in three vectors.
fn addRow(y: Knots, r: i32, v: f32) -> Knots {
    let r0 = params.u_rows[r * 3];
    let r1 = params.u_rows[r * 3 + 1];
    let r2 = params.u_rows[r * 3 + 2];
    var lo = vec4<f32>(r1.z, r1.w, r2.x, r2.y);
    var hi = r2.zw;
    var k = v / 100.0;
    if (v < 0.0) {
        lo = r0;
        hi = r1.xy;
        k = -v / 100.0;
    }
    return Knots(y.lo + k * lo, y.hi + k * hi);
}

// Two neighbouring tangents kept inside the circle of radius 3 that makes
// the segment between them monotone (slope `d`).
fn limitTangents(mi: f32, mj: f32, d: f32) -> vec2<f32> {
    let a = mi / d;
    let bb = mj / d;
    let sq = a * a + bb * bb;
    if (sq > 9.0) {
        let t = 3.0 / sqrt(sq);
        return vec2<f32>(t * a * d, t * bb * d);
    }
    return vec2<f32>(mi, mj);
}

// The factor luminance l is scaled by, for the tone sliders s (contrast,
// highlights, shadows, whites) and b (blacks): lopsy_core::scene_tone::
// knot_outputs, tangents, eval and gain_at. Every knot is a scalar or a
// vector component here, never an element of a local array: a fragment
// shader that fills and indexes local arrays per pixel runs several times
// slower on some GPUs, and this is the same arithmetic in the same order.
fn toneGain(l: f32, s: vec4<f32>, b: f32) -> f32 {
    let xlo = params.u_knots[0];
    let xhi = params.u_knots[1].xy;
    let gain = exp2(params.u_toneConsts.x * s.x / 100.0);
    var yk = Knots(gain * xlo, gain * xhi);
    yk = addRow(yk, 0, s.y);
    yk = addRow(yk, 1, s.z);
    yk = addRow(yk, 2, s.w);
    yk = addRow(yk, 3, b);
    let x0 = xlo.x;
    let x1 = xlo.y;
    let x2 = xlo.z;
    let x3 = xlo.w;
    let x4 = xhi.x;
    let x5 = xhi.y;
    var y0 = yk.lo.x;
    var y1 = yk.lo.y;
    let y2 = yk.lo.z;
    var y3 = yk.lo.w;
    var y4 = yk.hi.x;
    var y5 = yk.hi.y;
    let minSlope = params.u_toneConsts.y;
    y3 = max(y3, y2 + minSlope * (x3 - x2));
    y4 = max(y4, y3 + minSlope * (x4 - x3));
    y5 = max(y5, y4 + minSlope * (x5 - x4));
    y1 = min(y1, y2 - minSlope * (x2 - x1));
    y0 = min(y0, y1 - minSlope * (x1 - x0));
    let d0 = (y1 - y0) / (x1 - x0);
    let d1 = (y2 - y1) / (x2 - x1);
    let d2 = (y3 - y2) / (x3 - x2);
    let d3 = (y4 - y3) / (x4 - x3);
    let d4 = (y5 - y4) / (x5 - x4);
    var m0 = d0;
    var m1 = 0.5 * (d0 + d1);
    var m2 = 0.5 * (d1 + d2);
    var m3 = 0.5 * (d2 + d3);
    var m4 = 0.5 * (d3 + d4);
    var m5 = d4;
    var pair = limitTangents(m0, m1, d0);
    m0 = pair.x;
    m1 = pair.y;
    pair = limitTangents(m1, m2, d1);
    m1 = pair.x;
    m2 = pair.y;
    pair = limitTangents(m2, m3, d2);
    m2 = pair.x;
    m3 = pair.y;
    pair = limitTangents(m3, m4, d3);
    m3 = pair.x;
    m4 = pair.y;
    pair = limitTangents(m4, m5, d4);
    m4 = pair.x;
    m5 = pair.y;

    let xs = log2(max(l, params.u_toneConsts.z) / params.u_toneConsts.w);
    var ys = 0.0;
    if (xs <= x0) {
        ys = y0 + m0 * (xs - x0);
    } else if (xs >= x5) {
        ys = y5 + m5 * (xs - x5);
    } else {
        // The segment xs is in: (x, y, tangent) at its two ends.
        var a = vec3<f32>(x0, y0, m0);
        var c = vec3<f32>(x1, y1, m1);
        if (xs > x1) {
            a = c;
            c = vec3<f32>(x2, y2, m2);
        }
        if (xs > x2) {
            a = c;
            c = vec3<f32>(x3, y3, m3);
        }
        if (xs > x3) {
            a = c;
            c = vec3<f32>(x4, y4, m4);
        }
        if (xs > x4) {
            a = c;
            c = vec3<f32>(x5, y5, m5);
        }
        let h = c.x - a.x;
        let t = (xs - a.x) / h;
        let t2 = t * t;
        let t3 = t2 * t;
        ys = (2.0 * t3 - 3.0 * t2 + 1.0) * a.y + (t3 - 2.0 * t2 + t) * h * a.z
            + (-2.0 * t3 + 3.0 * t2) * c.y + (t3 - t2) * h * c.z;
    }
    return exp2(ys - xs);
}

fn sceneTone(rgb_in: vec3<f32>, p: vec2<f32>, texel: vec2<i32>) -> vec3<f32> {
    var rgb = rgb_in;
    var ev = params.u_exposure;
    var t = params.u_temperature;
    var tint = params.u_tint;
    var s = params.u_tone;
    var b = params.u_blacks;
    for (var i = 0; i < 8; i++) {
        if (i >= params.u_areaCount) {
            break;
        }
        let a2 = params.u_areas[i * 4 + 2];
        let a3 = params.u_areas[i * 4 + 3];
        let mk = areaMaskAt(i, params.u_areas[i * 4], params.u_areas[i * 4 + 1], a2, p, texel);
        if (mk > 0.0) {
            let layer = params.u_areaTone[i];
            ev = ev + mk * a2.y;
            t = t + mk * a3.y;
            tint = tint + mk * a3.z;
            s = s + mk * vec4<f32>(a2.z, a2.w, a3.x, layer.x);
            b = b + mk * layer.y;
        }
    }
    if (ev != 0.0 || t != 0.0 || tint != 0.0) {
        let wbs = params.u_wbStops;
        let g = vec3<f32>(exp2(wbs.x * t / 100.0), exp2(-wbs.y * tint / 100.0), exp2(-wbs.x * t / 100.0));
        rgb = rgb * exp2(ev) * (g / dot(g, params.u_luma));
    }
    if (any(s != vec4<f32>(0.0)) || b != 0.0) {
        let l = dot(rgb, params.u_luma);
        if (l > 0.0) {
            rgb = rgb * toneGain(l, s, b);
        }
    }
    return rgb;
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let texel = vec2<i32>(position.xy);
    let c = textureLoad(u_tex, texel, 0);
    var rgb = c.rgb;

    // The RAW step (raw_develop.wgsl with u_sceneOnly 1), when it is folded in.
    if (params.u_rawStep.x == 1.0) {
        rgb = params.u_rawMatrix * rgb;
        if (params.u_shadowTint.w == 1.0) {
            let k = params.u_shadowConsts;
            let stops = log2(max(dot(rgb, params.u_luma), k.w) / k.z);
            let t = clamp((stops - k.x) / (k.y - k.x), 0.0, 1.0);
            let weight = 1.0 - t * t * (3.0 - 2.0 * t);
            rgb = rgb * (vec3<f32>(1.0) + weight * (params.u_shadowTint.xyz - vec3<f32>(1.0)));
        }
    }

    // The camera profile's hue/saturation map, on scene data before every
    // tone edit, read where the colour was before the RAW step's exposure
    // (the DNG order: the map, then exposure, then the look table).
    if (params.u_hueSatDims.x > 0.0) {
        rgb = applyTable(rgb, params.u_hueSatDims, 0, params.u_rawStep.y);
    }

    if (params.u_sceneOn == 1) {
        rgb = sceneTone(rgb, wholePoint(position.xy, params.u_region), texel);
    }

    let neutral = rgb;
    if (params.u_lookDims.x > 0.0) {
        rgb = applyTable(rgb, params.u_lookDims, i32(params.u_tableInfo.x), 1.0);
    }
    let sat = params.u_saturation;
    if (abs(sat - 1.0) >= 1e-4) {
        let l = dot(rgb, params.u_luma);
        rgb = vec3<f32>(l) + sat * (rgb - vec3<f32>(l));
    }

    if (params.u_highlightDesat == 1) {
        var s = params.u_toSrgb * rgb;
        let m = max(max(s.r, s.g), s.b);
        if (m > 1.0) {
            let t = min((m - 1.0) / 0.5, 1.0);
            s = s + t * (vec3<f32>(m) - s);
            rgb = params.u_fromSrgb * s;
        }
    }

    // The Amount: the colour parts above blended from the colour before
    // them; the curve is the one at the Amount (the lookups read the LUT's
    // green channel, curve_texels), and the film look's colour scaled.
    let amount = params.u_profileAmount;
    if (abs(amount - 1.0) >= 1e-6) {
        rgb = neutral + amount * (rgb - neutral);
    }
    curveChannel = 1;

    let size = params.u_curveSize;
    if (params.u_lookOn == 1) {
        rgb = filmLook(rgb, size, params.u_curveWidth, amount);
    } else if (size >= 2) {
        let width = params.u_curveWidth;
        let lum = dot(rgb, params.u_luma);
        if (lum <= 0.0) {
            rgb = vec3<f32>(toneCurve(0.0, size, width));
        } else {
            rgb = rgb * (toneCurve(lum, size, width) / lum);
        }
    }

    return vec4<f32>(rgb, c.a);
}
