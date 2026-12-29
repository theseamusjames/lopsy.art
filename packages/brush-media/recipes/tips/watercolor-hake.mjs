import { hairs } from '../../bristles.mjs';
import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A wide flat brush of soft hair from its end, as a height: a thin bar across
 * the way it goes, bowed a little, its hairs not all of a length. Each presses
 * a little more or less, and those at its sides less, so that it skips hair by hair and there first.
 */
export default function watercolorHake() {
  const [width, height] = [36, 128];
  const values = drawn(width, height, (x, y) => {
    const middle = smoothstep(0, 0.26, Math.min(y, 1 - y));
    const load = mix(0.84, 1, 0.45 * hairs(y, 15, 941) + 0.55 * hairs(y, 41, 942)) * mix(0.88, 1, middle);
    const bow = 0.1 * (1 - (y * 2 - 1) ** 2) - 0.05 + 0.1 * (noise(y, 0.5, 4, 1, 944) - 0.5) + 0.05 * (hairs(y, 27, 945) - 0.5);
    const [from, to] = [0.17 + bow, 0.83 + bow];
    const corner = Math.min(y, 1 - y) * height;
    return load * clamp((x - from) * width / 3.2) * clamp((to - x) * width / 3.2) * clamp(corner / 3.2);
  });
  return { width, height, values };
}
