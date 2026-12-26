import { clamp, drawn, fractal, levelled, mix, smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/**
 * A wash dried on cold-pressed paper: pigment that drifted into wide darker
 * and paler pools, and settled there in the paper's hollows: pinpoints, loose
 * in one place and gathered to soft clusters in another, and hardly any where
 * the wash is pale. In 160 steps, to keep the file small.
 */
export default function watercolorGranules() {
  const side = 448;
  const pools = levelled(drawn(side, side, (x, y) => fractal(x + 0.06 * fractal(x, y, 4, 2, 911), y, 3, 4, 912, 0.5)));
  const grains = tooth(side, [[0.7, 1], [1.2, 0.6]], 913);
  const clusters = tooth(side, [[2.2, 0.8], [4.5, 0.8], [9, 0.5]], 914);
  return {
    width: side,
    values: pools.map((pool, i) => {
      // Hardly any where the wash is pale, and gathered where it lay longest.
      const depth = smoothstep(0.25, 0.95, pool);
      const cluster = smoothstep(0.35, 1, clusters[i]);
      const settled = depth * (0.07 * cluster + 0.2 * smoothstep(0.55, 1, grains[i]) ** 1.5 * (0.15 + 0.85 * cluster));
      return Math.round(clamp(0.36 + 0.38 * pool + settled) * 159) / 159;
    }),
  };
}
