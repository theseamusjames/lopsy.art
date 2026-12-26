// Shared by the three brush dab shaders: the uniforms, the per-dab jitter
// hash and the stamp helpers. Each shader adds its own `computeDab` and
// ends with `//#include brush_dab_footer`.
struct Params {
    u_brushColor: vec4<f32>,
    u_opacity: f32,
    u_flow: f32,
    u_hardness: f32,
    u_center: vec2<f32>,
    u_size: f32,
    u_texSize: vec2<f32>,
    u_hasSelection: i32,
    u_docSize: vec2<f32>,
    u_layerOffset: vec2<f32>,
    u_angle: f32,
    u_dabTransform: mat2x2<f32>,
    u_tipAspect: vec2<f32>,
    u_sizeJitter: f32,
    u_angleJitter: f32,
    u_opacityJitter: f32,
    u_hasBrushTexture: i32,
    u_textureScale: f32,
    u_textureBlendMode: i32,
    u_brushTextureSize: vec2<f32>,
    u_strokeOrigin: vec2<f32>,
    u_textureRotation: f32,
    u_height: vec4<f32>,
    u_strokePlace: vec2<f32>,
    u_strength: f32,
    u_dry: vec4<f32>,
    u_fullSize: f32,
    u_lifts: f32,
    u_tipWarp: vec4<f32>,
    u_dryLook: vec2<f32>,
    u_isFine: i32,
    u_edgeVariation: f32,
    u_streakiness: f32,
    u_hasOwnHeights: i32,
    u_relief: vec3<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_selectionMask: texture_2d<f32>;
@group(0) @binding(2) var u_selectionMask_sampler: sampler;
@group(0) @binding(3) var u_brushTip: texture_2d<f32>;
@group(0) @binding(4) var u_brushTip_sampler: sampler;
@group(0) @binding(5) var u_brushTexture: texture_2d<f32>;
@group(0) @binding(6) var u_brushTexture_sampler: sampler;

fn dabHash(center: vec2<f32>, seed: f32) -> f32 {
    return fract(sin(dot(center + seed, vec2<f32>(12.9898, 78.233))) * 43758.5453);
}

// Compute rotated + aspect-corrected UV for tip-based brushes.
// Returns UV in [0,1] range. Caller must discard if out of bounds.
fn computeTipUV(fragPos: vec2<f32>, center: vec2<f32>, jSize: f32, jAngle: f32) -> vec2<f32> {
    var tipUV = (params.u_dabTransform * (fragPos - center)) / jSize;
    let ca = cos(jAngle);
    let sa = sin(jAngle);
    tipUV = mat2x2<f32>(ca, sa, -sa, ca) * tipUV;
    tipUV /= params.u_tipAspect;
    // This stroke's own tip: turned over or not, and its hairs moved across it
    // between its two sides, which stay where they are.
    if (params.u_tipWarp.x != 0.0) {
        let y = clamp(tipUV.y, -0.5, 0.5);
        let moved = params.u_tipWarp.y * (0.25 - y * y) + params.u_tipWarp.z * sin(6.2831853 * y);
        tipUV.y = (tipUV.y + moved) * params.u_tipWarp.x;
    }
    // Its two ends along the stroke, each drawn in by a different length from
    // hair to hair: where the brush is set down and where it lifts.
    if (params.u_edgeVariation > 0.0) {
        let end = select(0.0, 40.0, tipUV.x > 0.0) + params.u_strokePlace.x * 71.0;
        let place = vec2<f32>(tipUV.y, params.u_strokePlace.y * 53.0);
        let hair = 0.6 * latticeNoise(vec2<f32>(place.x * 7.0 + end, place.y)) + 0.4 * latticeNoise(vec2<f32>(place.x * 23.0 + end, place.y + 9.0));
        tipUV.x /= 1.0 - DRAWN_IN * params.u_edgeVariation * hair;
    }
    return tipUV + 0.5;
}

// The most a hair is drawn in, as a share of half the tip.
const DRAWN_IN: f32 = 0.45;

fn tipUVOutOfBounds(tipUV: vec2<f32>) -> bool {
    return tipUV.x < 0.0 || tipUV.x > 1.0 || tipUV.y < 0.0 || tipUV.y > 1.0;
}

// The tip is read after the dab's bounds test, so it names its level.
fn sampleTipWithHardness(tipUV: vec2<f32>) -> f32 {
    let tip = textureSampleLevel(u_brushTip, u_brushTip_sampler, tipUV, 0.0);
    let sharp = tip.r;
    let glow = tip.g;
    let softness = (1.0 - params.u_hardness) * 1.5;
    return sharp * max(1.0 - glow * softness, 0.0);
}

// Below this size a fine tip is averaged over each pixel instead of read once.
const FINE_TIP: f32 = 32.0;

// A height the paint of a small fine dab is cut by at each place in the pixel,
// before the mean is taken: the other way about an edge would be sharp again. The
// paper's height there (less than 0: none), and how hard the dab is pressed.
var<private> cutBy: vec2<f32> = vec2<f32>(-1.0, 0.0);

fn cutByHeight(coverage: f32) -> f32 {
    let softness = params.u_height.y;
    let level = mix(1.0 + softness, -softness, clamp(coverage * cutBy.y, 0.0, 1.0) * params.u_height.x);
    return smoothstep(level - softness, level + softness, cutBy.x);
}

// How much the tip marks at a texel. For a brush with fine lines, and while the
// dab is small, it is the mean over the pixel, so that hairs and edges under a
// pixel wide thin and pale; what a dab thinner than a pixel leaves of a line's
// length is made up for, as the next dab goes on from there.
fn tipCoverage(fragPos: vec2<f32>, center: vec2<f32>, jSize: f32, jAngle: f32) -> f32 {
    if (params.u_isFine == 0 || jSize >= FINE_TIP) {
        let tipUV = computeTipUV(fragPos, center, jSize, jAngle);
        if (tipUVOutOfBounds(tipUV)) { return -1.0; }
        return sampleTipWithHardness(tipUV);
    }
    var sum = 0.0;
    for (var i = 0; i < 16; i++) {
        let place = vec2<f32>(f32(i % 4), f32(i / 4)) * 0.25 - 0.375;
        let tipUV = computeTipUV(fragPos + place, center, jSize, jAngle);
        var tap = 0.0;
        if (!tipUVOutOfBounds(tipUV)) { tap = sampleTipWithHardness(tipUV); }
        if (cutBy.x >= 0.0) { tap = cutByHeight(tap); }
        sum += tap;
    }
    return min(sum / 16.0 / clamp(jSize, 0.25, 1.0), 1.0);
}

// ~= sqrt(2) / 2, plus a hair of margin
const NEAREST_PIXEL_OFFSET: f32 = 0.71;

// Distance-based stamp for procedural circles.
// Returns opacity multiplier including hardness falloff and edge AA.
//
// The AA rim below intentionally narrows for small dabs. A dab centre
// rarely lands exactly on a pixel centre — even packed as densely as the
// spacing floor allows along a stroke, the nearest a pixel centre can be
// to *some* dab is still up to sqrt(2)/2 px away (half the pixel
// diagonal). A fixed 1px rim (radius-1..radius) is a thin sliver next to
// a large radius, but once radius drops under ~1.7px that rim swallows
// the dab's entire footprint — at radius <= ~0.7px it discarded every
// pixel outright, and up to ~1.7px it left every achievable pixel
// partially transparent even at Hardness 100 (#849: 1-2px brushes
// painted almost nothing). `coverageRadius` floors the radius so the
// worst-case pixel offset always falls inside the flat, fully-covered
// zone, and `rim` shrinks from the usual 1px only by as much as that
// floor requires. For radius above ~1.7px this is identical to the
// original `1.0 - smoothstep(radius - 1.0, radius, dist)`.
//
// A brush with fine lines does without that floor: a small dab covers a pixel
// by the share of it that a line of the dab's width covers, so a line under
// two pixels thins and pales instead of climbing in steps.
fn circleStamp(fragPos: vec2<f32>, center: vec2<f32>, radius: f32) -> f32 {
    let dist = length(fragPos - center);
    let fine = 1.0 - smoothstep(FINE_FROM, FINE_TO, radius);
    if (params.u_isFine == 0 || (fine <= 0.0 && cutBy.x < 0.0)) { return hardStamp(dist, radius); }
    let covered = min(dist + 0.5, radius) - max(dist - 0.5, -radius);
    if (cutBy.x >= 0.0) { return mix(cutByHeight(max(hardStamp(dist, radius), 0.0)), max(covered, 0.0) * cutByHeight(1.0), fine); }
    let stamp = mix(max(hardStamp(dist, radius), 0.0), max(covered, 0.0), fine);
    return select(stamp, -1.0, stamp <= 0.0);
}

// The radii between which fine lines give way to the usual dab.
const FINE_FROM: f32 = 1.5;
const FINE_TO: f32 = 3.0;

fn hardStamp(dist: f32, radius: f32) -> f32 {

    let coverageRadius = max(radius, NEAREST_PIXEL_OFFSET + 0.1);
    let rim = clamp(coverageRadius - NEAREST_PIXEL_OFFSET, 0.05, 1.0);

    // signal to discard
    if (dist > coverageRadius) { return -1.0; }
    let t = clamp(dist / coverageRadius, 0.0, 1.0);
    var stamp = 1.0;
    if (t > params.u_hardness) {
        let softT = (t - params.u_hardness) / max(1.0 - params.u_hardness, 0.001);
        stamp = 1.0 - smoothstep(0.0, 1.0, softT);
    }
    let edge = 1.0 - smoothstep(coverageRadius - rim, coverageRadius, dist);
    return stamp * edge;
}
