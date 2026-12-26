import { clamp, drawn } from '../../picture.mjs';

/** A cut felt tip: a straight slab with hardly worn corners, as crisp as the paper lets ink be. */
export default function markerChisel() {
  const side = 112;
  const [long, thick, round] = [53, 24, 5];
  const values = drawn(side, side, (px, py) => {
    const [dx, dy] = [Math.abs(px - 0.5) * side - (long - round), Math.abs(py - 0.5) * side - (thick - round)];
    const outside = Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy)) - round;
    return clamp(0.5 - outside / 9);
  });
  return { width: side, values };
}
