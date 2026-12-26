import { mix } from '../../picture.mjs';
import { marks, tooth } from '../../tooth.mjs';

/** Vellum under a wax pencil: fine short fibres, and never quite full, so that a color below shows. */
export default function pencilWaxTooth() {
  const side = 256;
  const fibres = marks(side, { count: 16000, least: 1.1, most: 2, long: 2.2, seed: 52 });
  const fine = tooth(side, [[0.6, 1], [1.1, 0.5]], 51);
  return { width: side, values: fine.map((v, i) => 0.9 * mix(v, fibres[i], 0.45) ** 1.3) };
}
