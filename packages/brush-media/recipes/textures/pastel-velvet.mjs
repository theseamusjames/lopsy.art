import { tooth } from '../../tooth.mjs';

/** Velour paper: short fibres that lie across each other and hold the pigment. */
export default function pastelVelvet() {
  const side = 256;
  return { width: side, values: tooth(side, [[[1.7, 0.75], 0.7], [[0.75, 1.7], 0.7], [0.9, 0.7], [2.4, 0.25]], 91) };
}
