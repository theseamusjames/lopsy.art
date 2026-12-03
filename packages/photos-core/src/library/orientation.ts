/**
 * EXIF orientations: the type, the one place a number becomes one, and
 * the orientations as 2x2 matrices mapping stored to displayed axes
 * (x right, y down), so they can be composed and inverted.
 */

/** An EXIF orientation: 1 upright, 3 turned 180 degrees, 6 and 8 a quarter turn, 2, 4, 5 and 7 mirrored. */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/** `value` as an orientation; null when it is not one (absent, out of range, not a whole number). */
export function toOrientation(value: unknown): Orientation | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 8 ? (value as Orientation) : null;
}

type Matrix = readonly [number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1];

const MATRICES: Readonly<Record<number, Matrix>> = {
  1: [1, 0, 0, 1],
  2: [-1, 0, 0, 1],
  3: [-1, 0, 0, -1],
  4: [1, 0, 0, -1],
  5: [0, 1, 1, 0],
  6: [0, -1, 1, 0],
  7: [0, -1, -1, 0],
  8: [0, 1, -1, 0],
};

/** `value` as an orientation, upright (1) when it is not one. */
export function normalizeOrientation(value: number | null | undefined): Orientation {
  return toOrientation(value) ?? 1;
}

function multiply(a: Matrix, b: Matrix): Matrix {
  return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]];
}

function fromMatrix(m: Matrix): Orientation {
  for (const [key, value] of Object.entries(MATRICES)) {
    if (value.every((v, i) => v === m[i])) return normalizeOrientation(Number(key));
  }
  return 1;
}

/**
 * The orientation still to apply to an image a decoder has already turned
 * by `applied`, so that the result shows as `wanted`.
 */
export function remainingOrientation(wanted: number, applied: number): Orientation {
  const w = MATRICES[normalizeOrientation(wanted)] ?? IDENTITY;
  const a = MATRICES[normalizeOrientation(applied)] ?? IDENTITY;
  // Orientation matrices are orthogonal: the inverse is the transpose.
  const inverse: Matrix = [a[0], a[2], a[1], a[3]];
  return fromMatrix(multiply(w, inverse));
}
