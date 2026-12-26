import { drawn, noise, randomFrom, smoothstep } from '../../picture.mjs';

/** A crayon rubbed blunt and scored: the ridges leave streaks along a stroke. It turns with the stroke: its right side leads. */
export default function crayonPoint() {
  const side = 128;
  const random = randomFrom(104);
  // Flat before and behind, and nowhere quite level: a stroke starts and ends unevenly.
  const ridges = Array.from({ length: 20 }, (_, i) => ({
    x: (random() - 0.5) * 0.5, y: -0.7 + (1.4 * (i + random() * 0.8)) / 20, long: 0.1 + random() * 0.16, r: 0.06 + random() * 0.05, full: 0.7 + random() * 0.3,
  }));
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const front = 0.36 + 0.26 * (noise(py, 0.5, 9, 1, 105) - 0.5);
    const back = 0.36 + 0.26 * (noise(py, 0.5, 9, 1, 107) - 0.5);
    const inside = (1 - smoothstep(front - 0.08, front + 0.03, x)) * (1 - smoothstep(back - 0.08, back + 0.03, -x)) * (1 - smoothstep(0.58, 0.9, Math.abs(y) + 0.2 * (noise(px, 0.5, 7, 1, 108) - 0.5)));
    const under = inside * (0.44 + 0.16 * noise(px, py, 6, 6, 106));
    return ridges.reduce((most, d) => {
      const way = Math.hypot(Math.max(Math.abs(x - d.x) - d.long, 0), y - d.y);
      return Math.max(most, d.full * (1 - smoothstep(0.7, 1, way / d.r)));
    }, under);
  });
  return { width: side, values };
}
