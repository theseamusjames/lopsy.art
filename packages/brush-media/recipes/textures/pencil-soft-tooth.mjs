import { tooth } from '../../tooth.mjs';

/** Smooth drawing paper under a soft lead: a fine, even tooth, whose pits take a little too. */
export default function pencilSoftTooth() {
  const side = 256;
  return { width: side, values: tooth(side, [[0.85, 1], [1.5, 0.3]], 41).map((v) => 0.14 + 0.86 * v) };
}
