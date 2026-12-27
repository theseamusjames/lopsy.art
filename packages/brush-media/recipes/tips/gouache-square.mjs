import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, noise } from '../../picture.mjs';

/**
 * A square brush of short, close hairs, full of paint: a short bar with sharp
 * corners, a little bowed, that covers evenly. The hairs do not end quite in a
 * line, least where it lifts.
 */
export default function gouacheSquare() {
  const [width, height] = [60, 112];
  const values = drawn(width, height, (x, y) => {
    const v = y * 2 - 1;
    const from = 0.27 + 0.05 * v * v + 0.03 * noise(y, 0.5, 6, 1, 1221) + 0.03 * hairs(y, 27, 1222);
    const to = 0.78 - 0.08 * v * v - 0.06 * noise(y, 0.5, 5, 1, 1223) - 0.13 * hairs(y, 19, 1224) * noise(y, 0.5, 4, 1, 1225);
    const load = mix(0.86, 1, hairs(y, 13, 1226));
    return load * clamp((x - from) * width / 1.6) * clamp((to - x) * width / 1.6) * clamp((Math.min(y, 1 - y) * height) / 6);
  });
  return { width, height, values };
}
