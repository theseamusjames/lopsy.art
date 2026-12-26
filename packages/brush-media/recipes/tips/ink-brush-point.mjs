import { clamp, drawn } from '../../picture.mjs';

/**
 * A pointed brush laid down: a drop, its point to the left where the hairs
 * end and its belly to the right. Turned, a stroke starts from the point.
 */
export default function inkBrushPoint() {
  const side = 56;
  // A big disc and a small one, and all between them.
  const [belly, r1] = [0.5, 0.4];
  const [point, r2] = [-0.93, 0.02];
  const values = drawn(side, side, (px, py) => {
    const x = px * 2 - 1;
    const y = Math.abs(py * 2 - 1);
    const length = belly - point;
    const lean = (r1 - r2) / length;
    const across = Math.sqrt(1 - lean * lean);
    const [u, v] = [belly - x, y];
    const along = u * across - v * lean;
    let outside;
    if (along < 0) outside = Math.hypot(u, v) - r1;
    else if (along > across * length) outside = Math.hypot(u - length, v) - r2;
    else outside = u * lean + v * across - r1;
    return clamp(0.5 - (outside * side) / 2 / 3.4);
  });
  return { width: side, values };
}
