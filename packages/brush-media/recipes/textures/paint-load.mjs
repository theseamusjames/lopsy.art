import { clamp, drawn, fractal, smoothstep } from '../../picture.mjs';

/**
 * How much paint a loaded brush has left, from where a stroke starts (the
 * middle of a texture that is not the paper's) outward: full, then in
 * patches, then little. In 32 steps, which keeps the file small.
 */
export default function paintLoad() {
  const side = 320;
  const values = drawn(side, side, (x, y) => {
    const way = Math.hypot(x - 0.5, y - 0.5);
    const patches = (fractal(x, y, 9, 2, 861) - 0.5) * 0.5 + (fractal(x, y, 23, 3, 863, 0.9) - 0.5) * 0.7;
    return Math.round(clamp(1 - way * 1.15 + patches * 0.8 * smoothstep(0.02, 0.24, way)) * 31) / 31;
  });
  return { width: side, values };
}
