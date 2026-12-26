import { clamp, drawn, fractal, grain, noise, smoothstep } from '../../picture.mjs';

/** A stick of chalk worn flat: a blunt, crumbling edge. It turns with the stroke: its right side leads. */
export default function chalkStub() {
  const side = 128;
  const [across, along, round] = [0.8, 0.4, 0.18];
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const [dx, dy] = [Math.abs(x) - along + round + 0.34 * (noise(py, x > 0 ? 0.25 : 0.75, 7, 2, 87) - 0.5), Math.abs(y) - across + round];
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - round;
    const chips = 0.24 * (noise(turn, 0.5, 11, 1, 84) - 0.5) + 0.12 * (grain(px, py, 17, 17, 85) - 0.5) * 2;
    return clamp((1 - smoothstep(-0.34, 0.085, outside + chips)) * (0.6 + 0.55 * fractal(px, py, 11, 3, 86, 0.7)));
  });
  return { width: side, values };
}
