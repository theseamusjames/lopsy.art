import { clamp, drawn } from '../../picture.mjs';

/** The edge of a broad steel nib, flat on the paper: long, and a sixth as thick. */
export default function inkChiselNib() {
  const side = 40;
  const [long, thick, round] = [19, 3.4, 1];
  const values = drawn(side, side, (px, py) => {
    const x = Math.abs(px - 0.5) * side - (long - round);
    const y = Math.abs(py - 0.5) * side - (thick - round);
    const outside = Math.hypot(Math.max(0, x), Math.max(0, y)) + Math.min(0, Math.max(x, y)) - round;
    // An edge of two texels, or a small nib's would be stepped.
    return clamp(0.5 - outside / 2);
  });
  return { width: side, values };
}
