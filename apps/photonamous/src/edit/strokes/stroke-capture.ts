/**
 * Pointer samples into a painted stroke (pure). A stroke is captured in
 * the source image's normalized coordinates (x across its width, y down
 * its height, as the recipe keeps it), thinned as it comes in so a stroke
 * being drawn stays small, and on release simplified (Ramer–Douglas–Peucker
 * within a share of the radius) and quantised to the recipe's
 * `STROKE_UNIT`: the `BrushStrokeShape` that `strokeValues` writes.
 * Nothing here knows what the stroke is for.
 */

import { MAX_STROKE_POINTS, MAX_STROKE_RADIUS, MIN_STROKE_RADIUS, STROKE_UNIT, type BrushStrokeShape } from '@lopsy/photos-core/library/recipe';

/** How the next stroke is painted. */
export interface StrokeSettings {
  /** The diameter, in percent of the photo's long edge. */
  readonly size: number;
  /** How much of the radius fades out, 0..100. */
  readonly feather: number;
  /** How much one stroke lays down, 1..100. */
  readonly flow: number;
  readonly erase: boolean;
  /** Follow edges: each stroke keeps to what looks like the photo under the brush's centre (the recipe's `BrushStroke.g`). */
  readonly edges: boolean;
}

export const DEFAULT_STROKE_SETTINGS: StrokeSettings = { size: 8, feather: 50, flow: 100, erase: false, edges: false };

export interface StrokeRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export const STROKE_SIZE: StrokeRange = { min: 0.5, max: 50, step: 0.5 };
export const STROKE_FEATHER: StrokeRange = { min: 0, max: 100, step: 1 };
export const STROKE_FLOW: StrokeRange = { min: 1, max: 100, step: 1 };

/** The source image's size in pixels: distances are measured in them, so a stroke is round on a photo that is not square. */
export interface SourceSize {
  readonly width: number;
  readonly height: number;
}

export interface SourcePoint {
  readonly x: number;
  readonly y: number;
}

/** A sample closer than this share of the radius to the last one kept is left out. */
const SAMPLE_SPACING = 0.15;
/** Simplifying keeps every point that strays more than this share of the radius from the line through its neighbours. */
const SIMPLIFY_TOLERANCE = 0.05;
/** A stroke over MAX_STROKE_POINTS is simplified again with the tolerance raised by this much, until it fits. */
const TOLERANCE_GROWTH = 1.5;
/** Pen pressure is kept only when it varies by more than this along the stroke. */
const PRESSURE_VARIES = 0.005;
const MIN_PRESSURE = 0.1;
/** A stroke holding more samples than this is simplified in place as it is drawn (MAX_STROKE_POINTS is what it keeps). */
const MAX_CAPTURE_SAMPLES = 4 * MAX_STROKE_POINTS;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function snapTo(v: number, range: StrokeRange): number {
  const snapped = Math.round((clamp(v, range.min, range.max) - range.min) / range.step) * range.step + range.min;
  return Number(clamp(snapped, range.min, range.max).toFixed(3));
}

/** Settings read from anywhere (storage, a story), each held to its range. */
export function cleanStrokeSettings(value: unknown): StrokeSettings {
  const v = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const num = (x: unknown, range: StrokeRange, fallback: number) => (typeof x === 'number' && Number.isFinite(x) ? snapTo(x, range) : fallback);
  return {
    size: num(v.size, STROKE_SIZE, DEFAULT_STROKE_SETTINGS.size),
    feather: num(v.feather, STROKE_FEATHER, DEFAULT_STROKE_SETTINGS.feather),
    flow: num(v.flow, STROKE_FLOW, DEFAULT_STROKE_SETTINGS.flow),
    erase: v.erase === true,
    edges: v.edges === true,
  };
}

/** A stroke's radius as the recipe keeps it: a fraction of the source's long edge. */
export function strokeRadius(size: number): number {
  return clamp(size / 200, MIN_STROKE_RADIUS, MAX_STROKE_RADIUS);
}

/** The size one step smaller (-1) or larger (1), as [ and ] change it: a quarter more or less, always at least one step of the slider. */
export function steppedSize(size: number, direction: -1 | 1): number {
  const scaled = snapTo(direction > 0 ? size * 1.25 : size / 1.25, STROKE_SIZE);
  if (scaled !== size) return scaled;
  return snapTo(size + direction * STROKE_SIZE.step, STROKE_SIZE);
}

/** A stroke being drawn: its settings and the samples kept so far. Changed in place by `addSample`. */
export interface StrokeCapture {
  readonly settings: StrokeSettings;
  readonly source: SourceSize;
  /** Whether the samples carry pen pressure. */
  readonly hasPressure: boolean;
  readonly xs: number[];
  readonly ys: number[];
  readonly pressures: number[];
}

/** A stroke starting, painted with `settings` on a source of `source` pixels; only a pen's pressure is kept. */
export function beginStroke(settings: StrokeSettings, source: SourceSize, pointerType = 'mouse'): StrokeCapture {
  return { settings, source, hasPressure: pointerType === 'pen', xs: [], ys: [], pressures: [] };
}

function radiusPx(stroke: StrokeCapture): number {
  return strokeRadius(stroke.settings.size) * Math.max(stroke.source.width, stroke.source.height);
}

/** Adds a sample unless it is too close to the last one kept; answers whether it was kept. */
export function addSample(stroke: StrokeCapture, point: SourcePoint, pressure: number | null): boolean {
  const n = stroke.xs.length;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
  if (n > 0) {
    const dx = (point.x - (stroke.xs[n - 1] ?? 0)) * stroke.source.width;
    const dy = (point.y - (stroke.ys[n - 1] ?? 0)) * stroke.source.height;
    if (Math.hypot(dx, dy) < SAMPLE_SPACING * radiusPx(stroke)) return false;
  }
  stroke.xs.push(point.x);
  stroke.ys.push(point.y);
  stroke.pressures.push(clamp(pressure ?? 1, MIN_PRESSURE, 1));
  if (stroke.xs.length > MAX_CAPTURE_SAMPLES) compact(stroke);
  return true;
}

/** A long stroke's samples cut down to what simplifying keeps, in place: what a stroke holds, and the live stroke's cost per frame, stay bounded. */
function compact(stroke: StrokeCapture): void {
  const kept = simplified(stroke);
  for (const samples of [stroke.xs, stroke.ys, stroke.pressures]) {
    const out = kept.map((i) => samples[i] ?? 0);
    samples.length = 0;
    for (const v of out) samples.push(v);
  }
}

/** The squared distance in 3-D from point i to the segment a–b of `points` (x, y, z triples). */
function segmentDistanceSq(points: Float64Array, i: number, a: number, b: number): number {
  const ax = points[3 * a] ?? 0;
  const ay = points[3 * a + 1] ?? 0;
  const az = points[3 * a + 2] ?? 0;
  const dx = (points[3 * b] ?? 0) - ax;
  const dy = (points[3 * b + 1] ?? 0) - ay;
  const dz = (points[3 * b + 2] ?? 0) - az;
  const px = (points[3 * i] ?? 0) - ax;
  const py = (points[3 * i + 1] ?? 0) - ay;
  const pz = (points[3 * i + 2] ?? 0) - az;
  const lengthSq = dx * dx + dy * dy + dz * dz;
  const t = lengthSq === 0 ? 0 : clamp((px * dx + py * dy + pz * dz) / lengthSq, 0, 1);
  return (px - t * dx) ** 2 + (py - t * dy) ** 2 + (pz - t * dz) ** 2;
}

/**
 * The indices Ramer–Douglas–Peucker keeps of `points` (x, y and the radius,
 * in pixels, three numbers a point) within `tolerance`.
 */
export function simplifyIndices(points: Float64Array, tolerance: number): number[] {
  const n = Math.floor(points.length / 3);
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const toleranceSq = tolerance * tolerance;
  const spans: number[] = [0, n - 1];
  while (spans.length > 0) {
    const b = spans.pop() ?? 0;
    const a = spans.pop() ?? 0;
    let farthest = -1;
    let farthestSq = toleranceSq;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistanceSq(points, i, a, b);
      if (d > farthestSq) {
        farthestSq = d;
        farthest = i;
      }
    }
    if (farthest < 0) continue;
    keep[farthest] = 1;
    spans.push(a, farthest, farthest, b);
  }
  const out: number[] = [];
  keep.forEach((k, i) => {
    if (k) out.push(i);
  });
  return out;
}

function hasVaryingPressure(stroke: StrokeCapture): boolean {
  if (!stroke.hasPressure || stroke.pressures.length < 2) return false;
  // A loop, not a spread: a long stroke's samples would overflow the call stack as arguments.
  let min = Infinity;
  let max = -Infinity;
  for (const p of stroke.pressures) {
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return max - min > PRESSURE_VARIES;
}

function quantise(v: number): number {
  return clamp(Math.round(v * STROKE_UNIT), -STROKE_UNIT, 2 * STROKE_UNIT);
}

/** The stroke made of the samples at `indices`. */
function shapeOf(stroke: StrokeCapture, indices: readonly number[]): BrushStrokeShape {
  const { settings } = stroke;
  const p = indices.flatMap((i) => [quantise(stroke.xs[i] ?? 0), quantise(stroke.ys[i] ?? 0)]);
  const shape: BrushStrokeShape = { p, s: strokeRadius(settings.size), f: settings.feather, w: settings.flow, e: settings.erase, ...(settings.edges ? { g: true as const } : {}) };
  if (!hasVaryingPressure(stroke)) return shape;
  return { ...shape, r: indices.map((i) => Math.round((stroke.pressures[i] ?? 1) * 100)) };
}

/** The samples simplified within a share of the radius (never below one unit of the recipe's), raised until they fit MAX_STROKE_POINTS. */
function simplified(stroke: StrokeCapture): number[] {
  const r = radiusPx(stroke);
  const isPressure = hasVaryingPressure(stroke);
  const points = new Float64Array(stroke.xs.length * 3);
  stroke.xs.forEach((x, i) => {
    points[3 * i] = x * stroke.source.width;
    points[3 * i + 1] = (stroke.ys[i] ?? 0) * stroke.source.height;
    points[3 * i + 2] = isPressure ? r * (stroke.pressures[i] ?? 1) : 0;
  });
  const quantum = Math.max(stroke.source.width, stroke.source.height) / STROKE_UNIT;
  let tolerance = Math.max(SIMPLIFY_TOLERANCE * r, quantum);
  let kept = simplifyIndices(points, tolerance);
  while (kept.length > MAX_STROKE_POINTS) {
    tolerance *= TOLERANCE_GROWTH;
    kept = simplifyIndices(points, tolerance);
  }
  return kept;
}

/** The stroke so far, to show while it is drawn; null before its first sample. */
export function liveStroke(stroke: StrokeCapture): BrushStrokeShape | null {
  const n = stroke.xs.length;
  if (n === 0) return null;
  return shapeOf(stroke, n > MAX_STROKE_POINTS ? simplified(stroke) : stroke.xs.map((_, i) => i));
}

/** The stroke to keep, once the pointer is let go: simplified and quantised. A press without a move is a dot. Null with no sample. */
export function finishStroke(stroke: StrokeCapture): BrushStrokeShape | null {
  if (stroke.xs.length === 0) return null;
  return shapeOf(stroke, simplified(stroke));
}
