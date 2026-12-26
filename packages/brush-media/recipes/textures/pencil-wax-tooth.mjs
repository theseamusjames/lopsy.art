import { smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Fine paper under a wax pencil: the wax slides over the pits, and they stay paper. */
export default function pencilWaxTooth() {
  const side = 256;
  const hills = tooth(side, [[0.6, 1], [1, 1], [2, 0.3]], 51);
  return { width: side, values: hills.map((v) => 0.03 + 0.97 * smoothstep(0.08, 0.7, v)) };
}
