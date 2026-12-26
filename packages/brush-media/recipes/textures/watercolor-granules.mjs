import { clamp, drawn, fractal, levelled, mix, smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/**
 * A wash dried on cold-pressed paper: pigment that drifted into wide darker
 * and paler pools, and settled in the paper's hollows: soft-edged, of all
 * sizes, in no direction, and heavy only where the wash pooled. In 48 steps,
 * to keep the file small.
 */
export default function watercolorGranules() {
  const side = 448;
  const pools = levelled(drawn(side, side, (x, y) => fractal(x + 0.06 * fractal(x, y, 4, 2, 911), y, 3, 4, 912, 0.5)));
  const hollows = tooth(side, [[0.7, 0.55], [1.15, 0.9], [2, 0.6], [3.6, 0.35]], 913);
  return {
    width: side,
    values: pools.map((pool, i) => {
      const settled = smoothstep(0.4, 1, hollows[i]) ** 1.5 * mix(0.25, 1, smoothstep(0.3, 0.9, pool));
      const bare = smoothstep(0.75, 1, 1 - hollows[i]) * 0.05;
      return Math.round(clamp(0.38 + 0.36 * pool + 0.15 * settled - bare) * 47) / 47;
    }),
  };
}
