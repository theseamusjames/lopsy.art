import { mix } from '../../picture.mjs';
import { tooth } from '../../tooth.mjs';

/** Charcoal paper under a dusty stick: fine crisp particles on its tooth, a faint dust between them, and barely a trace of its weave. */
export default function charcoalDust() {
  const side = 384;
  const drift = tooth(side, [[26, 1]], 62);
  const weave = (x, y) => {
    const at = drift[Math.floor(y * side) * side + Math.floor(x * side)];
    return 0.14 * at * (Math.sin((y * 58 + at * 1.4) * 2 * Math.PI) + Math.sin((x * 53 + at * 1.7) * 2 * Math.PI));
  };
  const particles = tooth(side, [[0.45, 1], [0.8, 0.8], [1.6, 0.25], [12, 0.15]], 61, weave);
  const dust = tooth(side, [[0.45, 1]], 63);
  return { width: side, values: particles.map((v, i) => mix(0.06 + 0.16 * dust[i], 1, v ** 1.15)) };
}
