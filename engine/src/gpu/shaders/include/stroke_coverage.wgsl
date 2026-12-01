// One stroke segment's coverage (lopsy_core::mask::strokes), for the brush
// raster's shaders (develop/stroke_segments.wgsl, develop/stroke_edges.wgsl).
// Points are (x, y, radius, 0) in whole-document pixels.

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

// lopsy_core::mask::strokes::segment_centre: the brush's centre on the
// segment where it measures point p.
fn segmentCentre(a: vec4<f32>, b: vec4<f32>, p: vec2<f32>) -> vec2<f32> {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len2 = dx * dx + dy * dy;
    var t = 0.0;
    if (len2 > 0.0) {
        t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0.0, 1.0);
    }
    return vec2<f32>(a.x + t * dx, a.y + t * dy);
}
