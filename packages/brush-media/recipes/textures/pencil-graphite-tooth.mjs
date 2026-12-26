import { tooth } from '../../tooth.mjs';

/** Fine drawing paper under a hard lead: an even tooth that a light touch shows, and a firm one closes. */
export default function pencilGraphiteTooth() {
  const side = 256;
  return { width: side, values: tooth(side, [[0.7, 1], [1.2, 0.5]], 15).map((v) => 0.44 + 0.54 * v ** 0.75) };
}
