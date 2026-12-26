import { drawn, fractal, grain, levelled } from '../../picture.mjs';

/**
 * Rough watercolor paper as a height: small sharp peaks, and wide shallow
 * hollows that a dry brush misses altogether. In 32 steps, to keep the file
 * small.
 */
export default function paperRough() {
  const side = 320;
  const values = levelled(drawn(side, side, (x, y) =>
    fractal(x, y, 37, 3, 871, 0.95) + (grain(x, y, 71, 67, 872) - 0.5) * 0.7 + (fractal(x, y, 7, 2, 874) - 0.5) * 0.35));
  return { width: side, values: values.map((v) => Math.round(v * 31) / 31) };
}
