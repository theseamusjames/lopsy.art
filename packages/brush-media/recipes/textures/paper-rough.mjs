import { drawn, fractal, grain, levelled, mix } from '../../picture.mjs';

/**
 * Rough watercolor paper as a height. Its peaks are of all sizes: broad
 * pebbles, small ones on their shoulders and a fine tooth over both, closer
 * together here and further apart there. In 32 steps, to keep the file small.
 */
export default function paperRough() {
  const side = 384;
  const values = levelled(drawn(side, side, (x, y) => {
    const pebbles = Math.abs(grain(x, y, 43, 41, 871) - 0.5) * 2;
    const small = grain(x, y, 87, 91, 872);
    const tooth = grain(x, y, 171, 167, 873);
    const where = fractal(x, y, 5, 3, 874);
    return (1 - pebbles) * 0.5 + small * mix(0.25, 0.65, where) + tooth * 0.42 + where * 0.3;
  }));
  return { width: side, values: values.map((v) => Math.round(v * 31) / 31) };
}
