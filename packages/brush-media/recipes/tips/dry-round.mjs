import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * A round brush nearly out of water, splayed on the paper, as a height: it
 * presses about as hard all across, a little less at the sides, and no hair is
 * quite without paint, or it would draw the same bare line in every stroke.
 */
export default function dryRound() {
  const [width, height] = [72, 96];
  const values = drawn(width, height, (x, y) => {
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2.4));
    const reach = Math.abs(x - 0.5) / Math.max(0.001, (0.32 + 0.14 * hairs(y, 9, 843)) * round);
    const load = mix(0.54, 0.97, hairs(y, 19, 842)) * mix(0.72, 1, smoothstep(0, 0.3, 1 - Math.abs(v)));
    return load * clamp(((1 - reach) * width) / 2 / 3) * clamp(((1 - Math.abs(v)) * height) / 2 / 2);
  });
  return { width, height, values };
}
