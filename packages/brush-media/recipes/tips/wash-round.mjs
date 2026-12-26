import { drawn, fractal, noise, smoothstep } from '../../picture.mjs';

/** A loaded round brush pressed down: full in the middle, with a wet, uneven rim. */
export default function washRound() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const x = px * 2 - 1;
    const y = py * 2 - 1;
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    // Bumps round the rim: wide ones, and small ones on them.
    const rim = 0.88 + 0.07 * (noise(turn, 0.5, 7, 1, 31) - 0.5) * 2 + 0.018 * (noise(turn, 0.5, 19, 1, 32) - 0.5) * 2;
    const reach = Math.hypot(x, y) / rim;
    const body = 1 - smoothstep(0.92, 1.03, reach);
    return body * (0.86 + 0.14 * fractal(px, py, 5, 3, 33));
  });
  return { width: side, values };
}
