import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix } from '../../picture.mjs';

/**
 * A wet round brush laid down, pointing back along its stroke: a full belly in
 * front, narrower and rounded behind, as a stroke that goes to the right trails
 * it. Its rim is firm all round, as water's is: the wash ends there at once.
 */
export default function watercolorBelly() {
  const [width, height] = [136, 112];
  const discs = Array.from({ length: 48 }, (_, i) => {
    const t = i / 47;
    return [mix(0.24, -0.62, t), 0.93 * (1 - 0.46 * t ** 1.5)];
  });
  const values = drawn(width, height, (px, py) => {
    const [x, y] = [(px * 2 - 1) * (width / height), py * 2 - 1];
    let inside = -1;
    for (const [cx, r] of discs) inside = Math.max(inside, r - Math.hypot(x - cx, y));
    return clamp((inside * height) / 2 / 1.5) * mix(0.92, 1, hairs(py, 7, 901));
  });
  return { width, height, values };
}
