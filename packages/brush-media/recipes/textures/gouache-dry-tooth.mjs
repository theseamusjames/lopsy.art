import { drawn, grain, levelled } from '../../picture.mjs';

/**
 * Smooth board under stiff, matte paint: nearly level, with shallow pits longer
 * than they are high. None is so deep that a normal press or a mouse leaves it bare; only
 * the lightest touch passes over them.
 */
export default function gouacheDryTooth() {
  const side = 192;
  const pits = levelled(drawn(side, side, (x, y) => 0.6 * grain(x, y, 31, 47, 1241) + 0.4 * grain(x, y, 67, 83, 1242)));
  return { width: side, values: pits.map((v) => 0.6 + 0.4 * v) };
}
