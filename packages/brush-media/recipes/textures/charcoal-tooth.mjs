import { smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Paper under a dense, hard-pressed stick: mostly covered, with sharp small pits. */
export default function charcoalTooth() {
  const side = 256;
  const hills = tooth(side, [[0.65, 0.8], [1.2, 1], [2.2, 0.35]], 71);
  return { width: side, values: hills.map((v) => smoothstep(0.06, 0.46, v)) };
}
