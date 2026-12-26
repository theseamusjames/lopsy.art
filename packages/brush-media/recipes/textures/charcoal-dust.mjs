import { tooth } from '../../tooth.mjs';

/** Charcoal paper under a dusty stick: crisp particles that catch in connected patches, with gaps between, and barely a trace of its weave. */
export default function charcoalDust() {
  const side = 384;
  const drift = tooth(side, [[26, 1]], 62);
  const weave = (x, y) => {
    const at = drift[Math.floor(y * side) * side + Math.floor(x * side)];
    return 0.14 * at * (Math.sin((y * 58 + at * 1.4) * 2 * Math.PI) + Math.sin((x * 53 + at * 1.7) * 2 * Math.PI));
  };
  const particles = tooth(side, [[0.5, 0.8], [1, 0.8], [2.6, 0.75], [7, 0.5]], 61, weave);
  const dust = tooth(side, [[0.45, 1]], 63);
  return { width: side, values: particles.map((v, i) => 0.9 * v ** 1.1 + 0.1 * dust[i]) };
}
