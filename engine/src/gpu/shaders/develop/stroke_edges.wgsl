// One stroke that follows edges, up to 16 of its segments a draw (17
// points), for the brush raster (engine/src/develop/strokes.rs): as
// develop/stroke_segments.wgsl, each segment's coverage multiplied by how
// alike the pixel and the brush's centre on that segment are on the mask's
// guide (u_guide, develop/mask_guide.wgsl: OkLab of the reference, the
// mean of 3 × 3 texels), then flow times the largest, drawn with
// Blend::Max into the alpha channel. The maths is
// lopsy_core::mask::strokes::coverage_following, the CPU reference; change
// the two together. Points are in whole-document pixels and each pixel is
// evaluated at its place in the whole (include/region.wgsl), so a tile
// whose apron holds the brush's radius rasters as the whole does.
struct Params {
    // (x, y, radius, 0) of up to 17 consecutive points of the stroke.
    u_points: array<vec4<f32>, 17>,
    // Points in this draw: 1 is a dot, n draws n − 1 segments.
    u_count: i32,
    u_feather: f32,
    u_flow: f32,
    // Where the document lies in a larger picture (include/region.wgsl).
    u_region: vec4<f32>,
    // lopsy_core::mask::strokes::EDGE_TOLERANCE and EDGE_SOFT.
    u_tolerance: f32,
    u_soft: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_guide: texture_2d<f32>;

//#include region
//#include stroke_coverage
//#include mask_guide

// The guide at whole-picture pixel `whole`, clamped to the document as the
// reference clamps a pixel off it.
fn guideAtWhole(whole: vec2<f32>) -> vec3<f32> {
    var origin = vec2<i32>(0);
    if (params.u_region.z > 0.0) {
        origin = vec2<i32>(params.u_region.xy);
    }
    let size = vec2<i32>(textureDimensions(u_guide, 0));
    let texel = clamp(vec2<i32>(floor(whole)) - origin, vec2<i32>(0), size - vec2<i32>(1));
    return guideLab(textureLoad(u_guide, texel, 0));
}

// lopsy_core::mask::strokes::edge_likeness.
fn likeness(p: vec3<f32>, c: vec3<f32>) -> f32 {
    let d0 = p.x - c.x;
    let d1 = p.y - c.y;
    let d2 = p.z - c.z;
    let d = sqrt(d0 * d0 + d1 * d1 + d2 * d2);
    return 1.0 - smoothstepCov(params.u_tolerance, params.u_tolerance + params.u_soft, d);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let p = wholePoint(position.xy, params.u_region);
    let n = params.u_count;
    let here = guideAtWhole(p);
    var most = 0.0;
    for (var i = 0; i < 16; i++) {
        var a = params.u_points[0];
        var b = params.u_points[0];
        if (n > 1) {
            if (i + 1 >= n) {
                break;
            }
            a = params.u_points[i];
            b = params.u_points[i + 1];
        } else if (i > 0) {
            break;
        }
        let cov = segmentCoverage(a, b, params.u_feather, p);
        // A segment that covers no more than the most so far cannot add to it.
        if (cov > most) {
            most = max(most, cov * likeness(here, guideAtWhole(segmentCentre(a, b, p))));
        }
    }
    return vec4<f32>(0.0, 0.0, 0.0, params.u_flow * most);
}
