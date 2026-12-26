import { tooth } from '../../tooth.mjs';

/** Smooth drawing paper under a soft lead: a silky, even tooth, mostly high, with few pits, and none as deep as the next. */
export default function pencilSoftTooth() {
  const side = 256;
  return { width: side, values: tooth(side, [[0.55, 1], [0.95, 0.6], [7, 0.12]], 41).map((v) => 0.16 + 0.82 * v ** 0.55) };
}
