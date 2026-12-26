// The body every brush dab shader shares: jitter, the brush texture and the
// selection mask applied to that shader's `computeDab`.

// The most of a build-up that is another place's height: beyond it the paper
// would no longer be seen to lie still.
const MOST_ELSEWHERE: f32 = 0.7;

// The height a texel of the paper has for this stroke, 0 to 1 and as much of
// each. Every stroke meets the paper a little differently: `other` is another
// place's height, which counts for `share` of it, so that strokes over each
// other fill what one leaves. A sum of the two bunches in the middle; this is
// its rank, which is even again.
fn metHeight(own: f32, other: f32, share: f32) -> f32 {
    if (share <= 0.0) { return own; }
    let sum = mix(own, other, share);
    let less = min(share, 1.0 - share);
    let bend = 2.0 * less * (1.0 - less);
    if (sum < less) { return sum * sum / bend; }
    if (sum > 1.0 - less) { return 1.0 - (1.0 - sum) * (1.0 - sum) / bend; }
    return (sum - less * 0.5) / (1.0 - less);
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let fragPos = uv * params.u_texSize;

    let h1 = dabHash(params.u_center, 0.0);
    let h2 = dabHash(params.u_center, 127.1);
    let h3 = dabHash(params.u_center, 269.5);

    let jSize = max(1.0, params.u_size * (1.0 - params.u_sizeJitter * (1.0 - h1)));
    let jOpacity = params.u_opacity * (1.0 - params.u_opacityJitter * (1.0 - h2));
    let jAngle = params.u_angle + (h3 - 0.5) * 2.0 * params.u_angleJitter * 3.14159265;

    var result = computeDab(fragPos, params.u_center, jSize, jOpacity, jAngle);

    if (params.u_hasBrushTexture == 1 && result.a > 0.001) {
        let rel = fragPos - params.u_strokeOrigin;
        let ca = cos(params.u_textureRotation);
        let sa = sin(params.u_textureRotation);
        let rotated = vec2<f32>(ca * rel.x + sa * rel.y, -sa * rel.x + ca * rel.y);
        let texUV = rotated / (params.u_brushTextureSize * params.u_textureScale);
        let texel = textureSampleLevel(u_brushTexture, u_brushTexture_sampler, fract(texUV + 0.5), 0.0);
        let texVal = texel.r;
        if (params.u_textureBlendMode == 0) {
            result = vec4<f32>(result.rgb * texVal, result.a * texVal);
        } else if (params.u_textureBlendMode == 1) {
            result = vec4<f32>(result.rgb * (1.0 - texVal), result.a * (1.0 - texVal));
        } else if (params.u_textureBlendMode == 3) {
            // The texture is the paper's height, and the dab's coverage how
            // far down from its peaks the brush reaches: what is reached is
            // painted at the brush's own opacity, however light the touch. Green
            // has the heights spread evenly, so a reach is a share of the paper.
            let coverage = clamp(result.a / max(params.u_strength, 0.001), 0.0, 1.0);
            let softness = params.u_height.y;
            let level = mix(1.0 + softness, -softness, coverage * params.u_height.x);
            let elsewhere = textureSampleLevel(u_brushTexture, u_brushTexture_sampler, fract(texUV + params.u_heightShift), 0.0).g;
            let height = metHeight(texel.g, elsewhere, params.u_height.w * MOST_ELSEWHERE);
            let grain = smoothstep(level - softness, level + softness, height);
            // Haze lies in the pits too, as dust does.
            let m = params.u_strength * mix(grain, 1.0, params.u_height.z * coverage);
            result = vec4<f32>(result.rgb * (m / max(result.a, 0.001)), m);
        } else {
            var m = 1.0 - 2.0 * (1.0 - result.a) * (1.0 - texVal);
            if (result.a < 0.5) { m = 2.0 * result.a * texVal; }
            result = vec4<f32>(result.rgb * (m / max(result.a, 0.001)), m);
        }
    }

    if (params.u_hasSelection == 1) {
        let docPos = fragPos + params.u_layerOffset;
        let selUV = docPos / params.u_docSize;
        if (selUV.x < 0.0 || selUV.x > 1.0 || selUV.y < 0.0 || selUV.y > 1.0) { discard; }
        let selMask = textureSampleLevel(u_selectionMask, u_selectionMask_sampler, selUV, 0.0).r;
        if (selMask < 0.004) { discard; }
        result *= selMask;
    }

    return result;
}
