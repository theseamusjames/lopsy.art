import { tooth } from '../../tooth.mjs';

/** Smooth drawing paper under a soft lead: little lies between its hills and its pits. */
export default function pencilSoftTooth() {
  const side = 256;
  return { width: side, values: tooth(side, [[0.8, 1], [1.5, 0.45], [6, 0.25]], 41).map((v) => 0.4 + 0.56 * v) };
}
