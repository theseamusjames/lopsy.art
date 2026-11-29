/**
 * An export's text watermark (spec 5.5): one line of text over the photo,
 * in one of the app's two typefaces, in white or black at an opacity, at
 * one of nine places a margin in from the photo's edges. The mark lies on
 * the photo, never on a frame's border or background.
 *
 * This is the settings and the arithmetic of where the mark lies. The app
 * draws the text on a canvas of the layout's size and hands it to the
 * engine (`setExportWatermark`), which lays it over the photo at its
 * exported size. Pure: measuring the text is passed in.
 */

import type { PixelSize } from './size';

export type WatermarkFont = 'inter' | 'mono';
export type WatermarkColor = 'white' | 'black';
export type WatermarkPlace =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right';

export interface ExportWatermark {
  /** Off keeps the text and the other choices. */
  readonly enabled: boolean;
  /** One line, at most `MAX_WATERMARK_TEXT` characters. */
  readonly text: string;
  readonly font: WatermarkFont;
  /** The text's size (its em) as a percentage of the photo's shorter side, `MIN_WATERMARK_SIZE` to `MAX_WATERMARK_SIZE`. */
  readonly size: number;
  /** `MIN_WATERMARK_OPACITY` to 1. */
  readonly opacity: number;
  readonly color: WatermarkColor;
  readonly place: WatermarkPlace;
  /** From the photo's edges, a percentage of its shorter side, 0 to `MAX_WATERMARK_MARGIN`. */
  readonly margin: number;
}

/** Row by row, the top left first. */
export const WATERMARK_PLACES: readonly WatermarkPlace[] = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
];

export const WATERMARK_FONTS: readonly WatermarkFont[] = ['inter', 'mono'];
export const WATERMARK_COLORS: readonly WatermarkColor[] = ['white', 'black'];

export const MAX_WATERMARK_TEXT = 200;
export const MIN_WATERMARK_SIZE = 1;
export const MAX_WATERMARK_SIZE = 20;
export const MIN_WATERMARK_OPACITY = 0.05;
export const MAX_WATERMARK_MARGIN = 20;

/** Below this font size, in pixels of the photo, the text cannot be read: there is no mark. */
export const MIN_WATERMARK_FONT_PX = 4;

/** The clear pixels round the text on the mark's canvas, so antialiased edges are not cut: the text starts this far in. */
export const WATERMARK_PADDING = 1;
const PADDING = WATERMARK_PADDING;

export const DEFAULT_WATERMARK: ExportWatermark = {
  enabled: false,
  text: '',
  font: 'inter',
  size: 3,
  opacity: 0.7,
  color: 'white',
  place: 'bottom-right',
  margin: 3,
};

/** Whether the settings put a mark on the photo: on, with some text. */
export function hasWatermark(w: ExportWatermark | undefined): w is ExportWatermark {
  return w !== undefined && w.enabled && w.text.trim().length > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberIn(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.find((o) => o === value) ?? fallback;
}

/** The text as one line: line breaks (and other control characters) become spaces, cut to the limit. */
export function watermarkText(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').slice(0, MAX_WATERMARK_TEXT);
}

/** A watermark read back from storage: invalid fields fall back to the defaults; undefined when it is not an object. */
export function exportWatermarkFromJson(value: unknown): ExportWatermark | undefined {
  if (!isRecord(value)) return undefined;
  const d = DEFAULT_WATERMARK;
  return {
    enabled: value.enabled === true,
    text: typeof value.text === 'string' ? watermarkText(value.text) : d.text,
    font: oneOf(WATERMARK_FONTS, value.font, d.font),
    size: numberIn(value.size, MIN_WATERMARK_SIZE, MAX_WATERMARK_SIZE) ?? d.size,
    opacity: numberIn(value.opacity, MIN_WATERMARK_OPACITY, 1) ?? d.opacity,
    color: oneOf(WATERMARK_COLORS, value.color, d.color),
    place: oneOf(WATERMARK_PLACES, value.place, d.place),
    margin: numberIn(value.margin, 0, MAX_WATERMARK_MARGIN) ?? d.margin,
  };
}

/** Why a watermark cannot be used, or null when it can (or when it puts no mark on the photo). */
export function watermarkProblem(w: ExportWatermark | undefined): string | null {
  if (!hasWatermark(w)) return null;
  if (w.text.length > MAX_WATERMARK_TEXT) return `A watermark is at most ${MAX_WATERMARK_TEXT} characters.`;
  if (watermarkText(w.text) !== w.text) return 'A watermark is one line of text.';
  if (numberIn(w.size, MIN_WATERMARK_SIZE, MAX_WATERMARK_SIZE) === null) {
    return `The watermark’s size is ${MIN_WATERMARK_SIZE} to ${MAX_WATERMARK_SIZE} % of the photo’s shorter side.`;
  }
  if (numberIn(w.opacity, MIN_WATERMARK_OPACITY, 1) === null) {
    return `The watermark’s opacity is ${Math.round(MIN_WATERMARK_OPACITY * 100)} to 100 %.`;
  }
  if (numberIn(w.margin, 0, MAX_WATERMARK_MARGIN) === null) {
    return `The watermark’s margin is 0 to ${MAX_WATERMARK_MARGIN} % of the photo’s shorter side.`;
  }
  if (!WATERMARK_FONTS.includes(w.font) || !WATERMARK_COLORS.includes(w.color) || !WATERMARK_PLACES.includes(w.place)) {
    return 'The watermark’s typeface, colour or place is not one there is.';
  }
  return null;
}

/** What a 2D context's `measureText` gives, as far as the layout needs: the line's width and its extent above and below the baseline. */
export interface TextMetricsLike {
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
}

/** The mark's canvas and where it lies, in pixels of the photo at its exported size. */
export interface WatermarkLayout {
  /** The font size to draw the text at. */
  readonly fontPx: number;
  /** The canvas's top left on the photo, and its size: whole numbers, inside the photo. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The text's baseline from the canvas's top. */
  readonly baseline: number;
}

function boxOf(m: TextMetricsLike): PixelSize {
  return {
    width: Math.ceil(Math.max(0, m.width)) + 2 * PADDING,
    height: Math.ceil(Math.max(0, m.ascent) + Math.max(0, m.descent)) + 2 * PADDING,
  };
}

function along(place: 'start' | 'middle' | 'end', room: number, size: number, margin: number): number {
  const at = place === 'start' ? margin : place === 'end' ? room - margin - size : Math.floor((room - size) / 2);
  return Math.min(Math.max(0, at), room - size);
}

function columnOf(place: WatermarkPlace): 'start' | 'middle' | 'end' {
  if (place.endsWith('left')) return 'start';
  if (place.endsWith('right')) return 'end';
  return 'middle';
}

function rowOf(place: WatermarkPlace): 'start' | 'middle' | 'end' {
  if (place.startsWith('top')) return 'start';
  if (place.startsWith('bottom')) return 'end';
  return 'middle';
}

/**
 * Where the mark lies on a photo of `photo` pixels: whole numbers, inside
 * the photo. `measure(fontPx)` measures the text at a font size. Null when
 * there is no mark or no room. `maxSide` caps the mark's canvas (the GPU's
 * texture limit).
 *
 * The font size is `size` % of the photo's shorter side, and the margin
 * `margin` % of it. A line wider than the photo less its two margins (or a
 * canvas larger than `maxSide`) is set smaller until it fits.
 */
export function watermarkLayout(
  photo: PixelSize,
  w: ExportWatermark,
  measure: (fontPx: number) => TextMetricsLike,
  maxSide: number = Number.POSITIVE_INFINITY,
): WatermarkLayout | null {
  if (!hasWatermark(w) || !(photo.width >= 1 && photo.height >= 1)) return null;
  const short = Math.min(photo.width, photo.height);
  const margin = Math.round((Math.max(0, w.margin) / 100) * short);
  const roomWidth = Math.min(photo.width - 2 * margin, maxSide);
  const roomHeight = Math.min(photo.height - 2 * margin, maxSide);
  if (roomWidth <= 2 * PADDING || roomHeight <= 2 * PADDING) return null;
  let fontPx = (w.size / 100) * short;
  let metrics = fontPx >= MIN_WATERMARK_FONT_PX ? measure(fontPx) : null;
  // Text does not scale exactly with its size (hinting, rounding), so measure again after each shrink.
  for (let i = 0; metrics !== null && i < 8; i++) {
    const box = boxOf(metrics);
    if (box.width <= roomWidth && box.height <= roomHeight) break;
    const k = Math.min((roomWidth - 2 * PADDING) / Math.max(1e-6, box.width - 2 * PADDING), (roomHeight - 2 * PADDING) / Math.max(1e-6, box.height - 2 * PADDING));
    // A little under the exact fit, so the next measure lands inside.
    fontPx = fontPx * Math.min(k, 1) * 0.995;
    metrics = fontPx >= MIN_WATERMARK_FONT_PX ? measure(fontPx) : null;
  }
  if (metrics === null) return null;
  const box = boxOf(metrics);
  if (box.width > roomWidth || box.height > roomHeight) return null;
  return {
    fontPx,
    x: along(columnOf(w.place), photo.width, box.width, margin),
    y: along(rowOf(w.place), photo.height, box.height, margin),
    width: box.width,
    height: box.height,
    baseline: PADDING + Math.max(0, metrics.ascent),
  };
}
