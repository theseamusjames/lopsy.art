import { hairs } from '../../bristles.mjs';
import { drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A soft filbert full of thinned oil: an oval of fine hairs that lie together,
 * so that there are no furrows between them, only broad streaks of more medium
 * or less that run into each other. Towards both sides there is less paint, and
 * it gives out hair by hair.
 */
export default function oilFilbertSoft() {
  const [width, height] = [96, 112];
  const values = drawn(width, height, (x, y) => {
    const [u, v] = [x * 2 - 1, Math.abs(y * 2 - 1)];
    const fine = hairs(y, 41, 1207);
    const streaks = 0.65 * noise(y, 0.5, 6, 1, 1201) + 0.35 * hairs(y, 15, 1202);
    // Everything thins out by how near the oval's rim it is, so that every end is round.
    const rim = Math.hypot(u / 0.97, v);
    const side = mix(1, 0.72, smoothstep(0.4, 0.9, rim)) * mix(1, 0.68 + 0.32 * fine, smoothstep(0.6, 0.9, v)) * (1 - smoothstep(0.66 + 0.2 * fine, 1, rim));
    return mix(0.84, 1, streaks) * side;
  });
  return { width, height, values };
}
