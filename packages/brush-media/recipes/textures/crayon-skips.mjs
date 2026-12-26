import { mix, smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Paper under a wax crayon: hollows of every size, some bare and some touched, and wax that lies thick and thin. */
export default function crayonSkips() {
  const side = 384;
  const hollows = tooth(side, [[0.8, 0.5], [1.7, 0.9], [4.5, 0.7]], 101);
  const wax = tooth(side, [[1.2, 0.6], [6, 1]], 102);
  const touched = tooth(side, [[3, 1], [9, 0.8]], 103);
  return { width: side, values: hollows.map((v, i) => mix(0.42 * touched[i], 0.66 + 0.34 * wax[i], smoothstep(0.03, 0.4, v))) };
}
