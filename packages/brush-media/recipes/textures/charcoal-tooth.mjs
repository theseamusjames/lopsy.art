import { pebbles, tooth } from '../../tooth.mjs';

/** A pebbled board under a dense stick: broad flat tops, and cracks between them. */
export default function charcoalTooth() {
  const side = 256;
  const board = pebbles(52, 73);
  const relief = (x, y) => 0.7 * board(x, y);
  return { width: side, values: tooth(side, [[0.85, 0.8], [1.5, 0.6], [3.5, 0.25]], 71, relief) };
}
