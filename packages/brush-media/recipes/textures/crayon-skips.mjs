import { mix } from '../../picture.mjs';
import { pits, tooth } from '../../tooth.mjs';

/** Paper under a wax crayon: small roundish pits, evenly spread, some bare and some half waxed over, in wax with a tooth of its own. */
export default function crayonSkips() {
  const side = 384;
  const holes = pits(side, { across: 82, least: 1.5, most: 4.8, seed: 101 });
  const fine = tooth(side, [[0.65, 1], [1.3, 0.8]], 102);
  const ragged = tooth(side, [[0.8, 1]], 103);
  return { width: side, values: fine.map((v, i) => Math.max(0.02, mix(0.62, 1, v ** 0.6) * (1 - Math.min(1, holes[i] * (0.4 + 1.1 * ragged[i]))))) };
}
