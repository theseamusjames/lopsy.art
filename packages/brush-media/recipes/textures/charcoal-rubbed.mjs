import { mix } from '../../picture.mjs';
import { marks, tooth } from '../../tooth.mjs';

/** Paper whose tooth charcoal dust has been rubbed into: clouds of every size, soft all round, and here and there a darker crumb. */
export default function charcoalRubbed() {
  const side = 256;
  const clouds = tooth(side, [[2.2, 0.3], [4.5, 0.45], [10, 0.8], [22, 1]], 132);
  const paper = tooth(side, [[1.1, 1], [1.8, 0.6]], 131);
  const crumbs = marks(side, { count: 300, least: 2.6, most: 5, long: 1.3, seed: 133 });
  return { width: side, values: clouds.map((v, i) => 0.32 + 0.35 * mix(v, paper[i], 0.26) + 0.16 * crumbs[i] ** 1.5) };
}
