import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix } from '../../picture.mjs';

/**
 * A soft round brush full of gouache: a crisp, uneven rim where hairs end at
 * different lengths, and a body that is nearly even, with fine streaks in it.
 */
export default function gouacheRound() {
  const [width, height] = [88, 96];
  const values = drawn(width, height, (x, y) => {
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2.1));
    const [long, short] = [hairs(y, 15, 833), hairs(y, 19, 836)];
    const [from, to] = [0.5 - (0.36 + 0.12 * long) * round, 0.5 + (0.36 + 0.12 * short) * round];
    const load = mix(0.76, 0.98, hairs(y, 18, 831) * 0.6 + hairs(y, 7, 838) * 0.4);
    return load * clamp((x - from) * width / 2.4) * clamp((to - x) * width / 2.4) * clamp(((1 - Math.abs(v)) * height) / 2 / 2);
  });
  return { width, height, values };
}
