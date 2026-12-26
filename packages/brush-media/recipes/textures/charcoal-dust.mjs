import { tooth } from '../../tooth.mjs';

/** Laid paper: close ribs across the sheet, and dust that lies thicker in some places. */
export default function charcoalDust() {
  const side = 384;
  return { width: side, values: tooth(side, [[0.9, 1], [1.5, 0.5], [16, 0.3]], 61, (x, y) => 0.75 * Math.sin(y * 64 * 2 * Math.PI)) };
}
