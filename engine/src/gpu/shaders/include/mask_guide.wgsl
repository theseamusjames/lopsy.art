// The guide of a composed mask (lopsy_core::mask::ReferencePicture::mean_lab):
// OkLab of the mean of the 3 × 3 reference texels round each pixel, which
// develop/mask_guide.wgsl draws into a texture of the document's size, and
// a smoothing's weight on it. Needs nothing from Params.

// The guide texture's OkLab (develop/mask_guide.wgsl stores a and b plus
// 0.5, so an 8-bit target holds them too).
fn guideLab(stored: vec4<f32>) -> vec3<f32> {
    return vec3<f32>(stored.x, stored.y - 0.5, stored.z - 0.5);
}

// lopsy_core::mask::Smoothing::weight.
fn smoothingWeight(k: i32, q: vec3<f32>, p: vec3<f32>, sigma: f32, rho: f32) -> f32 {
    let d0 = q.x - p.x;
    let d1 = q.y - p.y;
    let d2 = q.z - p.z;
    let dd = d0 * d0 + d1 * d1 + d2 * d2;
    let k2 = f32(k * k);
    return exp(-(k2 / (2.0 * sigma * sigma) + dd / (2.0 * rho * rho)));
}
