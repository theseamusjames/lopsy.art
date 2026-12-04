// A composed area's mask (engine/src/develop/masks.rs): its components'
// values combined in order, before the area's invert and amount, drawn into
// the area's channel of its mask texture by a write mask. The maths is
// lopsy_core::mask, the CPU reference; change the two together. Ranges are
// measured on the reference: u_tex, the composite at stage 1, decoded to
// linear Rec. 2020 as the photo was shot. Brushes read the atlas the brush
// raster drew (one brush per channel, R, G, B). A smoothed range reads its
// first pass (develop/mask_refine.wgsl, across the row) from its slot of
// u_rangesA (slots 0..3) or u_rangesB (4..7) and takes the second, down the
// column, here, both weighed on the guide (u_guide, develop/mask_guide.wgsl;
// lopsy_core::mask::smooth_range). Every position is the pixel's place in
// the whole (include/region.wgsl), so a tile's mask is the whole's.
struct Params {
    // Up to 8 components, three vectors each: their 12 floats
    // (lopsy_core::mask), (kind, op, f2, f3), (f4..f7), (f8..f11), except
    // that a brush's f2 is its channel of the atlas and a range's f10 and
    // f11 are its smoothing's slot and taps (0 taps: not smoothed).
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
@group(0) @binding(3) var u_guide: texture_2d<f32>;
@group(0) @binding(4) var u_rangesA: texture_2d<f32>;
@group(0) @binding(5) var u_rangesB: texture_2d<f32>;

//#include region
//#include working_space
//#include mask_range
//#include mask_guide

// A smoothed range's first pass at `texel`, from its slot.
fn firstPass(slot: i32, texel: vec2<i32>) -> f32 {
    var h = vec4<f32>(0.0);
    if (slot < 4) {
        h = textureLoad(u_rangesA, texel, 0);
    } else {
        h = textureLoad(u_rangesB, texel, 0);
    }
    return h[slot % 4];
}

// A smoothed range's second pass at `texel`: its first pass down the
// column, weighed on the guide; c2 = (σ, ρ, slot, taps).
fn smoothedRange(c2: vec4<f32>, texel: vec2<i32>) -> f32 {
    let taps = i32(c2.w);
    let slot = i32(c2.z);
    let size = vec2<i32>(textureDimensions(u_guide, 0));
    let p = guideLab(textureLoad(u_guide, texel, 0));
    var sum = 0.0;
    var total = 0.0;
    for (var k = -taps; k <= taps; k++) {
        let q = clamp(texel + vec2<i32>(0, k), vec2<i32>(0), size - vec2<i32>(1));
        let w = smoothingWeight(k, guideLab(textureLoad(u_guide, q, 0)), p, c2.x, c2.y);
        sum = sum + w * firstPass(slot, q);
        total = total + w;
    }
    return sum / total;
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

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let texel = vec2<i32>(position.xy);
    let p = wholePoint(position.xy, params.u_region);
    var hasRef = false;
    var lab = vec3<f32>(0.0);
    var m = 0.0;
    for (var i = 0; i < 8; i++) {
        if (i >= params.u_count) {
            break;
        }
        let c0 = params.u_components[i * 3];
        let c1 = params.u_components[i * 3 + 1];
        let c2 = params.u_components[i * 3 + 2];
        let kind = c0.x;
        var v = 0.0;
        if (kind == 0.0) {
            v = linearValue(c0, c1, p);
        } else if (kind == 1.0) {
            v = radialValue(c0, c1, p);
        } else if (kind == 2.0) {
            var brush = textureLoad(u_atlas, texel, 0);
            v = brush[i32(c0.z)];
            // A last stroke left unfolded (develop::masks, raster_brushes):
            // its coverage is in alpha, folded here as the raster folds,
            // c' = value * s + c * (1 - s).
            if (c0.w > 0.0) {
                v = mix(v, select(1.0, 0.0, c0.w > 1.5), brush.a);
            }
        } else if (c2.w > 0.0) {
            v = smoothedRange(c2, texel);
        } else {
            if (!hasRef) {
                lab = referenceLab(texel);
                hasRef = true;
            }
            v = rangeValue(c0, c1, lab);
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
