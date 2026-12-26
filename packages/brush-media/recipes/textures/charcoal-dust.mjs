import { smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Rough charcoal paper: dust in crumbs on its hills, a haze of it in the pits, and thinner patches. */
export default function charcoalDust() {
  const side = 384;
  const hills = tooth(side, [[0.65, 1], [1.2, 1], [2.4, 0.35], [8, 0.2]], 61);
  return { width: side, values: hills.map((v) => 0.12 + 0.88 * smoothstep(0.14, 0.98, v)) };
}
