import { smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** A slate or rough board under chalk: coarse crumbs, with bare specks among them. */
export default function chalkCrumble() {
  const side = 384;
  const hills = tooth(side, [[0.7, 0.9], [1.45, 1], [2.8, 0.35]], 81);
  return { width: side, values: hills.map((v) => 0.03 + 0.97 * smoothstep(0.1, 0.6, v)) };
}
