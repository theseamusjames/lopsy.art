import { lanes } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/** The paint a flat brush spreads between its hairs, as a height: the same bar, full, thinner at the corners. */
export default function acrylicBody() {
  const [width, height] = [24, 128];
  const wide = lanes(813, 27, (random) => 0.42 + 0.58 * random());
  const values = drawn(width, height, (x, y) => {
    const lane = wide(y);
    const corner = Math.min(y, 1 - y) * height;
    const [from, to] = [0.12 + 0.12 * lane.chance[0], 0.88 - 0.14 * lane.chance[1]];
    return lane.load * mix(0.7, 1, smoothstep(0, 8, corner)) * clamp((x - from) * width / 1.6) * clamp((to - x) * width / 1.6) * clamp(corner / 5);
  });
  return { width, height, values };
}
