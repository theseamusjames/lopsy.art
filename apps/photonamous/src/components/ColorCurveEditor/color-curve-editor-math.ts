/**
 * The editing rules of ColorCurveEditor: adding, moving and removing the
 * points of a colour curve, and how its values read. A hue-keyed curve's
 * points live on a circle: x wraps at 1 (360°), a point dragged or moved
 * past one edge comes back at the other, and every point can be removed.
 * Saturation by lightness keeps its two ends, which move only up and down.
 */

import { isHueKeyed, MAX_CURVE_POINTS, type ColorCurve, type CurvePoint } from '@lopsy/photos-core/library/recipe';
import { curveAt, HUE_SHIFT_DEG, NEUTRAL_Y, tableAt, wrap01 } from '../../engine/color-curves';

/** Closest two points may come in x (3.6° of hue). */
export const MIN_GAP = 0.01;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** The units a curve's change reads in at its top: degrees of hue for hue by hue, ±100 for the others. */
export function amountUnits(curve: ColorCurve): number {
  return curve === 'hueByHue' ? HUE_SHIFT_DEG : 100;
}

/** A curve height as its change, in `amountUnits`, rounded to whole units. */
export function toAmount(curve: ColorCurve, y: number): number {
  const v = Math.round((clamp01(y) - NEUTRAL_Y) * 2 * amountUnits(curve));
  return v === 0 ? 0 : v;
}

/** A change in `amountUnits` as a curve height. */
export function fromAmount(curve: ColorCurve, amount: number): number {
  return clamp01(NEUTRAL_Y + amount / (2 * amountUnits(curve)));
}

/** The change as text: "+40°" for hue by hue, "+40" otherwise, a true minus sign. */
export function formatAmount(curve: ColorCurve, y: number): string {
  const v = toAmount(curve, y);
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  return `${sign}${Math.abs(v)}${curve === 'hueByHue' ? '°' : ''}`;
}

/** The input a point is at: a hue in whole degrees (0..359), or a lightness 0..100. */
export function toInput(curve: ColorCurve, x: number): number {
  return isHueKeyed(curve) ? Math.round(wrap01(x) * 360) % 360 : Math.round(clamp01(x) * 100);
}

/** The names of the eight hues Color by hue has, at their OkLCh centres (`lopsy_core::color_mixer::BAND_HUES`). */
const HUE_NAMES: readonly { readonly hue: number; readonly name: string }[] = [
  { hue: 25, name: 'red' },
  { hue: 55, name: 'orange' },
  { hue: 100, name: 'yellow' },
  { hue: 140, name: 'green' },
  { hue: 195, name: 'aqua' },
  { hue: 255, name: 'blue' },
  { hue: 295, name: 'purple' },
  { hue: 330, name: 'magenta' },
];

/** The nearest named colour to a hue in degrees. */
export function hueName(hue: number): string {
  let best = HUE_NAMES[0]?.name ?? '';
  let gap = Infinity;
  for (const h of HUE_NAMES) {
    const d = Math.abs(wrap01((hue - h.hue) / 360 + 0.5) - 0.5) * 360;
    if (d < gap) {
      gap = d;
      best = h.name;
    }
  }
  return best;
}

/** Where a point is, in words: "hue 142°, green" or "lightness 50". */
export function describeInput(curve: ColorCurve, x: number): string {
  const v = toInput(curve, x);
  return isHueKeyed(curve) ? `hue ${v}°, ${hueName(v)}` : `lightness ${v}`;
}

/** What a curve changes, in a word, for its readouts ("saturation +40"). */
export function changeWord(curve: ColorCurve): string {
  return curve === 'hueByHue' ? 'hue' : curve === 'lightnessByHue' ? 'lightness' : 'saturation';
}

/** Gap in x between two points, the short way round a hue curve. */
function xGap(curve: ColorCurve, a: number, b: number): number {
  const d = Math.abs(a - b);
  return isHueKeyed(curve) ? Math.min(d, 1 - d) : d;
}

/** The index of the point nearest (x, y) within `radius` (in the same units after `aspect` scales y), or null. */
export function hitPoint(curve: ColorCurve, points: readonly CurvePoint[], x: number, y: number, radius: number, aspect = 1): number | null {
  let best: number | null = null;
  let bestDistance = radius;
  points.forEach((p, i) => {
    const d = Math.hypot(xGap(curve, p.x, x), (p.y - y) * aspect);
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}

/** Whether another point fits: fewer than the recipe holds. */
export function canAddPoint(points: readonly CurvePoint[]): boolean {
  return points.length < MAX_CURVE_POINTS;
}

/**
 * Adds a point at x on the curve as drawn (or at y when given); returns
 * the points and its index. Where a point already is within `MIN_GAP`,
 * or the curve is full, that point (or none) is returned instead.
 */
export function addPoint(curve: ColorCurve, points: readonly CurvePoint[], x: number, y?: number): { points: CurvePoint[]; index: number } {
  const px = isHueKeyed(curve) ? wrap01(x) : clamp01(x);
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const near = sorted.findIndex((p) => xGap(curve, p.x, px) < MIN_GAP);
  if (near >= 0) return { points: sorted, index: near };
  if (!canAddPoint(sorted)) return { points: sorted, index: -1 };
  const point = { x: px, y: clamp01(y ?? curveAt(curve, sorted, px)) };
  const next = [...sorted, point].sort((a, b) => a.x - b.x);
  return { points: next, index: next.indexOf(point) };
}

/**
 * Moves point `index` toward (x, y). On a hue curve x is taken as the
 * nearest turn to where the point is, so a drag past an edge carries on
 * round, and the point stays between its neighbours round the circle;
 * once past the seam it is listed where it now sorts. On saturation by
 * lightness the ends move only up and down and inner points stay between
 * their neighbours. Returns the points and where the moved one now is.
 */
export function movePoint(curve: ColorCurve, points: readonly CurvePoint[], index: number, x: number, y: number): { points: CurvePoint[]; index: number } {
  const next = points.map((p) => ({ ...p }));
  const point = next[index];
  if (!point) return { points: next, index };
  const n = next.length;
  if (isHueKeyed(curve)) {
    const target = x + Math.round(point.x - x);
    let nx = target;
    if (n > 1) {
      const left = index > 0 ? (next[index - 1]?.x ?? 0) : (next[n - 1]?.x ?? 1) - 1;
      const right = index < n - 1 ? (next[index + 1]?.x ?? 1) : (next[0]?.x ?? 0) + 1;
      nx = Math.min(right - MIN_GAP, Math.max(left + MIN_GAP, target));
    }
    const moved = { x: wrap01(nx), y: clamp01(y) };
    next[index] = moved;
    next.sort((a, b) => a.x - b.x);
    return { points: next, index: next.indexOf(moved) };
  }
  const isEnd = index === 0 || index === n - 1;
  const left = next[index - 1];
  const right = next[index + 1];
  const nx = isEnd ? point.x : Math.min((right?.x ?? 1) - MIN_GAP, Math.max((left?.x ?? 0) + MIN_GAP, x));
  next[index] = { x: nx, y: clamp01(y) };
  return { points: next, index };
}

/** Whether point `index` can be removed: any point of a hue curve, an inner one of saturation by lightness. */
export function canRemovePoint(curve: ColorCurve, points: readonly CurvePoint[], index: number): boolean {
  if (index < 0 || index >= points.length) return false;
  return isHueKeyed(curve) || (index > 0 && index < points.length - 1);
}

/** The points without point `index`, where it can be removed. */
export function removePoint(curve: ColorCurve, points: readonly CurvePoint[], index: number): CurvePoint[] {
  if (!canRemovePoint(curve, points, index)) return [...points];
  return points.filter((_, i) => i !== index);
}

/**
 * The points after a key on point `index`, and where it now is; null for
 * a key a point does not take. Up and down change its amount by one unit
 * (a degree for hue by hue), ten with Shift and for Page Up and Page Down;
 * left and right move its input by a degree of hue or a step of
 * lightness, ten with Shift, wrapping round a hue curve. Home and End take
 * its amount to the bottom and the top. Values land on whole units.
 */
export function keyMovePoint(
  curve: ColorCurve,
  points: readonly CurvePoint[],
  index: number,
  key: string,
  isLarge: boolean,
): { points: CurvePoint[]; index: number } | null {
  const point = points[index];
  if (!point) return null;
  const step = isLarge ? 10 : 1;
  const byAmount = (units: number) => fromAmount(curve, toAmount(curve, point.y) + units);
  const byInput = (units: number) => {
    const scale = isHueKeyed(curve) ? 360 : 100;
    return (toInput(curve, point.x) + units) / scale;
  };
  switch (key) {
    case 'ArrowUp':
      return movePoint(curve, points, index, point.x, byAmount(step));
    case 'ArrowDown':
      return movePoint(curve, points, index, point.x, byAmount(-step));
    case 'ArrowRight':
      return movePoint(curve, points, index, byInput(step), point.y);
    case 'ArrowLeft':
      return movePoint(curve, points, index, byInput(-step), point.y);
    case 'PageUp':
      return movePoint(curve, points, index, point.x, byAmount(10));
    case 'PageDown':
      return movePoint(curve, points, index, point.x, byAmount(-10));
    case 'Home':
      return movePoint(curve, points, index, point.x, 0);
    case 'End':
      return movePoint(curve, points, index, point.x, 1);
    default:
      return null;
  }
}

/** Where Add point puts a point: the middle of the widest gap between two points, round the circle for a hue curve. */
export function newPointX(curve: ColorCurve, points: readonly CurvePoint[]): number {
  const xs = points.map((p) => p.x).sort((a, b) => a - b);
  const first = xs[0];
  if (first === undefined) return 0.5;
  const gaps: [number, number][] = [];
  for (let i = 0; i < xs.length - 1; i++) gaps.push([xs[i] ?? 0, xs[i + 1] ?? 0]);
  if (isHueKeyed(curve)) gaps.push([xs[xs.length - 1] ?? 0, first + 1]);
  let best = isHueKeyed(curve) ? wrap01(first + 0.5) : 0.5;
  let widest = -1;
  for (const [a, b] of gaps) {
    if (b - a <= widest) continue;
    widest = b - a;
    best = wrap01((a + b) / 2);
  }
  return isHueKeyed(curve) ? best : clamp01(best);
}

/** A point's name: the ends of saturation by lightness, and every other point numbered from the left. */
export function pointName(curve: ColorCurve, index: number, count: number): string {
  if (!isHueKeyed(curve)) {
    if (index === 0) return 'Black point';
    if (index === count - 1) return 'White point';
  }
  return `Point ${isHueKeyed(curve) ? index + 1 : index}`;
}

/** A point's value in words, for its slider: "hue 142°, green: saturation +40". */
export function pointValueText(curve: ColorCurve, point: CurvePoint): string {
  return `${describeInput(curve, point.x)}: ${changeWord(curve)} ${formatAmount(curve, point.y)}`;
}

/** The curve in words, for its text alternative. */
export function describeColorCurve(curve: ColorCurve, points: readonly CurvePoint[]): string {
  if (points.every((p) => p.y === NEUTRAL_Y)) return 'Flat: every colour stays as it is.';
  const sorted = [...points].sort((a, b) => a.x - b.x);
  return `${sorted.length} points: ${sorted.map((p) => pointValueText(curve, p)).join('; ')}.`;
}

/** An SVG polyline of a table in a `width`×`height` box, y up. */
export function tablePath(curve: ColorCurve, table: Float32Array, width: number, height: number, samples = 120): string {
  const fmt = (v: number) => Number(v.toFixed(2)).toString();
  const parts: string[] = [];
  for (let i = 0; i <= samples; i++) {
    const x = i / samples;
    const y = tableAt(curve, table, x);
    parts.push(`${i === 0 ? 'M' : 'L'}${fmt(x * width)},${fmt((1 - y) * height)}`);
  }
  return parts.join('');
}
