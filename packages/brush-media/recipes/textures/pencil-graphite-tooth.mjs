import { tooth } from '../../tooth.mjs';

/** Fine drawing paper under a hard lead: an even tooth, whose pits grey over with a second layer. */
export default function pencilGraphiteTooth() {
  const side = 256;
  return { width: side, values: tooth(side, [[0.8, 1], [1.6, 0.55], [5, 0.2]], 15).map((v) => 0.32 + 0.62 * v) };
}
