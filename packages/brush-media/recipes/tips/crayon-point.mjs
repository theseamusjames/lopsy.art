import { clamp, drawn, grain, noise, smoothstep } from '../../picture.mjs';

/** A crayon rubbed blunt: broad soft streaks across it, and a rim that gives way to the paper. It turns with the stroke: its right side leads. */
export default function crayonPoint() {
  const side = 96;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const worn = (grain(px, py, 13, 13, 105) - 0.5) * 0.44;
    const reach = Math.max(Math.abs(x) / 0.46, Math.abs(y) / 0.92) + 0.12 * (Math.abs(x) / 0.46) * (Math.abs(y) / 0.92);
    const streaks = 0.7 + 0.3 * smoothstep(0.25, 0.75, noise(0.5, py, 1, 9, 106));
    return clamp((1 - smoothstep(0.6, 1.04, reach + worn)) * streaks);
  });
  return { width: side, values };
}
