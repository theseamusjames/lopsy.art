import { tooth } from '../../tooth.mjs';

/**
 * Cold-pressed paper under a wide flat brush, as a height: a fine tooth, drawn
 * out along the broad way of the brush as its hairs draw what they skip. Its
 * pits are shallow but for a few, so that a wet, pressed brush fills nearly all.
 */
export default function watercolorSheet() {
  const side = 256;
  const heights = tooth(side, [[[1.3, 1], 1], [[2.2, 1.5], 0.35]], 951);
  return { width: side, values: heights.map((h) => Math.round((h < 0.07 ? h * 4.6 : 0.32 + 0.68 * h) * 47) / 47) };
}
