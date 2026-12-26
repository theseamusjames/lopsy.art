import { clamp, drawn, mix } from '../../picture.mjs';

/**
 * A pointed brush laid down, as a height: a flame, its point to the left where
 * the hairs end. Turned with the stroke, that trails: a stroke starts from a
 * point. All round it rises over the same narrow rim, so that every side of a
 * stroke is as crisp. Blend it by height with an even texture.
 */
export default function inkBrushPoint() {
  const side = 80;
  // Discs along the middle, from the belly to the point: round shoulders.
  const discs = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return [mix(0.38, -0.78, t), 0.5 * (1 - t ** 1.7) + 0.06];
  });
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    let inside = -1;
    for (const [cx, r] of discs) inside = Math.max(inside, r - Math.hypot(x - cx, y));
    return clamp((inside * side) / 2 / 6);
  });
  return { width: side, values };
}
