import { tooth } from '../../tooth.mjs';

/** Hard vellum under a wax pencil: the finest grain there is here. */
export default function pencilWaxTooth() {
  const side = 256;
  return { width: side, values: tooth(side, [[0.75, 1], [1.2, 0.25]], 51) };
}
