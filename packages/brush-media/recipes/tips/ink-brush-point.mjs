import { clamp, drawn } from '../../picture.mjs';

/**
 * A pointed brush laid down, as a height: drops within drops, from a hair at
 * its belly to a long one whose hairs draw together behind. Blended by height
 * with an even texture, how far it is pressed is how much of it marks: the edge
 * is as crisp for a hair as for a full stroke. It turns with the stroke, its
 * right side ahead; its length rounds a stroke's shoulders.
 */
export default function inkBrushPoint() {
  const side = 128;
  // No deeper than a full press cuts: the picture is then as large as the mark.
  const deep = 0.37;
  const [ahead, behind, wide] = [0.42, 0.9, 0.42];
  const values = drawn(side, side, (px, py) => {
    const x = (px * 2 - 1) * deep - 0.12;
    // The point lies a little to one side.
    const y = (py * 2 - 1) * deep + (x < 0 ? 0.05 * x : 0);
    const [length, bend] = x < 0 ? [behind, 1.55] : [ahead, 1.8];
    return clamp(1 - ((Math.abs(x) / length) ** bend + (Math.abs(y) / wide) ** bend) ** (1 / bend));
  });
  return { width: side, values };
}
