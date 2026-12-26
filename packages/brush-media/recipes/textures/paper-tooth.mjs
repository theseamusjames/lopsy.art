import { drawn, levelled, noise } from '../../picture.mjs';

/** Drawing paper: small hills that catch a dry stick, and the pits it passes over. */
export default function paperTooth() {
  const side = 256;
  const values = drawn(side, side, (x, y) => {
    const hills = noise(x, y, 96, 96, 11) * 0.6 + noise(x, y, 61, 67, 12) * 0.4;
    const specks = noise(x, y, 128, 128, 13);
    // No slow light and dark: strokes side by side start in the same place of the tile, and it would show as bands.
    return hills * 0.7 + specks * 0.3;
  });
  return { width: side, values: levelled(values, 0.06, 0.94) };
}
