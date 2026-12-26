import { lanes } from '../../bristles.mjs';
import { clamp, drawn } from '../../picture.mjs';

/** The paint between an oil brush's bristles, as a height: the same filbert, full, with a ragged rim. */
export default function oilBody() {
  const [width, height] = [72, 128];
  const hairs = lanes(825, 19, (random) => 0.45 + 0.55 * random());
  const values = drawn(width, height, (x, y) => {
    const hair = hairs(y);
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2.6));
    const reach = Math.abs(x - 0.5) / Math.max(0.001, (0.36 + 0.1 * hair.chance[0]) * round);
    return hair.load * clamp(((1 - reach) * width) / 2 / 3) * clamp(((1 - Math.abs(v)) * height) / 2 / 2);
  });
  return { width, height, values };
}
