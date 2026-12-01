// Defringe's fringe weight (lopsy_core::defringe::band_weight) and OkLab.
// A shader that includes this declares the Params members u_lmsFromRgb and
// u_labFromLms (lopsy_core::look::oklab_matrices), u_purple and u_green
// (each band's Band::uniform: amount, the cosines where its window is 0
// and 1), u_directions (purple's centre direction in xy, green's in zw)
// and u_gate (SAT_LO, SAT_HI, L_FLOOR, unused).

fn defringeSmoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
}

fn defringeCbrt(v: f32) -> f32 {
    let r = pow(abs(v), 1.0 / f32(3.0));
    return select(r, -r, v < 0.0);
}

// OkLab of linear Rec. 2020 `rgb`.
fn defringeLab(rgb: vec3<f32>) -> vec3<f32> {
    let lms = params.u_lmsFromRgb * rgb;
    return params.u_labFromLms * vec3<f32>(defringeCbrt(lms.x), defringeCbrt(lms.y), defringeCbrt(lms.z));
}

// How far `lab` is a fringe of the band `band` (centre direction `dir`):
// its hue's window times the chroma gate; 0 for a band at amount 0.
fn bandWeight(band: vec4<f32>, dir: vec2<f32>, lab: vec3<f32>) -> f32 {
    if (band.x <= 0.0) {
        return 0.0;
    }
    let c = sqrt(lab.y * lab.y + lab.z * lab.z);
    if (c <= 1e-6) {
        return 0.0;
    }
    let rel = c / max(lab.x, params.u_gate.z);
    let gate = defringeSmoothstep(params.u_gate.x, params.u_gate.y, rel);
    let cosine = (lab.y * dir.x + lab.z * dir.y) / c;
    return gate * defringeSmoothstep(band.y, band.z, cosine);
}

fn purpleWeight(lab: vec3<f32>) -> f32 {
    return bandWeight(params.u_purple, params.u_directions.xy, lab);
}

fn greenWeight(lab: vec3<f32>) -> f32 {
    return bandWeight(params.u_green, params.u_directions.zw, lab);
}
