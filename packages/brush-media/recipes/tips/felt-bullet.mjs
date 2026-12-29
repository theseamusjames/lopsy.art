import { clamp, drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * A worn bullet of pressed fibre, seen from its end, as a height: round, flat
 * on the paper for most of its width, and falling off to a rim where ink only
 * soaks sideways. Its bundles of fibre lie across the stroke's
 * way unevenly wet: a firm slow line hides it, a light quick one is streaked.
 */
export default function feltBullet() {
  const side = 64;
  const values = drawn(side, side, (x, y) => {
    const r = Math.hypot(x - 0.5, y - 0.5) * 2;
    const bundles = noise(y, 0.5, 13, 1, 611) * 0.6 + noise(y, 0.5, 27, 1, 612) * 0.4;
    return clamp(mix(0.86, 1, smoothstep(0.16, 0.5, bundles)) * (1 - smoothstep(0.5, 1, r)));
  });
  return { width: side, values };
}
