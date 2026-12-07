// Spread for the drop shadow and the glows: the blurred alpha through the
// gamma curve `alpha^(1 − spread/100)`, faded in over the lowest
// SPREAD_FADE of alpha. The curve's slope is unbounded at 0, so on its own
// it lifts the blur's faintest tail, out to where the truncated kernel
// ends, to a visible level: a small shape's halo came out as a hard-edged
// rounded square that followed the kernel's square support (#1998). The
// fade sends that tail to 0 smoothly, so the edge is set by the Gaussian
// itself, round and soft; above SPREAD_FADE the curve is unchanged.
// `spread` is 0..100; at 0.5 or less the alpha passes through.
const SPREAD_FADE: f32 = 0.02;

fn effectSpread(alpha: f32, spread: f32) -> f32 {
    if (spread <= 0.5) { return alpha; }
    let exponent = max(1.0 - spread * 0.01, 0.001);
    let a = max(alpha, 0.0);
    return pow(max(a, 1e-6), exponent) * smoothstep(0.0, SPREAD_FADE, a);
}
