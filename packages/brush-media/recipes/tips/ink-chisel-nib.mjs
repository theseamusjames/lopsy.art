import { clamp, drawn } from '../../picture.mjs';

/**
 * The edge of a square-cut steel nib as a height: over half where the steel
 * is, long, a twelfth as thick, with sharp corners, and sloping past it.
 * Blend it by height with an even texture.
 */
export default function inkChiselNib() {
  const side = 128;
  const [long, thick] = [62, 6.2];
  const values = drawn(side, side, (px, py) => clamp(0.5 + 0.045 * Math.min(long - Math.abs(px - 0.5) * side, thick - Math.abs(py - 0.5) * side)));
  return { width: side, values };
}
