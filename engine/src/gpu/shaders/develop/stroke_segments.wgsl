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
//#include stroke_coverage

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let p = wholePoint(position.xy, params.u_region);
    let n = params.u_count;
    var most = 0.0;
    if (n <= 1) {
        most = segmentCoverage(params.u_points[0], params.u_points[0], params.u_feather, p);
    } else {
        for (var i = 0; i < 16; i++) {
            if (i + 1 >= n) {
                break;
            }
            most = max(most, segmentCoverage(params.u_points[i], params.u_points[i + 1], params.u_feather, p));
        }
    }
    return vec4<f32>(0.0, 0.0, 0.0, params.u_flow * most);
}
