import { clamp, drawn, fractal, grain, smoothstep } from '../../picture.mjs';

/** A soft lead worn blunt: its rim frays into the paper, so that a stroke ends raggedly. */
export default function pencilBlunt() {
  const side = 48;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const frayed = (fractal(px, py, 5, 2, 43) - 0.5) * 0.5 + (grain(px, py, 13, 13, 44) - 0.5) * 0.5;
    return clamp((1 - smoothstep(0.35, 0.98, Math.hypot(x / 0.86, y / 0.96) + frayed)) * (0.84 + 0.3 * grain(px, py, 9, 9, 45)));
  });
  return { width: side, values };
}
