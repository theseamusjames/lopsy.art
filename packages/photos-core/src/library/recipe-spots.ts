/**
 * A recipe's spot fixes (spec 5.4), keyed by short ID (`spots.<id>.…`)
 * with a tombstone, like areas; a spot's shape and its source are one
 * object leaf each (`spots.<id>.shape`, `spots.<id>.source`).
 */

import type { Json } from './types';
import { SPOT_PATH, clamp, isComponentId, recipeLeafJson, type Recipe, type RecipeFields, type RecipeLeaf } from './recipe-schema';
import { MAX_STROKE_POINTS, STROKE_UNIT, decodeStrokeInts, encodeStrokeInts } from './recipe-strokes';

/** Heal blends the copied patch into its surroundings; clone copies it as it is. */
export type SpotMode = 'heal' | 'clone';
export const SPOT_MODES: readonly SpotMode[] = ['heal', 'clone'];

/** A circle: centre normalized to the unrotated source image (like `RadialGeometry`), radius a fraction of its long edge. */
export interface CircleSpotShape {
  readonly kind: 'circle';
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

/**
 * A brushed shape: one stroke, its points `p` = x0, y0, x1, y1, … as a
 * brush stroke's (integers, STROKE_UNIT per source width and height),
 * every point at radius `r` (a fraction of the source's long edge).
 */
export interface BrushSpotShape {
  readonly kind: 'brush';
  readonly p: readonly number[];
  readonly r: number;
}

export type SpotShape = CircleSpotShape | BrushSpotShape;

/**
 * One spot fix: the pixels under `shape` replaced by those `dx`, `dy`
 * away (fractions of the unrotated source image's width and height), healed
 * into their surroundings or cloned, with a soft edge `feather` (0..100,
 * a share of the radius) and `opacity` (1..100).
 */
export interface Spot {
  /** Its leaves' key (`spots.<id>.…`, a `newShortId`): time-ordered, so spots sort into the order they were placed. */
  readonly id: string;
  readonly mode: SpotMode;
  readonly shape: SpotShape;
  readonly dx: number;
  readonly dy: number;
  readonly feather: number;
  readonly opacity: number;
}

/** A spot's shape as its leaf stores it: a circle's numbers, or a brushed shape's points as text (`encodeStrokeInts`). */
export type SpotShapeLeaf = { readonly cx: number; readonly cy: number; readonly r: number } | { readonly p: string; readonly r: number };

/** A spot's source as its leaf stores it. */
export interface SpotSource {
  readonly dx: number;
  readonly dy: number;
}

/** The most live spots a recipe holds; past it, the newest are dropped. */
export const MAX_SPOTS = 200;
/** A spot's radius, as a fraction of the source image's long edge. */
export const MIN_SPOT_RADIUS = 0.001;
export const MAX_SPOT_RADIUS = 0.25;
/** The most points a brushed spot holds; past it, it is cut short. */
export const MAX_SPOT_POINTS = MAX_STROKE_POINTS;
/** How far a centre may lie outside the source, and a source from its spot, as fractions of the source. */
const SPOT_CENTRE_MIN = -0.5;
const SPOT_CENTRE_MAX = 1.5;
const SPOT_SOURCE_MAX = 1;
/** A new spot's feather and opacity. */
export const DEFAULT_SPOT_FEATHER = 40;
export const DEFAULT_SPOT_OPACITY = 100;

const SPOT_FIELDS: ReadonlySet<string> = new Set(['deleted', 'mode', 'shape', 'source', 'feather', 'opacity']);

function isSpotMode(value: unknown): value is SpotMode {
  return value === 'heal' || value === 'clone';
}

function finiteIn(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, value));
}

/** Spot shapes by the leaf they were read from, so an unchanged brushed shape is decoded once and stays the same object. */
const spotShapeByLeaf = new WeakMap<object, SpotShape>();
/** The leaf a shape writes: the one it was read from when it read unchanged. */
const leafBySpotShape = new WeakMap<SpotShape, SpotShapeLeaf>();

/** The shape a leaf holds, clamped; null when it holds none (no numbers, no points, an odd count, points that do not decode). */
function spotShapeFrom(value: unknown): SpotShape | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const known = spotShapeByLeaf.get(value);
  if (known) return known;
  const v = value as Record<string, unknown>;
  const r = finiteIn(v['r'], MIN_SPOT_RADIUS, MAX_SPOT_RADIUS);
  if (r === null) return null;
  let shape: SpotShape;
  if (typeof v['p'] === 'string') {
    const points = decodeStrokeInts(v['p'], 2, 2 * 4 * MAX_SPOT_POINTS);
    if (!points || points.length < 2) return null;
    const p = points.slice(0, 2 * MAX_SPOT_POINTS).map((n) => Math.min(2 * STROKE_UNIT, Math.max(-STROKE_UNIT, n)));
    shape = { kind: 'brush', p, r };
  } else {
    const cx = finiteIn(v['cx'], SPOT_CENTRE_MIN, SPOT_CENTRE_MAX);
    const cy = finiteIn(v['cy'], SPOT_CENTRE_MIN, SPOT_CENTRE_MAX);
    if (cx === null || cy === null) return null;
    shape = { kind: 'circle', cx, cy, r };
  }
  spotShapeByLeaf.set(value, shape);
  return shape;
}

/** The leaf a shape writes; throws for points that are not integers (`encodeStrokeInts`). */
export function spotShapeLeaf(shape: SpotShape): SpotShapeLeaf {
  const known = leafBySpotShape.get(shape);
  if (known) return known;
  const leaf: SpotShapeLeaf = shape.kind === 'circle' ? { cx: shape.cx, cy: shape.cy, r: shape.r } : { p: encodeStrokeInts(shape.p, 2), r: shape.r };
  leafBySpotShape.set(shape, leaf);
  // Read back, the leaf gives this shape.
  spotShapeByLeaf.set(leaf, shape);
  return leaf;
}

/** A source offset, clamped; null when malformed. */
function spotSourceFrom(value: unknown): SpotSource | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const dx = finiteIn(v['dx'], -SPOT_SOURCE_MAX, SPOT_SOURCE_MAX);
  const dy = finiteIn(v['dy'], -SPOT_SOURCE_MAX, SPOT_SOURCE_MAX);
  return dx === null || dy === null ? null : { dx, dy };
}

/** The spot whose leaves start `spots.<id>.`; null when deleted or its shape or source is malformed. */
function spotFrom(id: string, paths: Readonly<Record<string, unknown>>): Spot | null {
  const p = `spots.${id}.`;
  if (paths[`${p}deleted`] === true) return null;
  const shape = spotShapeFrom(paths[`${p}shape`]);
  const source = spotSourceFrom(paths[`${p}source`]);
  if (!shape || !source) return null;
  const mode = paths[`${p}mode`];
  return {
    id,
    mode: isSpotMode(mode) ? mode : 'heal',
    shape,
    dx: source.dx,
    dy: source.dy,
    feather: clamp(`${p}feather`, paths[`${p}feather`], DEFAULT_SPOT_FEATHER),
    opacity: clamp(`${p}opacity`, paths[`${p}opacity`], DEFAULT_SPOT_OPACITY),
  };
}

function isSameSpot(a: Spot, b: Spot): boolean {
  return a.id === b.id && a.mode === b.mode && a.shape === b.shape && a.dx === b.dx && a.dy === b.dy && a.feather === b.feather && a.opacity === b.opacity;
}

/**
 * The spots the paths hold, the oldest MAX_SPOTS live ones. A spot that
 * reads as one of `kept`'s is that object, and when every spot is, the
 * record is `kept`.
 */
export function spotsFrom(paths: Readonly<Record<string, unknown>>, kept: Readonly<Record<string, Spot>> | null): Readonly<Record<string, Spot>> {
  const ids = new Set<string>();
  for (const path of Object.keys(paths)) {
    if (!path.startsWith('spots.')) continue;
    const id = SPOT_PATH.exec(path)?.[1];
    if (id !== undefined) ids.add(id);
  }
  const out: Record<string, Spot> = {};
  let count = 0;
  let isAllKept = true;
  for (const id of [...ids].sort()) {
    if (count >= MAX_SPOTS) break;
    const read = spotFrom(id, paths);
    if (!read) continue;
    const before = kept?.[id];
    const spot = before && isSameSpot(before, read) ? before : read;
    if (spot !== before) isAllKept = false;
    out[id] = spot;
    count++;
  }
  return kept && isAllKept && count === Object.keys(kept).length ? kept : out;
}

const liveSpotsByRecord = new WeakMap<Readonly<Record<string, Spot>>, readonly Spot[]>();

/** The live spots in the order they were placed (their IDs are time-ordered), which is the order they are laid over the photo. */
export function liveSpots(recipe: Recipe): readonly Spot[] {
  const record = recipe.spots;
  const known = liveSpotsByRecord.get(record);
  if (known) return known;
  const list = Object.freeze(Object.values(record).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  liveSpotsByRecord.set(record, list);
  return list;
}

/** A spot's leaves, by full recipe path. */
export function spotPaths(spot: Spot): Record<string, RecipeLeaf> {
  const p = `spots.${spot.id}.`;
  return {
    [`${p}mode`]: spot.mode,
    [`${p}shape`]: spotShapeLeaf(spot.shape),
    [`${p}source`]: { dx: spot.dx, dy: spot.dy },
    [`${p}feather`]: spot.feather,
    [`${p}opacity`]: spot.opacity,
  };
}

/** The leaf of spot `id` that holds `field` ('mode', 'shape', 'source', 'feather', 'opacity' or 'deleted'). */
export function spotPath(id: string, field: string): string {
  return `spots.${id}.${field}`;
}

/** A spot's fields without its ID, as `spotValues` takes them. */
export type SpotFields = Omit<Spot, 'id'>;

/**
 * The values that write spot `id` (normally `newShortId()`) whole, clamped
 * as it reads, with its tombstone cleared. Throws for an invalid or too
 * long ID, or a brushed shape whose points are not integers.
 */
export function spotValues(id: string, spot: SpotFields): Record<string, Json> {
  if (!isComponentId(id)) throw new Error(`Invalid spot ID: ${id}`);
  const out: Record<string, Json> = { [spotPath(id, 'deleted')]: false };
  for (const [path, value] of Object.entries(spotPaths({ ...spot, id }))) {
    const leaf = spotLeafJson(path, recipeLeafJson(value));
    if (leaf === undefined) throw new Error('Invalid spot');
    out[path] = leaf;
  }
  return out;
}

/** The values that place a new spot; null when the recipe already holds MAX_SPOTS. */
export function addSpot(recipe: Recipe, id: string, spot: SpotFields): Record<string, Json> | null {
  if (liveSpots(recipe).length >= MAX_SPOTS) return null;
  return spotValues(id, spot);
}

/** The value that deletes a spot (a tombstone, so a concurrent edit cannot bring it back). */
export function removeSpot(id: string): Record<string, Json> {
  return { [spotPath(id, 'deleted')]: true };
}

/** The tombstones of every spot `current` has and `next` leaves out. */
export function removedSpotValues(current: Pick<RecipeFields, 'spots'>, next: Pick<RecipeFields, 'spots'>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const id of Object.keys(current.spots)) if (!next.spots[id]) Object.assign(out, removeSpot(id));
  return out;
}

/** A leaf of a spot, as `recipeFromPaths` would read it on its own; undefined to drop it. */
export function spotLeafJson(path: string, value: unknown): Json | undefined {
  const field = SPOT_PATH.exec(path)?.[2];
  if (field === undefined || !SPOT_FIELDS.has(field)) return undefined;
  if (field === 'deleted') return value === true;
  if (field === 'mode') return isSpotMode(value) ? value : undefined;
  if (field === 'feather') return clamp(path, value, DEFAULT_SPOT_FEATHER);
  if (field === 'opacity') return clamp(path, value, DEFAULT_SPOT_OPACITY);
  if (field === 'source') {
    const source = spotSourceFrom(value);
    return source ? { dx: source.dx, dy: source.dy } : undefined;
  }
  const shape = spotShapeFrom(value);
  return shape ? recipeLeafJson(spotShapeLeaf(shape)) : undefined;
}
