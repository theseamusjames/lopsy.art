import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A palette knife's blade on the canvas: a straight thin bar. It leaves less
 * paint where it bears down and more towards its other end, where a bead is
 * pushed out along the slab's edge. Steel has no hairs: it draws
 * only the faintest lines, where grit lies under it.
 */
export default function knifeEdge() {
  const [width, height] = [24, 112];
  const values = drawn(width, height, (x, y) => {
    const corner = Math.min(y, 1 - y) * height;
    const bearing = mix(0.86, 0.97, smoothstep(0.1, 0.95, y)) + 0.07 * (noise(y, 0.5, 4, 1, 851) - 0.5) - 0.09 * noise(y, 0.5, 37, 1, 853) ** 4;
    // The paint does not part from the steel in a straight line.
    const [from, to] = [0.16 * noise(y, 0.5, 5, 1, 855) + 0.06 * noise(y, 0.5, 19, 1, 856), 1 - 0.3 * noise(y, 0.5, 4, 1, 857) - 0.12 * noise(y, 0.5, 17, 1, 858)];
    const bead = smoothstep(0.93, 0.975, y);
    return mix(bearing, 1, bead) * clamp(((x - from) * width) / 1.8) * clamp(((to - x) * width) / 1.8) * clamp(corner / 1.8);
  });
  return { width, height, values };
}
