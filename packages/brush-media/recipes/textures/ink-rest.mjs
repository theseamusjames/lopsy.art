import { drawn } from '../../picture.mjs';

/**
 * As `ink-even`, but for its middle, where a stroke starts: the nib is set
 * down there, and a little more ink runs out before it moves.
 */
export default function inkRest() {
  const side = 511;
  return { width: side, values: drawn(side, side, (x, y) => (Math.abs(x - 0.5) < 0.6 / side && Math.abs(y - 0.5) < 0.6 / side ? 1 : 0.5)) };
}
