import { mix, smoothstep } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Charcoal paper under a dusty stick: soft clumps of several sizes, dust that is grains too, and barely a trace of laid lines. */
export default function charcoalDust() {
  const side = 384;
  // Lines that wander and come and go: a sheet's, not a ruler's.
  const drift = tooth(side, [[30, 1]], 62);
  const laid = (x, y) => {
    const at = drift[Math.floor(y * side) * side + Math.floor(x * side)];
    return 0.16 * at * Math.sin((y * 46 + at * 1.6) * 2 * Math.PI);
  };
  const clumps = tooth(side, [[0.8, 0.7], [1.7, 0.8], [4, 0.35], [18, 0.4]], 61, laid);
  const dust = tooth(side, [[0.6, 1], [1.1, 0.4]], 63);
  return { width: side, values: clumps.map((v, i) => mix(0.1 + 0.2 * dust[i], 0.72 + 0.2 * dust[i], smoothstep(0.12, 0.98, v))) };
}
