import { clamp, drawn, fractal, smoothstep } from '../../picture.mjs';

/**
 * Where a knife leaves paint, as a height, from where a stroke starts (the
 * middle of a texture that is not the paper's) outward: a full slab first,
 * then holes with torn edges, where the blade rode over the hollows.
 */
export default function knifeSkips() {
  const side = 384;
  const values = drawn(side, side, (x, y) => {
    const way = Math.hypot(x - 0.5, y - 0.5);
    const slabs = fractal(x, y, 11, 5, 881, 0.68) - 0.5;
    return Math.round(clamp(0.9 - way * 0.8 + slabs * 1.7 * smoothstep(0.02, 0.26, way)) * 31) / 31;
  });
  return { width: side, values };
}
