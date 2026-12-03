/** The Curves adjustment's editing rules, for the shared `PointCurveEditor`. */

import type { PointCurveModel } from '@lopsy/ui/PointCurveEditor';
import { buildCurveLUT, evaluateCurve, isIdentityCurve, normalizePoints, type CurvePoint } from '@lopsy/engine-web/curves';

/** Closest two points may come in x. */
const MIN_GAP = 0.01;
/** How near (as a share of the box's width) a press must be to grab a point. */
const HIT_RADIUS = 0.04;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function toLevel(v: number): number {
  return Math.round(clamp01(v) * 255);
}

function move(points: readonly CurvePoint[], index: number, x: number, y: number): CurvePoint[] {
  const point = points[index];
  if (!point) return [...points];
  const isEnd = index === 0 || index === points.length - 1;
  const left = points[index - 1]?.x ?? 0;
  const right = points[index + 1]?.x ?? 1;
  // End points stay at 0 and 1; inner points stay between their neighbours.
  const nx = isEnd ? point.x : Math.min(right - MIN_GAP, Math.max(left + MIN_GAP, x));
  return points.map((p, i) => (i === index ? { x: nx, y: clamp01(y) } : p));
}

function add(points: readonly CurvePoint[], x: number, y: number | undefined): { points: CurvePoint[]; index: number } {
  const sorted = normalizePoints(points);
  const px = clamp01(x);
  const near = sorted.findIndex((p) => Math.abs(p.x - px) < MIN_GAP);
  if (near >= 0) return { points: sorted, index: near };
  const point = { x: px, y: clamp01(y ?? evaluateCurve(sorted, px)) };
  const next = [...sorted, point].sort((a, b) => a.x - b.x);
  return { points: next, index: next.indexOf(point) };
}

function widestGapMiddle(points: readonly CurvePoint[]): number {
  let x = 0.5;
  let widest = -1;
  for (let i = 0; i < points.length - 1; i++) {
    const gap = points[i + 1]!.x - points[i]!.x;
    if (gap <= widest) continue;
    widest = gap;
    x = (points[i]!.x + points[i + 1]!.x) / 2;
  }
  return x;
}

/** The curve as the GPU samples it: 256 steps of its lookup table. */
function path(points: readonly CurvePoint[], width: number, height: number): string {
  const lut = buildCurveLUT(points);
  const parts: string[] = [];
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * width;
    const y = height - (lut[i]! / 255) * height;
    parts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return parts.join('');
}

/** A tone curve with fixed black and white ends; a press adds a point where it lands. */
export const TONE_CURVE: PointCurveModel = {
  hit: (points, x, y) => {
    let best: number | null = null;
    let bestDistance = HIT_RADIUS;
    points.forEach((p, i) => {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    return best;
  },
  add,
  canAdd: (points) => add(points, widestGapMiddle(points), undefined).points.length > points.length,
  newPointX: widestGapMiddle,
  move: (points, index, x, y) => ({ points: move(points, index, x, y), index }),
  canRemove: (points, index) => index > 0 && index < points.length - 1,
  remove: (points, index) => normalizePoints(points.filter((_, i) => i !== index)),
  keyMove: (points, index, key, isLarge) => {
    const p = points[index];
    if (!p) return null;
    const step = (isLarge ? 10 : 1) / 255;
    const at = (x: number, y: number) => ({ points: move(points, index, x, y), index });
    switch (key) {
      case 'ArrowUp':
        return at(p.x, p.y + step);
      case 'ArrowDown':
        return at(p.x, p.y - step);
      case 'ArrowRight':
        return at(p.x + step, p.y);
      case 'ArrowLeft':
        return at(p.x - step, p.y);
      case 'PageUp':
        return at(p.x, p.y + 10 / 255);
      case 'PageDown':
        return at(p.x, p.y - 10 / 255);
      case 'Home':
        return at(p.x, 0);
      case 'End':
        return at(p.x, 1);
      default:
        return null;
    }
  },
  path,
  pointName: (index, count) => (index === 0 ? 'Black point' : index === count - 1 ? 'White point' : `Point ${index}`),
  value: (p) => ({ now: toLevel(p.y), min: 0, max: 255, text: `input ${toLevel(p.x)}, output ${toLevel(p.y)}` }),
  describe: (points) =>
    isIdentityCurve(points)
      ? 'Straight: every tone stays as it is.'
      : `${points.length} points, input to output: ${points.map((p) => `${toLevel(p.x)} to ${toLevel(p.y)}`).join(', ')}.`,
  keyHint: 'Up and down arrows change the output, left and right the input; Shift moves ten levels. Delete removes the point.',
};
