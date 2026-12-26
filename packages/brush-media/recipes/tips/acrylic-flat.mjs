import { lanes } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * A flat synthetic brush from its end, as a height: a bar across the way it
 * goes. Its fine hairs carry nearly the same everywhere but at the two
 * corners, with thin lines between where the paint is ploughed aside.
 */
export default function acrylicFlat() {
  const [width, height] = [24, 128];
  const coarse = lanes(811, 9, (random) => 0.7 + 0.3 * random() ** 0.7);
  const fine = lanes(812, 38, (random) => (random() < 0.24 ? 0.12 : 0.5 + 0.5 * random()));
  const values = drawn(width, height, (x, y) => {
    const [a, b] = [coarse(y), fine(y)];
    const corner = Math.min(y, 1 - y) * height;
    const load = a.load * b.load * mix(0.6, 1, smoothstep(0, 10, corner));
    const [from, to] = [0.12 + 0.1 * b.chance[0], 0.88 - 0.12 * b.chance[1]];
    return load * clamp((x - from) * width / 1.6) * clamp((to - x) * width / 1.6) * clamp(corner / 5);
  });
  return { width, height, values };
}
