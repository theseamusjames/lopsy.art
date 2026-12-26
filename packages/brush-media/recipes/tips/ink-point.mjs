import { clamp, drawn } from '../../picture.mjs';

/**
 * A round point as a height: a cone. Blended by height with an even texture,
 * its line is as crisp at any size, and where ink gathers it is a rounder,
 * wider spot.
 */
export default function inkPoint() {
  const side = 96;
  return { width: side, values: drawn(side, side, (x, y) => clamp(1 - Math.hypot(x - 0.5, y - 0.5) * 2)) };
}
