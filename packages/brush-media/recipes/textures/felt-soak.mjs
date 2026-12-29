import { mix } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Uncoated paper that ink soaks into: soft, uneven, drinking more here and less there, so that a wet edge swells and draws in. */
export default function feltSoak() {
  const side = 256;
  return { width: side, values: tooth(side, [[1.1, 0.35], [2.6, 1], [6, 0.7]], 621).map((v) => mix(0.26, 0.84, v)) };
}
