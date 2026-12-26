import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A palette knife's blade on the canvas, as a height: a straight thin bar that
 * bears down a little harder towards one end. Steel has no hairs: nothing in
 * it draws lines.
 */
export default function knifeEdge() {
  const [width, height] = [14, 112];
  const values = drawn(width, height, (x, y) => {
    const corner = Math.min(y, 1 - y) * height;
    const bearing = mix(1, 0.8, smoothstep(0.1, 0.95, y)) - 0.1 * noise(y, 0.5, 3, 1, 851);
    return bearing * clamp((Math.min(x, 1 - x) * width) / 2.5) * clamp(corner / 6);
  });
  return { width, height, values };
}
