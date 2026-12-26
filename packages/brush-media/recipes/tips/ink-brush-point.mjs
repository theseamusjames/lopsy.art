import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A pointed brush laid down, as a height: a flame, its point to the left where
 * the hairs end: turned with the stroke, that trails, and a stroke starts from
 * a point. All round, it rises over the same narrow rim, so every side
 * of a stroke is as crisp. Inside, some hairs carry less: where the texture
 * says the brush runs low, they leave fine streaks.
 */
export default function inkBrushPoint() {
  const side = 80;
  // Discs along the middle, from the belly to the point: round shoulders.
  const discs = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return [mix(0.38, -0.7, t), 0.46 * (1 - t ** 1.8) + 0.1];
  });
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    let inside = -1;
    for (const [cx, r] of discs) inside = Math.max(inside, r - Math.hypot(x - cx, y));
    const rim = clamp((inside * side) / 2 / 5);
    // Lanes along the way the stroke goes.
    const hair = noise(py, 0.5, 19, 1, 61) * 0.5 + noise(py, 0.5, 43, 1, 62) * 0.5;
    const load = 0.35 + 0.65 * smoothstep(0.3, 0.75, hair);
    return rim * load;
  });
  return { width: side, values };
}
