/** What the recipes of paint brushes share: a head of bristles, seen from its end. */
import { mix, noise, randomFrom, smoothstep } from './picture.mjs';

/**
 * How much paint each hair across a brush carries, for a height `y` (0 to 1)
 * in the picture of one that goes to the right: 0 to 1, every amount between,
 * and no two hairs a like width. `hairs` is how many there are about.
 */
export function hairs(y, hairs, seed) {
  // Bent, so that thick hairs and thin ones lie beside each other.
  const bent = y + (noise(y, 0.5, 5, 1, seed) - 0.5) * 0.12;
  const at = noise((bent + 1) % 1, 0.5, hairs, 1, seed + 1) * 0.65 + noise((bent + 1) % 1, 0.5, hairs * 2 + 1, 1, seed + 2) * 0.35;
  return smoothstep(0.16, 0.84, at);
}

/**
 * Bristles that stick together in clumps, as lanes from the top of a picture
 * to the bottom. The answer, for a height `y`, is the clump there: its
 * `chance` (two numbers of its own), how near its `middle` y is (1 there, 0
 * where it meets the next) and its width, `wide`, as a share of the picture.
 */
export function clumps(seed, count, unevenness = 0.8) {
  const random = randomFrom(seed);
  const widths = Array.from({ length: count }, () => mix(1, 0.25 + random() * 1.7, unevenness));
  const total = widths.reduce((a, b) => a + b, 0);
  let at = 0;
  const all = widths.map((width) => {
    const from = at;
    at += width / total;
    return { from, to: at, chance: [random(), random()] };
  });
  return (y) => {
    const { from, to, chance } = all.find((l) => y < l.to) ?? all[count - 1];
    return { chance, wide: to - from, middle: 1 - Math.abs((y - from) / (to - from) - 0.5) * 2 };
  };
}
