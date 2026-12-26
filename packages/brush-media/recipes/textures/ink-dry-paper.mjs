import { drawn, fractal, grain, mix, smoothstep } from '../../picture.mjs';

/** As many of each value: a share of the places lies under that share. */
function ranked(values) {
  const order = Array.from(values.keys()).sort((a, b) => values[a] - values[b] || a - b);
  const out = new Float64Array(values.length);
  order.forEach((place, i) => { out[place] = i / values.length; });
  return out;
}

/**
 * How a loaded brush runs dry on soft paper. A stroke starts in the middle of
 * a texture that is not the paper's, so there it is wet: every place takes
 * ink. Further out more and more places are skipped, and at the tile's rim
 * only the fullest hairs still mark. Ink takes or it does not: there is
 * little between.
 */
export default function inkDryPaper() {
  const side = 384;
  const rough = ranked(drawn(side, side, (x, y) =>
    fractal(x, y, 13, 3, 71) * 0.34 + grain(x, y, 83, 83, 72) * 0.5 + grain(x, y, 149, 149, 73) * 0.42));
  let i = 0;
  const values = drawn(side, side, (x, y) => {
    const gone = smoothstep(0.05, 0.62, Math.hypot(x - 0.5, y - 0.5));
    const skipped = mix(-0.2, 1, gone);
    return smoothstep(-0.13, 0.13, rough[i++] - skipped);
  });
  return { width: side, values };
}
