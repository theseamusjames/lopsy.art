import { clamp, mix, smoothstep } from '../../picture.mjs';
import { marks, tooth } from '../../tooth.mjs';

/** Paper under an oil pastel: a greasy film that nearly closes it, clots of several sizes that catch first, and a few ragged holes it slides over. All of it is round-edged: wax has no dust. */
export default function pastelOilClots() {
  const side = 256;
  const clots = marks(side, { count: 760, least: 3, most: 10, long: 1.5, seed: 141 });
  const film = tooth(side, [[1.4, 0.6], [2.4, 1], [5, 0.9]], 142);
  // Low places of the film are holes, few and joined; the rest rolls gently, and the clots stand on it.
  return { width: side, values: film.map((v, i) => clamp(mix(0.05, 0.5, smoothstep(0.02, 0.2, v)) + 0.26 * v + 0.4 * smoothstep(0.3, 0.85, clots[i]))) };
}
