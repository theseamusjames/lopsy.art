import { drawn, fractal, noise, smoothstep } from '../../picture.mjs';

/** A soft pastel's rounded end: full nearly to its rim, which powders away. */
export default function pastelStub() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const reach = Math.hypot(x, y) / (0.88 + 0.12 * (noise(turn, 0.5, 8, 1, 93) - 0.5) + 0.1 * (noise(turn, 0.5, 37, 1, 95) - 0.5));
    return (1 - smoothstep(0.78, 1.03, reach)) * (0.84 + 0.16 * fractal(px, py, 6, 3, 94));
  });
  return { width: side, values };
}
