// A composed area's mask (engine/src/develop/masks.rs): its components'
// values combined in order, before the area's invert and amount, drawn into
// the area's channel of its mask texture by a write mask. The maths is
// lopsy_core::mask, the CPU reference; change the two together. Ranges are
// measured on the reference: u_tex, the composite at stage 1, decoded to
// linear Rec. 2020 as the photo was shot. Brushes read the atlas the brush
// raster drew (one brush per channel, R, G, B). Every position is the
// pixel's place in the whole (include/region.wgsl), so a tile's mask is
// the whole's.
struct Params {
    // Up to 8 components, three vectors each: their 12 floats
    // (lopsy_core::mask), (kind, op, f2, f3), (f4..f7), (f8..f11), except
    // that a brush's f2 is its channel of the atlas.
    u_components: array<vec4<f32>, 24>,
    u_count: i32,
    // The reference decode: 1 = the sRGB curve first; a gain after the
    // matrix (lopsy_core::mask::ReferenceDecode).
    u_refCurve: i32,
    u_refGain: f32,
    u_refMatrix: mat3x3<f32>,
    // OkLab from linear Rec. 2020 (lopsy_core::look::oklab_matrices).
    u_lmsFromRgb: mat3x3<f32>,
    u_labFromLms: mat3x3<f32>,
    // Where the document lies in a larger picture (include/region.wgsl).
    u_region: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_atlas: texture_2d<f32>;

//#include region
//#include working_space

fn smoothstepMask(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn cbrtOdd(v: f32) -> f32 {
    let r = pow(abs(v), 1.0 / f32(3.0));
    return select(r, -r, v < 0.0);
}

// lopsy_core::mask::reference of the stage-1 pixel at `texel`.
fn referenceLab(texel: vec2<i32>) -> vec3<f32> {
    var c = textureLoad(u_tex, texel, 0).rgb;
    if (params.u_refCurve == 1) {
        c = vec3<f32>(srgbDecodeExt(c.r), srgbDecodeExt(c.g), srgbDecodeExt(c.b));
    }
    let rgb = max((params.u_refMatrix * c) * params.u_refGain, vec3<f32>(0.0));
    let lms = params.u_lmsFromRgb * rgb;
    let lab = params.u_labFromLms * vec3<f32>(cbrtOdd(lms.x), cbrtOdd(lms.y), cbrtOdd(lms.z));
    // The chromaticity, ab / max(L + 0.05, floor / L²): 0.05 is
    // lopsy_core::mask::CHROMA_OFFSET and 0.016704 (0.24² · 0.29) its
    // CHROMA_SHADOW_FLOOR; keep the two literals in step with them.
    let l2 = lab.x * lab.x;
    let k = l2 / max(l2 * (lab.x + 0.05), f32(0.016704));
    return vec3<f32>(clamp(lab.x, 0.0, 1.0), lab.y * k, lab.z * k);
}

// lopsy_core::areas::linear_value.
fn linearValue(c0: vec4<f32>, c1: vec4<f32>, p: vec2<f32>) -> f32 {
    let d = vec2<f32>(c1.x - c0.z, c1.y - c0.w);
    let len2 = dot(d, d);
    if (len2 >= 1e-6) {
        let t = dot(p - vec2<f32>(c0.z, c0.w), d) / len2;
        return 1.0 - smoothstepMask(0.0, 1.0, t);
    }
    return 0.0;
}

// lopsy_core::areas::radial_value.
fn radialValue(c0: vec4<f32>, c1: vec4<f32>, p: vec2<f32>) -> f32 {
    let q = p - vec2<f32>(c0.z, c0.w);
    let s = sin(c1.z);
    let c = cos(c1.z);
    let u = (q.x * c + q.y * s) / max(abs(c1.x), 1e-3);
    let v = (-q.x * s + q.y * c) / max(abs(c1.y), 1e-3);
    let r = sqrt(u * u + v * v);
    return 1.0 - smoothstepMask(1.0 - max(c1.w, 1e-3), 1.0, r);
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

// lopsy_core::mask::color_value.
fn colorValue(c0: vec4<f32>, c1: vec4<f32>, ab: vec2<f32>) -> f32 {
    let da = ab.x - c0.z;
    let db = ab.y - c0.w;
    let d = sqrt(da * da + db * db);
    return 1.0 - smoothstepMask(c1.x, c1.x + max(c1.y, 1e-3), d);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let texel = vec2<i32>(position.xy);
    let p = wholePoint(position.xy, params.u_region);
    var comps = params.u_components;
    var hasRef = false;
    var lab = vec3<f32>(0.0);
    var m = 0.0;
    for (var i = 0; i < 8; i++) {
        if (i >= params.u_count) {
            break;
        }
        let c0 = comps[i * 3];
        let c1 = comps[i * 3 + 1];
        let kind = c0.x;
        var v = 0.0;
        if (kind == 0.0) {
            v = linearValue(c0, c1, p);
        } else if (kind == 1.0) {
            v = radialValue(c0, c1, p);
        } else if (kind == 2.0) {
            var brush = textureLoad(u_atlas, texel, 0);
            v = brush[i32(c0.z)];
        } else {
            if (!hasRef) {
                lab = referenceLab(texel);
                hasRef = true;
            }
            if (kind == 3.0) {
                v = brightnessValue(c0.z, c0.w, c1.x, lab.x);
            } else {
                v = colorValue(c0, c1, lab.yz);
            }
        }
        var op = c0.y;
        if (i == 0) {
            op = 0.0;
        }
        if (op == 0.0) {
            m = m + v - m * v;
        } else if (op == 1.0) {
            m = m * (1.0 - v);
        } else {
            m = m * v;
        }
    }
    return vec4<f32>(m);
}
