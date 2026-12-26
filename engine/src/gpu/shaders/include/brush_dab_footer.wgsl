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

// The same for heights as the picture has them, which are not spread evenly, and
// of which a mean would have less contrast and be paler or darker once a brush
// bends it: here and there, in specks, a stroke finds the other place's instead.
fn metGrain(fragPos: vec2<f32>, own: f32, other: f32, share: f32) -> f32 {
    if (share <= 0.0) { return own; }
    let speck = latticeNoise((fragPos + params.u_layerOffset) / 2.6 + params.u_strokePlace * 97.0);
    return mix(other, own, smoothstep(share - 0.1, share + 0.1, speck));
}

fn latticeNoise(at: vec2<f32>) -> f32 {
    let cell = floor(at);
    let within = at - cell;
    let ease = within * within * (3.0 - 2.0 * within);
    let top = mix(dabHash(cell, 0.0), dabHash(cell + vec2<f32>(1.0, 0.0), 0.0), ease.x);
    let bottom = mix(dabHash(cell + vec2<f32>(0.0, 1.0), 0.0), dabHash(cell + vec2<f32>(1.0, 1.0), 0.0), ease.x);
    // Noise bunches in the middle; this spreads it.
    return smoothstep(0.12, 0.88, mix(top, bottom, ease.y));
}

// Over how much of its drying a hair lets go: little, or it would fade.
const DRY_SOFTNESS: f32 = 0.02;
// How much sooner a brush lets go at its sides than in its middle.
const DRY_SIDES: f32 = 0.3;
// Half the depth, along the stroke, of the strip in which a dry brush's hairs
// touch, as a share of the dab.
const DRY_TOUCH: f32 = 0.06;

// Whether a brush that runs dry still marks here, 1 or 0: its hairs let go one
// by one, those at its sides first, and leave long bare tracks along the stroke.
// `u_dry` is how dry it is, how far it has come, and the way it goes. What a
// hair does is laid out by the stroke and the brush's own size, not the dab's,
// or dabs over each other would fill each other's gaps. For the same reason a dry
// hair marks only where it touches, in a strip across the tip: in a turn, or where
// the stroke narrows, the hairs of the dabs before and after lie elsewhere. Where
// the brush lifts (`u_lifts`) the front of the tip has touched as well, and each
// hair's track ends where the hair does, not all of them on one line.
//
// `u_dryLook.x` is how the last of it looks: at 0 ink, whose tracks stay whole
// and as strong; at 1 thick paint, dragged into fine scratches that the paper
// breaks up and that pale. How pale follows from the dryness alone, or the
// strongest of the dabs over each other would undo it.
fn stillMarks(fragPos: vec2<f32>, paper: f32) -> f32 {
    let look = params.u_dryLook.x;
    let way = params.u_dry.zw;
    let offset = params.u_dabTransform * (fragPos - params.u_center);
    let along = (params.u_dry.y + dot(offset, way)) / params.u_fullSize * 0.25 * (1.0 + 4.0 * look);
    let hairs = clamp(params.u_fullSize / 3.2, 5.0, 48.0) * (1.0 + look);
    let soft = DRY_SOFTNESS * (1.0 + 3.0 * look);
    let level = mix(-soft - DRY_SIDES, 1.0 + soft, params.u_dry.x);
    // Three places across a texel, for a track's edge without steps.
    var marks = 0.0;
    for (var i = -1; i <= 1; i++) {
        let across = (dot(offset, vec2<f32>(-way.y, way.x)) + f32(i) * 0.34) / params.u_size;
        let own = latticeNoise(vec2<f32>(across * hairs, 0.0) + params.u_strokePlace * 61.0);
        let faltering = latticeNoise(vec2<f32>(across * hairs, along) + params.u_strokePlace.yx * 83.0);
        let holds = metHeight(metHeight(own, faltering, 0.35), paper, 0.12 + 0.2 * look) - DRY_SIDES * min(4.0 * across * across, 1.0);
        marks += smoothstep(level - soft, level + soft, holds);
    }
    let ahead = dot(offset, way);
    let beyond = select(abs(ahead), -ahead, params.u_lifts > 0.0);
    let touch = max(mix(0.75, DRY_TOUCH, smoothstep(0.0, 0.15, params.u_dry.x)) * params.u_size, 1.5);
    return marks / 3.0 * (1.0 - 0.6 * look * params.u_dry.x) * (1.0 - smoothstep(touch - 1.0, touch, beyond));
}

// How much paint each hair of the brush carries, 0 to 1: bands of a few hairs
// and single ones, laid out along the stroke by the stroke and the brush's own
// size, as in `stillMarks`, so that the dabs over each other agree.
fn hairLoad(fragPos: vec2<f32>) -> f32 {
    let way = params.u_dry.zw;
    let offset = params.u_dabTransform * (fragPos - params.u_center);
    let along = (params.u_dry.y + dot(offset, way)) / params.u_fullSize / 6.0;
    let across = dot(offset, vec2<f32>(-way.y, way.x)) / params.u_size;
    let hairs = clamp(params.u_fullSize / 2.6, 5.0, 60.0);
    let bands = latticeNoise(vec2<f32>(across * hairs * 0.35, along) + params.u_strokePlace * 47.0);
    let single = latticeNoise(vec2<f32>(across * hairs, along * 1.7) + params.u_strokePlace.yx * 67.0);
    return 0.5 * bands + 0.5 * single;
}

// How thick the paint of a dab lies here, 0 to 1 (a lip is more), given how much
// of the tip is over it: `u_relief` is 1 when this is what is asked for, how much
// the tool pushes paint aside, and how much of a lip this dab leaves, or, less than 0,
// how sharply it turns. A brush
// leaves the furrows of its hairs; what pushes leaves a smooth middle between two
// ridges, and falters a little on its way. At the sides paint is rounded off.
fn thickness(fragPos: vec2<f32>, coverage: f32) -> f32 {
    let push = params.u_relief.y;
    let way = params.u_dry.zw;
    let offset = params.u_dabTransform * (fragPos - params.u_center);
    let side = abs(dot(offset, vec2<f32>(-way.y, way.x))) / params.u_size * 2.0;
    let along = (params.u_dry.y + dot(offset, way)) / params.u_fullSize;
    let furrows = mix(1.0, 0.3 + 0.7 * hairLoad(fragPos), 1.0 - push);
    // The ridges grow as the tool goes, so a short touch is a low slab and not all
    // outline, and there are none in a tight turn, whose inner one would be a knob.
    let grown = smoothstep(0.15, 2.0, params.u_dry.y / params.u_fullSize);
    let turns = clamp(-params.u_relief.z, 0.0, 1.0);
    let ridges = mix(1.0, (0.5 + 0.5 * smoothstep(0.5, 0.86, side) * grown * (1.0 - turns)) * mix(0.6, 1.0, grown), push);
    let falters = 1.0 - 0.12 * push * latticeNoise(vec2<f32>(along * 7.0, params.u_strokePlace.x * 31.0));
    let beyond = max(side - 0.84, 0.0) / 0.16;
    let shoulder = sqrt(max(1.0 - beyond * beyond, 0.0));
    let load = 1.0 - 0.7 * params.u_dry.x;
    return coverage * furrows * ridges * falters * shoulder * load * (1.0 + max(params.u_relief.z, 0.0));
}

// The height of the paper here for this stroke, as `fs_main` has it for a height.
fn heightHere(fragPos: vec2<f32>) -> f32 {
    let rel = fragPos - params.u_strokeOrigin;
    let turn = vec2<f32>(cos(params.u_textureRotation), sin(params.u_textureRotation));
    let texUV = vec2<f32>(dot(rel, turn), dot(rel, vec2<f32>(-turn.y, turn.x))) / (params.u_brushTextureSize * params.u_textureScale);
    let own = textureSampleLevel(u_brushTexture, u_brushTexture_sampler, fract(texUV + 0.5), 0.0);
    let other = textureSampleLevel(u_brushTexture, u_brushTexture_sampler, fract(texUV + params.u_strokePlace), 0.0);
    let share = params.u_height.w * MOST_ELSEWHERE;
    if (params.u_hasOwnHeights == 1) { return metGrain(fragPos, own.r, other.r, share); }
    return metHeight(own.g, other.g, share);
}

@fragment
fn fs_main(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let fragPos = uv * params.u_texSize;

    let h1 = dabHash(params.u_center, 0.0);
    let h2 = dabHash(params.u_center, 127.1);
    let h3 = dabHash(params.u_center, 269.5);

    let jSize = max(select(1.0, 0.25, params.u_isFine == 1), params.u_size * (1.0 - params.u_sizeJitter * (1.0 - h1)));
    let jOpacity = params.u_opacity * (1.0 - params.u_opacityJitter * (1.0 - h2));
    let jAngle = params.u_angle + (h3 - 0.5) * 2.0 * params.u_angleJitter * 3.14159265;

    if (params.u_isFine == 1 && jSize < FINE_TIP && params.u_hasBrushTexture == 1 && params.u_textureBlendMode == 3 && params.u_relief.x == 0.0) {
        cutBy = vec2<f32>(heightHere(fragPos), jOpacity * params.u_flow / max(params.u_strength, 0.001));
    }
    var result = computeDab(fragPos, params.u_center, jSize, jOpacity, jAngle);

    var paper = -1.0;
    if (params.u_hasBrushTexture == 1 && result.a > 0.001) {
        let rel = fragPos - params.u_strokeOrigin;
        let ca = cos(params.u_textureRotation);
        let sa = sin(params.u_textureRotation);
        let rotated = vec2<f32>(ca * rel.x + sa * rel.y, -sa * rel.x + ca * rel.y);
        let texUV = rotated / (params.u_brushTextureSize * params.u_textureScale);
        let texel = textureSampleLevel(u_brushTexture, u_brushTexture_sampler, fract(texUV + 0.5), 0.0);
        let texVal = texel.r;
        paper = texel.g;
        if (params.u_relief.x > 0.0) {
            // The grain is in the paint's colour, not its thickness.
        } else if (params.u_textureBlendMode == 0) {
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
            let elsewhere = textureSampleLevel(u_brushTexture, u_brushTexture_sampler, fract(texUV + params.u_strokePlace), 0.0);
            var height = metHeight(texel.g, elsewhere.g, params.u_height.w * MOST_ELSEWHERE);
            if (params.u_hasOwnHeights == 1) { height = metGrain(fragPos, texVal, elsewhere.r, params.u_height.w * MOST_ELSEWHERE); }
            var grain = smoothstep(level - softness, level + softness, height);
            if (cutBy.x >= 0.0) { grain = result.a / max(jOpacity * params.u_flow, 0.001); }
            // Haze lies in the pits too, as dust does.
            let m = params.u_strength * mix(grain, 1.0, params.u_height.z * coverage);
            result = vec4<f32>(result.rgb * (m / max(result.a, 0.001)), m);
        } else {
            var grain = texVal;
            if (params.u_height.w > 0.0) {
                let elsewhere = textureSampleLevel(u_brushTexture, u_brushTexture_sampler, fract(texUV + params.u_strokePlace), 0.0).r;
                grain = metGrain(fragPos, texVal, elsewhere, params.u_height.w * MOST_ELSEWHERE);
            }
            var m = 1.0 - 2.0 * (1.0 - result.a) * (1.0 - grain);
            if (result.a < 0.5) { m = 2.0 * result.a * grain; }
            result = vec4<f32>(result.rgb * (m / max(result.a, 0.001)), m);
        }
    }

    if (params.u_dry.x > 0.0) {
        // Without a texture the paper is a fine grain that lies still; so it is for
        // scratches, where the texture is not the paper's.
        if (paper < 0.0 || params.u_dryLook.x > params.u_dryLook.y) { paper = latticeNoise((fragPos + params.u_layerOffset) / 2.3); }
        result *= stillMarks(fragPos, paper);
    }

    if (params.u_relief.x > 0.0) { return vec4<f32>(0.5 * thickness(fragPos, result.a)); }

    if (params.u_streakiness > 0.0) {
        // Most hairs are well loaded and a few bare. What those lack the others have
        // more, as far as a stroke can be darker, so that it stays as dark.
        let bare = pow(1.0 - hairLoad(fragPos), 2.5);
        let load = (1.0 - params.u_streakiness * bare) / (1.0 - params.u_streakiness * 0.29);
        result *= min(load, 1.0 / max(result.a, 0.001));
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
