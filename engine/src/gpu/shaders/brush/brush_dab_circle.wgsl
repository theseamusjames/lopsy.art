//#include brush_dab_header

fn computeDab(fragPos: vec2<f32>, center: vec2<f32>, jSize: f32, jOpacity: f32, jAngle: f32) -> vec4<f32> {
    let radius = jSize * 0.5;
    let stamp = circleStamp(fragPos, center, radius);
    if (stamp < 0.0) { discard; }
    let a = stamp * params.u_flow * jOpacity;
    return vec4<f32>(params.u_brushColor.rgb * a, a);
}

// What the tip marks at one place, for the footer.
fn tapAt(fragPos: vec2<f32>, center: vec2<f32>, jSize: f32, jAngle: f32) -> f32 {
    let within = 1.0 - length(fragPos - center) / (jSize * 0.5);
    if (within <= 0.0) { return 0.0; }
    return smoothstep(0.0, max(1.0 - params.u_hardness, 0.001), within);
}

//#include brush_dab_footer
