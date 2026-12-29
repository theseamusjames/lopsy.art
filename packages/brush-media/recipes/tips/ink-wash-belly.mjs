import { clamp, drawn, mix, noise } from '../../picture.mjs';

/**
 * A soft brush full of water: a drop, round ahead and drawn out behind, as dark
 * at one side as at the other, with hardly a hair to be seen in it. Its rim is
 * firm, as water's is. It turns with the stroke, its right side ahead.
 */
export default function inkWashBelly() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [(px * 2 - 1) - 0.12, py * 2 - 1];
    const [length, bend] = x < 0 ? [1.08, 1.75] : [0.84, 2];
    const drop = 1 - ((Math.abs(x) / length) ** bend + (Math.abs(y) / 0.95) ** bend) ** (1 / bend);
    const hairs = noise(py, 0.5, 11, 1, 961) * 0.65 + noise(py, 0.5, 29, 1, 962) * 0.35;
    return clamp((drop * side) / 2 / 2) * mix(0.95, 1, hairs);
  });
  return { width: side, values };
}
