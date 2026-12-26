import { clamp, drawn, fractal, grain, noise, smoothstep } from '../../picture.mjs';

/** The end of a square stick: straight sides, chipped corners, full all over. It turns with the stroke: its right side leads. */
export default function charcoalBlock() {
  const side = 128;
  const [across, along, round] = [0.86, 0.42, 0.12];
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const [dx, dy] = [Math.abs(x) - along + round + 0.34 * (noise(py, x > 0 ? 0.25 : 0.75, 7, 2, 77) - 0.5), Math.abs(y) - across + round];
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - round;
    const chips = 0.16 * (noise(turn, 0.5, 11, 1, 74) - 0.5) + 0.08 * (grain(px, py, 17, 17, 75) - 0.5) * 2;
    return clamp((1 - smoothstep(-0.32, 0.05, outside + chips)) * (0.86 + 0.14 * fractal(px, py, 9, 2, 76)));
  });
  return { width: side, values };
}
