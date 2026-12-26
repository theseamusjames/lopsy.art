import { clamp, drawn, noise, smoothstep } from '../../picture.mjs';

/**
 * A big ink brush pressed down, as a height: lanes of hair, each with much ink
 * or little. The tip turns with the stroke, its right side ahead, so a lane is
 * a streak along it, round corners too; blended by height with a texture that
 * falls, the lanes run dry one after the other, the poorest first.
 */
export default function inkSumiHairs() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x);
    const reach = Math.hypot(x, y) / (0.95 + 0.02 * Math.sin(turn * 5 + 1) + 0.012 * Math.sin(turn * 11));
    // Clumps, and hairs in them. The skirt carries less than the belly.
    const hair = noise(py, 0.5, 11, 1, 51) * 0.35 + noise(py, 0.5, 47, 1, 52) * 0.65;
    const load = 0.27 + 0.7 * smoothstep(0.36, 0.86, hair) * (1 - 0.2 * Math.abs(y) ** 3);
    return load * clamp(((1 - reach) * side) / 2 / 2.5);
  });
  return { width: side, values };
}
