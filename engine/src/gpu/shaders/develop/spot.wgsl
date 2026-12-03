// One spot fix (engine/src/develop/spots.rs), drawn over its bounds with
// Blend::OverKeepAlpha onto the composite: rgb is the value the spot puts
// there, alpha its share. Every value is read from u_tex, the image before
// any spot, one texel at a time. The maths is lopsy_core::spots, the CPU
// reference; change the two together. Positions are whole-document pixels
// and each pixel is evaluated at its place in the whole
// (include/region.wgsl), reads clamped to the whole picture, so a tile with
// the spots' reach round it is the whole's.
struct Params {
    // The shape's centre line: (x, y) pairs, two points a vec4; one point is a circle's centre.
    u_points: array<vec4<f32>, 32>,
    // The heal's boundary samples, at pixel centres: (x, y) pairs, two a vec4.
    u_samples: array<vec4<f32>, 64>,
    u_count: i32,
    u_sampleCount: i32,
    // 1 heal, 0 clone; 2 draws the heal's differences instead: texel k of
    // its row is sample k's value less its source's (spots.rs, `apply`).
    u_heal: i32,
    // The heal's row of differences in u_diffs.
    u_diffRow: i32,
    u_radius: f32,
    // Where the soft edge starts (lopsy_core::spots::Spot::inner_edge).
    u_inner: f32,
    u_opacity: f32,
    // A brushed shape's window (lopsy_core::spots::Spot::window): samples fade to 0 that far away; 0 for none.
    u_window: f32,
    // The source's offset, whole pixels.
    u_offset: vec2<f32>,
    // Where the document lies in a larger picture (include/region.wgsl).
    u_region: vec4<f32>,
    // The whole picture's width and height, then the document's.
    u_sizes: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
// Each heal's differences at its samples, a row a heal (drawn with u_heal 2).
@group(0) @binding(2) var u_diffs: texture_2d<f32>;

//#include region

fn smoothstepEdge(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

// lopsy_core::spots::segment_distance.
fn segmentDistance(a: vec2<f32>, b: vec2<f32>, p: vec2<f32>) -> f32 {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len2 = dx * dx + dy * dy;
    let qx = p.x - a.x;
    let qy = p.y - a.y;
    var t = 0.0;
    if (len2 > 0.0) {
        t = clamp((qx * dx + qy * dy) / len2, 0.0, 1.0);
    }
    let ex = qx - t * dx;
    let ey = qy - t * dy;
    return sqrt(ex * ex + ey * ey);
}

// The pixel at whole point `p`, clamped to the whole picture, then to the document.
fn readAt(p: vec2<f32>) -> vec4<f32> {
    let w = clamp(floor(p), vec2<f32>(0.0), params.u_sizes.xy - vec2<f32>(1.0));
    var origin = vec2<f32>(0.0);
    if (params.u_region.z > 0.0) {
        origin = params.u_region.xy;
    }
    let l = clamp(w - origin, vec2<f32>(0.0), params.u_sizes.zw - vec2<f32>(1.0));
    return textureLoad(u_tex, vec2<i32>(l), 0);
}

// Point `i` of pairs packed two a vec4.
fn pairAt(v: vec4<f32>, i: i32) -> vec2<f32> {
    if (i % 2 == 0) {
        return v.xy;
    }
    return v.zw;
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    if (params.u_heal == 2) {
        let k = i32(position.x);
        let b = pairAt(params.u_samples[k / 2], k);
        return vec4<f32>(readAt(b).rgb - readAt(b + params.u_offset).rgb, 1.0);
    }
    let p = wholePoint(position.xy, params.u_region);
    let n = params.u_count;
    let first = pairAt(params.u_points[0], 0);
    var d = segmentDistance(first, first, p);
    for (var i = 0; i < 63; i++) {
        if (i + 1 >= n) {
            break;
        }
        d = min(d, segmentDistance(pairAt(params.u_points[i / 2], i), pairAt(params.u_points[(i + 1) / 2], i + 1), p));
    }
    let alpha = params.u_opacity * (1.0 - smoothstepEdge(params.u_inner, params.u_radius, d));
    if (alpha <= 0.0) {
        return vec4<f32>(0.0);
    }
    let o = params.u_offset;
    var value = readAt(p + o).rgb;
    if (params.u_heal == 1) {
        var num = vec3<f32>(0.0);
        var den = 0.0;
        for (var k = 0; k < 128; k++) {
            if (k >= params.u_sampleCount) {
                break;
            }
            let b = pairAt(params.u_samples[k / 2], k);
            let dx = p.x - b.x;
            let dy = p.y - b.y;
            let d2 = dx * dx + dy * dy;
            var w = 1.0 / (d2 + 0.25);
            if (params.u_window > 0.0) {
                let fade = max(1.0 - sqrt(d2) / params.u_window, 0.0);
                w = w * fade * fade;
                if (w <= 0.0) {
                    continue;
                }
            }
            num += w * textureLoad(u_diffs, vec2<i32>(k, params.u_diffRow), 0).rgb;
            den += w;
        }
        if (den > 0.0) {
            value += num / den;
        }
    }
    return vec4<f32>(value, alpha);
}
