import { drawn, mix, smoothstep } from '../../picture.mjs';

/**
 * The dye that goes on running from a marker that rests, as a height. While
 * the pen moves it marks no darker than the cut felt does (`marker-chisel`),
 * and is not seen. Where ink gathers it rises over that, most in the middle
 * and by nothing at the felt's edge.
 */
export default function markerBloom() {
  const side = 96;
  const values = drawn(side, side, (px, py) => {
    // The felt's own shape, with rounder corners.
    const reach = ((Math.abs(px - 0.5) * 2.4) ** 3 + (Math.abs(py - 0.5) * 5.1) ** 3) ** (1 / 3);
    return reach < 1 ? 0.555 + 0.09 * Math.cos((reach * Math.PI) / 2) ** 1.4 : mix(0.5, 0, smoothstep(1, 1.12, reach));
  });
  return { width: side, values };
}
