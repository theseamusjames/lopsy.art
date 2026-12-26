import { drawn, noise, smoothstep } from '../../picture.mjs';

/**
 * A cut felt tip: a straight slab with worn corners. It gives most along its
 * middle, so that where it rests the dye blooms and has no border; and its
 * fibres, which lie across its length, give a little more or less.
 */
export default function markerChisel() {
  const side = 112;
  const [long, thick, round] = [53, 25, 11];
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [Math.abs(px - 0.5) * side, Math.abs(py - 0.5) * side];
    const [dx, dy] = [x - (long - round), y - (thick - round)];
    const outside = Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy)) - round;
    const middle = 1 - 0.13 * smoothstep(0.15, 1, y / thick) - 0.06 * smoothstep(0.55, 1, x / long);
    return (1 - smoothstep(-3.2, 0.4, outside)) * middle * (0.95 + 0.05 * noise(px, 0.5, 29, 1, 41));
  });
  return { width: side, values };
}
