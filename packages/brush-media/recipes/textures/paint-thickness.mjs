import { drawn, fractal, levelled, mix } from '../../picture.mjs';

/**
 * How thick paint lies along a stroke: broad, slow drifts from full to thin and
 * no grain at all. Laid over a brush's hairs as an overlay, thin places show
 * the hairs as long streaks and thick ones close over them.
 */
export default function paintThickness() {
  const side = 160;
  const drift = levelled(drawn(side, side, (x, y) => fractal(x + 0.08 * fractal(x, y, 3, 1, 921), y, 3, 2, 922, 0.45)));
  return { width: side, values: drift.map((v) => mix(0.7, 1, v)) };
}
