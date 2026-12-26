import { clamp, drawn } from '../../picture.mjs';

/**
 * A round point as a height: a cone. With a texture blended by height a stroke
 * is where the cone stands over it, so its edge is as sharp at any width, and
 * a wetter place in the texture is a wider place in the line.
 */
export default function inkPoint() {
  const side = 48;
  return { width: side, values: drawn(side, side, (x, y) => clamp(1 - Math.hypot(x - 0.5, y - 0.5) * 2)) };
}
