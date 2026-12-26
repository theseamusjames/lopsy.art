import { clamp, drawn, noise, randomFrom, smoothstep } from '../../picture.mjs';

/**
 * A big ink brush pressed down: hair in clumps that carry much ink or little.
 * A stroke keeps the strongest of what passes over a place, so the clumps
 * leave streaks, and between them is where the paper shows first.
 */
export default function inkSumiHairs() {
  const side = 96;
  const random = randomFrom(4711);
  const clumps = [];
  // As a sunflower's seeds lie: from every side they hide each other least, so
  // whichever way a stroke goes its streaks are spread across it.
  const count = 26;
  for (let i = 0; i < count; i++) {
    const reach = 0.93 * Math.sqrt((i + 0.6) / count);
    const turn = i * Math.PI * (3 - Math.sqrt(5)) + (random() - 0.5) * 0.25;
    clumps.push({ cx: Math.cos(turn) * reach, cy: Math.sin(turn) * reach, wide: 0.014 + random() ** 2 * 0.05, load: 0.9 + random() * 0.1 });
  }
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const reach = Math.hypot(x, y) / (0.93 + 0.05 * (noise(turn, 0.5, 11, 1, 5) * 2 - 1));
    const body = 1 - smoothstep(0.9, 1, reach);
    let hairs = 0;
    for (const c of clumps) {
      const d = Math.hypot(x - c.cx, y - c.cy);
      hairs = Math.max(hairs, c.load * (1 - smoothstep(c.wide * 0.6, c.wide * 1.4 + 0.015, d)));
    }
    // Just enough that where the paper takes ink, all of it is black.
    return clamp(Math.max(hairs, body * 0.505));
  });
  return { width: side, values };
}
