import { clamp, drawn, fractal, grain, smoothstep } from '../../picture.mjs';

/** A burnt twig: a dense core a little off its middle, and dust that thins out from it. It turns with the stroke: its right side leads. */
export default function charcoalVine() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const bent = (fractal(px, py, 4, 3, 64, 0.6) - 0.5) * 0.4;
    const core = 1 - smoothstep(0.05, 0.62, Math.hypot(x / 0.6, (y - 0.12) / 0.8) + bent);
    const dust = 1 - smoothstep(0.35, 1, Math.hypot(x / 0.62, y / 0.98) + bent);
    return clamp((0.46 * dust + 0.54 * core) * (0.85 + 0.3 * grain(px, py, 19, 19, 66)));
  });
  return { width: side, values };
}
