import { drawn, noise, smoothstep } from '../../picture.mjs';

/** A marker rests before it moves: a stroke starts in the middle, where more dye goes in. */
export default function markerPool() {
  const side = 384;
  const values = drawn(side, side, (x, y) => {
    const way = Math.hypot(x - 0.5, y - 0.5) * side;
    const uneven = noise(x, y, 23, 23, 45) - 0.5;
    return 0.8 + 0.2 * (1 - smoothstep(2, 17, way + uneven * 9));
  });
  return { width: side, values };
}
