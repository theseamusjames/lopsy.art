import { clamp, drawn, randomFrom, smoothstep } from '../../picture.mjs';

/**
 * A big ink brush pressed down, as a height: hairs in clumps that carry much
 * ink or little. A stroke keeps the strongest of what passes over a place, so
 * each clump is a lane along it; blended by height with a texture that falls,
 * the lanes run dry one after the other, the poorest first.
 */
export default function inkSumiHairs() {
  const side = 112;
  const random = randomFrom(4711);
  // As a sunflower's seeds lie: from every side they hide each other least, so
  // whichever way a stroke goes its lanes are spread across it.
  const count = 46;
  const clumps = Array.from({ length: count }, (_, i) => {
    const reach = 0.9 * Math.sqrt((i + 0.6) / count);
    const turn = i * Math.PI * (3 - Math.sqrt(5)) + (random() - 0.5) * 0.3;
    return { cx: Math.cos(turn) * reach, cy: Math.sin(turn) * reach, wide: 0.016 + random() ** 2 * 0.05, load: 0.4 + 0.6 * random() ** 1.3 };
  });
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x);
    const reach = Math.hypot(x, y) / (0.95 + 0.02 * Math.sin(turn * 5 + 1) + 0.012 * Math.sin(turn * 11));
    let height = 0.38;
    for (const c of clumps) height = Math.max(height, c.load * (1 - smoothstep(c.wide * 0.7, c.wide * 1.3 + 0.012, Math.hypot(x - c.cx, y - c.cy))));
    return height * clamp(((1 - reach) * side) / 2 / 2.5);
  });
  return { width: side, values };
}
