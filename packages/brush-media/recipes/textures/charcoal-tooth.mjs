import { mix } from '../../picture.mjs';
import { marks, pits, tooth } from '../../tooth.mjs';

/** Rag paper under a dense stick: creases between its fibres, of every depth, and small pits; the sheet between them takes black. */
export default function charcoalTooth() {
  const side = 384;
  const creases = marks(side, { count: 5200, least: 1.2, most: 3, long: 3, seed: 71 });
  const holes = pits(side, { across: 58, least: 1.6, most: 4.6, seed: 72 });
  const fine = tooth(side, [[0.6, 1], [1.8, 0.7], [9, 0.5]], 73);
  return { width: side, values: fine.map((v, i) => Math.max(0.05, mix(0.22, 1, v ** 0.8) * (1 - 0.42 * creases[i] ** 1.5) * (1 - 0.62 * holes[i]))) };
}
