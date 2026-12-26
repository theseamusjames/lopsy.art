import { clamp, drawn, fractal, grain, smoothstep } from '../../picture.mjs';

/** A burnt twig held low: it touches along most of its width, a little harder off its middle, and thins at its ends. It turns with the stroke: its right side leads. */
export default function charcoalVine() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const bent = (fractal(px, py, 5, 3, 64, 0.6) - 0.5) * 0.3 + (grain(px, py, 23, 23, 67) - 0.5) * 0.3;
    const touch = 1 - smoothstep(0.62, 1, Math.max(Math.abs(x) / 0.5, Math.abs(y) / 0.94) + bent);
    const harder = 1 - smoothstep(0, 0.6, Math.abs(y - 0.15));
    return clamp(touch * (0.66 + 0.34 * harder) * (0.85 + 0.3 * grain(px, py, 19, 19, 66)));
  });
  return { width: side, values };
}
