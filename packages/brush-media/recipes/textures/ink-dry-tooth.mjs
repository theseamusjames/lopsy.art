import { mix } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/**
 * Drawing paper under a nearly dry ink brush: long low swells, over which
 * neighbouring hairs lose touch together and the gaps between them open and
 * close, and very little tooth, that roughens where they do. As high as it is
 * bright (`isRanked: false`).
 */
export default function inkDryTooth() {
  const side = 256;
  return { width: side, values: tooth(side, [[1.4, 0.13], [3, 0.2], [7, 0.8], [14, 0.8]], 4031).map((v) => mix(0.38, 0.8, v)) };
}
