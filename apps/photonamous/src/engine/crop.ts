/**
 * Crop maths. The recipe stores the crop normalized (0..1) to the oriented
 * source image, before Rotate and Flip (recipe.ts `CropRect`), so a crop
 * survives a later rotation. The Edit view and the engine work in the
 * framed image (rotated clockwise, then mirrored); these functions move a
 * rectangle between the two and keep it inside the image and to an aspect.
 * `cropPixels` is the engine's (it needs the engine's module loaded, as
 * the Edit view has it); the rest is here.
 */

import { photoRectPixels } from '@lopsy/engine-web/pkg/lopsy_wasm';
import type { CropRect, QuarterTurns } from '@lopsy/photos-core/library/recipe';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface FramingLike {
  readonly rotate: QuarterTurns;
  readonly flipH: boolean;
}

export const FULL_RECT: Rect = { x: 0, y: 0, width: 1, height: 1 };

/** Smallest crop side, as a share of the image side. */
export const MIN_CROP = 0.02;

type Point = readonly [number, number];

function rotatePoint([x, y]: Point, rotate: QuarterTurns): Point {
  if (rotate === 90) return [1 - y, x];
  if (rotate === 180) return [1 - x, 1 - y];
  if (rotate === 270) return [y, 1 - x];
  return [x, y];
}

function inverseRotate(rotate: QuarterTurns): QuarterTurns {
  return rotate === 90 ? 270 : rotate === 270 ? 90 : rotate;
}

function boundsOf(a: Point, b: Point): Rect {
  const x0 = Math.min(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  return { x: x0, y: y0, width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]) };
}

/** A source-space rectangle in the framed image. */
export function toFramed(rect: Rect, framing: FramingLike): Rect {
  const map = (p: Point): Point => {
    const [x, y] = rotatePoint(p, framing.rotate);
    return framing.flipH ? [1 - x, y] : [x, y];
  };
  return boundsOf(map([rect.x, rect.y]), map([rect.x + rect.width, rect.y + rect.height]));
}

/** A framed-image rectangle back in source space. */
export function fromFramed(rect: Rect, framing: FramingLike): Rect {
  const map = (p: Point): Point => {
    const unflipped: Point = framing.flipH ? [1 - p[0], p[1]] : p;
    return rotatePoint(unflipped, inverseRotate(framing.rotate));
  };
  return boundsOf(map([rect.x, rect.y]), map([rect.x + rect.width, rect.y + rect.height]));
}

/** Whether a crop leaves the whole image. */
export function isFullCrop(rect: Rect | null): boolean {
  if (!rect) return true;
  const e = 1e-6;
  return rect.x <= e && rect.y <= e && rect.width >= 1 - e && rect.height >= 1 - e;
}

/** Keeps a rectangle inside 0..1 and at least MIN_CROP on each side. */
export function clampRect(rect: Rect): Rect {
  const width = Math.min(1, Math.max(MIN_CROP, rect.width));
  const height = Math.min(1, Math.max(MIN_CROP, rect.height));
  return {
    x: Math.min(1 - width, Math.max(0, rect.x)),
    y: Math.min(1 - height, Math.max(0, rect.y)),
    width,
    height,
  };
}

/**
 * Whole pixels of a framed-space crop on a `width`×`height` image: at
 * least one, inside the image (the engine's `frame_geometry::crop_pixels`,
 * which the document is cut by).
 */
export function cropPixels(rect: Rect, width: number, height: number): Rect {
  const [x = 0, y = 0, w = 1, h = 1] = photoRectPixels(rect.x, rect.y, rect.width, rect.height, width, height);
  return { x, y, width: w, height: h };
}

/** The recipe value for a framed-space crop: null when it keeps the whole image. */
export function recipeCrop(framedRect: Rect, framing: FramingLike): CropRect | null {
  const rect = clampRect(framedRect);
  if (isFullCrop(rect)) return null;
  const source = fromFramed(rect, framing);
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  return { x: round(source.x), y: round(source.y), width: round(source.width), height: round(source.height) };
}

// ---- aspect ----------------------------------------------------------

export type AspectId = 'free' | 'original' | '1:1' | '4:5' | '8.5:11' | '4:3' | '5:7' | '3:2' | '16:9' | '65:24' | 'custom';

export interface AspectPreset {
  readonly id: AspectId;
  readonly label: string;
}

/** Free and Original, the fixed ratios from square to wide, and Custom. Each fixed ratio is made landscape or portrait. */
export const ASPECT_PRESETS: readonly AspectPreset[] = [
  { id: 'free', label: 'Free' },
  { id: 'original', label: 'Original' },
  { id: '1:1', label: '1 : 1' },
  { id: '4:5', label: '4 : 5' },
  { id: '8.5:11', label: '8.5 : 11 (letter)' },
  { id: '4:3', label: '4 : 3' },
  { id: '5:7', label: '5 : 7' },
  { id: '3:2', label: '3 : 2' },
  { id: '16:9', label: '16 : 9' },
  { id: '65:24', label: '65 : 24 (panorama)' },
  { id: 'custom', label: 'Custom' },
];

/** A ratio typed for Custom, width to height, both above 0 (edit/crop-ratio.ts checks what is typed). */
export interface CustomRatio {
  readonly width: number;
  readonly height: number;
}

export interface StartingAspect {
  readonly id: AspectId;
  readonly isPortrait: boolean;
  /** For Custom: the ratio the crop has, turned as the crop is. */
  readonly custom?: CustomRatio;
}

/** Whether two widths over heights are one shape, within what rounding to whole pixels leaves. */
export function isSameAspect(a: number, b: number): boolean {
  return Math.abs(a / b - 1) < 0.005;
}

/** A ratio with its long side across (landscape) or down (portrait); a square stays as it is. */
export function orientRatio(ratio: CustomRatio, isPortrait: boolean): CustomRatio {
  const long = Math.max(ratio.width, ratio.height);
  const short = Math.min(ratio.width, ratio.height);
  return isPortrait ? { width: short, height: long } : { width: long, height: short };
}

/**
 * The preset the Crop tool opens on for the crop `rect` of an image of
 * `imageAspect`: Original for the whole photo and for any crop of the
 * photo's own shape, the fixed ratio a crop already has, Custom for a
 * crop of one of the `customs` ratios typed on this device (newest first),
 * and Free only for a crop of some other shape (its edges would otherwise
 * be pulled to a ratio it was not drawn at).
 */
export function startingAspect(rect: Rect, imageAspect: number, customs: readonly CustomRatio[] = []): StartingAspect {
  const ratio = rect.height > 0 ? (rect.width / rect.height) * imageAspect : imageAspect;
  if (isSameAspect(ratio, imageAspect)) return { id: 'original', isPortrait: imageAspect < 1 };
  for (const preset of ASPECT_PRESETS) {
    if (preset.id === 'free' || preset.id === 'original' || preset.id === 'custom') continue;
    for (const isPortrait of [false, true]) {
      const fixed = aspectRatio(preset.id, imageAspect, isPortrait);
      if (fixed !== null && isSameAspect(ratio, fixed)) return { id: preset.id, isPortrait };
    }
  }
  for (const custom of customs) {
    for (const isPortrait of [false, true]) {
      const fixed = aspectRatio('custom', imageAspect, isPortrait, custom);
      if (fixed !== null && isSameAspect(ratio, fixed)) return { id: 'custom', isPortrait, custom: orientRatio(custom, isPortrait) };
    }
  }
  return { id: 'free', isPortrait: imageAspect < 1 };
}

/**
 * Width over height in pixels for a preset on an image of `imageAspect`
 * (width over height), or null for Free. Fixed ratios, and Custom's
 * `custom`, are taken landscape; `isPortrait` turns them (a square stays
 * square). Custom without a usable ratio is Free.
 */
export function aspectRatio(id: AspectId, imageAspect: number, isPortrait: boolean, custom?: CustomRatio | null): number | null {
  if (id === 'free') return null;
  let terms: readonly number[];
  if (id === 'original') terms = [imageAspect, 1];
  else if (id === 'custom') {
    if (!custom || !(custom.width > 0) || !(custom.height > 0) || !Number.isFinite(custom.width) || !Number.isFinite(custom.height)) return null;
    terms = [custom.width, custom.height];
  } else terms = id.split(':').map(Number);
  const [a = 1, b = 1] = terms;
  const landscape = Math.max(a, b) / Math.min(a, b);
  return isPortrait ? 1 / landscape : landscape;
}

/**
 * The largest rectangle of pixel aspect `ratio` that fits inside `rect`,
 * centred on it. `imageAspect` converts between pixels and the normalized
 * rectangle (its width is a share of the image width, its height of the
 * height).
 */
export function fitAspect(rect: Rect, ratio: number, imageAspect: number): Rect {
  const normRatio = ratio / imageAspect;
  let width = rect.width;
  let height = width / normRatio;
  if (height > rect.height) {
    height = rect.height;
    width = height * normRatio;
  }
  return {
    x: rect.x + (rect.width - width) / 2,
    y: rect.y + (rect.height - height) / 2,
    width,
    height,
  };
}

// ---- dragging --------------------------------------------------------

export type CropHandle = 'move' | 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

/**
 * The crop after dragging `handle` by (`dx`, `dy`), as shares of the image
 * size, from the crop `start` the drag began with. With a `ratio` the
 * opposite corner (or edge centre) stays put and the size follows the
 * dominant direction of the drag.
 */
export function dragCrop(start: Rect, handle: CropHandle, dx: number, dy: number, ratio: number | null, imageAspect: number): Rect {
  if (handle === 'move') {
    return {
      ...start,
      x: Math.min(1 - start.width, Math.max(0, start.x + dx)),
      y: Math.min(1 - start.height, Math.max(0, start.y + dy)),
    };
  }
  const hasW = handle.includes('w');
  const hasE = handle.includes('e');
  const hasN = handle.includes('n');
  const hasS = handle.includes('s');
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (hasW) left = Math.min(right - MIN_CROP, Math.max(0, left + dx));
  if (hasE) right = Math.max(left + MIN_CROP, Math.min(1, right + dx));
  if (hasN) top = Math.min(bottom - MIN_CROP, Math.max(0, top + dy));
  if (hasS) bottom = Math.max(top + MIN_CROP, Math.min(1, bottom + dy));
  if (ratio === null) return { x: left, y: top, width: right - left, height: bottom - top };
  return constrainDrag(start, { left, top, right, bottom }, { hasW, hasE, hasN, hasS }, ratio / imageAspect);
}

interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function constrainDrag(
  start: Rect,
  e: Edges,
  sides: { hasW: boolean; hasE: boolean; hasN: boolean; hasS: boolean },
  normRatio: number,
): Rect {
  const isHorizontal = sides.hasW || sides.hasE;
  const isVertical = sides.hasN || sides.hasS;
  let width = e.right - e.left;
  let height = e.bottom - e.top;
  if (isHorizontal && (!isVertical || width / normRatio >= height)) height = width / normRatio;
  else width = height * normRatio;
  // Anchor: the opposite side, or the centre on the axis the handle does not touch.
  const anchorX = sides.hasW ? start.x + start.width : sides.hasE ? start.x : start.x + start.width / 2;
  const anchorY = sides.hasN ? start.y + start.height : sides.hasS ? start.y : start.y + start.height / 2;
  const maxW = sides.hasW ? anchorX : sides.hasE ? 1 - anchorX : 2 * Math.min(anchorX, 1 - anchorX);
  const maxH = sides.hasN ? anchorY : sides.hasS ? 1 - anchorY : 2 * Math.min(anchorY, 1 - anchorY);
  const scale = Math.min(1, maxW / width, maxH / height);
  width *= scale;
  height *= scale;
  const x = sides.hasW ? anchorX - width : sides.hasE ? anchorX : anchorX - width / 2;
  const y = sides.hasN ? anchorY - height : sides.hasS ? anchorY : anchorY - height / 2;
  return { x, y, width, height };
}

// ---- straighten ------------------------------------------------------

// The straightened frame's maths (the turned bounds, the inscribed
// rectangle, the crop kept inside it) is the engine's:
// `lopsy_core::frame_geometry`, which perspective.ts `geometryCrop` calls.

/**
 * The angle that makes the line from `a` to `b` (y down) level, or upright
 * when it is nearer vertical; clamped to ±45°.
 */
export function levelAngle(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (dx === 0 && dy === 0) return 0;
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  // The line's deviation from the nearest axis; turning the image by its negative levels it.
  let off = ((deg % 90) + 90) % 90;
  if (off > 45) off -= 90;
  const angle = Math.round(-off * 100) / 100;
  return Math.max(-45, Math.min(45, angle === 0 ? 0 : angle));
}
