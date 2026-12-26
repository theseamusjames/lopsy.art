import { lanes } from '../../bristles.mjs';
import { clamp, drawn } from '../../picture.mjs';

/**
 * A palette knife's edge on the canvas, as a height: a straight thin bar. It
 * bears down unevenly along its length, a few nicks in it draw lines through
 * the paint, and a bead is pushed out at both corners.
 */
export default function knifeEdge() {
  const [width, height] = [12, 160];
  const bands = lanes(851, 7, (random) => 0.6 + 0.4 * random(), 1);
  const lines = lanes(852, 64, (random) => (random() < 0.16 ? 0.1 : 0.9 + 0.1 * random()), 1);
  const values = drawn(width, height, (x, y) => {
    const corner = Math.min(y, 1 - y) * height;
    const load = corner < 9 ? 1 : bands(y).load * lines(y).load;
    return load * clamp(Math.min(x, 1 - x) * width / 1.2) * clamp(corner / 5);
  });
  return { width, height, values };
}
