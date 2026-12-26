import { clamp, drawn, noise } from '../../picture.mjs';

/**
 * A big soft ink brush as a height: broad and blunt, in clumps of hair. Where
 * it is pressed hard the clumps run together; where it is hardly pressed they
 * part, and a stroke's end splits. Blend it by height with an even texture; it
 * turns with the stroke, its right side ahead.
 */
export default function inkSumiBelly() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [(px - 0.54) * 2, (py - 0.5) * 2];
    const turn = Math.atan2(y, x);
    // Fuller behind than ahead, and never quite round.
    const reach = Math.hypot(x, y) / (0.86 - 0.08 * Math.cos(turn) + 0.03 * Math.sin(turn * 3 + 1));
    const clumps = noise(py, 0.5, 17, 1, 51) * 0.55 + noise(py, 0.5, 37, 1, 52) * 0.45;
    return clamp((1 - reach) * (1 - 0.25 * clamp((0.62 - clumps) / 0.35)));
  });
  return { width: side, values };
}
