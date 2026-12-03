// One level of the noise reduction with the working space: an
// edge-avoiding a-trous level, the 5x5 B3 spline with its taps u_step
// pixels apart, each tap's weight falling with its difference from the
// centre in standard deviations of the photo's own noise there. Spliced
// into develop/denoise_first_level.wgsl and develop/denoise_level.wgsl,
// which each define `fn loadTap(q: vec2<i32>) -> Tap`: the level's input at
// q, (Y, C1, C2, removed), and the image compared there, (Y, C1, C2). CPU
// reference: lopsy_core::denoise::level_pass, whose module notes give the
// maths.
struct Params {
    // Pixels between the kernel's taps.
    u_step: i32,
    // (Y, C1, C2) of working RGB to the layer's camera RGB (the model's
    // to_camera after the YCC inverse), column-major.
    u_cameraFromYcc: mat3x3<f32>,
    // Each colour's sample variance a * max(x, 0) + b.
    u_noiseA: vec3<f32>,
    u_noiseB: vec3<f32>,
    // Per source colour, the compared image's luminance and chroma
    // variance for a unit sample variance (the level's).
    u_lumaVariance: vec3<f32>,
    u_chromaVariance: vec3<f32>,
    // 1 / (2 tauL^2), 1 / (2 tauG^2) and 1 / (4 tauC^2).
    u_lumaFactor: f32,
    u_guardFactor: f32,
    u_chromaFactor: f32,
    // The share of this level's luminance detail taken (m_j).
    u_removal: f32,
    // The least a noise variance is taken to be.
    u_floor: f32,
    // Rec. 2020's luminance weights (the first level converts the
    // composite's RGB with them).
    u_luma: vec3<f32>,
    // 0 when the finish mixes in no chroma (Color 0): the chroma sums are
    // skipped and the centre's chroma passed on, which nothing reads.
    u_chromaOn: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

struct Tap {
    t: vec4<f32>,
    e: vec3<f32>,
}

// The B3 spline's taps, [1 4 6 4 1] / 16.
fn b3(d: i32) -> f32 {
    let a = abs(d);
    if (a == 0) {
        return 0.375;
    }
    if (a == 1) {
        return 0.25;
    }
    return 0.0625;
}

fn denoiseLevel(p: vec2<i32>, size: vec2<i32>) -> vec4<f32> {
    let centre = loadTap(p);
    let ep = centre.e;
    let cam = params.u_cameraFromYcc * ep;
    let sv = params.u_noiseA * max(cam, vec3<f32>(0.0)) + params.u_noiseB;
    let vy = max(dot(params.u_lumaVariance, sv), params.u_floor);
    let vc = max(dot(params.u_chromaVariance, sv), params.u_floor);
    let ky = params.u_lumaFactor / vy;
    let kg = params.u_guardFactor / vy;
    let kc = params.u_chromaFactor / vc;
    var accY = 0.0;
    var sumY = 0.0;
    var accC = vec2<f32>(0.0);
    var sumC = 0.0;
    let chroma = params.u_chromaOn > 0.5;
    if (!chroma) {
        accC = centre.t.yz;
        sumC = 1.0;
    }
    for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
            let q = clamp(p + params.u_step * vec2<i32>(dx, dy), vec2<i32>(0), size - 1);
            // The centre was read above; at an edge a clamped tap may land
            // on it too, and is read again then.
            var tap = centre;
            if (dx != 0 || dy != 0) {
                tap = loadTap(q);
            }
            let h = b3(dx) * b3(dy);
            let dY = tap.e.x - ep.x;
            let wY = h * exp(-(dY * dY) * ky);
            accY += wY * tap.t.x;
            sumY += wY;
            if (chroma) {
                let dC = tap.e.yz - ep.yz;
                let dC2 = dC.x * dC.x + dC.y * dC.y;
                let wC = h * exp(-(dY * dY) * kg - dC2 * kc);
                accC += wC * tap.t.yz;
                sumC += wC;
            }
        }
    }
    let y = accY / sumY;
    return vec4<f32>(y, accC / sumC, centre.t.w + params.u_removal * (centre.t.x - y));
}
