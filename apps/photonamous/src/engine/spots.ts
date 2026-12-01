/**
 * Spot fixes (spec 5.4) between the recipe and the engine. The recipe keeps
 * a spot normalized to the unrotated source image, as it keeps an area: a
 * centre or a stroke's points, a radius as a fraction of the source's long
 * edge, and the source's offset as fractions of its width and height. The
 * engine (`setDevelopSpots`, `lopsy_core::spots`) wants whole-document
 * pixels, so every point goes through areas.ts `sourceToDoc`, which follows
 * Rotate, Flip, Straighten and the crop (and so the lens and perspective,
 * which keep the frame).
 */

import { STROKE_UNIT, liveSpots, type Recipe, type Spot, type SpotShape } from '@lopsy/photos-core/library/recipe';
import { docToSource, sourceToDoc, type AreaFrame, type Point } from './areas';

/** Floats before a spot's points in `setDevelopSpots`. */
export const SPOT_HEADER = 8;

/** A spot in document pixels: its shape's centre line, its radius, and where its source is. */
export interface DocSpot {
  /** A circle's centre, or a brushed shape's points. */
  readonly points: readonly Point[];
  readonly radius: number;
  /** The source's offset, document pixels. */
  readonly offset: Point;
  readonly isCircle: boolean;
}

/** The shape's points, normalized to the source. */
export function shapePoints(shape: SpotShape): Point[] {
  if (shape.kind === 'circle') return [{ x: shape.cx, y: shape.cy }];
  const out: Point[] = [];
  for (let i = 0; i + 1 < shape.p.length; i += 2) out.push({ x: (shape.p[i] ?? 0) / STROKE_UNIT, y: (shape.p[i + 1] ?? 0) / STROKE_UNIT });
  return out;
}

/** The source's long edge in document pixels: what a radius is a fraction of. */
export function longEdge(frame: AreaFrame): number {
  return Math.max(frame.sourceWidth, frame.sourceHeight);
}

/** A source-normalized offset applied at `at` (document pixels), in document pixels. */
export function offsetToDoc(at: Point, dx: number, dy: number, frame: AreaFrame): Point {
  const s = docToSource(at, frame);
  const moved = sourceToDoc({ x: s.x + dx, y: s.y + dy }, frame);
  return { x: moved.x - at.x, y: moved.y - at.y };
}

/** A document-pixel offset applied at `at` (document pixels), normalized to the source. */
export function offsetFromDoc(at: Point, offset: Point, frame: AreaFrame): { dx: number; dy: number } {
  const a = docToSource(at, frame);
  const b = docToSource({ x: at.x + offset.x, y: at.y + offset.y }, frame);
  return { dx: b.x - a.x, dy: b.y - a.y };
}

/** A spot in document pixels. */
export function spotToDoc(spot: Pick<Spot, 'shape' | 'dx' | 'dy'>, frame: AreaFrame): DocSpot {
  const points = shapePoints(spot.shape).map((p) => sourceToDoc(p, frame));
  const anchor = points[0] ?? { x: 0, y: 0 };
  return {
    points,
    radius: spot.shape.r * longEdge(frame),
    offset: offsetToDoc(anchor, spot.dx, spot.dy, frame),
    isCircle: spot.shape.kind === 'circle',
  };
}

/** One spot's floats for the engine (`findSpotSource` ignores its offset). */
export function spotFloats(doc: DocSpot, mode: Spot['mode'], feather: number, opacity: number): number[] {
  const out = [doc.isCircle ? 0 : 1, mode === 'heal' ? 1 : 0, opacity / 100, feather / 100, doc.offset.x, doc.offset.y, doc.radius, doc.points.length];
  for (const p of doc.points) out.push(p.x, p.y);
  return out;
}

/** What `setDevelopSpots` takes for the recipe's spots in `frame`'s document, in the order they lie; null for none. */
export function spotsValues(recipe: Recipe, frame: AreaFrame): Float32Array | null {
  const spots = liveSpots(recipe);
  if (spots.length === 0) return null;
  const out: number[] = [];
  for (const spot of spots) out.push(...spotFloats(spotToDoc(spot, frame), spot.mode, spot.feather, spot.opacity));
  return new Float32Array(out);
}

/** A key that changes whenever what `spotsValues` sends does: the frame and each spot. */
export function spotsKey(recipe: Recipe, frame: AreaFrame): string {
  const spots = liveSpots(recipe);
  if (spots.length === 0) return 'none';
  const { framing, angle, sourceWidth, sourceHeight, cropX, cropY } = frame;
  const parts = [`${framing.rotate},${framing.flipH ? 1 : 0},${angle},${sourceWidth}x${sourceHeight},${cropX},${cropY}`];
  for (const s of spots) parts.push(spotKey(s));
  return parts.join('|');
}

/** Each spot's key, by the spot object: a spot is a value, never changed once read. */
const spotKeys = new WeakMap<Spot, string>();

function spotKey(s: Spot): string {
  const known = spotKeys.get(s);
  if (known !== undefined) return known;
  const shape = s.shape.kind === 'circle' ? `${s.shape.cx},${s.shape.cy}` : `${s.shape.p.length}:${s.shape.p.join(',')}`;
  const key = `${s.id}:${s.mode}:${shape}:${s.shape.r}:${s.dx},${s.dy}:${s.feather}:${s.opacity}`;
  spotKeys.set(s, key);
  return key;
}
