import { clamp, drawn } from '../../picture.mjs';

/**
 * A pointed steel nib as a height, for an even texture blended by height: a
 * cone. How far the nib is pressed is how far down it is cut, so its line
 * opens from a hair, its edge is as sharp at any width, and a rest is a bead.
 */
export default function inkSplitNib() {
  const side = 96;
  return { width: side, values: drawn(side, side, (x, y) => clamp(1 - Math.hypot(x - 0.5, y - 0.5) * 2)) };
}
