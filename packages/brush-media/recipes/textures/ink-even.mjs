/**
 * Nothing: the same everywhere. Blended by height it leaves of a tip what is
 * over half, so that a tip drawn as slopes has an edge as sharp at any size.
 */
export default function inkEven() {
  return { width: 16, values: new Float64Array(16 * 16).fill(0.5) };
}
