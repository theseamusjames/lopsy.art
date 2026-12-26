import { clamp, drawn, fractal, grain, smoothstep } from '../../picture.mjs';

/** A burnt twig held low: soft and uneven, dense along its middle, dust beyond. It turns with the stroke: its right side leads. */
export default function charcoalVine() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const bent = (fractal(px, py, 4, 3, 64, 0.6) - 0.5) * 0.5;
    const reach = Math.hypot(x / 0.6, y / 0.98) + bent;
    const body = 1 - smoothstep(0.1, 1, reach);
    return clamp(body * (0.6 + 0.7 * fractal(px, py, 7, 3, 65, 0.7)) * (0.8 + 0.4 * grain(px, py, 21, 21, 66)));
  });
  return { width: side, values };
}
