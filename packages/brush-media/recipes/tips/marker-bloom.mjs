import { drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * The dye that goes on running from a marker that rests, as a height. While
 * the pen moves it marks no darker than the cut felt does (`marker-chisel`),
 * and is not seen. Where ink gathers it rises over that, as much at the
 * felt's edge as in its middle.
 */
export default function markerBloom() {
  const side = 96;
  const values = drawn(side, side, (px, py) => {
    // The felt's own shape, with corners as little worn.
    const reach = ((Math.abs(px - 0.5) * 2.36) ** 8 + (Math.abs(py - 0.5) * 5.15) ** 8) ** (1 / 8);
    return reach < 1 ? 0.555 + 0.07 * (1 - reach ** 12) : mix(0.5, 0, smoothstep(1, 1.12, reach));
  });
  return { width: side, values };
}
