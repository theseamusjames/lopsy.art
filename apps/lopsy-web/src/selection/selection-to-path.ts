import type { PathAnchor } from '../tools/path/path';
import type { Point } from '../types';

const THRESHOLD = 128;

/**
 * Convert a selection mask to an array of PathAnchors by:
 * 1. Running marching squares to extract contour edge segments
 * 2. Chaining segments into ordered polylines
 * 3. Simplifying each closed contour with Douglas-Peucker
 * 4. Fitting Bezier anchors: corners keep straight handles along their
 *    edges, curve points get tangent-continuous handles
 */
export function selectionToPath(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 2,
): PathAnchor[] {
  const polylines = traceContourPolylines(mask, width, height);
  if (polylines.length === 0) return [];

  // Use the longest polyline as the primary contour
  const primary = polylines.reduce(
    (best, cur) => (cur.length > best.length ? cur : best),
    polylines[0]!,
  );

  return contourToAnchors(primary, tolerance);
}

/**
 * Convert every contour of a selection mask to its own closed anchor list,
 * so a selection made of several separate regions (or one with holes)
 * keeps all of them (#1133). Ordered top-to-bottom, then left-to-right.
 */
export function selectionToPaths(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 2,
): PathAnchor[][] {
  const polylines = traceContourPolylines(mask, width, height);
  const withOrigin = polylines.map((pts) => ({ pts, origin: topLeftPoint(pts) }));
  withOrigin.sort((a, b) => a.origin.y - b.origin.y || a.origin.x - b.origin.x);
  const result: PathAnchor[][] = [];
  for (const { pts } of withOrigin) {
    const anchors = contourToAnchors(pts, tolerance);
    if (anchors.length >= 3) result.push(anchors);
  }
  return result;
}

function topLeftPoint(pts: Point[]): Point {
  let best = pts[0]!;
  for (const p of pts) {
    if (p.y < best.y || (p.y === best.y && p.x < best.x)) best = p;
  }
  return best;
}

function contourToAnchors(contour: Point[], tolerance: number): PathAnchor[] {
  const vertexIndices = simplifyClosedContour(contour, tolerance);
  if (vertexIndices.length < 2) return [];
  return fitAnchors(contour, vertexIndices);
}

// ---------------------------------------------------------------------------
// Marching squares: extract contour polylines
// ---------------------------------------------------------------------------

/** Returns all contour polylines as arrays of {x, y} points. */
function traceContourPolylines(
  mask: Uint8ClampedArray,
  width: number,
  height: number,
): Point[][] {
  // Use pixel-boundary approach: for each pixel edge where selection transitions,
  // build a set of unit segments, then chain them into polylines.
  // Edge coordinates are in pixel-corner space (0..width, 0..height).

  // Collect directed edge segments. Each segment is [x1,y1,x2,y2] on the boundary.
  // We store them as strings for fast lookup.
  const segSet = new Set<string>();
  const segList: [number, number, number, number][] = [];

  const isSelected = (x: number, y: number): boolean => {
    if (x < 0 || x >= width || y < 0 || y >= height) return false;
    return (mask[y * width + x] ?? 0) >= THRESHOLD;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isSelected(x, y)) continue;

      // Top edge: y → y, x → x+1 (if top neighbor is unselected)
      if (!isSelected(x, y - 1)) {
        addSeg(segSet, segList, x, y, x + 1, y);
      }
      // Bottom edge
      if (!isSelected(x, y + 1)) {
        addSeg(segSet, segList, x + 1, y + 1, x, y + 1);
      }
      // Left edge
      if (!isSelected(x - 1, y)) {
        addSeg(segSet, segList, x, y + 1, x, y);
      }
      // Right edge
      if (!isSelected(x + 1, y)) {
        addSeg(segSet, segList, x + 1, y, x + 1, y + 1);
      }
    }
  }

  if (segList.length === 0) return [];

  return chainSegments(segList);
}

function addSeg(
  segSet: Set<string>,
  segList: [number, number, number, number][],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): void {
  const key = `${x1},${y1},${x2},${y2}`;
  if (!segSet.has(key)) {
    segSet.add(key);
    segList.push([x1, y1, x2, y2]);
  }
}

/** Chain edge segments into closed polylines. */
function chainSegments(segs: [number, number, number, number][]): Point[][] {
  // Build adjacency: tail → segment index
  const tailMap = new Map<string, number[]>();
  const ptKey = (x: number, y: number) => `${x},${y}`;

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    // Directed: head is (s[0],s[1]), tail is (s[2],s[3])
    const tailK = ptKey(s[0], s[1]); // segment starts at s[0],s[1]
    const list = tailMap.get(tailK);
    if (list) list.push(i);
    else tailMap.set(tailK, [i]);
  }

  const used = new Uint8Array(segs.length);
  const polylines: Point[][] = [];

  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const s = segs[i]!;
    const pts: Point[] = [{ x: s[0], y: s[1] }, { x: s[2], y: s[3] }];

    let tailK = ptKey(s[2], s[3]);

    for (;;) {
      const neighbors = tailMap.get(tailK);
      if (!neighbors) break;
      let found = false;
      for (const ni of neighbors) {
        if (used[ni]) continue;
        used[ni] = 1;
        const ns = segs[ni]!;
        pts.push({ x: ns[2], y: ns[3] });
        tailK = ptKey(ns[2], ns[3]);
        found = true;
        break;
      }
      if (!found) break;
    }

    // Remove duplicate close point if polyline closed on itself
    if (pts.length > 2) {
      const first = pts[0]!;
      const last = pts[pts.length - 1]!;
      if (first.x === last.x && first.y === last.y) {
        pts.pop();
      }
    }

    if (pts.length >= 3) polylines.push(pts);
  }

  return polylines;
}

// ---------------------------------------------------------------------------
// Closed-contour Douglas-Peucker simplification
// ---------------------------------------------------------------------------

/**
 * Simplify a closed contour and return the indices of the kept vertices in
 * contour order. The contour is split at two mutually distant points rather
 * than at its arbitrary trace start: those are extreme points of the shape
 * (corners on a rectangle), so no forced anchor lands mid-edge or right
 * next to another one (#1276).
 */
function simplifyClosedContour(contour: Point[], tolerance: number): number[] {
  const n = contour.length;
  if (n < 3) return contour.map((_, i) => i);

  const a = farthestIndex(contour, contour[0]!);
  const b = farthestIndex(contour, contour[a]!);
  if (a === b) return [a];
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);

  const keep = new Uint8Array(n);
  keep[lo] = 1;
  keep[hi] = 1;
  douglasPeuckerRange(contour, lo, hi - lo, tolerance, keep);
  douglasPeuckerRange(contour, hi, n - hi + lo, tolerance, keep);

  const result: number[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) result.push(i);
  }
  return result;
}

function farthestIndex(points: Point[], from: Point): number {
  let best = 0;
  let bestDist = -1;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const d = (p.x - from.x) ** 2 + (p.y - from.y) ** 2;
    if (d > bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/** Douglas-Peucker over the cyclic index range [start, start + span]. */
function douglasPeuckerRange(
  contour: Point[],
  start: number,
  span: number,
  tolerance: number,
  keep: Uint8Array,
): void {
  const n = contour.length;
  const stack: [number, number][] = [[start, span]];
  while (stack.length > 0) {
    const [s, len] = stack.pop()!;
    if (len < 2) continue;
    const first = contour[s % n]!;
    const last = contour[(s + len) % n]!;
    let maxDist = 0;
    let maxOff = 0;
    for (let k = 1; k < len; k++) {
      const d = perpendicularDistance(contour[(s + k) % n]!, first, last);
      if (d > maxDist) {
        maxDist = d;
        maxOff = k;
      }
    }
    if (maxDist <= tolerance) continue;
    keep[(s + maxOff) % n] = 1;
    stack.push([s, maxOff], [s + maxOff, len - maxOff]);
  }
}

function perpendicularDistance(pt: Point, lineStart: Point, lineEnd: Point): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len === 0) {
    return Math.sqrt((pt.x - lineStart.x) ** 2 + (pt.y - lineStart.y) ** 2);
  }
  return Math.abs(dy * pt.x - dx * pt.y + lineEnd.x * lineStart.y - lineEnd.y * lineStart.x) / len;
}

// ---------------------------------------------------------------------------
// Anchor fitting
// ---------------------------------------------------------------------------

/** Turning angle (radians) above which a vertex is treated as a corner. */
const CORNER_ANGLE = (55 * Math.PI) / 180;

/**
 * How far along the traced contour (in unit boundary steps) to look on each
 * side of a vertex when measuring its turning angle. Long enough to see past
 * pixel stair-steps, short enough that a gentle curve doesn't read as a
 * corner just because the simplifier spaced its anchors far apart.
 */
const CORNER_PROBE = 8;

const HANDLE_FRACTION = 1 / 3;

/**
 * A segment counts as a straight run beside a smooth vertex when its traced
 * contour strays at most this far (px) from its chord...
 */
const STRAIGHT_MAX_DEVIATION = 1;

/**
 * ...and it is at least this many times longer than the segment on the
 * vertex's other side. Douglas-Peucker leaves long chords only where the
 * contour really is straight; on a curve, neighbouring chords are of similar
 * length, so a curve's vertex keeps its bisected tangent.
 */
const STRAIGHT_LENGTH_RATIO = 2;

/** How many pixel steps off the line the tangent-point estimate fits. */
const TANGENT_FIT_STEPS = 4;

/** Which side of a smooth vertex is a straight run, if either (#1954). */
type StraightSide = 'in' | 'out' | null;

/**
 * Build closed-path anchors from the simplified vertices. Corners get
 * handles lying on their adjacent edges (so straight runs stay straight);
 * smooth vertices get collinear handles along the bisected tangent. Every
 * handle is a third of the segment it belongs to, so it cannot reach past
 * the neighbouring anchor the way chord-length Catmull-Rom handles do.
 *
 * A smooth vertex where a straight run meets a curve tangentially (a
 * round-topped arch) takes the run's direction as its tangent instead of
 * the bisector, and moves along the run to where the curve leaves it: a
 * bisected tangent tilts the long straight side's handle off the line and
 * bows the whole edge outward (#1954).
 */
function fitAnchors(contour: Point[], vertexIndices: number[]): PathAnchor[] {
  const m = vertexIndices.length;
  const points = vertexIndices.map((idx) => ({ ...contour[idx]! }));
  const corners = vertexIndices.map((_, i) => isVertexCorner(contour, vertexIndices, i));
  const straightSides = vertexIndices.map((_, i) =>
    corners[i] ? null : straightSideAt(contour, vertexIndices, i),
  );

  for (let i = 0; i < m; i++) {
    const side = straightSides[i];
    if (side) points[i] = tangentPoint(contour, vertexIndices, i, side);
  }

  const anchors: PathAnchor[] = [];
  for (let i = 0; i < m; i++) {
    const prev = points[(i - 1 + m) % m]!;
    const curr = points[i]!;
    const next = points[(i + 1) % m]!;
    anchors.push(fitAnchor(prev, curr, next, corners[i]!, straightSides[i]!));
  }
  return anchors;
}

function fitAnchor(
  prev: Point,
  curr: Point,
  next: Point,
  isCornerVertex: boolean,
  straightSide: StraightSide,
): PathAnchor {
  const inX = curr.x - prev.x;
  const inY = curr.y - prev.y;
  const outX = next.x - curr.x;
  const outY = next.y - curr.y;
  const inLen = Math.hypot(inX, inY);
  const outLen = Math.hypot(outX, outY);

  const point = { x: curr.x, y: curr.y };
  if (inLen === 0 || outLen === 0) return { point, handleIn: null, handleOut: null };

  if (isCornerVertex) {
    return {
      point,
      handleIn: { x: curr.x - inX * HANDLE_FRACTION, y: curr.y - inY * HANDLE_FRACTION },
      handleOut: { x: curr.x + outX * HANDLE_FRACTION, y: curr.y + outY * HANDLE_FRACTION },
    };
  }

  let tx: number;
  let ty: number;
  if (straightSide === 'in') {
    tx = inX;
    ty = inY;
  } else if (straightSide === 'out') {
    tx = outX;
    ty = outY;
  } else {
    tx = inX / inLen + outX / outLen;
    ty = inY / inLen + outY / outLen;
  }
  const tLen = Math.hypot(tx, ty);
  if (tLen === 0) return { point, handleIn: null, handleOut: null };
  tx /= tLen;
  ty /= tLen;
  const hIn = inLen * HANDLE_FRACTION;
  const hOut = outLen * HANDLE_FRACTION;
  return {
    point,
    handleIn: { x: curr.x - tx * hIn, y: curr.y - ty * hIn },
    handleOut: { x: curr.x + tx * hOut, y: curr.y + ty * hOut },
  };
}

function isVertexCorner(contour: Point[], vertexIndices: number[], i: number): boolean {
  const n = contour.length;
  const m = vertexIndices.length;
  const prevIdx = vertexIndices[(i - 1 + m) % m]!;
  const currIdx = vertexIndices[i]!;
  const nextIdx = vertexIndices[(i + 1) % m]!;
  const stepsBack = (currIdx - prevIdx + n) % n || n;
  const stepsFwd = (nextIdx - currIdx + n) % n || n;
  return isCorner(contour, currIdx, stepsBack, stepsFwd);
}

function straightSideAt(contour: Point[], vertexIndices: number[], i: number): StraightSide {
  const m = vertexIndices.length;
  if (m < 3) return null;
  const prevIdx = vertexIndices[(i - 1 + m) % m]!;
  const currIdx = vertexIndices[i]!;
  const nextIdx = vertexIndices[(i + 1) % m]!;
  const inLen = chordLength(contour, prevIdx, currIdx);
  const outLen = chordLength(contour, currIdx, nextIdx);
  if (inLen >= STRAIGHT_LENGTH_RATIO * outLen && isStraightRun(contour, prevIdx, currIdx)) {
    return 'in';
  }
  if (outLen >= STRAIGHT_LENGTH_RATIO * inLen && isStraightRun(contour, currIdx, nextIdx)) {
    return 'out';
  }
  return null;
}

function chordLength(contour: Point[], from: number, to: number): number {
  const a = contour[from]!;
  const b = contour[to]!;
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Whether the contour from index `from` to `to` (cyclic) hugs its chord. */
function isStraightRun(contour: Point[], from: number, to: number): boolean {
  const n = contour.length;
  const a = contour[from]!;
  const b = contour[to]!;
  const span = (to - from + n) % n;
  for (let k = 1; k < span; k++) {
    if (perpendicularDistance(contour[(from + k) % n]!, a, b) > STRAIGHT_MAX_DEVIATION) {
      return false;
    }
  }
  return true;
}

/**
 * Where a curve leaves an axis-aligned straight run, estimated from the
 * pixel stairs it climbs off the line. Near the tangent point a curve of
 * radius R sits d = t² / 2R off the line, and the traced contour steps one
 * pixel further off each time the curve crosses a pixel centre, at
 * d = k + 0.5. So sqrt(2k + 1) is linear in t along the line, and its zero
 * is the tangent point. The simplifier keeps the first stair corner, up to
 * sqrt(R) px short of it (14 px on a 200 px radius).
 */
function tangentPoint(
  contour: Point[],
  vertexIndices: number[],
  i: number,
  side: 'in' | 'out',
): Point {
  const n = contour.length;
  const m = vertexIndices.length;
  const currIdx = vertexIndices[i]!;
  const curr = contour[currIdx]!;
  const lineEndIdx = vertexIndices[side === 'in' ? (i - 1 + m) % m : (i + 1) % m]!;
  const curveEndIdx = vertexIndices[side === 'in' ? (i + 1) % m : (i - 1 + m) % m]!;
  const lineEnd = contour[lineEndIdx]!;
  const isVertical = lineEnd.x === curr.x;
  if (!isVertical && lineEnd.y !== curr.y) return curr;

  const lineLen = Math.hypot(lineEnd.x - curr.x, lineEnd.y - curr.y);
  const ux = (curr.x - lineEnd.x) / lineLen;
  const uy = (curr.y - lineEnd.y) / lineLen;
  const dir = side === 'in' ? 1 : -1;
  const curveSteps = ((curveEndIdx - currIdx) * dir + n) % n;

  const ts: number[] = [];
  const ys: number[] = [];
  let level = 0;
  for (let k = 1; k <= curveSteps && ts.length < TANGENT_FIT_STEPS; k++) {
    const p = contour[(currIdx + k * dir + n) % n]!;
    const offset = Math.abs(isVertical ? p.x - curr.x : p.y - curr.y);
    if (offset < level) break;
    if (offset === level) continue;
    if (offset !== level + 1) break;
    ts.push((p.x - curr.x) * ux + (p.y - curr.y) * uy);
    ys.push(Math.sqrt(2 * level + 1));
    level = offset;
  }
  if (ts.length < 2) return curr;

  const count = ts.length;
  const meanT = ts.reduce((s, t) => s + t, 0) / count;
  const meanY = ys.reduce((s, y) => s + y, 0) / count;
  let cov = 0;
  let varT = 0;
  for (let k = 0; k < count; k++) {
    cov += (ts[k]! - meanT) * (ys[k]! - meanY);
    varT += (ts[k]! - meanT) ** 2;
  }
  if (varT === 0 || cov <= 0) return curr;
  const slope = cov / varT;
  const t0 = meanT - meanY / slope;
  const shift = Math.max(-lineLen * HANDLE_FRACTION, Math.min(ts[0]!, t0));
  return { x: Math.round((curr.x + ux * shift) * 2) / 2, y: Math.round((curr.y + uy * shift) * 2) / 2 };
}

/**
 * Measure the turn at a vertex from the traced contour itself rather than
 * from the simplified neighbours: a tight curve simplified to few anchors
 * turns sharply between them, but its contour bends gradually.
 */
function isCorner(contour: Point[], idx: number, stepsBack: number, stepsFwd: number): boolean {
  const n = contour.length;
  const back = Math.max(1, Math.min(CORNER_PROBE, stepsBack));
  const fwd = Math.max(1, Math.min(CORNER_PROBE, stepsFwd));
  const curr = contour[idx]!;
  const before = contour[(idx - back + n) % n]!;
  const after = contour[(idx + fwd) % n]!;
  const ax = curr.x - before.x;
  const ay = curr.y - before.y;
  const bx = after.x - curr.x;
  const by = after.y - curr.y;
  const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  return turn > CORNER_ANGLE;
}
