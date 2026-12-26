import { clamp, drawn, fractal, grain, levelled, smoothstep } from '../../picture.mjs';

/**
 * A wash dried on cold-pressed paper: pigment that drifted into wide darker
 * and paler pools, and fine sharp grains of it in the paper's hollows, thick
 * in some places and gone in others. In 48 steps, to keep the file small.
 */
export default function watercolorGranules() {
  const side = 512;
  const pools = levelled(drawn(side, side, (x, y) => fractal(x + 0.06 * fractal(x, y, 4, 2, 911), y, 3, 4, 912, 0.55)));
  const hollows = levelled(drawn(side, side, (x, y) => grain(x, y, 97, 93, 913) * 0.3 + grain(x, y, 211, 207, 914) * 0.7));
  const where = levelled(drawn(side, side, (x, y) => fractal(x, y, 7, 3, 915)));
  return {
    width: side,
    values: pools.map((pool, i) => {
      const granule = smoothstep(0.66, 0.86, hollows[i]) * (0.25 + 0.75 * where[i]);
      return Math.round(clamp(0.42 + 0.4 * pool + 0.17 * granule) * 47) / 47;
    }),
  };
}
