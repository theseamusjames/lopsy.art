import { drawn, noise, smoothstep } from '../../picture.mjs';

/** A cut felt tip, worn round: soft all round, and here and there a fibre that gives a little less. */
export default function markerChisel() {
  const side = 80;
  const [long, thick, round] = [37, 18, 15];
  const values = drawn(side, side, (px, py) => {
    const x = (px - 0.5) * side;
    const y = (py - 0.5) * side;
    // One end is worn more than the other.
    const dx = Math.abs(x + 0.6) - (long - round);
    const dy = Math.abs(y + x * 0.05) - (thick + (x > 0 ? -1.5 : 0) - round);
    const outside = Math.hypot(Math.max(0, dx), Math.max(0, dy)) + Math.min(0, Math.max(dx, dy)) - round;
    return (1 - smoothstep(-4.5, 0.5, outside)) * (0.9 + 0.1 * noise(px, py, 23, 23, 41));
  });
  return { width: side, values };
}
