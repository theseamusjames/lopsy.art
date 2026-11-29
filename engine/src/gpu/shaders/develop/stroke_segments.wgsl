// One stroke's coverage, up to 16 of its segments a draw (17 points), for
// the brush raster (engine/src/develop/strokes.rs): flow times the largest
// segment coverage, drawn with Blend::Max into the alpha channel. The
// maths is lopsy_core::mask::strokes, the CPU reference; change the two
// together. Points are in whole-document pixels and each pixel is
// evaluated at its place in the whole (include/region.wgsl), so a tile's
// raster is the whole's.
struct Params {
    // (x, y, radius, 0) of up to 17 consecutive points of the stroke.
    u_points: array<vec4<f32>, 17>,
    // Points in this draw: 1 is a dot, n draws n − 1 segments.
    u_count: i32,
    u_feather: f32,
    u_flow: f32,
    // Where the document lies in a larger picture (include/region.wgsl).
    u_region: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;

//#include region

fn smoothstepCov(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

// lopsy_core::mask::strokes::segment_coverage.
fn segmentCoverage(a: vec4<f32>, b: vec4<f32>, feather: f32, p: vec2<f32>) -> f32 {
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
    let d = sqrt(ex * ex + ey * ey);
    let r = max(a.z + t * (b.z - a.z), 0.5);
    let f = max(feather, min(1.5 / r, 1.0));
    return 1.0 - smoothstepCov(1.0 - f, 1.0, d / r);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let p = wholePoint(position.xy, params.u_region);
    var points = params.u_points;
    let n = params.u_count;
    var most = 0.0;
    if (n <= 1) {
        most = segmentCoverage(points[0], points[0], params.u_feather, p);
    } else {
        for (var i = 0; i < 16; i++) {
            if (i + 1 >= n) {
                break;
            }
            most = max(most, segmentCoverage(points[i], points[i + 1], params.u_feather, p));
        }
    }
    return vec4<f32>(0.0, 0.0, 0.0, params.u_flow * most);
}
