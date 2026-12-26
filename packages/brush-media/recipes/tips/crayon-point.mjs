import { drawn, noise, randomFrom, smoothstep } from '../../picture.mjs';

/** A crayon's rounded point, scored: the ridges between the scores leave streaks along a stroke. */
export default function crayonPoint() {
  const side = 128;
  const random = randomFrom(104);
  const ridges = Array.from({ length: 20 }, () => {
    const [way, turn] = [Math.sqrt(random()) * 0.78, random() * 2 * Math.PI];
    return { x: Math.cos(turn) * way, y: Math.sin(turn) * way, r: 0.09 + random() * 0.08, full: 0.7 + random() * 0.3 };
  });
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const reach = Math.hypot(x, y) / 0.9;
    const under = (1 - smoothstep(0.86, 1, reach)) * (0.44 + 0.16 * noise(px, py, 6, 6, 105));
    return ridges.reduce((most, d) => Math.max(most, d.full * (1 - smoothstep(0.7, 1, Math.hypot(x - d.x, y - d.y) / d.r))), under);
  });
  return { width: side, values };
}
