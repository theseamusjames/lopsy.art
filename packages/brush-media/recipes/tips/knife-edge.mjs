import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A palette knife's blade on the canvas: a straight thin bar. It leaves less
 * paint where it bears down and more towards its other end, where a bead is
 * pushed out along the slab's edge. Steel has no hairs: all of it is slow
 * change, and nothing in it draws a line.
 */
export default function knifeEdge() {
  const [width, height] = [16, 112];
  const values = drawn(width, height, (x, y) => {
    const corner = Math.min(y, 1 - y) * height;
    const bearing = mix(0.8, 0.95, smoothstep(0.1, 0.95, y)) + 0.12 * (noise(y, 0.5, 4, 1, 851) - 0.5);
    const bead = smoothstep(0.93, 0.975, y);
    return mix(bearing, 1, bead) * clamp((Math.min(x, 1 - x) * width) / 1.8) * clamp(corner / 1.8);
  });
  return { width, height, values };
}
