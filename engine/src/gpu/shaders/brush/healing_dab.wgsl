struct Params {
    u_center: vec2<f32>,
    u_size: f32,
    u_texSize: vec2<f32>,
    u_sourceOffset: vec2<f32>,
    u_opacity: f32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_layerTex: texture_2d<f32>;
@group(0) @binding(2) var u_layerTex_sampler: sampler;
// 2x1 region means from healing_mean: (0, 0) source, (1, 0) destination.
@group(0) @binding(3) var u_meanTex: texture_2d<f32>;

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let fragPos = uv * params.u_texSize;
    let existing = textureSample(u_layerTex, u_layerTex_sampler, uv);

    let radius = params.u_size * 0.5;
    let dist = length(fragPos - params.u_center);
    if (dist > radius) {
        return existing;
    }

    // Soft falloff within the dab
    let t = clamp(dist / radius, 0.0, 1.0);
    let soft = 1.0 - t * t;
    let edge = 1.0 - smoothstep(radius - 1.0, radius, dist);
    let stamp = soft * edge;

    // Sample source at offset position
    let sourceUV = (fragPos + params.u_sourceOffset) / params.u_texSize;
    if (sourceUV.x < 0.0 || sourceUV.x > 1.0 || sourceUV.y < 0.0 || sourceUV.y > 1.0) {
        return existing;
    }
    let src = textureSampleLevel(u_layerTex, u_layerTex_sampler, sourceUV, 0.0);

    // Healing: preserve source texture, match destination color
    // healed = source - srcMean + dstMean
    let srcMean = textureLoad(u_meanTex, vec2<i32>(0, 0), 0).rgb;
    let dstMeanTexel = textureLoad(u_meanTex, vec2<i32>(1, 0), 0);
    // A mean texel's alpha is 0 when none of its taps was opaque. Over empty
    // pixels there is no tone to match, and a mean of 0 would turn the source
    // into its own negative offset (near black), so the tone falls back to the
    // source's own: those pixels take the source as the Clone Stamp would.
    let dstMean = select(srcMean, dstMeanTexel.rgb, dstMeanTexel.a > 0.0);
    let tone = mix(srcMean, dstMean, existing.a);
    let healed = clamp(src.rgb - srcMean + tone, vec3<f32>(0.0), vec3<f32>(1.0));

    // "Over" with stamp * opacity as the healed colour's coverage. The layer
    // holds straight alpha, so compose premultiplied and divide back out: a
    // soft edge over empty pixels stays the healed colour, thinner, instead
    // of darkening toward the transparent pixels' black RGB.
    let a = src.a * stamp * params.u_opacity;
    let outA = a + existing.a * (1.0 - a);
    if (outA < 1e-6) {
        return vec4<f32>(0.0);
    }
    let premul = healed * a + existing.rgb * existing.a * (1.0 - a);
    return vec4<f32>(premul / outA, outA);
}
