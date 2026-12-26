import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A flat synthetic brush from its end: a bar across the way it goes, of many
 * fine, even hairs, each with a little more paint or less. It is set down
 * nearly square; the hairs leave the paper one after the other, some well
 * after the rest.
 */
export default function acrylicFlat() {
  const [width, height] = [40, 96];
  const values = drawn(width, height, (x, y) => {
    const corner = Math.min(y, 1 - y) * height;
    // Paint is pushed out to both sides.
    const load = Math.max(mix(0.66, 1, hairs(y, 21, 811)), 0.98 * (1 - smoothstep(2.5, 5, corner)));
    const down = 0.3 + 0.1 * (noise(y, 0.5, 4, 1, 815) - 0.5) + 0.05 * (hairs(y, 9, 816) - 0.5);
    const up = 0.56 + 0.16 * noise(y, 0.5, 5, 1, 818) + 0.24 * hairs(y, 9, 819) ** 3 + 0.04 * hairs(y, 23, 820);
    return load * clamp((x - down) * width / 1.8) * clamp((up - x) * width / 1.8) * clamp(corner / 1.8);
  });
  return { width, height, values };
}
