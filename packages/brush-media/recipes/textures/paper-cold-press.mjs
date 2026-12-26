import { clamp, drawn, fractal, grain, levelled, mix } from '../../picture.mjs';

/** Rough watercolor paper as a wash leaves it: pigment settled in the pits, and paler and darker pools. */
export default function paperColdPress() {
  const side = 512;
  const pits = levelled(drawn(side, side, (x, y) => grain(x, y, 101, 97, 21) * 0.45 + grain(x, y, 61, 57, 22) * 0.4 + grain(x, y, 190, 190, 23) * 0.15), 0.02, 0.98);
  const pools = levelled(drawn(side, side, (x, y) => fractal(x, y, 9, 4, 24, 0.6)));
  // Never far from full: a wash is a sheet of colour first.
  return { width: side, values: pits.map((g, i) => clamp(mix(0.76, 1, pools[i]) - 0.24 * g ** 1.7 + 0.04)) };
}
