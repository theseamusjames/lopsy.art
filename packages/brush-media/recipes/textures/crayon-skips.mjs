import { smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Paper under a wax crayon: the hollows it skips are bare, and the wax between them lies thick and thin. */
export default function crayonSkips() {
  const side = 384;
  const hollows = tooth(side, [[0.8, 0.7], [1.6, 1], [2.8, 0.35]], 101);
  const wax = tooth(side, [[1.2, 0.6], [6, 1]], 102);
  return { width: side, values: hollows.map((v, i) => smoothstep(0.1, 0.36, v) * (0.66 + 0.34 * wax[i])) };
}
