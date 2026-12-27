import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/** A fingertip that rubs charcoal: broad and full, a little firmer on one side, dragging dust off into nothing on the other, and lost before and behind, so that a stroke has no end. It turns with the stroke: its right side leads. */
export default function charcoalFinger() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const across = smoothstep(-1, -0.2, y) * (1 - smoothstep(-0.05, 1, y));
    const bands = 0.6 * noise(0.5, py, 1, 7, 134) + 0.4 * noise(0.5, py, 1, 15, 135);
    const dragged = mix(1, 0.6 + 0.8 * bands, 0.08 + 0.6 * smoothstep(0, 0.8, y));
    // Rounded and drawn out: each band lets go at its own place.
    const reach = Math.abs(x) / (0.62 + 0.34 * noise(0.5, py, 1, 6, x > 0 ? 136 : 137));
    const along = clamp(1 - reach) ** 1.5 * (1 + 0.9 * clamp(reach));
    return clamp(1.18 * across * dragged * along);
  });
  return { width: side, values };
}
