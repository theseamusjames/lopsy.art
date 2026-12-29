import { drawn, mix, noise, smoothstep } from '../../picture.mjs';

/**
 * An ink brush with little ink in it, splayed flat, as a height: hairs that have
 * parted into locks, thick ones beside thin, the wettest in the middle. Pressed
 * down with what ink it has it is nearly whole; with less of either the driest
 * hairs let go first, each narrowing before it does. A lock is as long as it
 * likes and ends in a point, so that the brush lands and lifts ragged. Blend it by
 * height with a paper that is nearly level; it turns with the stroke, its right
 * side ahead.
 */
export default function inkDryHairs() {
  const [width, height] = [70, 76];
  const across = (y) => {
    // Bent, so that thick hairs and thin ones lie beside each other.
    const bent = (y + (noise(y, 0.5, 4, 1, 4021) - 0.5) * 0.16 + 1) % 1;
    return noise(bent, 0.5, 6, 1, 4022) * 0.12 + noise(bent, 0.5, 17, 1, 4023) * 0.4 + noise(bent, 0.5, 30, 1, 4024) * 0.5;
  };
  // By their order: as many of them let go in the first of the way as in the last.
  const found = drawn(1, height, (_, y) => across(y));
  const wet = found.map((v) => found.filter((other) => other < v).length / (height - 1));
  const values = drawn(width, height, (px, py) => {
    const x = px * 2 - 1;
    const v = Math.abs(py * 2 - 1);
    const side = Math.sqrt(1 - v ** 3);
    const reach = (seed) => side * mix(0.3, 0.98, noise(py, 0.5, 11, 1, seed) * 0.6 + noise(py, 0.5, 23, 1, seed + 1) * 0.4);
    const end = 1 - smoothstep(-0.34, 0, Math.abs(x) - reach(x > 0 ? 4031 : 4041));
    return mix(0.3, 1, wet[Math.floor(py * height)] ** 0.85) * mix(0.35, 1, smoothstep(0, 0.3, 1 - v)) * end;
  });
  return { width, height, values };
}
