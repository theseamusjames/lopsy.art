import { clamp } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/**
 * How far water carries paint over wet paper, as a height: slow clouds, lobes
 * of every size on them, a few backruns, where water pushed paint to a
 * crinkled line, and a little pigment that settled in grains. Never far from
 * the middle but at the lobes, so that a wash changes slowly.
 */
export default function watercolorBloom() {
  const side = 256;
  const clouds = tooth(side, [[11, 1], [26, 0.6]], 929);
  const lobes = tooth(side, [[1.2, 0.3], [2.6, 0.6], [6, 0.9], [13, 0.9]], 931);
  const pushed = tooth(side, [[1.6, 0.05], [4, 0.1], [20, 1]], 933);
  const grains = tooth(side, [[0.7, 1]], 935);
  return {
    width: side,
    values: clouds.map((c, i) => {
      // Paint piles up on one side of a backrun's line and thins away from it.
      const past = pushed[i] - 0.8;
      const backrun = past > 0 ? Math.exp(-past / 0.05) * Math.min(1, past / 0.006) : 0;
      return clamp(0.32 + 0.18 * c + 0.46 * (lobes[i] - 0.5) + 0.14 * backrun + 0.1 * (grains[i] - 0.5) * c);
    }),
  };
}
