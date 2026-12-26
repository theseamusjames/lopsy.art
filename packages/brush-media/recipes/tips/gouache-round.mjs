import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, noise } from '../../picture.mjs';

/**
 * A soft round brush full of gouache: pressed down it is a rounded, lopsided
 * blot, where it lifts some hairs hold on a little longer, and its body is
 * nearly even, with broad and fine streaks in it.
 */
export default function gouacheRound() {
  const [width, height] = [104, 96];
  const values = drawn(width, height, (x, y) => {
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2));
    const down = 0.44 + 0.04 * (noise(y, 0.5, 3, 1, 833) - 0.5);
    const up = 0.38 + 0.05 * noise(y, 0.5, 4, 1, 836) + 0.05 * hairs(y, 12, 837) ** 2;
    const [from, to] = [0.48 - down * round, 0.48 + up * round];
    const load = mix(0.66, 1, hairs(y, 17, 831) * 0.5 + hairs(y, 6, 838) * 0.5);
    return load * clamp((x - from) * width / 2) * clamp((to - x) * width / 2) * clamp(((1 - Math.abs(v)) * height) / 2 / 1.6);
  });
  return { width, height, values };
}
