import { drawn, grain, levelled } from '../../picture.mjs';

/** Drawing paper: small hills that catch a dry stick, and the pits it passes over. */
export default function paperTooth() {
  const side = 256;
  const values = drawn(side, side, (x, y) => {
    const hills = grain(x, y, 73, 73, 11) * 0.6 + grain(x, y, 47, 51, 12) * 0.4;
    const specks = grain(x, y, 101, 101, 13);
    return hills * 0.7 + specks * 0.3;
  });
  // Even the pits take a little, so that layers close up in the end.
  return { width: side, values: levelled(values, 0.04, 0.9).map((v) => 0.12 + 0.88 * v) };
}
