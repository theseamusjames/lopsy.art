/**
 * Spot fixes in the Edit view (pure): a painted stroke into a spot's
 * shape, a spot moved on the photo or by its fields, a source when none
 * is found, and the words history and the panel use. Work is in document
 * pixels and goes back to the recipe through areas.ts `docToSource`.
 */

import {
  MAX_SPOT_RADIUS,
  MIN_SPOT_RADIUS,
  STROKE_UNIT,
  type BrushStrokeShape,
  type Spot,
  type SpotFields,
  type SpotMode,
  type SpotShape,
} from '@lopsy/photos-core/library/recipe';
import { docToSource, sourceToDoc, type AreaFrame, type Point } from '../engine/areas';
import { longEdge, offsetFromDoc, shapePoints, spotToDoc, type DocSpot } from '../engine/spots';

/** The tool's settings for the next spot. */
export interface SpotToolSettings {
  readonly mode: SpotMode;
  /** The diameter, in percent of the photo's long edge (as the mask brush's Size). */
  readonly size: number;
  readonly feather: number;
  readonly opacity: number;
}

export interface SpotRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export const SPOT_SIZE: SpotRange = { min: 0.2, max: 50, step: 0.1 };
export const SPOT_FEATHER: SpotRange = { min: 0, max: 100, step: 1 };
export const SPOT_OPACITY: SpotRange = { min: 1, max: 100, step: 1 };
export const DEFAULT_SPOT_SETTINGS: SpotToolSettings = { mode: 'heal', size: 3, feather: 40, opacity: 100 };

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function snap(v: number, range: SpotRange): number {
  const snapped = Math.round((clamp(v, range.min, range.max) - range.min) / range.step) * range.step + range.min;
  return Number(clamp(snapped, range.min, range.max).toFixed(3));
}

/** Settings read from anywhere (storage, a story), each held to its range. */
export function cleanSpotSettings(value: unknown): SpotToolSettings {
  const v = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const num = (x: unknown, range: SpotRange, fallback: number) => (typeof x === 'number' && Number.isFinite(x) ? snap(x, range) : fallback);
  return {
    mode: v.mode === 'clone' ? 'clone' : 'heal',
    size: num(v.size, SPOT_SIZE, DEFAULT_SPOT_SETTINGS.size),
    feather: num(v.feather, SPOT_FEATHER, DEFAULT_SPOT_SETTINGS.feather),
    opacity: num(v.opacity, SPOT_OPACITY, DEFAULT_SPOT_SETTINGS.opacity),
  };
}

/** A spot's radius as the recipe keeps it, from a size (a diameter in percent of the long edge). */
export function sizeToRadius(size: number): number {
  return clamp(size / 200, MIN_SPOT_RADIUS, MAX_SPOT_RADIUS);
}

/** A spot's size from its radius. */
export function radiusToSize(radius: number): number {
  return snap(radius * 200, SPOT_SIZE);
}

/** The size one step smaller (-1) or larger (1), as [ and ] change it: a quarter more or less, at least one step. */
export function steppedSpotSize(size: number, direction: -1 | 1): number {
  const scaled = snap(direction > 0 ? size * 1.25 : size / 1.25, SPOT_SIZE);
  if (scaled !== size) return scaled;
  return snap(size + direction * SPOT_SIZE.step, SPOT_SIZE);
}

/**
 * The shape a painted stroke makes: a press, or a stroke that stays within
 * its own radius, is a circle where it started; anything longer is the
 * brushed stroke.
 */
export function shapeFromStroke(stroke: BrushStrokeShape, source: { readonly width: number; readonly height: number }): SpotShape {
  const p = stroke.p;
  const x0 = p[0] ?? 0;
  const y0 = p[1] ?? 0;
  const long = Math.max(source.width, source.height);
  let reach = 0;
  for (let i = 2; i + 1 < p.length; i += 2) {
    const dx = (((p[i] ?? 0) - x0) / STROKE_UNIT) * source.width;
    const dy = (((p[i + 1] ?? 0) - y0) / STROKE_UNIT) * source.height;
    reach = Math.max(reach, Math.hypot(dx, dy));
  }
  if (p.length <= 2 || reach <= stroke.s * long) return { kind: 'circle', cx: x0 / STROKE_UNIT, cy: y0 / STROKE_UNIT, r: stroke.s };
  return { kind: 'brush', p: [...p], r: stroke.s };
}

/**
 * Where a source goes when the engine finds none that fits (a spot as large
 * as the photo allows, or a photo of one flat colour): two and a half
 * radii to the right, or to the left where the right would leave the photo.
 */
export function fallbackOffset(spot: DocSpot, doc: { readonly width: number; readonly height: number }): Point {
  const d = Math.max(spot.radius * 2.5, 4);
  const xs = spot.points.map((p) => p.x);
  const right = Math.max(...xs) + d + spot.radius;
  return { x: right <= doc.width ? d : -d, y: 0 };
}

/** The shape moved by `delta` document pixels. */
function movedShape(shape: SpotShape, frame: AreaFrame, delta: Point): SpotShape {
  const moved = shapePoints(shape).map((p) => {
    const d = sourceToDoc(p, frame);
    return docToSource({ x: d.x + delta.x, y: d.y + delta.y }, frame);
  });
  if (shape.kind === 'circle') {
    const c = moved[0] ?? { x: shape.cx, y: shape.cy };
    return { kind: 'circle', cx: c.x, cy: c.y, r: shape.r };
  }
  return { kind: 'brush', p: moved.flatMap((q) => [Math.round(q.x * STROKE_UNIT), Math.round(q.y * STROKE_UNIT)]), r: shape.r };
}

/**
 * A spot after a drag of `delta` document pixels: its target moved, the
 * source left where it is on the photo; or its source moved, the target
 * left where it is.
 */
export function movedSpot(spot: SpotFields, frame: AreaFrame, which: 'target' | 'source', delta: Point): SpotFields {
  const doc = spotToDoc(spot, frame);
  const anchor = doc.points[0] ?? { x: 0, y: 0 };
  if (which === 'source') {
    const offset = offsetFromDoc(anchor, { x: doc.offset.x + delta.x, y: doc.offset.y + delta.y }, frame);
    return { ...spot, dx: offset.dx, dy: offset.dy };
  }
  const shape = movedShape(spot.shape, frame, delta);
  const offset = offsetFromDoc({ x: anchor.x + delta.x, y: anchor.y + delta.y }, { x: doc.offset.x - delta.x, y: doc.offset.y - delta.y }, frame);
  return { ...spot, shape, dx: offset.dx, dy: offset.dy };
}

/** A spot's place and its source's, as its fields show them: percent of the photo as it is shown, across and down. */
export interface SpotPlace {
  readonly across: number;
  readonly down: number;
  readonly sourceAcross: number;
  readonly sourceDown: number;
}

export type SpotPlaceKey = keyof SpotPlace;

export function spotPlace(spot: SpotFields, frame: AreaFrame, doc: { readonly width: number; readonly height: number }): SpotPlace {
  const d = spotToDoc(spot, frame);
  const anchor = d.points[0] ?? { x: 0, y: 0 };
  return {
    across: (anchor.x / doc.width) * 100,
    down: (anchor.y / doc.height) * 100,
    sourceAcross: ((anchor.x + d.offset.x) / doc.width) * 100,
    sourceDown: ((anchor.y + d.offset.y) / doc.height) * 100,
  };
}

/** The spot with one of its place's fields set: the target moves with Across and Down, the source with its own. */
export function withSpotPlace(spot: SpotFields, frame: AreaFrame, doc: { readonly width: number; readonly height: number }, key: SpotPlaceKey, value: number): SpotFields {
  const now = spotPlace(spot, frame, doc);
  const delta = (v: number, was: number, side: number) => ((v - was) / 100) * side;
  if (key === 'across') return movedSpot(spot, frame, 'target', { x: delta(value, now.across, doc.width), y: 0 });
  if (key === 'down') return movedSpot(spot, frame, 'target', { x: 0, y: delta(value, now.down, doc.height) });
  if (key === 'sourceAcross') return movedSpot(spot, frame, 'source', { x: delta(value, now.sourceAcross, doc.width), y: 0 });
  return movedSpot(spot, frame, 'source', { x: 0, y: delta(value, now.sourceDown, doc.height) });
}

/** A spot's name in the panel and in history: "Spot 3", by its place among the spots. */
export function spotLabel(index: number): string {
  return `Spot ${index + 1}`;
}

/** What a new spot's step says. */
export function placeLabel(mode: SpotMode): string {
  return `Spot fix: ${mode}`;
}

/** A spot's fields without its ID. */
export function spotFields(spot: Spot): SpotFields {
  return { mode: spot.mode, shape: spot.shape, dx: spot.dx, dy: spot.dy, feather: spot.feather, opacity: spot.opacity };
}

/** The spot's radius in document pixels, for the handles. */
export function docRadius(spot: SpotFields, frame: AreaFrame): number {
  return spot.shape.r * longEdge(frame);
}
