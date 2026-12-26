import { clamp, drawn } from '../../picture.mjs';

/**
 * The edge of a square-cut steel nib as a height: over half where the steel
 * is, long, a twelfth as thick, with sharp corners, and sloping past it.
 * Blend it by height with an even texture.
 */
export default function inkChiselNib() {
  const side = 128;
  const [long, thick] = [62, 6.2];
  const values = drawn(side, side, (px, py) => {
    const inside = Math.min(long - Math.abs(px - 0.5) * side, thick - Math.abs(py - 0.5) * side);
    // High in the middle of the steel: a small nib is read from few texels, and must not pale.
    return clamp(0.5 + 0.045 * inside + 0.16 * Math.max(0, inside - 2.5));
  });
  return { width: side, values };
}
