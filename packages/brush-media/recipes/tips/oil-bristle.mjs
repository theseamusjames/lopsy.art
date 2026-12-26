import { clumps, hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * A hog bristle filbert from its end: a few stiff clumps of uneven width with
 * furrows between them, coarse bristles in each, and the middle ones the
 * longest. Paint is thick along the middle of a clump and thin at its sides.
 */
export default function oilBristle() {
  const [width, height] = [60, 104];
  const clump = clumps(829, 8, 1);
  const values = drawn(width, height, (x, y) => {
    const c = clump(y);
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2.8));
    // A furrow is as wide between thin clumps as between thick ones.
    const beside = (c.middle * c.wide * height) / 2;
    const furrow = mix(0.42 + 0.35 * c.chance[1], 1, smoothstep(0.2, 3.4, beside));
    const load = mix(0.92, 1, c.chance[0]) * mix(0.88, 1, hairs(y, 17, 824)) * furrow;
    const uneven = hairs(y, 13, 826);
    const [from, to] = [0.5 - (0.3 + 0.18 * uneven) * round, 0.5 + (0.28 + 0.2 * c.chance[1]) * round];
    return load * clamp((x - from) * width / 5) * clamp((to - x) * width / 5) * clamp(((1 - Math.abs(v)) * height) / 2 / 2.2);
  });
  return { width, height, values };
}
