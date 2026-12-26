import { mix } from '../../picture.mjs';
import { marks, tooth } from '../../tooth.mjs';

/** Velour paper: a nap of short soft fibres, every way round, that holds the pigment. */
export default function pastelVelvet() {
  const side = 384;
  const nap = marks(side, { count: 26000, least: 1.2, most: 2.6, long: 3.2, seed: 91 });
  const fine = tooth(side, [[0.6, 1], [1.4, 0.4]], 92);
  return { width: side, values: nap.map((v, i) => mix(v, fine[i], 0.35)) };
}
