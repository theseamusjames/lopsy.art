import { clamp, drawn, grain, noise, smoothstep } from '../../picture.mjs';

/** A worn stick of chalk: a chipped round face with crumbs at its rim. */
export default function chalkStub() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const reach = Math.hypot(x, y) / (0.84 + 0.2 * (noise(turn, 0.5, 9, 1, 84) - 0.5) + 0.12 * (noise(turn, 0.5, 31, 1, 85) - 0.5));
    const crumbs = smoothstep(0.42, 0.62, grain(px, py, 23, 23, 86));
    const body = 1 - smoothstep(0.62, 1.05, reach);
    return clamp(body * (0.45 + 0.55 * crumbs) + (1 - smoothstep(0.3, 0.8, reach)) * 0.4);
  });
  return { width: side, values };
}
