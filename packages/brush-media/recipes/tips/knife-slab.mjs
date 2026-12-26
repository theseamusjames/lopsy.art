import { lanes } from '../../bristles.mjs';
import { clamp, drawn } from '../../picture.mjs';

/** The slab of paint a palette knife spreads, as a height: the same thin bar, in a few broad bands. */
export default function knifeSlab() {
  const [width, height] = [12, 160];
  const bands = lanes(853, 9, (random) => 0.5 + 0.5 * random(), 1);
  const values = drawn(width, height, (x, y) => {
    const corner = Math.min(y, 1 - y) * height;
    return (corner < 9 ? 1 : bands(y).load) * clamp(Math.min(x, 1 - x) * width / 1.2) * clamp(corner / 5);
  });
  return { width, height, values };
}
