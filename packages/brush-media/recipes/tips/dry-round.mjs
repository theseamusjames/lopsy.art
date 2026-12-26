import { lanes } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/** A round brush nearly out of water, splayed on the paper, as a height: hairs in clumps, bare between, thin at the sides. */
export default function dryRound() {
  const [width, height] = [80, 128];
  const clumps = lanes(841, 9, (random) => 0.72 + 0.28 * random());
  const hairs = lanes(842, 27, (random) => (random() < 0.3 ? 0.35 : 0.75 + 0.25 * random()));
  const values = drawn(width, height, (x, y) => {
    const [a, b] = [clumps(y), hairs(y)];
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2.2));
    const [from, to] = [0.5 - (0.2 + 0.26 * b.chance[0]) * round, 0.5 + (0.3 + 0.18 * b.chance[1]) * round];
    const ends = clamp((x - from) * width / 4) * clamp((to - x) * width / 4);
    const side = mix(0.62, 1, smoothstep(0, 0.45, 1 - Math.abs(v)));
    return a.load * b.load * mix(0.6, 1, smoothstep(0, 0.6, b.middle)) * ends * side;
  });
  return { width, height, values };
}
