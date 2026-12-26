import { smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Velvety pastel paper: a fine, even nap that holds a thick coat of pigment. */
export default function pastelVelvet() {
  const side = 256;
  const hills = tooth(side, [[0.6, 1], [1, 0.8], [2, 0.3]], 91);
  return { width: side, values: hills.map((v) => 0.12 + 0.88 * smoothstep(0.02, 0.56, v)) };
}
