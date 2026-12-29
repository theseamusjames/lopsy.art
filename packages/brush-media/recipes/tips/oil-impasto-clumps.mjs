import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, noise } from '../../picture.mjs';

/** From one side of the brush to the other: how wide each ridge of paint is, how high it stands, and how deep the furrow after it. */
const RIDGES = [[0.13, 0.8, 0.7], [0.31, 1, 1], [0.045, 0.62, 0.8], [0.2, 0.9, 0.35], [0.07, 0.72, 1], [0.245, 1, 0]];
/** How much of the brush, at either side, is only a thin smear beyond the ridges. */
const SMEAR = 0.075;

/**
 * A worn, stiff brush heaped with paint, from its end: a few fat ridges and thin
 * ones between, some run together and some with a deep furrow between. At its
 * sides paint is squeezed out in a smear so thin that it tears. It is a
 * short bar along the way it goes, so that it turns without a fan, and no two
 * ridges begin or end alike.
 */
export default function oilImpastoClumps() {
  const [width, height] = [56, 128];
  const floor = (depth) => mix(0.8, 0.36, depth);
  const values = drawn(width, height, (x, y) => {
    const side = Math.min(y, 1 - y);
    const across = clamp((y - SMEAR) / (1 - 2 * SMEAR));
    let [i, from] = [0, 0];
    while (i < RIDGES.length - 1 && across > from + RIDGES[i][0]) from += RIDGES[i++][0];
    const [wide, high] = RIDGES[i];
    const at = clamp((across - from) / wide);
    const beside = at < 0.5 ? floor(RIDGES[i - 1]?.[2] ?? 1) : floor(RIDGES[i][2] || 1);
    const near = 1 - Math.abs(at - 0.5) * 2;
    const ridge = 0.5 * Math.sqrt(1 - (1 - near) ** 2) + 0.5 * near;
    const heaped = mix(Math.min(beside, high), high, ridge) * mix(0.95, 1, hairs(y, 19, 1212));
    const load = side < SMEAR ? mix(0.05, 0.3, side / SMEAR) : mix(0.3, heaped, clamp(((side - SMEAR) * height) / 3));
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(y * 2 - 1) ** 6));
    const down = 0.5 - (0.14 + 0.16 * noise(y, 0.5, 6, 1, 1215) + 0.1 * noise(y, 0.5, 17, 1, 1216)) * round;
    const up = 0.5 + (0.12 + 0.3 * noise(y, 0.5, 8, 1, 1217)) * round;
    return load * clamp((x - down) * width / 4) * clamp((up - x) * width / 4);
  });
  return { width, height, values };
}
