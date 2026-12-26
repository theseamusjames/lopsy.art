import { clamp, drawn } from '../../picture.mjs';

/**
 * A round point as a height: the top of a cone, as far down as a pen is ever
 * cut. Blended by height with an even texture, its line is as crisp at any
 * size, and where ink gathers it is a rounder, wider spot.
 */
export default function inkPoint() {
  const side = 64;
  return { width: side, values: drawn(side, side, (x, y) => clamp(1 - Math.hypot(x - 0.5, y - 0.5) * 2 * 0.42)) };
}
