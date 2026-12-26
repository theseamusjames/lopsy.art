import { clamp, drawn, mix, noise } from '../../picture.mjs';

/**
 * A big soft ink brush pressed down, as a height: a wide belly, the hairs
 * drawn together behind it (to the left: it turns with the stroke), and a
 * skirt that is not quite round. Blend it by height.
 */
export default function inkSumiBelly() {
  const side = 112;
  const discs = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return [mix(0.2, -0.66, t), 0.72 * (1 - t ** 2.2) + 0.12 * t];
  });
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    let inside = -1;
    for (const [cx, r] of discs) inside = Math.max(inside, r - Math.hypot(x - cx, y));
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const skirt = (noise(turn, 0.5, 23, 1, 7) - 0.5) * 0.06;
    return clamp(((inside + skirt) * side) / 2 / 3.5);
  });
  return { width: side, values };
}
