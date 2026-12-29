import { drawn, noise, smoothstep } from '../../picture.mjs';

/**
 * A brush set on wet paper, as a height: full where it stands, and a long skirt
 * round that, on which the paper's water decides how far the paint runs.
 */
export default function watercolorDrop() {
  const side = 128;
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const rim = 0.95 + 0.04 * (noise(turn, 0.5, 6, 1, 931) * 2 - 1);
    return 1 - smoothstep(0.42, 1, Math.hypot(x, y) / rim);
  });
  return { width: side, values };
}
