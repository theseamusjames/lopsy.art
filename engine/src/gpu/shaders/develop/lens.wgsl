// The lens pass: the photo's layer resampled once through the lens
// correction (the file's warp or the manual distortion, each colour plane
// at its own place for the fringes, straighten and perspective in
// u_toSource) with the fall-off, the file's gain map (lens shading) and its
// radial curves as a gain (a file's tables of radius knots: a scale per
// plane and a gain, each sampled evenly in radius); where a projective
// u_toSource reduces the picture, each pixel is the mean of that at a few
// positions (the prefilter). lopsy_core::lens is the CPU reference
// (lens_reference, lens_pixel); every helper below is one of its
// functions, with the same order of operations. Change the two
// together.
//
// Positions are the whole picture's: the destination pixel is this
// fragment's own position plus the layer's integer origin, never an
// interpolated uv, and a source position is moved into this texture by
// subtracting the content's integer origin, which is exact. A tile made
// from its own window of the source therefore computes what the whole
// computes for the same pixel. On both backends a texture target's
// fragment position is its texel's centre counted from texel (0, 0)
// (WebGL counts gl_FragCoord up from the bottom, which is where a
// texture's row 0 is), as copy_exact.wgsl relies on.
struct Params {
    // Destination pixel (x, y, 1) → framed source pixel, before the lens:
    // a homography, straighten's turn undone and then the perspective (the
    // identity with neither). Column-major.
    u_toSource: mat3x3<f32>,
    // The rows of the 2×3 affines: framed source pixel → lens coordinates,
    // and back.
    u_toLensX: vec3<f32>,
    u_toLensY: vec3<f32>,
    u_fromLensX: vec3<f32>,
    u_fromLensY: vec3<f32>,
    // The whole framed source image, pixels.
    u_sourceSize: vec2<f32>,
    // 0: no warp, no manual distortion, no fringes: every plane is read at
    // the framed source pixel itself.
    u_geometry: i32,
    // 1: all three planes are read at one place (one sample, not three).
    u_samePlanes: i32,
    // 1: a gain other than 1 (a fall-off, a gain map or Vignetting);
    // without one an encoded value is not decoded and encoded again.
    u_gain: i32,
    // Manual Distortion's k and scale, and Vignetting's signed a.
    u_manual: vec3<f32>,
    // Each plane's scale in lens coordinates (Color fringes).
    u_planeScale: vec3<f32>,
    // The file's warp per plane: kr0..kr3, and kt0, kt1 in x and y.
    u_radial: array<vec4<f32>, 3>,
    u_tangential: array<vec4<f32>, 3>,
    // The file's fall-off: k0..k3, then k4 in x; all zeros without one.
    u_fileGain: array<vec4<f32>, 2>,
    // 1: the file's fall-off follows its warp (measured at Δm, not Δs).
    u_gainAfterWarp: i32,
    // 1: the layer holds sRGB-encoded values: decoded for the gain, encoded
    // again after it.
    u_encoded: i32,
    // The layer texture's document origin, in T's pixels.
    u_layerOrigin: vec2<i32>,
    // The framed source pixel of the content's texel (0, 0).
    u_sourceOrigin: vec2<i32>,
    // Where the content starts in u_tex (inside its one-texel transparent
    // border), and its size: every tap is clamped to the content.
    u_contentOrigin: vec2<i32>,
    u_contentSize: vec2<i32>,
    // 1: the file's gain map is applied; 0: u_gainMap is not read.
    u_gainMapOn: i32,
    // 1: it follows the warp (read at the corrected picture's position),
    // 0: it precedes it (read where each plane is on the sensor).
    u_gainMapAfterWarp: i32,
    // Its points, columns and rows.
    u_gridSize: vec2<i32>,
    // The rows of the 2×3 affine: framed source pixel → grid coordinates.
    u_toGridX: vec3<f32>,
    u_toGridY: vec3<f32>,
    // The file's radial curves (lens::CurvePass), sample i at lens radius
    // i / u_curveInvStep: rgb the R, G and B planes' scale, a the gain; 1
    // where a curve is absent.
    u_curve: array<vec4<f32>, 64>,
    u_curveInvStep: f32,
    // 1: each plane's position is scaled by its warp curve.
    u_curveWarp: i32,
    // 1: the gain curve multiplies the gain.
    u_curveGain: i32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
// The gain map: point (i, j) is texel (i, j), its red, green and blue gains
// divided by lens::GAIN_TEXEL_SCALE.
@group(0) @binding(2) var u_gainMap: texture_2d<f32>;

//#include working_space

// lens::apply_affine: m0·x + m1·y + m2 and m3·x + m4·y + m5, rows `x`, `y`.
fn applyAffine(x: vec3<f32>, y: vec3<f32>, p: vec2<f32>) -> vec2<f32> {
    return vec2<f32>(x.x * p.x + x.y * p.y + x.z, y.x * p.x + y.y * p.y + y.z);
}

// lens::length_squared.
fn lengthSquared(d: vec2<f32>) -> f32 {
    return d.x * d.x + d.y * d.y;
}

// lens::manual_distortion: Δ · (scale · (1 + k·|Δ|²)).
fn manualDistortion(d: vec2<f32>, k: f32, scale: f32) -> vec2<f32> {
    let s = scale * (1.0 + k * lengthSquared(d));
    return vec2<f32>(d.x * s, d.y * s);
}

// lens::warp_plane: where a plane at lens coordinates `d` is on the sensor
// (DNG WarpRectilinear's radial polynomial and tangential terms).
fn warpPlane(d: vec2<f32>, radial: vec4<f32>, tangential: vec2<f32>) -> vec2<f32> {
    let r2 = lengthSquared(d);
    let f = radial.x + r2 * (radial.y + r2 * (radial.z + r2 * radial.w));
    let xy2 = 2.0 * d.x * d.y;
    let tx = tangential.x * xy2 + tangential.y * (r2 + 2.0 * d.x * d.x);
    let ty = tangential.y * xy2 + tangential.x * (r2 + 2.0 * d.y * d.y);
    return vec2<f32>(d.x * f + tx, d.y * f + ty);
}

// lens::curve_value for all four columns at once, at radius `r`: with
// x = min(r·invStep, 63), i = min(floor(x), 62) and t = x − i, a + (b − a)·t,
// a and b samples i and i + 1.
fn curveAt(r: f32) -> vec4<f32> {
    let x = min(r * params.u_curveInvStep, 63.0);
    let i = min(floor(x), 62.0);
    let t = x - i;
    let a = params.u_curve[i32(i)];
    let b = params.u_curve[i32(i) + 1];
    return a + (b - a) * t;
}

// lens::file_gain: DNG FixVignetteRadial's gain at `r2`.
fn fileGain(r2: f32) -> f32 {
    let k = params.u_fileGain[0];
    return 1.0 + r2 * (k.x + r2 * (k.y + r2 * (k.z + r2 * (k.w + r2 * params.u_fileGain[1].x))));
}

// lens::manual_gain: (1 + |a|·r²)², or its inverse for a negative `a`.
fn manualGain(a: f32, r2: f32) -> f32 {
    let b = 1.0 + abs(a) * r2;
    let g = b * b;
    if (a >= 0.0) {
        return g;
    }
    return 1.0 / g;
}

// lens::grid_position: toGrid · pos, clamped to the grid, so that past its
// edge the edge's gains carry on.
fn gridPosition(pos: vec2<f32>) -> vec2<f32> {
    let g = applyAffine(params.u_toGridX, params.u_toGridY, pos);
    return clamp(g, vec2<f32>(0.0), vec2<f32>(params.u_gridSize - 1));
}

// One point of the gain map (exact: the scale is a power of two).
fn gainPoint(i: i32, j: i32) -> vec3<f32> {
    return textureLoad(u_gainMap, vec2<i32>(i, j), 0).rgb * 4.0;
}

// lens::sample_gain_map: bilinear between the four points round `g`,
// (a·(1 − tx) + b·tx)·(1 − ty) + (c·(1 − tx) + d·tx)·ty.
fn sampleGainMap(g: vec2<f32>) -> vec3<f32> {
    let f = floor(g);
    let t = g - f;
    let i0 = i32(f.x);
    let j0 = i32(f.y);
    let i1 = min(i0 + 1, params.u_gridSize.x - 1);
    let j1 = min(j0 + 1, params.u_gridSize.y - 1);
    let a = gainPoint(i0, j0);
    let b = gainPoint(i1, j0);
    let c = gainPoint(i0, j1);
    let d = gainPoint(i1, j1);
    let u = 1.0 - t;
    return (a * u.x + b * t.x) * u.y + (c * u.x + d * t.x) * t.y;
}

// The gain map's gains at a framed source position.
fn gainMapAt(pos: vec2<f32>) -> vec3<f32> {
    return sampleGainMap(gridPosition(pos));
}

// lens::catmull_rom_weights, in the same Horner form.
fn catmullRomWeights(t: f32) -> vec4<f32> {
    return vec4<f32>(
        t * (t * (-0.5 * t + 1.0) - 0.5),
        t * t * (1.5 * t - 2.5) + 1.0,
        t * (t * (-1.5 * t + 2.0) + 0.5),
        t * t * (0.5 * t - 0.5),
    );
}

// The content's texel (x, y), each clamped to the content (lens::clamp_tap).
fn texel(x: i32, y: i32) -> vec4<f32> {
    let at = clamp(vec2<i32>(x, y), vec2<i32>(0), params.u_contentSize - 1);
    return textureLoad(u_tex, at + params.u_contentOrigin, 0);
}

// One row of the 4×4 footprint: ((w0·a + w1·b) + w2·c) + w3·d.
fn footprintRow(x: i32, y: i32, w: vec4<f32>) -> vec4<f32> {
    return w.x * texel(x - 1, y) + w.y * texel(x, y) + w.z * texel(x + 1, y) + w.w * texel(x + 2, y);
}

// lens::sample_catmull_rom at `pos`, in the content's pixels (texel i's
// centre is i + 0.5): 16 texel reads, the rows then down, clamped per
// channel to the least and greatest of the nearest 2×2 (four of the 16) so
// it never rings past real values.
fn sampleCatmullRom(pos: vec2<f32>) -> vec4<f32> {
    let u = pos - 0.5;
    let f = floor(u);
    let wx = catmullRomWeights(u.x - f.x);
    let wy = catmullRomWeights(u.y - f.y);
    let ix = i32(f.x);
    let iy = i32(f.y);
    let a = texel(ix, iy);
    let b = texel(ix + 1, iy);
    let c = texel(ix, iy + 1);
    let d = texel(ix + 1, iy + 1);
    let row1 = wx.x * texel(ix - 1, iy) + wx.y * a + wx.z * b + wx.w * texel(ix + 2, iy);
    let row2 = wx.x * texel(ix - 1, iy + 1) + wx.y * c + wx.z * d + wx.w * texel(ix + 2, iy + 1);
    let sum = wy.x * footprintRow(ix, iy - 1, wx) + wy.y * row1 + wy.z * row2 + wy.w * footprintRow(ix, iy + 2, wx);
    return clamp(sum, min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}

// A framed source position sampled from this texture.
fn sampleAt(q: vec2<f32>) -> vec4<f32> {
    return sampleCatmullRom(q - vec2<f32>(params.u_sourceOrigin));
}

// One plane's value times its gain (lens_pixel's last step): the file's
// fall-off, Vignetting, then the gain map's `mapGain`, then the gain curve
// at the plane's sensor radius when there is one.
fn gained(v: f32, afterR2: f32, sensor: vec2<f32>, mapGain: f32) -> f32 {
    let sensorR2 = lengthSquared(sensor);
    let r2 = select(sensorR2, afterR2, params.u_gainAfterWarp != 0);
    var g = fileGain(r2) * manualGain(params.u_manual.z, sensorR2) * mapGain;
    if (params.u_curveGain != 0) {
        g = g * curveAt(sqrt(sensorR2)).w;
    }
    if (params.u_encoded != 0) {
        return srgbEncodeExt(srgbDecodeExt(v) * g);
    }
    return v * g;
}

// lens::SPREAD_MIN, SPREAD_MAX, SPREAD_GAIN and THIRD (1/3 as f32).
const SPREAD_MIN: f32 = 0.00390625;
const SPREAD_MAX: f32 = 1.25;
const SPREAD_GAIN: f32 = 1.2;
const THIRD: f32 = 0.33333334;

// lens::prefilter_step: the step between an axis's three positions, from
// the source pixels one destination pixel moves along it; 0 for one.
fn prefilterStep(j: vec2<f32>) -> f32 {
    let e = lengthSquared(j) - 1.0;
    if (!(e > 0.0)) {
        return 0.0;
    }
    let s = SPREAD_GAIN * sqrt(e);
    if (!(s >= SPREAD_MIN)) {
        return 0.0;
    }
    return min(s, SPREAD_MAX) * THIRD;
}

// lens::prefilter_steps: along x and y at `p`, from the Jacobian of
// u_toSource there; (0, 0) for an affine u_toSource and behind the horizon.
fn prefilterSteps(p: vec2<f32>) -> vec2<f32> {
    let m = params.u_toSource;
    if (m[0].z == 0.0 && m[1].z == 0.0) {
        return vec2<f32>(0.0);
    }
    let hz = m[0].z * p.x + m[1].z * p.y + m[2].z;
    if (!(hz > 0.0)) {
        return vec2<f32>(0.0);
    }
    let hx = m[0].x * p.x + m[1].x * p.y + m[2].x;
    let hy = m[0].y * p.x + m[1].y * p.y + m[2].y;
    let pf = vec2<f32>(hx / hz, hy / hz);
    let jx = vec2<f32>((m[0].x - pf.x * m[0].z) / hz, (m[0].y - pf.y * m[0].z) / hz);
    let jy = vec2<f32>((m[1].x - pf.x * m[1].z) / hz, (m[1].y - pf.y * m[1].z) / hz);
    return vec2<f32>(prefilterStep(jx), prefilterStep(jy));
}

// lens::lens_pixel: one position at the pixel's centre when there is no
// step (an affine u_toSource always), else the mean of a grid of three
// positions along each axis with a step (one along one without), each the
// whole pass of lensPoint, premultiplied by alpha (a position outside the
// frame or behind the horizon has alpha 0).
@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let p = floor(position.xy) + 0.5 + vec2<f32>(params.u_layerOrigin);
    // An affine u_toSource takes its one position before any of the
    // prefilter's arithmetic: kept apart like this the compiler makes the
    // code it made before the prefilter (bit for bit on the GPU the tests
    // were written on; sharing the homography's terms with prefilterSteps
    // let it fuse them differently).
    if (params.u_toSource[0].z == 0.0 && params.u_toSource[1].z == 0.0) {
        return lensPoint(p);
    }
    let step = prefilterSteps(p);
    if (step.x == 0.0 && step.y == 0.0) {
        return lensPoint(p);
    }
    let nx = select(1, 3, step.x > 0.0);
    let ny = select(1, 3, step.y > 0.0);
    var sum = vec3<f32>(0.0);
    var alpha = 0.0;
    for (var j: i32 = 0; j < ny; j++) {
        let y = p.y + f32(j - (ny - 1) / 2) * step.y;
        for (var i: i32 = 0; i < nx; i++) {
            let x = p.x + f32(i - (nx - 1) / 2) * step.x;
            let v = lensPoint(vec2<f32>(x, y));
            sum = vec3<f32>(sum.x + v.r * v.a, sum.y + v.g * v.a, sum.z + v.b * v.a);
            alpha = alpha + v.a;
        }
    }
    if (!(alpha > 0.0)) {
        return vec4<f32>(0.0);
    }
    return vec4<f32>(sum.x / alpha, sum.y / alpha, sum.z / alpha, alpha / f32(nx * ny));
}

// lens::lens_point_observed: the pass at one destination position `p`.
fn lensPoint(p: vec2<f32>) -> vec4<f32> {
    // lens::apply_homography: each row summed left to right, then divided;
    // nothing behind the horizon.
    let m = params.u_toSource;
    let hz = m[0].z * p.x + m[1].z * p.y + m[2].z;
    if (!(hz > 0.0)) {
        return vec4<f32>(0.0);
    }
    let hx = m[0].x * p.x + m[1].x * p.y + m[2].x;
    let hy = m[0].y * p.x + m[1].y * p.y + m[2].y;
    let pf = vec2<f32>(hx / hz, hy / hz);
    let size = params.u_sourceSize;
    if (!(pf.x >= 0.0 && pf.x <= size.x && pf.y >= 0.0 && pf.y <= size.y)) {
        return vec4<f32>(0.0);
    }

    // lens::positions.
    let d = applyAffine(params.u_toLensX, params.u_toLensY, pf);
    var qR = pf;
    var qG = pf;
    var qB = pf;
    var dm = d;
    var sR = d;
    var sG = d;
    var sB = d;
    if (params.u_geometry != 0) {
        dm = manualDistortion(d, params.u_manual.x, params.u_manual.y);
        let scale = params.u_planeScale;
        sR = warpPlane(vec2<f32>(dm.x * scale.x, dm.y * scale.x), params.u_radial[0], params.u_tangential[0].xy);
        sG = warpPlane(vec2<f32>(dm.x * scale.y, dm.y * scale.y), params.u_radial[1], params.u_tangential[1].xy);
        sB = warpPlane(vec2<f32>(dm.x * scale.z, dm.y * scale.z), params.u_radial[2], params.u_tangential[2].xy);
        if (params.u_curveWarp != 0) {
            // Each plane's warp curve at the scaled plane's own radius.
            let dR = vec2<f32>(dm.x * scale.x, dm.y * scale.x);
            let dG = vec2<f32>(dm.x * scale.y, dm.y * scale.y);
            let dB = vec2<f32>(dm.x * scale.z, dm.y * scale.z);
            let cR = curveAt(sqrt(lengthSquared(dR))).x;
            let cG = curveAt(sqrt(lengthSquared(dG))).y;
            let cB = curveAt(sqrt(lengthSquared(dB))).z;
            sR = vec2<f32>(sR.x * cR, sR.y * cR);
            sG = vec2<f32>(sG.x * cG, sG.y * cG);
            sB = vec2<f32>(sB.x * cB, sB.y * cB);
        }
        qR = applyAffine(params.u_fromLensX, params.u_fromLensY, sR);
        qG = applyAffine(params.u_fromLensX, params.u_fromLensY, sG);
        qB = applyAffine(params.u_fromLensX, params.u_fromLensY, sB);
    }

    // One sample when the planes share their place, else one per plane;
    // alpha is the green plane's.
    let green = sampleAt(qG);
    var red = green.r;
    var blue = green.b;
    if (params.u_samePlanes == 0) {
        red = sampleAt(qR).r;
        blue = sampleAt(qB).b;
    }
    if (params.u_gain == 0) {
        return vec4<f32>(red, green.g, blue, green.a);
    }
    // lens::gain_map_gains: at the corrected position after the warp, else
    // at each plane's own (once when they share it).
    var mapGain = vec3<f32>(1.0);
    if (params.u_gainMapOn != 0) {
        if (params.u_gainMapAfterWarp != 0) {
            var corrected = pf;
            if (params.u_geometry != 0) {
                corrected = applyAffine(params.u_fromLensX, params.u_fromLensY, dm);
            }
            mapGain = gainMapAt(corrected);
        } else if (params.u_samePlanes != 0) {
            mapGain = gainMapAt(qG);
        } else {
            let g = gainMapAt(qG);
            mapGain = vec3<f32>(gainMapAt(qR).r, g.g, gainMapAt(qB).b);
        }
    }
    let afterR2 = lengthSquared(dm);
    return vec4<f32>(gained(red, afterR2, sR, mapGain.r), gained(green.g, afterR2, sG, mapGain.g), gained(blue, afterR2, sB, mapGain.b), green.a);
}
