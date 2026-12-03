// Finish for the develop view: a shaped vignette and film grain. The maths
// is documented in lopsy_core::finish, the CPU reference; change the two
// together.
struct Params {
    // Linear Rec. 2020 to the display encoding's sRGB primaries and back,
    // for u_space 1.
    u_toDisplay: mat3x3<f32>,
    u_fromDisplay: mat3x3<f32>,
    // Vignette: amount, size, roundness, feather (recipe units).
    u_vignette: vec4<f32>,
    // Grain: amount, size, roughness, and the grain scale (document pixels
    // per pixel of the frame grain is sized on).
    u_grain: vec4<f32>,
    // Document width and height in pixels.
    u_docSize: vec2<f32>,
    u_seed: u32,
    // Where the document lies in a larger picture (include/region.wgsl):
    // the vignette is the whole picture's, the grain at the whole's pixels.
    u_region: vec4<f32>,
    // 0: sRGB-encoded values in and out, negatives clamped to 0. 1 (the
    // working space): rendered linear Rec. 2020 in and out, the vignette
    // and grain worked in the display encoding (sRGB primaries, the
    // extended sRGB curve) between, negatives kept
    // (lopsy_core::finish::finish_working_reference).
    u_space: i32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;

//#include region
//#include lattice_hash
//#include working_space

fn smoothstep1(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn vignetteMask(p: vec2<f32>, size: vec2<f32>) -> f32 {
    let half = 0.5 * size;
    var u = (p.x - half.x) / half.x;
    var v = (p.y - half.y) / half.y;
    let round = max(params.u_vignette.z / 100.0, 0.0);
    let halfMin = min(half.x, half.y);
    u = u + round * ((p.x - half.x) / halfMin - u);
    v = v + round * ((p.y - half.y) / halfMin - v);
    let n = 2.0 + 6.0 * max(-params.u_vignette.z / 100.0, 0.0);
    let d = pow(pow(abs(u), n) + pow(abs(v), n), 1.0 / n) / pow(2.0, 1.0 / n);
    let mid = 0.25 + 0.95 * params.u_vignette.y / 100.0;
    let width = 0.05 + 0.95 * params.u_vignette.w / 100.0;
    return smoothstep1(mid - 0.5 * width, mid + 0.5 * width, d);
}

// lopsy_core::finish::GRAIN_EVEN, LATTICE_SEED_STEP and GRAIN_PREVIEW_GAIN.
const GRAIN_EVEN: f32 = 26.0 / f32(35.0);
const LATTICE_SEED_STEP: u32 = 0x632be5abu;
const GRAIN_PREVIEW_GAIN: f32 = 1.2;

// Noise on a lattice of cells `n` pixels wide, as strong at every pixel
// (lopsy_core::finish::lattice_noise).
fn latticeNoise(px: u32, py: u32, n: u32, seed: u32) -> f32 {
    if (n <= 1u) {
        return GRAIN_EVEN * (lattice_hash_u32(px, py, seed) - 0.5);
    }
    let ix = px / n;
    let iy = py / n;
    let fx = smoothstep1(0.0, 1.0, (f32(px - ix * n) + 0.5) / f32(n));
    let fy = smoothstep1(0.0, 1.0, (f32(py - iy * n) + 0.5) / f32(n));
    let n00 = lattice_hash_u32(ix, iy, seed) - 0.5;
    let n10 = lattice_hash_u32(ix + 1u, iy, seed) - 0.5;
    let n01 = lattice_hash_u32(ix, iy + 1u, seed) - 0.5;
    let n11 = lattice_hash_u32(ix + 1u, iy + 1u, seed) - 0.5;
    let top = n00 + fx * (n10 - n00);
    let bottom = n01 + fx * (n11 - n01);
    let spread = (fx * fx + (1.0 - fx) * (1.0 - fx)) * (fy * fy + (1.0 - fy) * (1.0 - fy));
    return GRAIN_EVEN * (top + fy * (bottom - top)) / sqrt(spread);
}

// The lower of the two lattices an octave of cell `cell` is mixed from,
// and the two weights (lopsy_core::finish::lattice_mix).
fn latticeMix(cell: f32) -> vec3<f32> {
    let c = max(cell, 1.0);
    let lower = floor(c);
    let t = c - lower;
    let norm = sqrt((1.0 - t) * (1.0 - t) + t * t);
    return vec3<f32>(lower, (1.0 - t) / norm, t / norm);
}

fn grainOctave(px: u32, py: u32, cell: f32, seed: u32) -> f32 {
    let lat = latticeMix(cell);
    let lower = u32(lat.x);
    let a = latticeNoise(px, py, lower, seed + lower * LATTICE_SEED_STEP);
    if (lat.z <= 0.0) {
        return a;
    }
    let b = latticeNoise(px, py, lower + 1u, seed + (lower + 1u) * LATTICE_SEED_STEP);
    return lat.y * a + lat.z * b;
}

fn downscaleKeeps(n: u32, scale: f32) -> f32 {
    if (n <= 1u) {
        return scale;
    }
    let cells = scale * f32(n) * GRAIN_PREVIEW_GAIN;
    return cells / sqrt(cells * cells + 1.0);
}

// An octave at a scale under 1: the reference frame's as a downscale shows it
// (lopsy_core::finish::working_octave).
fn workingOctave(px: u32, py: u32, cell: f32, scale: f32, seed: u32) -> f32 {
    let lat = latticeMix(cell);
    let lower = u32(lat.x);
    let a = lat.y * downscaleKeeps(lower, scale);
    let b = lat.z * downscaleKeeps(lower + 1u, scale);
    return sqrt(a * a + b * b) * grainOctave(px, py, cell * scale, seed);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let src = textureLoad(u_tex, vec2<i32>(position.xy), 0);
    var c = src.rgb;
    if (params.u_space == 1) {
        let m = params.u_toDisplay * c;
        c = vec3<f32>(srgbEncodeExt(m.r), srgbEncodeExt(m.g), srgbEncodeExt(m.b));
    }
    let p = wholePoint(position.xy, params.u_region);
    var docSize = params.u_docSize;
    if (params.u_region.z > 0.0) {
        docSize = params.u_region.zw;
    }
    let a = params.u_vignette.x / 100.0;
    if (a != 0.0) {
        let k = vignetteMask(p, docSize);
        if (a < 0.0) {
            c = c * (1.0 + a * k);
        } else {
            c = c + a * k * (vec3<f32>(1.0) - c);
        }
    }
    let grain = params.u_grain.x;
    if (grain != 0.0) {
        let y = dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
        let mid = 0.3 + 0.7 * clamp(4.0 * y * (1.0 - y), 0.0, 1.0);
        let scale = params.u_grain.w;
        // lopsy_core::finish::grain_cell.
        let size = params.u_grain.y / 100.0;
        let cell = 1.0 + 3.0 * size + 3.0 * size * size;
        let r = params.u_grain.z / 100.0;
        let px = u32(max(floor(p.x), 0.0));
        let py = u32(max(floor(p.y), 0.0));
        let fineSeed = params.u_seed ^ 0x9E3779B9u;
        var n = 0.0;
        if (scale >= 1.0) {
            let coarse = grainOctave(px, py, cell * scale, params.u_seed);
            let fine = grainOctave(px, py, 0.5 * cell * scale, fineSeed);
            n = coarse + r * (fine - coarse);
        } else {
            let coarse = workingOctave(px, py, cell, scale, params.u_seed);
            let fine = workingOctave(px, py, 0.5 * cell, scale, fineSeed);
            n = (1.0 - r) * coarse + r * fine;
        }
        c = c + vec3<f32>(0.24 * grain / 100.0 * mid * n);
    }
    if (params.u_space == 1) {
        let lin = vec3<f32>(srgbDecodeExt(c.r), srgbDecodeExt(c.g), srgbDecodeExt(c.b));
        return vec4<f32>(params.u_fromDisplay * lin, src.a);
    }
    return vec4<f32>(max(c, vec3<f32>(0.0)), src.a);
}
