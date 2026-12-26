import { mix, smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** A board under a dense stick: broad tops that take a dark grey at once, and a thin smear in the pits. */
export default function charcoalTooth() {
  const side = 256;
  const tops = tooth(side, [[0.75, 0.8], [1.4, 1], [2.8, 0.35]], 71);
  const smear = tooth(side, [[0.6, 1], [1.3, 0.5]], 72);
  return { width: side, values: tops.map((v, i) => mix(0.18 + 0.2 * smear[i], 0.76 + 0.18 * smear[i], smoothstep(0.02, 0.94, v))) };
}
