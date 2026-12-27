import { mix } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Smooth drawing paper under a thin hard lead: a tooth finer than the line, that leaves a few sparks of white and never breaks its edge. */
export default function pencilLeadSparkle() {
  const side = 256;
  const fine = tooth(side, [[0.6, 1], [1, 0.7]], 121);
  const slow = tooth(side, [[7, 1]], 122);
  // Most of it is nearly level; only its lowest places spark.
  return { width: side, values: fine.map((v, i) => 0.5 + 0.44 * mix(v ** 0.35, slow[i], 0.2)) };
}
