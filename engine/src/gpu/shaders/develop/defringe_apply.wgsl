// Defringe, the correction: where a pixel is a fringe of either band near
// a strong edge (the windows' contrast in stops) and not part of an object
// of that hue (each band's share), its OkLab a, b move toward the colour of
// its neighbourhood that is not fringe (16 taps, at the edge reach and at
// twice it), at its own lightness, never gaining chroma. Elsewhere the
// pixel comes back as it is. Alpha kept. CPU reference:
// lopsy_core::defringe::apply_pass (strength, neighbour_target).
struct Params {
    u_lmsFromRgb: mat3x3<f32>,
    u_labFromLms: mat3x3<f32>,
    u_rgbFromLms: mat3x3<f32>,
    u_lmsFromLab: mat3x3<f32>,
    u_purple: vec4<f32>,
    u_green: vec4<f32>,
    u_directions: vec4<f32>,
    u_gate: vec4<f32>,
    // EDGE_LO, EDGE_HI, SHARE_LO, SHARE_HI.
    u_edge: vec4<f32>,
    // PULL, NEIGHBOUR_FULL.
    u_pull: vec2<f32>,
    u_edgeRadius: i32,
}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var u_tex: texture_2d<f32>;
// The windows down: (largest, smallest, purple share, green share).
@group(0) @binding(2) var u_window: texture_2d<f32>;

//#include defringe

fn protect(share: f32) -> f32 {
    return 1.0 - defringeSmoothstep(params.u_edge.z, params.u_edge.w, share);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let size = vec2<i32>(textureDimensions(u_tex, 0));
    let p = vec2<i32>(position.xy);
    let src = textureLoad(u_tex, p, 0);
    let win = textureLoad(u_window, p, 0);
    let lab = defringeLab(src.rgb);
    let edge = defringeSmoothstep(params.u_edge.x, params.u_edge.y, win.x - win.y);
    let bands = params.u_purple.x * purpleWeight(lab) * protect(win.z) + params.u_green.x * greenWeight(lab) * protect(win.w);
    let k = edge * clamp(bands, 0.0, 1.0);
    if (k <= 0.0) {
        return src;
    }
    var dirs = array<vec2<i32>, 8>(
        vec2<i32>(1, 0), vec2<i32>(1, 1), vec2<i32>(0, 1), vec2<i32>(-1, 1),
        vec2<i32>(-1, 0), vec2<i32>(-1, -1), vec2<i32>(0, -1), vec2<i32>(1, -1),
    );
    var acc = vec2<f32>(0.0);
    var total = 0.0;
    for (var ring = 1; ring <= 2; ring++) {
        for (var i = 0; i < 8; i++) {
            let q = clamp(p + dirs[i] * (params.u_edgeRadius * ring), vec2<i32>(0), size - 1);
            let lq = defringeLab(textureLoad(u_tex, q, 0).rgb);
            let nw = 1.0 - max(purpleWeight(lq), greenWeight(lq));
            let inv = 1.0 / max(lq.x, params.u_gate.z);
            acc += nw * lq.yz * inv;
            total += nw;
        }
    }
    // lopsy_core::defringe::neighbour_target.
    var goal = vec2<f32>(0.0);
    if (total > 0.0) {
        let conf = defringeSmoothstep(0.0, params.u_pull.y, total);
        goal = acc * (params.u_pull.x * conf * max(lab.x, params.u_gate.z) / total);
        let tc = sqrt(goal.x * goal.x + goal.y * goal.y);
        let c = sqrt(lab.y * lab.y + lab.z * lab.z);
        if (tc > c && tc > 0.0) {
            goal = goal * (c / tc);
        }
    }
    let ab = lab.yz + (goal - lab.yz) * k;
    let lms = params.u_lmsFromLab * vec3<f32>(lab.x, ab);
    return vec4<f32>(params.u_rgbFromLms * (lms * lms * lms), src.a);
}
