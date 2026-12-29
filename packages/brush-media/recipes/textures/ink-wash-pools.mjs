import { tooth } from '../../tooth.mjs';

/**
 * Smooth paper on which thin ink stood a little longer in one place than in
 * the next: slow, soft pools and nothing finer, so that a wash is never one
 * flat grey and never spotted. Small, as it is laid larger than it is.
 */
export default function inkWashPools() {
  const side = 128;
  return { width: side, values: tooth(side, [[5, 0.35], [14, 1]], 971).map((h) => 0.86 + 0.14 * h) };
}
