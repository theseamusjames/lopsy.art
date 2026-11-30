// The export photo pass: output sharpening, then a watermark over it, on an
// export's photo at its exported size, after the resize and before the
// frame; on the canvas, the dither the final blit left out. The maths is
// documented in lopsy_core::output_sharpen and lopsy_core::watermark
// (export_photo_reference is the CPU reference); change them together.
struct Params {
    // The target's width and height in pixels.
    u_target: vec2<f32>,
    // 1 when the target is the screen: its rows and those of the texture
    // the final blit drew for it count up from the bottom. 0 for a texture
    // whose texel (0, 0) is the picture's top left.
    u_flip: i32,
    // The photo's rectangle in target pixels counted from the top left,
    // whole numbers: x, y, width, height. It may reach past the target.
    u_photo: vec4<f32>,
    // The whole photo's pixel at the rectangle's pixel (0, 0): a tile's
    // region origin, or (0, 0).
    u_origin: vec2<f32>,
    // Amount, limit, 1 when sharpening draws, unused.
    u_sharpen: vec4<f32>,
    // The 1-D Gaussian weights at distances 0..3
    // (lopsy_core::output_sharpen::OutputSharpen::weights).
    u_weights: vec4<f32>,
    // The mark's rectangle in whole-photo pixels; width 0 for none.
    u_mark: vec4<f32>,
    u_markOpacity: f32,
    // 0: the values are display-encoded; 1: linear, encoded with the
    // extended sRGB curve for the arithmetic and decoded after.
    u_encoding: i32,
    // include/dither.wgsl's amount and region: the final blit's, on the
    // screen; 0 for a read.
    u_dither: f32,
    u_ditherRegion: vec4<f32>,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
@group(0) @binding(2) var u_markTex: texture_2d<f32>;

//#include working_space
//#include dither

const REACH: i32 = 3;

fn luma(c: vec3<f32>) -> f32 {
    return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

fn encodeRgb(c: vec3<f32>, encoding: i32) -> vec3<f32> {
    if (encoding == 1) {
        return vec3<f32>(srgbEncodeExt(c.r), srgbEncodeExt(c.g), srgbEncodeExt(c.b));
    }
    return c;
}

fn decodeRgb(c: vec3<f32>, encoding: i32) -> vec3<f32> {
    if (encoding == 1) {
        return vec3<f32>(srgbDecodeExt(c.r), srgbDecodeExt(c.g), srgbDecodeExt(c.b));
    }
    return c;
}

fn tapWeight(w: vec4<f32>, k: i32) -> f32 {
    if (k == 0) { return w.x; }
    if (k == 1) { return w.y; }
    if (k == 2) { return w.z; }
    return w.w;
}

// The source texel of target pixel `q` (counted from the top left).
fn texelOf(q: vec2<i32>, flip: i32, height: i32) -> vec2<i32> {
    if (flip == 1) {
        return vec2<i32>(q.x, height - 1 - q.y);
    }
    return q;
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let size = vec2<i32>(params.u_target);
    let cell = floor(uv * params.u_target);
    // This pixel's own texel in the source, which is laid out as the target.
    let own = vec2<i32>(cell);
    let p = texelOf(own, params.u_flip, size.y);
    let source = textureLoad(u_tex, own, 0);
    var colour = source.rgb;

    let lo = vec2<i32>(params.u_photo.xy);
    let hi = lo + vec2<i32>(params.u_photo.zw);
    let inside = p.x >= lo.x && p.y >= lo.y && p.x < hi.x && p.y < hi.y;
    let sharpens = params.u_sharpen.z > 0.5;
    let m = p - lo + vec2<i32>(params.u_origin) - vec2<i32>(params.u_mark.xy);
    let markSize = vec2<i32>(params.u_mark.zw);
    let underMark = m.x >= 0 && m.y >= 0 && m.x < markSize.x && m.y < markSize.y;
    if (inside && (sharpens || underMark)) {
        let encoding = params.u_encoding;
        var c = encodeRgb(colour, encoding);
        if (sharpens) {
            // Taps clamp to the part of the photo's rectangle on the target.
            let tapLo = max(lo, vec2<i32>(0));
            let tapHi = min(hi, size) - vec2<i32>(1);
            let yp = luma(c);
            var d = 0.0;
            for (var dy: i32 = -REACH; dy <= REACH; dy++) {
                let wy = tapWeight(params.u_weights, abs(dy));
                for (var dx: i32 = -REACH; dx <= REACH; dx++) {
                    let q = clamp(p + vec2<i32>(dx, dy), tapLo, tapHi);
                    let t = textureLoad(u_tex, texelOf(q, params.u_flip, size.y), 0).rgb;
                    d = d + wy * tapWeight(params.u_weights, abs(dx)) * (yp - luma(encodeRgb(t, encoding)));
                }
            }
            let amount = params.u_sharpen.x;
            let limit = params.u_sharpen.y;
            d = d * limit / (limit + abs(d));
            c = c + vec3<f32>(amount * d);
        }
        if (underMark) {
            let mark = textureLoad(u_markTex, m, 0);
            let a = mark.a * params.u_markOpacity;
            c = c * (1.0 - a) + mark.rgb * a;
        }
        colour = decodeRgb(c, encoding);
    }

    let dither = screenDither(cell + 0.5, params.u_ditherRegion, params.u_dither);
    return vec4<f32>(colour + dither, source.a);
}
