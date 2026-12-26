import { tooth } from '../../tooth.mjs';

/**
 * Rough watercolor paper as a height: peaks from specks to broad pebbles, none
 * in rows, and as many in one place as in another, so that what a dry brush
 * leaves thins with its paint and not with the paper. In 32 steps, to keep the
 * file small.
 */
export default function paperRough() {
  const side = 320;
  const heights = tooth(side, [[0.65, 0.9], [1.1, 0.9], [1.9, 0.5], [3.2, 0.18]], 871);
  return { width: side, values: heights.map((h) => Math.round(h * 31) / 31) };
}
