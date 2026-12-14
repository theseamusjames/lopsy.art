/**
 * What the cursors read from the pixels under the pointer: the Eyedropper's
 * loupe shows them, and the brush cursor takes the tone that stands out
 * against them (#2036, #2037). Pure: no DOM, no engine.
 */

/** The pixels read around the pointer: `size × size` RGBA, row by row from the top. */
export interface CursorSample {
  /** The document pixel at the centre of the square. */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly rgba: Uint8Array;
}

/** The side of the square the cursors read: enough for the loupe's 75 px at 8 px a pixel. */
export const CURSOR_SAMPLE_SIZE = 11;

/**
 * The luminance a transparent pixel shows: the canvas checkerboard behind
 * it, light grey and white.
 */
const CHECKERBOARD_LUMINANCE = 0.9;

/** Rec. 709 luma of 8-bit sRGB values, 0 to 1, over the checkerboard for alpha. */
export function pixelLuminance(rgba: Uint8Array, index: number): number {
  const r = rgba[index] ?? 0;
  const g = rgba[index + 1] ?? 0;
  const b = rgba[index + 2] ?? 0;
  const a = (rgba[index + 3] ?? 0) / 255;
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luma * a + CHECKERBOARD_LUMINANCE * (1 - a);
}

export type CursorTone = 'dark' | 'light';

/**
 * The tone of cursor line that stands out against the sample: dark over
 * light pixels, light over dark ones. The mean luminance decides, so a
 * mid-tone such as #8fa37e (0.61) gets a dark line.
 */
export function cursorToneFor(sample: CursorSample): CursorTone {
  const count = Math.floor(sample.rgba.length / 4);
  if (count === 0) return 'dark';
  let sum = 0;
  for (let i = 0; i < count; i++) sum += pixelLuminance(sample.rgba, i * 4);
  return sum / count > 0.5 ? 'dark' : 'light';
}

/** The RGBA of the sample's pixel at (`col`, `row`); transparent outside it. */
export function samplePixel(sample: CursorSample, col: number, row: number): [number, number, number, number] {
  if (col < 0 || row < 0 || col >= sample.size || row >= sample.size) return [0, 0, 0, 0];
  const i = (row * sample.size + col) * 4;
  return [sample.rgba[i] ?? 0, sample.rgba[i + 1] ?? 0, sample.rgba[i + 2] ?? 0, sample.rgba[i + 3] ?? 0];
}

/** The pixel at the centre of the sample: the one under the pointer. */
export function centrePixel(sample: CursorSample): [number, number, number, number] {
  const mid = Math.floor(sample.size / 2);
  return samplePixel(sample, mid, mid);
}
