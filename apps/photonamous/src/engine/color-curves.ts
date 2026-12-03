/**
 * The colour curves (photos-core's `ColorCurve`: hue by hue, saturation
 * by hue, lightness by hue, saturation by lightness) as the engine takes
 * them: the curve through the user's points, sampled into a table of
 * `CURVE_TABLE_ENTRIES` floats, 0.5 where it changes nothing
 * (`setDevelopCurves`' last four tables, `lopsy_core::look`).
 *
 * A hue-keyed curve is periodic: its points are x in 0..1 (hue / 360)
 * with no end points, and the curve through them wraps from the last
 * point round to the first across 360°, so it has no seam. Saturation by
 * lightness runs from its point at 0 to its point at 1, as a tone curve.
 * Both use monotone cubic Hermite segments (Fritsch–Carlson, as the tone
 * curves do), so a curve never overshoots its points. The table is then
 * smoothed over a little more than a degree of hue (`SMOOTH_RADIUS`), so
 * however steep the drawn curve, no step in the table shows as a band;
 * the editor draws the same table, so what is drawn is what renders.
 */

import { COLOR_CURVES, isHueKeyed, type ColorCurve, type CurvePoint } from '@lopsy/photos-core/library/recipe';
import { CURVE_TABLE_ENTRIES, computeTangents, evaluateCurve, prepareCurve } from '@lopsy/engine-web/curves';

/** Where a colour curve changes nothing. */
export const NEUTRAL_Y = 0.5;
/** Hue by hue's shift at the curve's top and bottom, degrees (`lopsy_core::look::HUE_CURVE_SHIFT_DEG`). */
export const HUE_SHIFT_DEG = 90;
/** Lightness by hue's gain at the curve's top and bottom, stops (`HUE_CURVE_STOPS`). */
export const LIGHTNESS_STOPS = 2;

/** Each pass of the table's box smoothing reaches this many entries either way; three passes make it Gaussian-like (σ ≈ 1.4° of hue). */
export const SMOOTH_RADIUS = 16;
const SMOOTH_PASSES = 3;

/**
 * The points a hue curve shows while it is neutral: on the middle line
 * at the OkLCh hues of the six primary and secondary colours (red,
 * yellow, green, cyan, blue, magenta), so a first drag bends the curve
 * round one colour and holds the others.
 */
export const HUE_ANCHORS: readonly { readonly hue: number; readonly name: string }[] = [
  { hue: 29, name: 'red' },
  { hue: 110, name: 'yellow' },
  { hue: 142, name: 'green' },
  { hue: 195, name: 'cyan' },
  { hue: 264, name: 'blue' },
  { hue: 328, name: 'magenta' },
];

/** The points a neutral curve shows (a stored neutral curve has none). */
export function neutralPoints(curve: ColorCurve): CurvePoint[] {
  if (isHueKeyed(curve)) return HUE_ANCHORS.map((a) => ({ x: a.hue / 360, y: NEUTRAL_Y }));
  return [
    { x: 0, y: NEUTRAL_Y },
    { x: 1, y: NEUTRAL_Y },
  ];
}

/** The points the editor shows and edits: the curve's own, or `neutralPoints` while it has none. */
export function shownPoints(curve: ColorCurve, points: readonly CurvePoint[]): CurvePoint[] {
  return points.length === 0 ? neutralPoints(curve) : points.map((p) => ({ x: p.x, y: p.y }));
}

/** Whether every point sits on the middle line, as the recipe stores no points. */
export function isNeutral(points: readonly CurvePoint[]): boolean {
  return points.every((p) => p.y === NEUTRAL_Y);
}

/** `v` wrapped into 0..1. */
export function wrap01(v: number): number {
  return v - Math.floor(v);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * The periodic curve through `points` (x in 0..1, increasing) at `x` (any
 * value, wrapped). No points is the middle line; one is a flat line at
 * its height. Tangents are Fritsch–Carlson's on the points continued
 * round the circle.
 */
export function evaluatePeriodic(points: readonly CurvePoint[], x: number): number {
  const n = points.length;
  if (n === 0) return NEUTRAL_Y;
  const first = points[0];
  if (n === 1 || !first) return first?.y ?? NEUTRAL_Y;
  const ring = periodicRing(points);
  const t = computeTangents(ring);
  const xi = wrap01(x);
  // ring[0] is the last point less one turn, ring[n + 1] the first plus one.
  let seg = 0;
  while (seg < ring.length - 2 && (ring[seg + 1]?.x ?? 1) <= xi) seg++;
  return clamp01(hermite(ring, t, seg, xi));
}

/** The points with the last one a turn before the first and the first a turn after the last. */
function periodicRing(points: readonly CurvePoint[]): CurvePoint[] {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return [];
  return [{ x: last.x - 1, y: last.y }, ...points, { x: first.x + 1, y: first.y }];
}

function hermite(points: readonly CurvePoint[], tangents: readonly number[], seg: number, x: number): number {
  const p0 = points[seg];
  const p1 = points[seg + 1];
  if (!p0 || !p1) return NEUTRAL_Y;
  const h = p1.x - p0.x;
  if (h <= 0) return p1.y;
  const s = (x - p0.x) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const m0 = tangents[seg] ?? 0;
  const m1 = tangents[seg + 1] ?? 0;
  return (2 * s3 - 3 * s2 + 1) * p0.y + (s3 - 2 * s2 + s) * h * m0 + (-2 * s3 + 3 * s2) * p1.y + (s3 - s2) * h * m1;
}

/** The curve at `x` as drawn through its points, before the table's smoothing. */
export function curveAt(curve: ColorCurve, points: readonly CurvePoint[], x: number): number {
  if (points.length === 0) return NEUTRAL_Y;
  return isHueKeyed(curve) ? evaluatePeriodic(points, x) : evaluateCurve(points, x);
}

/** Where entry `i` of a curve's table sits on its x axis: `i / 4096` round the hue circle, `i / 4095` along lightness. */
export function tableX(curve: ColorCurve, i: number): number {
  return isHueKeyed(curve) ? i / CURVE_TABLE_ENTRIES : i / (CURVE_TABLE_ENTRIES - 1);
}

/**
 * Box-smooths `values` in place `passes` times with `radius` entries
 * either way: round the circle when `periodic`, else continued past each
 * end by its point reflection (2·end − mirror), which keeps the end values
 * and a straight run into them exactly as they are.
 */
export function smoothTable(values: Float32Array, radius: number, periodic: boolean, passes = SMOOTH_PASSES): void {
  const n = values.length;
  if (radius <= 0 || n === 0) return;
  const raw = (i: number) => values[Math.min(n - 1, Math.max(0, i))] ?? 0;
  const at = (i: number) => {
    if (periodic) return values[((i % n) + n) % n] ?? 0;
    if (i < 0) return 2 * raw(0) - raw(-i);
    if (i >= n) return 2 * raw(n - 1) - raw(2 * (n - 1) - i);
    return raw(i);
  };
  const width = 2 * radius + 1;
  const out = new Float64Array(n);
  for (let pass = 0; pass < passes; pass++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += at(k);
    for (let i = 0; i < n; i++) {
      out[i] = sum / width;
      sum += at(i + radius + 1) - at(i - radius);
    }
    for (let i = 0; i < n; i++) values[i] = out[i] ?? 0;
  }
}

/** Each points array's tables, by curve: a recipe's arrays are never changed, and a moved point makes a new one for that curve alone. */
const colorCurveTables = new WeakMap<readonly CurvePoint[], Map<ColorCurve, Float32Array>>();

/**
 * One colour curve's table for the engine: `CURVE_TABLE_ENTRIES` floats,
 * exactly 0.5 everywhere for a neutral curve (which the engine skips),
 * otherwise the curve sampled and smoothed. Built once per points array
 * and shared: callers copy it, never change it.
 */
export function buildColorCurveTable(curve: ColorCurve, points: readonly CurvePoint[]): Float32Array {
  let byCurve = colorCurveTables.get(points);
  if (!byCurve) {
    byCurve = new Map();
    colorCurveTables.set(points, byCurve);
  }
  let table = byCurve.get(curve);
  if (!table) {
    table = sampleColorCurveTable(curve, points);
    byCurve.set(curve, table);
  }
  return table;
}

function sampleColorCurveTable(curve: ColorCurve, points: readonly CurvePoint[]): Float32Array {
  const table = new Float32Array(CURVE_TABLE_ENTRIES).fill(NEUTRAL_Y);
  if (points.length === 0 || isNeutral(points)) return table;
  if (isHueKeyed(curve)) {
    const ring = periodicRing(points);
    const t = computeTangents(ring);
    let seg = 0;
    for (let i = 0; i < CURVE_TABLE_ENTRIES; i++) {
      const x = tableX(curve, i);
      if (points.length === 1) {
        table[i] = points[0]?.y ?? NEUTRAL_Y;
        continue;
      }
      while (seg < ring.length - 2 && (ring[seg + 1]?.x ?? 1) <= x) seg++;
      table[i] = clamp01(hermite(ring, t, seg, x));
    }
  } else {
    const evaluate = prepareCurve(points);
    for (let i = 0; i < CURVE_TABLE_ENTRIES; i++) table[i] = evaluate(tableX(curve, i));
  }
  smoothTable(table, SMOOTH_RADIUS, isHueKeyed(curve));
  for (let i = 0; i < table.length; i++) table[i] = clamp01(table[i] ?? NEUTRAL_Y);
  return table;
}

/** A table at `x` (wrapped for a hue curve, held at the ends otherwise), read as the engine reads it. */
export function tableAt(curve: ColorCurve, table: Float32Array, x: number): number {
  const n = table.length;
  if (isHueKeyed(curve)) {
    const idx = wrap01(x) * n;
    const lo = Math.min(Math.floor(idx), n - 1);
    const f = idx - lo;
    return (table[lo] ?? 0) * (1 - f) + (table[(lo + 1) % n] ?? 0) * f;
  }
  const idx = clamp01(x) * (n - 1);
  const lo = Math.min(Math.floor(idx), n - 2);
  const f = idx - lo;
  return (table[lo] ?? 0) * (1 - f) + (table[lo + 1] ?? 0) * f;
}

/** The four tables in `setDevelopCurves`' order, one after another. */
export function buildColorCurveTables(curves: Readonly<Record<ColorCurve, readonly CurvePoint[]>>): Float32Array {
  const out = new Float32Array(COLOR_CURVES.length * CURVE_TABLE_ENTRIES);
  COLOR_CURVES.forEach((curve, k) => out.set(buildColorCurveTable(curve, curves[curve]), k * CURVE_TABLE_ENTRIES));
  return out;
}

/** Whether every colour curve is neutral. */
export function areColorCurvesNeutral(curves: Readonly<Record<ColorCurve, readonly CurvePoint[]>>): boolean {
  return COLOR_CURVES.every((c) => isNeutral(curves[c]));
}
