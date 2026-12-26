import { clamp, drawn } from '../../picture.mjs';

/** A cut felt tip: a slab with worn corners, and an edge the paper drinks from. */
export default function markerChisel() {
  const side = 80;
  const [long, thick, round] = [37, 17, 8];
  const values = drawn(side, side, (px, py) => {
    const x = Math.abs(px - 0.5) * side - (long - round);
    const y = Math.abs(py - 0.5) * side - (thick - round);
    const outside = Math.hypot(Math.max(0, x), Math.max(0, y)) + Math.min(0, Math.max(x, y)) - round;
    const t = clamp(0.5 - outside / 3.6);
    return t * t * (3 - 2 * t);
  });
  return { width: side, values };
}
