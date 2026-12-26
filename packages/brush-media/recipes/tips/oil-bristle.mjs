import { lanes } from '../../bristles.mjs';
import { clamp, drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * A hog bristle filbert from its end, as a height: stiff bristles in clumps,
 * with grooves between, the middle ones the longest. Some clumps
 * hold much paint and some hardly any.
 */
export default function oilBristle() {
  const [width, height] = [72, 128];
  const clumps = lanes(823, 11, (random) => 0.75 + 0.25 * random());
  const hairs = lanes(827, 17, (random) => 0.45 + 0.55 * random());
  const values = drawn(width, height, (x, y) => {
    const [a, b] = [clumps(y), hairs(y)];
    const v = y * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - Math.abs(v) ** 2.6));
    // Some bristles touch, and some have a furrow beside them.
    const furrow = b.chance[0] * 0.8 - 0.1;
    const groove = mix(0.04, 1, smoothstep(furrow, furrow + 0.16, b.middle));
    const [from, to] = [0.5 - (0.3 + 0.16 * b.chance[0]) * round, 0.5 + (0.28 + 0.2 * b.chance[1]) * round];
    const ends = clamp((x - from) * width / 3) * clamp((to - x) * width / 3);
    return a.load * b.load * groove * ends * clamp(((1 - Math.abs(v)) * height) / 2 / 1.5);
  });
  return { width, height, values };
}
