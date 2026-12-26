/** What the recipes of paint brushes share: a head of bristles, seen from its end. */
import { mix, randomFrom } from './picture.mjs';

/**
 * Bristles side by side across a brush that goes to the right, as lanes from
 * the top of its picture to the bottom. `load(random, share)` says how much
 * paint a lane carries. The answer, for a height `y` (0 to 1), is the lane
 * there: its `load`, its `chance` (two numbers of its own) and how near its
 * `middle` y is (1 there, 0 where it meets the next).
 */
export function lanes(seed, count, load, unevenness = 0.8) {
  const random = randomFrom(seed);
  const widths = Array.from({ length: count }, () => mix(1, 0.25 + random() * 1.7, unevenness));
  const total = widths.reduce((a, b) => a + b, 0);
  let at = 0;
  const all = widths.map((width) => {
    const from = at;
    at += width / total;
    return { from, to: at, load: load(random, (from + at) / 2), chance: [random(), random()] };
  });
  return (y) => {
    const lane = all.find((l) => y < l.to) ?? all[count - 1];
    const middle = 1 - Math.abs((y - lane.from) / (lane.to - lane.from) - 0.5) * 2;
    return { load: lane.load, chance: lane.chance, middle };
  };
}
