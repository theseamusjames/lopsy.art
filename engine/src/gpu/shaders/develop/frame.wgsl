// The export frame: a photo on its canvas with a background, a border with
// rounded corners and optionally a film edge. The maths is documented in
// lopsy_core::frame, the CPU reference; change the two together.
struct Params {
    // The canvas's width and height in pixels.
    u_canvas: vec2<f32>,
    // The photo's rectangle and the border's outer one: x, y, width, height.
    u_photo: vec4<f32>,
    u_border: vec4<f32>,
    // Outer radius, inner radius, film edge 0..1.
    u_shape: vec4<f32>,
    // In the encoding of the picture the frame is drawn over.
    u_background: vec4<f32>,
    u_borderColor: vec4<f32>,
    // The border moved by a film edge's unevenness, darkest to lightest
    // (lopsy_core::frame::Colours::border_uneven), in that encoding too.
    u_borderUneven: array<vec4<f32>, 9>,
    u_seed: u32,
    // 0: over the canvas, where the final blit has drawn the photo;
    // premultiplied, for the pass to blend. 1: the whole framed picture,
    // the photo read from u_tex texel for texel.
    u_mode: i32,
    // 1: the picture holds linear light (an HDR file's). The photo and the
    // frame are mixed as sRGB-encoded values (lopsy_core::frame::blend).
    u_linear: i32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;

const GATE_RADIUS: f32 = 0.012;
const CORNER_LOW: f32 = 0.85;
const CORNER_HIGH: f32 = 1.15;
const SOFTNESS: f32 = 0.002;
const SOFT_LOW: f32 = 0.75;
const SOFT_HIGH: f32 = 1.45;
const SOFT_CELL: f32 = 0.7;
const WOBBLE_SLOW: f32 = 0.0012;
const WOBBLE_SLOW_CELL: f32 = 0.16;
const WOBBLE_FINE: f32 = 0.0003;
const WOBBLE_FINE_CELL: f32 = 0.021;
const EDGE_GRAIN: f32 = 0.0003;
const GRAIN: f32 = 0.022;
const GRAIN_CELL: f32 = 0.0012;
const MOTTLE: f32 = 0.012;
const MOTTLE_CELL: f32 = 0.22;
const UNEVEN_END: f32 = GRAIN + MOTTLE;

//#include working_space

fn smoothstep1(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn sdRoundRect(p: vec2<f32>, rect: vec4<f32>, r: f32) -> f32 {
    let half = rect.zw * 0.5;
    let q = abs(p - (rect.xy + half)) - half + r;
    let o = max(q, vec2<f32>(0.0));
    return sqrt(o.x * o.x + o.y * o.y) + min(max(q.x, q.y), 0.0) - r;
}

fn hash(ix: u32, iy: u32, seed: u32) -> f32 {
    var a = (ix + seed * 747796405u) * 1664525u + 1013904223u;
    var b = iy * 1664525u + 1013904223u;
    a = a + b * 1664525u;
    b = b + a * 1664525u;
    a = a ^ (a >> 16u);
    b = b ^ (b >> 16u);
    a = a + b * 1664525u;
    a = a ^ (a >> 16u);
    return f32(a >> 8u) / 16777216.0;
}

fn valueNoise(p: vec2<f32>, cell: f32, seed: u32) -> f32 {
    let g = p / cell;
    let i = floor(g);
    let fx = smoothstep1(0.0, 1.0, g.x - i.x);
    let fy = smoothstep1(0.0, 1.0, g.y - i.y);
    let ix = u32(max(i.x + 4.0, 0.0));
    let iy = u32(max(i.y + 4.0, 0.0));
    let n00 = hash(ix, iy, seed);
    let n10 = hash(ix + 1u, iy, seed);
    let n01 = hash(ix, iy + 1u, seed);
    let n11 = hash(ix + 1u, iy + 1u, seed);
    let top = n00 + fx * (n10 - n00);
    let bottom = n01 + fx * (n11 - n01);
    return top + fy * (bottom - top);
}

fn wobble(local: vec2<f32>, short: f32, seed: u32) -> f32 {
    let slow = valueNoise(local, WOBBLE_SLOW_CELL * short, seed) - 0.5;
    let fine = valueNoise(local, WOBBLE_FINE_CELL * short, seed + 1u) - 0.5;
    return 2.0 * short * (WOBBLE_SLOW * slow + WOBBLE_FINE * fine);
}

fn lerp3(a: vec3<f32>, b: vec3<f32>, t: f32) -> vec3<f32> {
    return a + (b - a) * t;
}

// The share of GATE_RADIUS the corner nearest `local` takes.
fn cornerShare(local: vec2<f32>, size: vec2<f32>, seed: u32) -> f32 {
    var quadrant = 0u;
    if (local.x > 0.5 * size.x) { quadrant = quadrant + 1u; }
    if (local.y > 0.5 * size.y) { quadrant = quadrant + 2u; }
    return CORNER_LOW + (CORNER_HIGH - CORNER_LOW) * hash(quadrant, 0u, seed + 5u);
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    // The pixel's centre, counted from the canvas's top left. On the
    // screen uv runs up from the bottom; in a texture, down from texel 0.
    let pixel = floor(uv * params.u_canvas) + 0.5;
    var p = pixel;
    if (params.u_mode == 0) {
        p = vec2<f32>(pixel.x, params.u_canvas.y - pixel.y);
    }
    let size = params.u_photo.zw;
    let local = p - params.u_photo.xy;
    let film = params.u_shape.z;

    let outer = 1.0 - smoothstep1(-0.5, 0.5, sdRoundRect(p, params.u_border, params.u_shape.x));
    var colour = lerp3(params.u_background.rgb, params.u_borderColor.rgb, outer);
    var cover: f32;
    if (film <= 0.0) {
        cover = smoothstep1(-0.5, 0.5, sdRoundRect(p, params.u_photo, params.u_shape.y));
    } else {
        let short = min(size.x, size.y);
        let grainCell = max(GRAIN_CELL * short, 1.0);
        let share = SOFT_LOW + (SOFT_HIGH - SOFT_LOW) * valueNoise(local, SOFT_CELL * short, params.u_seed + 3u);
        let soft = max(SOFTNESS * short * film * share, 0.5);
        let reach = short * (WOBBLE_SLOW + WOBBLE_FINE + EDGE_GRAIN);
        let rough = 2.0 * short * EDGE_GRAIN * (valueNoise(p, grainCell, params.u_seed + 4u) - 0.5);
        let wander = max(wobble(local, short, params.u_seed) + rough + reach, 0.0);
        let gate = max(params.u_shape.y, GATE_RADIUS * short * film * cornerShare(local, size, params.u_seed));
        let radius = min(gate + film * reach + soft, 0.5 * short);
        let d = sdRoundRect(p, params.u_photo, radius) + film * wander + soft;
        cover = smoothstep1(-soft, soft, d);
        if (cover > 0.0) {
            let grain = 2.0 * GRAIN * (valueNoise(p, grainCell, params.u_seed + 2u) - 0.5);
            let mottle = 2.0 * MOTTLE * (valueNoise(p, MOTTLE_CELL * short, params.u_seed + 6u) - 0.5);
            // lopsy_core::frame::Colours::border_moved.
            let t = clamp(film * (grain + mottle) / UNEVEN_END * 0.5 + 0.5, 0.0, 1.0) * 8.0;
            let step = min(u32(floor(t)), 7u);
            let moved = lerp3(params.u_borderUneven[step].rgb, params.u_borderUneven[step + 1u].rgb, t - f32(step));
            colour = lerp3(params.u_background.rgb, moved, outer);
        }
    }

    if (params.u_mode == 0) {
        return vec4<f32>(colour * cover, cover);
    }
    let texel = clamp(vec2<i32>(floor(local)), vec2<i32>(0), vec2<i32>(size) - 1);
    let under = textureLoad(u_tex, texel, 0).rgb;
    if (params.u_linear == 0 || cover <= 0.0) {
        return vec4<f32>(lerp3(under, colour, cover), 1.0);
    }
    if (cover >= 1.0) {
        return vec4<f32>(colour, 1.0);
    }
    let underE = vec3<f32>(srgbEncodeExt(under.r), srgbEncodeExt(under.g), srgbEncodeExt(under.b));
    let colourE = vec3<f32>(srgbEncodeExt(colour.r), srgbEncodeExt(colour.g), srgbEncodeExt(colour.b));
    let mixed = lerp3(underE, colourE, cover);
    return vec4<f32>(srgbDecodeExt(mixed.r), srgbDecodeExt(mixed.g), srgbDecodeExt(mixed.b), 1.0);
}
