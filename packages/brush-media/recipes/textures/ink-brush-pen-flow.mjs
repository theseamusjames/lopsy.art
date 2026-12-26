import { clamp, drawn, fractal, smoothstep } from '../../picture.mjs';

/** A brush pen's ink, from where a stroke starts outward: it keeps up, all but on a long stroke. */
export default function inkBrushPenFlow() {
  const side = 384;
  const values = drawn(side, side, (x, y) => {
    const way = Math.hypot(x - 0.5, y - 0.5);
    return clamp(1 - way * 1.3 + (fractal(x, y, 14, 2, 75) - 0.5) * 0.5 * smoothstep(0.06, 0.3, way));
  });
  return { width: side, values };
}
