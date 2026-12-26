import { clamp, drawn, fractal, mix, smoothstep } from '../../picture.mjs';

/**
 * How much ink a loaded brush has left, from where a stroke starts (the middle
 * of a texture that is not the paper's) outward. It falls slowly and without
 * grain: what breaks the stroke is the brush's hairs, not the paper.
 */
export default function inkDryPaper() {
  const side = 256;
  const values = drawn(side, side, (x, y) => {
    const gone = smoothstep(0.17, 0.52, Math.hypot(x - 0.5, y - 0.5));
    const uneven = fractal(x, y, 9, 2, 71) - 0.5;
    return clamp(mix(1, 0.2, gone) + uneven * mix(0.1, 0.42, gone));
  });
  return { width: side, values };
}
