import { clamp, drawn, fractal, grain, noise, smoothstep } from '../../picture.mjs';

/** The flat end of a soft pastel: a broad, uneven bar that powders at its rim. It turns with the stroke: its right side leads. */
export default function pastelStub() {
  const side = 128;
  const [across, along, round] = [0.88, 0.36, 0.14];
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const [dx, dy] = [Math.abs(x) - along + round + 0.34 * (noise(py, x > 0 ? 0.25 : 0.75, 7, 2, 99) - 0.5), Math.abs(y) - across + round];
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - round;
    const chips = 0.2 * (noise(turn, 0.5, 11, 1, 98) - 0.5) + 0.1 * (grain(px, py, 17, 17, 95) - 0.5) * 2;
    return clamp((1 - smoothstep(-0.26, 0.05, outside + chips)) * (0.74 + 0.34 * fractal(px, py, 8, 3, 96, 0.7)));
  });
  return { width: side, values };
}
