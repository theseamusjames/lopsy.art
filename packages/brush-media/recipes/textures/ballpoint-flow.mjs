import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';
import { marks } from '../../tooth.mjs';

/**
 * How well a ball is inked, along any line across the tile: smooth and even
 * for the most part, a little more and a little less by turns, here and there
 * a short skip where the ball slid, and now and then a gob it let go. As high
 * as it is bright (`isRanked: false`), so that a firm hand fills the skips.
 */
export default function ballpointFlow() {
  const side = 256;
  const skips = marks(side, { count: 620, least: 1, most: 2.4, long: 5, seed: 311 });
  const gobs = marks(side, { count: 60, least: 2, most: 5, seed: 317 });
  const values = drawn(side, side, (x, y) => {
    const at = Math.floor(y * side) * side + Math.floor(x * side);
    const flow = noise(x, y, 7, 7, 312) * 0.7 + noise(x, y, 24, 24, 313) * 0.3;
    const even = mix(0.4, 0.68, smoothstep(0.2, 0.8, flow));
    return clamp(even - 0.36 * smoothstep(0.2, 1, skips[at]) ** 1.5 + 0.4 * smoothstep(0.5, 0.85, gobs[at]), 0.03, 1);
  });
  return { width: side, values };
}
