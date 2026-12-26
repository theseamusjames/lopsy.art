import { clamp, drawn, fractal, noise, smoothstep } from '../../picture.mjs';

/** A burnt twig's end: no edge to speak of, and hollows where it does not touch. */
export default function charcoalVine() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const reach = Math.hypot(x, y) / (0.82 + 0.3 * (noise(turn, 0.5, 7, 1, 64) - 0.5));
    const body = 1 - smoothstep(0.25, 1.1, reach);
    return clamp(body * (0.55 + 0.75 * fractal(px, py, 8, 3, 65, 0.7)));
  });
  return { width: side, values };
}
