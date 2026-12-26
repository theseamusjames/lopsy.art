import { tooth } from '../../tooth.mjs';

/** Slate under chalk: gritty, with places that take more. */
export default function chalkCrumble() {
  const side = 384;
  return { width: side, values: tooth(side, [[0.8, 1], [1.5, 0.5], [5, 0.2]], 81) };
}
