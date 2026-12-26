import { drawn, noise, smoothstep } from '../../picture.mjs';

/** The end of a square stick: straight sides, worn corners, and full all over. */
export default function charcoalBlock() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const [w, h, round] = [0.84, 0.72, 0.2];
    const [dx, dy] = [Math.abs(x) - w + round, Math.abs(y) - h + round];
    const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - round;
    const chipped = outside + 0.09 * (noise(turn, 0.5, 23, 1, 73) - 0.35);
    return (1 - smoothstep(-0.05, 0.025, chipped)) * (0.88 + 0.12 * noise(px, py, 9, 9, 74));
  });
  return { width: side, values };
}
