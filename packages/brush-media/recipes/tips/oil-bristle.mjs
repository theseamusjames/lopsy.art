import { clumps, hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * A hog bristle filbert from its end: a few stiff clumps of uneven width with
 * open furrows between them, coarse bristles in each, and the middle ones the
 * longest. Paint is thick along the middle of a clump and thin at its sides,
 * and no two clumps end alike.
 */
export default function oilBristle() {
  const [width, height] = [64, 104];
  const clump = clumps(834, 7, 1);
  const values = drawn(width, height, (x, y) => {
    const c = clump(y);
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 3));
    const beside = (c.middle * c.wide * height) / 2;
    // At the two sides there is no clump beyond, and no furrow.
    const furrow = mix(0.5 + 0.2 * c.chance[1], 1, Math.max(smoothstep(0.2, 3.6, beside), smoothstep(0.9, 0.97, Math.abs(v))));
    const load = mix(0.92, 1, c.chance[0]) * mix(0.82, 1, hairs(y, 13, 824)) * furrow;
    const [long, short] = [hairs(y, 11, 826), hairs(y, 9, 828)];
    const [from, to] = [0.5 - (0.27 + 0.1 * c.chance[1] + 0.09 * long) * round, 0.5 + (0.2 + 0.14 * c.chance[0] + 0.14 * short) * round];
    return load * clamp((x - from) * width / 2) * clamp((to - x) * width / 2) * clamp(((1 - Math.abs(v)) * height) / 2 / 1.8);
  });
  return { width, height, values };
}
