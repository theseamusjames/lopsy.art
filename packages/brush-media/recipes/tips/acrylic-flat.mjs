import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A flat synthetic brush from its end: a bar across the way it goes, of many
 * fine, even hairs, each with a little more paint or less. The corners carry
 * less, and the ends of the hairs are nearly level.
 */
export default function acrylicFlat() {
  const [width, height] = [20, 96];
  const values = drawn(width, height, (x, y) => {
    const corner = Math.min(y, 1 - y) * height;
    const load = mix(0.74, 1, hairs(y, 21, 811)) * mix(0.8, 1, smoothstep(0, 9, corner));
    const level = noise(y, 0.5, 40, 1, 815);
    const [from, to] = [0.1 + 0.12 * level, 0.9 - 0.12 * level];
    return load * clamp((x - from) * width / 2.4) * clamp((to - x) * width / 2.4) * clamp(corner / 2.2);
  });
  return { width, height, values };
}
