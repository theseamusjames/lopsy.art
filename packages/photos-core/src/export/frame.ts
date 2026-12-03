/**
 * An export's frame (spec 5.5): a fixed size for the file with the photo
 * contained in it on a background, and a border round the photo with
 * rounded corners and optionally a film edge. This is the arithmetic: what
 * size the file is, where the photo and its border lie in it. The engine
 * draws it (`lopsy_core::frame`). Pure.
 *
 * The order is canvas, border, photo, from the outside in. A fixed size is
 * the size of the finished file, because that is what the place it is going
 * to asks for; the border is the photo's own, so it hugs the photo and the
 * two together are contained in the canvas, with the background round
 * them. Without a fixed size the border adds to the photo's size.
 */

import { MAX_EXPORT_PIXELS, MAX_EXPORT_SIDE, outputSize, type ExportSize, type PixelSize } from './size';

/** The file's fixed size, in pixels. */
export interface ExportCanvas {
  readonly width: number;
  readonly height: number;
}

export type BorderUnit = 'px' | 'percent';

export interface ExportBorder {
  /** Its width on each side: pixels of the file, or a percentage of the photo's shorter side. */
  readonly size: number;
  /** What `size` and the two radii are measured in. */
  readonly unit: BorderUnit;
  /** `#rrggbb`. */
  readonly color: string;
  /** The radius of the border's outer corners; 0 is square. */
  readonly outerRadius: number;
  /** The radius of the photo's corners inside the border; 0 is square. */
  readonly innerRadius: number;
  /** The photo's edge drawn as a negative's: soft, slightly uneven, lit by the picture beside it. */
  readonly filmEdge: boolean;
}

export interface ExportFrame {
  /** Null: the file is the photo's size, plus its border. */
  readonly canvas: ExportCanvas | null;
  /** `#rrggbb`: round the photo and its border on a canvas, and outside a border's rounded corners. */
  readonly background: string;
  /** Null: no border. */
  readonly border: ExportBorder | null;
}

export const DEFAULT_BORDER: ExportBorder = { size: 4, unit: 'percent', color: '#ffffff', outerRadius: 0, innerRadius: 0, filmEdge: false };
export const DEFAULT_CANVAS: ExportCanvas = { width: 1080, height: 1350 };
export const DEFAULT_FRAME: ExportFrame = { canvas: null, background: '#ffffff', border: null };

/** The colour a film edge's border starts with: unexposed film, in a positive. */
export const FILM_BORDER_COLOR = '#0b0b0c';

/** Common shapes for a fixed size, named by shape, not by where they are posted. */
export const CANVAS_SHAPES: readonly { readonly id: string; readonly label: string; readonly width: number; readonly height: number }[] = [
  { id: 'square', label: 'Square', width: 1080, height: 1080 },
  { id: 'portrait', label: 'Portrait 4:5', width: 1080, height: 1350 },
  { id: 'story', label: 'Story 9:16', width: 1080, height: 1920 },
  { id: 'landscape', label: 'Landscape 16:9', width: 1920, height: 1080 },
];

/** The smallest side of a fixed size. */
export const MIN_CANVAS_SIDE = 16;
/** The widest border: pixels on a side, and percent of the photo's shorter side. */
export const MAX_BORDER_PX = 4000;
export const MAX_BORDER_PERCENT = 50;

const HEX = /^#[0-9a-f]{6}$/;

/** A colour as `#rrggbb` in lower case, from `#rgb` or `#rrggbb` with or without the `#`; null when it is neither. */
export function normalizeHexColor(value: string): string | null {
  const v = value.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(v)) return `#${[...v].map((c) => c + c).join('')}`;
  return /^[0-9a-f]{6}$/.test(v) ? `#${v}` : null;
}

/** A `#rrggbb` colour's red, green and blue, 0 to 1 (sRGB-encoded). White for anything else. */
export function hexToRgb(color: string): readonly [number, number, number] {
  if (!HEX.test(color)) return [1, 1, 1];
  const n = Number.parseInt(color.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function colorOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX.test(value) ? value : fallback;
}

function numberIn(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function isCanvasValid(canvas: ExportCanvas): boolean {
  const side = (n: number) => Number.isInteger(n) && n >= MIN_CANVAS_SIDE && n <= MAX_EXPORT_SIDE;
  return side(canvas.width) && side(canvas.height) && canvas.width * canvas.height <= MAX_EXPORT_PIXELS;
}

function maxBorder(unit: BorderUnit): number {
  return unit === 'px' ? MAX_BORDER_PX : MAX_BORDER_PERCENT;
}

/** A frame read from storage (an export preset): anything invalid falls back to no canvas, no border, white. */
export function exportFrameFromJson(value: unknown): ExportFrame | undefined {
  if (!isRecord(value)) return undefined;
  let canvas: ExportCanvas | null = null;
  if (isRecord(value.canvas)) {
    const c = { width: Number(value.canvas.width), height: Number(value.canvas.height) };
    if (isCanvasValid(c)) canvas = c;
  }
  let border: ExportBorder | null = null;
  if (isRecord(value.border)) {
    const b = value.border;
    const unit: BorderUnit = b.unit === 'px' ? 'px' : 'percent';
    const size = numberIn(b.size, 0, maxBorder(unit));
    if (size !== null && size > 0) {
      border = {
        size,
        unit,
        color: colorOr(b.color, DEFAULT_BORDER.color),
        outerRadius: numberIn(b.outerRadius, 0, MAX_EXPORT_SIDE) ?? 0,
        innerRadius: numberIn(b.innerRadius, 0, MAX_EXPORT_SIDE) ?? 0,
        filmEdge: b.filmEdge === true,
      };
    }
  }
  if (canvas === null && border === null) return undefined;
  return { canvas, background: colorOr(value.background, DEFAULT_FRAME.background), border };
}

/** Whether the frame changes the file at all: a fixed size, or a border with some width. */
export function isFramed(frame: ExportFrame | undefined): frame is ExportFrame {
  return frame !== undefined && (frame.canvas !== null || (frame.border !== null && frame.border.size > 0));
}

/** Why a frame cannot be used, or null when it can. */
export function frameProblem(frame: ExportFrame | undefined): string | null {
  if (!frame) return null;
  if (frame.canvas && !isCanvasValid(frame.canvas)) {
    return `A fixed size is ${MIN_CANVAS_SIDE} to ${MAX_EXPORT_SIDE} pixels on each side, and at most ${MAX_EXPORT_PIXELS / 1e6} megapixels.`;
  }
  const border = frame.border;
  if (border) {
    if (!(border.size >= 0 && border.size <= maxBorder(border.unit))) {
      return border.unit === 'px' ? `A border is at most ${MAX_BORDER_PX} pixels wide.` : `A border is at most ${MAX_BORDER_PERCENT} % of the photo’s shorter side.`;
    }
    if (!(border.outerRadius >= 0) || !(border.innerRadius >= 0)) return 'A corner radius cannot be less than 0.';
    if (!HEX.test(border.color)) return 'The border’s colour must be six hexadecimal digits, like #ffffff.';
    if (frame.canvas && border.unit === 'px' && 2 * border.size >= Math.min(frame.canvas.width, frame.canvas.height)) {
      return 'The border leaves no room for the photo at this size.';
    }
  }
  if (!HEX.test(frame.background)) return 'The background’s colour must be six hexadecimal digits, like #ffffff.';
  return null;
}

export interface FrameRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where everything lies in the finished file, in its pixels from the top left. */
export interface FrameLayout {
  /** The file's size. */
  readonly width: number;
  readonly height: number;
  /** The photo: whole numbers, so each of its pixels is one of the file's. */
  readonly photo: FrameRect;
  /** The border's outer edge; the photo's rectangle when there is no border. */
  readonly border: FrameRect;
  /** Both in pixels, at most half the shorter side of what they round. */
  readonly outerRadius: number;
  readonly innerRadius: number;
  readonly background: string;
  /** The border's colour; the background's when there is no border. */
  readonly borderColor: string;
  readonly filmEdge: boolean;
}

export interface FrameLayoutOptions {
  readonly frame: ExportFrame | undefined;
  /** The size setting, used when the frame has no fixed size. */
  readonly size: ExportSize;
  /** Whether a photo smaller than the size asked for (or than a fixed size's room) is scaled up. */
  readonly allowEnlarge: boolean;
}

function lengthIn(value: number, unit: BorderUnit, shortSide: number): number {
  return unit === 'px' ? value : (value / 100) * shortSide;
}

function finish(canvas: PixelSize, photo: FrameRect, borderWidth: number, frame: ExportFrame): FrameLayout {
  const b = frame.border && borderWidth > 0 ? frame.border : null;
  const border: FrameRect = { x: photo.x - borderWidth, y: photo.y - borderWidth, width: photo.width + 2 * borderWidth, height: photo.height + 2 * borderWidth };
  const short = Math.min(photo.width, photo.height);
  const radius = (value: number, of: FrameRect) => (b ? Math.min(Math.max(0, lengthIn(value, b.unit, short)), Math.min(of.width, of.height) / 2) : 0);
  return {
    width: canvas.width,
    height: canvas.height,
    photo,
    border,
    outerRadius: radius(b?.outerRadius ?? 0, border),
    innerRadius: radius(b?.innerRadius ?? 0, photo),
    background: frame.background,
    borderColor: b ? b.color : frame.background,
    filmEdge: b?.filmEdge === true,
  };
}

/**
 * The layout of `image` (the photo at its own size, after its crop) in its
 * frame, or null when there is no frame to draw.
 *
 * Without a fixed size the photo is the size the size setting gives it and
 * the border goes round it. With one, the photo is scaled to fit inside the
 * canvas less its border, never cropped, and never enlarged unless asked;
 * a border measured in percent is of the photo as placed, so photo and
 * border scale together. The photo is centred, a half pixel toward the top
 * left when the room left over is odd.
 */
export function frameLayout(image: PixelSize, options: FrameLayoutOptions): FrameLayout | null {
  const { frame } = options;
  if (!isFramed(frame) || frameProblem(frame) !== null) return null;
  const border = frame.border && frame.border.size > 0 ? frame.border : null;
  if (!frame.canvas) {
    const placed = outputSize(image, options);
    const width = border ? Math.max(1, Math.round(lengthIn(border.size, border.unit, Math.min(placed.width, placed.height)))) : 0;
    const canvas = { width: placed.width + 2 * width, height: placed.height + 2 * width };
    const layout = finish(canvas, { x: width, y: width, width: placed.width, height: placed.height }, width, frame);
    // The border goes round a photo the size setting already holds to the export limits: the whole file is held to them too.
    const long = Math.max(canvas.width, canvas.height);
    const limit = Math.min(MAX_EXPORT_SIDE, Math.floor(long * Math.sqrt(MAX_EXPORT_PIXELS / (canvas.width * canvas.height))));
    return long > limit ? scaleFrameLayout(layout, limit) : layout;
  }
  const canvas = frame.canvas;
  const short = Math.min(image.width, image.height);
  // The scale at which the photo with its border just fits the canvas.
  let fit: number;
  if (!border) fit = Math.min(canvas.width / image.width, canvas.height / image.height);
  else if (border.unit === 'px') fit = Math.min((canvas.width - 2 * border.size) / image.width, (canvas.height - 2 * border.size) / image.height);
  else {
    const each = (border.size / 100) * short;
    fit = Math.min(canvas.width / (image.width + 2 * each), canvas.height / (image.height + 2 * each));
  }
  const scale = options.allowEnlarge ? fit : Math.min(1, fit);
  let width = Math.max(1, Math.round(image.width * scale));
  let height = Math.max(1, Math.round(image.height * scale));
  let borderWidth = border ? Math.max(1, Math.round(lengthIn(border.size, border.unit, Math.min(width, height)))) : 0;
  // Rounding can ask for a pixel more than there is: the border gives way first, then the photo.
  borderWidth = Math.max(0, Math.min(borderWidth, Math.floor((Math.min(canvas.width, canvas.height) - 1) / 2)));
  width = Math.min(width, canvas.width - 2 * borderWidth);
  height = Math.min(height, canvas.height - 2 * borderWidth);
  const photo = { x: Math.floor((canvas.width - width) / 2), y: Math.floor((canvas.height - height) / 2), width, height };
  return finish(canvas, photo, borderWidth, frame);
}

/** The size of the file a layout makes. */
export function framedSize(layout: FrameLayout): PixelSize {
  return { width: layout.width, height: layout.height };
}

/**
 * `layout` drawn smaller, for a preview: the file's long edge at most
 * `maxLongEdge`. The photo's rectangle stays whole numbers inside the
 * canvas, and the border and radii shrink with it. The same object when it
 * already fits.
 */
export function scaleFrameLayout(layout: FrameLayout, maxLongEdge: number): FrameLayout {
  const long = Math.max(layout.width, layout.height);
  if (!(maxLongEdge > 0) || long <= maxLongEdge) return layout;
  const k = maxLongEdge / long;
  const width = Math.max(1, Math.round(layout.width * k));
  const height = Math.max(1, Math.round(layout.height * k));
  const photoWidth = Math.min(width, Math.max(1, Math.round(layout.photo.width * k)));
  const photoHeight = Math.min(height, Math.max(1, Math.round(layout.photo.height * k)));
  const x = Math.min(Math.max(0, Math.round(layout.photo.x * k)), width - photoWidth);
  const y = Math.min(Math.max(0, Math.round(layout.photo.y * k)), height - photoHeight);
  const each = Math.max(0, (layout.photo.x - layout.border.x) * k);
  const left = Math.max(0, x - each);
  const top = Math.max(0, y - each);
  const border = {
    x: left,
    y: top,
    width: Math.min(width, x + photoWidth + each) - left,
    height: Math.min(height, y + photoHeight + each) - top,
  };
  return {
    ...layout,
    width,
    height,
    photo: { x, y, width: photoWidth, height: photoHeight },
    border,
    outerRadius: layout.outerRadius * k,
    innerRadius: layout.innerRadius * k,
  };
}
