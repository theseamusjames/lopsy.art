import { smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Drawing paper under a soft, dark lead: broad hills that fill at once, and pits it only reaches when pressed. */
export default function pencilSoftTooth() {
  const side = 384;
  const hills = tooth(side, [[0.6, 1], [1, 0.9], [1.8, 0.2]], 41);
  return { width: side, values: hills.map((v) => 0.1 + 0.9 * smoothstep(0.06, 0.74, v)) };
}
