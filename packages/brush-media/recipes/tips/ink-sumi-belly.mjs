import { clamp, drawn, noise, smoothstep } from '../../picture.mjs';

/**
 * A big soft ink brush as a height: a full drop, round ahead, and drawn out
 * behind to where its hairs meet, a little to one side. Its outline is whole
 * at any press that a touch has, so that a touch leaves a drop. Its hairs show
 * at its peak alone, which is all that marks as a stroke lifts, and as it dries.
 * Blend it by height with an even texture; it turns with the stroke, its right
 * side ahead.
 */
export default function inkSumiBelly() {
  const side = 128;
  // No deeper than a full press cuts: the picture is then as large as the mark.
  const deep = 0.62;
  const [ahead, behind, wide] = [0.72, 0.96, 0.84];
  const values = drawn(side, side, (px, py) => {
    const x = (px * 2 - 1) * deep - 0.09;
    const y = (py * 2 - 1) * deep + (x < 0 ? 0.12 * x : 0);
    const [length, bend] = x < 0 ? [behind, 1.7] : [ahead, 2];
    const drop = 1 - ((Math.abs(x) / length) ** bend + (Math.abs(y) / wide) ** bend) ** (1 / bend);
    const across = y / 2 + 0.5;
    const hairs = noise(across, 0.5, 31, 2, 54) * 0.6 + noise(across, 0.5, 61, 2, 55) * 0.4;
    return clamp(drop - 0.07 * hairs * smoothstep(0.76, 0.9, drop));
  });
  return { width: side, values };
}
