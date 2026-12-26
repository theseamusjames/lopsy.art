import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * A wet round brush laid down, pointing back along its stroke: a full belly in
 * front and a point behind, as a stroke that goes to the right trails it. Its
 * two sides are wet by different amounts, so that one edge of a stroke dries
 * hard and the other softer.
 */
export default function watercolorBelly() {
  const [width, height] = [112, 88];
  const discs = Array.from({ length: 48 }, (_, i) => {
    const t = i / 47;
    return [mix(0.29, -1.12, t), 0.92 * (1 - t ** 1.7) + 0.03 * (1 - t)];
  });
  const values = drawn(width, height, (px, py) => {
    const [x, y] = [(px * 2 - 1) * (width / height), py * 2 - 1];
    let inside = -1;
    for (const [cx, r] of discs) inside = Math.max(inside, r - Math.hypot(x - cx, y));
    const wet = mix(3, 5.5, smoothstep(-0.6, 0.7, y));
    return clamp((inside * height) / 2 / wet) * mix(0.9, 1, hairs(py, 9, 901));
  });
  return { width, height, values };
}
