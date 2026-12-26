//#include brush_dab_header

fn computeDab(fragPos: vec2<f32>, center: vec2<f32>, jSize: f32, jOpacity: f32, jAngle: f32) -> vec4<f32> {
    let stamp = tipCoverage(fragPos, center, jSize, jAngle);
    if (stamp < 0.0) { discard; }
    let a = stamp * params.u_flow * jOpacity;
    return vec4<f32>(params.u_brushColor.rgb * a, a);
}

// What the tip marks at one place, for the footer.
fn tapAt(fragPos: vec2<f32>, center: vec2<f32>, jSize: f32, jAngle: f32) -> f32 {
    return tipAt(fragPos, center, jSize, jAngle);
}

//#include brush_dab_footer
