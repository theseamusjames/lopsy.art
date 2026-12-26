import { clamp, drawn, fractal, levelled, mix, noise } from '../../picture.mjs';

/** Rough watercolor paper as a wash leaves it: pigment settled in the pits, and paler and darker pools. */
export default function paperColdPress() {
  const side = 512;
  const grain = levelled(drawn(side, side, (x, y) => noise(x, y, 128, 128, 21) * 0.45 + noise(x, y, 77, 71, 22) * 0.4 + noise(x, y, 220, 220, 23) * 0.15), 0.02, 0.98);
  const pools = levelled(drawn(side, side, (x, y) => fractal(x, y, 9, 4, 24, 0.6)));
  // Never far from full: a wash is a sheet of colour first.
  return { width: side, values: grain.map((g, i) => clamp(mix(0.76, 1, pools[i]) - 0.24 * g ** 1.7 + 0.04)) };
}
