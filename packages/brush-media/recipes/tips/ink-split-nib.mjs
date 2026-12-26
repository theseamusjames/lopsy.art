import { clamp, drawn, mix } from '../../picture.mjs';

/**
 * A pointed steel nib as a height, for an even texture blended by height. How
 * far it is pressed is how far down it is cut: a round hair at its peak, and
 * lower down wide and flat, as two tines are that a heavy hand spreads.
 */
export default function inkSplitNib() {
  const side = 64;
  // No deeper than a full press cuts: the picture is then as large as the mark.
  const deep = 0.56;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [Math.abs(px * 2 - 1) * deep, Math.abs(py * 2 - 1) * deep];
    const round = Math.hypot(x, y);
    const spread = clamp((round - 0.08) / 0.3);
    const bend = mix(2, 2.7, spread);
    return clamp(1 - (x ** bend + (y * mix(1, 1.55, spread)) ** bend) ** (1 / bend));
  });
  return { width: side, values };
}
