import { lanes } from '../../bristles.mjs';
import { drawn, mix, noise, smoothstep } from '../../picture.mjs';

/** A soft round brush full of gouache: an even middle with the faintest hairs in it, and a soft, definite rim. */
export default function gouacheRound() {
  const side = 112;
  const hairs = lanes(831, 34, (random) => 0.6 + 0.4 * random() ** 0.5);
  const values = drawn(side, side, (px, py) => {
    const [x, y] = [px * 2 - 1, py * 2 - 1];
    const turn = Math.atan2(y, x) / (2 * Math.PI) + 0.5;
    const reach = Math.hypot(x, y) / (0.93 + 0.09 * (noise(turn, 0.5, 9, 1, 832) - 0.5) + 0.05 * (noise(turn, 0.5, 23, 1, 833) - 0.5));
    const hair = hairs(py);
    return (1 - smoothstep(0.86, 1.04, reach)) * mix(0.76, 1, hair.load * (0.7 + 0.3 * smoothstep(0, 0.6, hair.middle)));
  });
  return { width: side, values };
}
