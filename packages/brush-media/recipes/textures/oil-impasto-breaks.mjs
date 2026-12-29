import { drawn, grain, levelled } from '../../picture.mjs';

/**
 * The lumps in stiff paint: all of it high, so that a loaded brush covers
 * everything, and uneven enough that the thin rim of a stroke tears.
 */
export default function oilImpastoBreaks() {
  const side = 160;
  const lumps = levelled(drawn(side, side, (x, y) => 0.72 * grain(x, y, 13, 13, 1231) + 0.28 * grain(x, y, 37, 37, 1232)));
  return { width: side, values: lumps.map((v) => 0.74 + 0.26 * v) };
}
