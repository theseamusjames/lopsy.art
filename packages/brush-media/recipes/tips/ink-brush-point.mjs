import { clamp, drawn, mix, randomFrom, smoothstep } from '../../picture.mjs';

/**
 * A pointed brush laid down, as a height: a flame, its point to the left where
 * the hairs end. All round, it rises over the same narrow rim, so every side
 * of a stroke is as crisp. Inside, some hairs carry less: where the texture
 * says the brush runs low, they leave fine streaks.
 */
export default function inkBrushPoint() {
  const side = 80;
  // Discs along the middle, from the belly to the point: round shoulders.
  const discs = Array.from({ length: 40 }, (_, i) => {
    const t = i / 39;
    return [mix(0.4, -0.7, t), 0.42 * (1 - t ** 1.8) + 0.1];
  });
  // As a sunflower's seeds lie, so that none hides another from any side.
  const random = randomFrom(612);
  const hairs = Array.from({ length: 34 }, (_, i) => {
    const reach = 0.5 * Math.sqrt((i + 0.5) / 34);
    const turn = i * Math.PI * (3 - Math.sqrt(5));
    return { x: 0.3 + Math.cos(turn) * reach * 1.1, y: Math.sin(turn) * reach, wide: 0.012 + random() ** 2 * 0.05, load: 0.45 + random() * 0.55 };
  });
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    let inside = -1;
    for (const [cx, r] of discs) inside = Math.max(inside, r - Math.hypot(x - cx, y));
    const rim = clamp((inside * side) / 2 / 5);
    let load = 0.35;
    for (const hair of hairs) load = Math.max(load, hair.load * (1 - smoothstep(hair.wide * 0.7, hair.wide * 1.3 + 0.015, Math.hypot(x - hair.x, y - hair.y))));
    return rim * load;
  });
  return { width: side, values };
}
