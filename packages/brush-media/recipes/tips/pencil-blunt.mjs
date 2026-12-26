import { drawn, noise, smoothstep } from '../../picture.mjs';

/** A soft lead worn blunt: an uneven round face that marks more on some of its ridges. */
export default function pencilBlunt() {
  const side = 64;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const reach = Math.hypot(x, y) / (0.86 + 0.22 * (noise(turn, 0.5, 6, 1, 43) - 0.5));
    return (1 - smoothstep(0.55, 1.04, reach)) * (0.72 + 0.28 * noise(px, py, 7, 7, 44));
  });
  return { width: side, values };
}
