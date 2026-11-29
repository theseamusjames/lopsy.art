// An area's mask at a document pixel, 0..1 times its amount: the maths of
// lopsy_core::areas::mask, the CPU reference; change the two together.
// a0, a1 and a2 are the first three vectors of the area's 16 floats:
// (kind, invert, amount, x0), (y0, x1, y1, rotation), (feather, ...).
// A shader that includes this declares the textures u_maskA and u_maskB
// (areaMaskAt reads them for a composed area).
fn smoothstep1(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn areaMask(a0: vec4<f32>, a1: vec4<f32>, a2: vec4<f32>, p: vec2<f32>) -> f32 {
    var m = 0.0;
    if (a0.x == 1.0) {
        let q = p - vec2<f32>(a0.w, a1.x);
        let s = sin(a1.w);
        let c = cos(a1.w);
        let u = (q.x * c + q.y * s) / max(abs(a1.y), 1e-3);
        let v = (-q.x * s + q.y * c) / max(abs(a1.z), 1e-3);
        let r = sqrt(u * u + v * v);
        m = 1.0 - smoothstep1(1.0 - max(a2.x, 1e-3), 1.0, r);
    } else {
        let d = vec2<f32>(a1.y - a0.w, a1.z - a1.x);
        let len2 = dot(d, d);
        if (len2 >= 1e-6) {
            let t = dot(p - vec2<f32>(a0.w, a1.x), d) / len2;
            m = 1.0 - smoothstep1(0.0, 1.0, t);
        }
    }
    if (a0.y >= 0.5) {
        m = 1.0 - m;
    }
    return m * a0.z;
}

// Area `i`'s mask at the fragment's own texel. A composed area (kind 2)
// takes the value the engine built before invert and amount
// (engine/src/develop/masks.rs): u_maskA holds areas 0..3 and u_maskB
// areas 4..7, area i in channel i mod 4. Then invert and amount, as for
// the others. Kinds 0 and 1 are areaMask, unchanged.
fn areaMaskAt(i: i32, a0: vec4<f32>, a1: vec4<f32>, a2: vec4<f32>, p: vec2<f32>, texel: vec2<i32>) -> f32 {
    if (a0.x == 2.0) {
        var v: vec4<f32>;
        if (i < 4) {
            v = textureLoad(u_maskA, texel, 0);
        } else {
            v = textureLoad(u_maskB, texel, 0);
        }
        var m = v[i % 4];
        if (a0.y >= 0.5) {
            m = 1.0 - m;
        }
        return m * a0.z;
    }
    return areaMask(a0, a1, a2, p);
}
