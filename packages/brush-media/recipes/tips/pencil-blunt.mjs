import { clamp, drawn, fractal, grain, smoothstep } from '../../picture.mjs';

/** A soft lead worn to a slant: flat before and behind, chipped, with no even rim. It turns with the stroke: its right side leads. */
export default function pencilBlunt() {
  const side = 64;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const frayed = (fractal(px, py, 4, 3, 43, 0.7) - 0.5) * 0.7 + (grain(px, py, 15, 15, 44) - 0.5) * 0.4;
    const reach = Math.max(Math.abs(x) / 0.58, Math.hypot(x / 0.9, y / 0.94));
    return clamp((1 - smoothstep(0.5, 1, reach + frayed)) * (0.86 + 0.28 * grain(px, py, 9, 9, 45)));
  });
  return { width: side, values };
}
