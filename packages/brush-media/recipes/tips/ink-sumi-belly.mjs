import { clamp, drawn, noise } from '../../picture.mjs';

/**
 * A big soft ink brush as a height: broad and blunt, its hairs of all lengths.
 * They end raggedly ahead and behind: a stroke starts and stops in split hair.
 * Two or three strays part from its sides, no two at the same distance.
 * Its heart is whole, so that a touch leaves a drop and not a scrap.
 * Blend it by height with an even texture; it turns with the stroke, its right
 * side ahead.
 */
export default function inkSumiBelly() {
  const side = 128;
  // No deeper than a full press cuts: the picture is then as large as the mark.
  const deep = 0.62;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [(px * 2 - 1) * deep - 0.09, (py * 2 - 1) * deep];
    const across = y / 2 + 0.5;
    const at = x < 0 ? 0.25 : 0.75;
    const tuft = noise(across, at, 13, 2, 53) * 0.4 + noise(across, at, 31, 2, 54) * 0.35 + noise(across, at, 61, 2, 55) * 0.25;
    const length = (x < 0 ? 0.98 : 0.7) * (0.35 + 1.3 * tuft);
    const wide = 0.86 + 0.05 * Math.sin(x * 5 + (y > 0 ? 1 : 3));
    const parting = clamp((noise(across, 0.5, 23, 1, 58) * 0.7 + noise(across, 0.5, 9, 1, 59) * 0.3 - 0.62) / 0.12);
    const heart = 1 - Math.hypot(x / 0.85, y / 0.8);
    const hairs = 1 - 0.16 * parting - ((Math.abs(x) / length) ** 2.2 + (Math.abs(y) / wide) ** 2.2) ** (1 / 2.2);
    return clamp(Math.max(heart, hairs));
  });
  return { width: side, values };
}
