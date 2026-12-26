import { mix, smoothstep } from '../../picture.mjs';
import { marks, tooth } from '../../tooth.mjs';

/** Slate under chalk: broken crumbs from dust to grit, over a film that lies thicker in some places. */
export default function chalkCrumble() {
  const side = 384;
  const grit = marks(side, { count: 9000, least: 1.5, most: 7, long: 1.5, seed: 82 });
  const broken = tooth(side, [[0.65, 1], [1.3, 0.6]], 83);
  const film = tooth(side, [[0.7, 0.8], [2.5, 0.4], [14, 1]], 81);
  // Grit and film are one coat: the fine tooth runs through both.
  return { width: side, values: grit.map((v, i) => mix(0.08 + 0.34 * film[i] * (0.5 + broken[i]), 0.6 + 0.4 * broken[i], smoothstep(0.12, 1.02, 0.55 * v + 0.6 * broken[i]))) };
}
