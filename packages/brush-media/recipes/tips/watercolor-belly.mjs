import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix } from '../../picture.mjs';

/**
 * A wet round brush laid down, pointing back along its stroke: a full belly in
 * front and a point behind, as a stroke that goes to the right trails it. Its
 * rim is firm all round, as water's is: the wash ends there at once.
 */
export default function watercolorBelly() {
  const [width, height] = [112, 88];
  const discs = Array.from({ length: 48 }, (_, i) => {
    const t = i / 47;
    return [mix(0.29, -1.14, t), 0.92 * (1 - t ** 1.7) + 0.02 * (1 - t)];
  });
  const values = drawn(width, height, (px, py) => {
    const [x, y] = [(px * 2 - 1) * (width / height), py * 2 - 1];
    let inside = -1;
    for (const [cx, r] of discs) inside = Math.max(inside, r - Math.hypot(x - cx, y));
    return clamp((inside * height) / 2 / 1.7) * mix(0.9, 1, hairs(py, 7, 901));
  });
  return { width, height, values };
}
