import { clamp, drawn } from '../../picture.mjs';

/**
 * A pointed steel nib as a height, for a texture blended by height: a hair at
 * its peak, and squarish lower down, as two tines spread by a heavy hand are.
 */
export default function inkSplitNib() {
  const side = 64;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [Math.abs(px * 2 - 1), Math.abs(py * 2 - 1)];
    const reach = Math.hypot(x, y);
    const square = (x ** 5 + y ** 5) ** 0.2 * 1.06;
    return clamp(1 - (reach + (square - reach) * clamp(reach * 2.5)));
  });
  return { width: side, values };
}
