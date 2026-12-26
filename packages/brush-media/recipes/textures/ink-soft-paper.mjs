import { drawn, grain } from '../../picture.mjs';

/** Soft absorbent paper as a height: short fibres lying every way, finer than any brush's hair. */
export default function inkSoftPaper() {
  const side = 192;
  return {
    width: side,
    values: drawn(side, side, (x, y) => (grain(x, y, 71, 19, 31) + grain(x, y, 19, 71, 32)) * 0.35 + grain(x, y, 61, 61, 33) * 0.3),
  };
}
