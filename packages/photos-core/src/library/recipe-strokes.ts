/**
 * A mask's brush strokes: their numbers, the leaf that stores one, and the
 * text codec that keeps a stroke's points and pressure a few kilobytes at
 * most (`encodeStrokeInts`). A spot fix's brushed shape uses the codec too.
 */

/** The most strokes a brush holds; past it, the newest are dropped. */
export const MAX_STROKES = 300;
/** The most points a stroke holds; past it, the stroke is cut short. */
export const MAX_STROKE_POINTS = 400;
/** A stroke point's units across the source image's width (x) or height (y). */
export const STROKE_UNIT = 20000;
/** A stroke's radius, as a fraction of the source image's long edge. */
export const MIN_STROKE_RADIUS = 0.0005;
export const MAX_STROKE_RADIUS = 0.25;
/**
 * One painted stroke of a brush, with what it was painted with. Points are
 * `p` = x0, y0, x1, y1, …: integers, STROKE_UNIT per source width (x) and
 * height (y) of the unrotated source image, −STROKE_UNIT..2·STROKE_UNIT
 * (a stroke may run off the photo). One point is a dot. In memory the
 * points and pressure are numbers; the leaf stores them as text
 * (`BrushStrokeLeaf`).
 */
export interface BrushStroke {
  /** Its leaf's key (`strokes.<id>`, a `newShortId`): time-ordered, so strokes sort into the order they were painted. */
  readonly id: string;
  readonly p: readonly number[];
  /** Radius, as a fraction of the source image's long edge, MIN_STROKE_RADIUS..MAX_STROKE_RADIUS. */
  readonly s: number;
  /** Feather, 0..100. */
  readonly f: number;
  /** Flow, 1..100: how much one stroke lays down. */
  readonly w: number;
  /** Whether it erases. */
  readonly e: boolean;
  /** Per-point radius scale (pen pressure), integers 1..100, one per point; absent is 100 throughout. */
  readonly r?: readonly number[];
  /**
   * Whether it follows edges: it lays itself down only on what looks like
   * the photo (before any edit) under the brush's centre, so painting a sky
   * stops at a roof. Absent is false; only true is kept.
   */
  readonly g?: true;
}

/**
 * A stroke as its leaf stores it: no ID (that is the path), `e: 1` only
 * when it erases, and the points and pressure as text
 * (`encodeStrokeInts`), which keeps a stroke a handful of JSON nodes and a
 * few kilobytes at most.
 */
export interface BrushStrokeLeaf {
  /** The points, `encodeStrokeInts(p, 2)`. */
  readonly p: string;
  readonly s: number;
  readonly f: number;
  readonly w: number;
  readonly e?: 1;
  /** The pressure, `encodeStrokeInts(r, 1)`. */
  readonly r?: string;
  /** Present only when it follows edges. */
  readonly g?: 1;
}

/** The 64 characters of a stroke's text, URL-safe: each is 5 value bits and, at 32 and up, "more follows". */
const STROKE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** A character code's place in STROKE_ALPHABET; −1 for one outside it. */
const STROKE_DIGIT: readonly number[] = Array.from({ length: 128 }, (_, code) => STROKE_ALPHABET.indexOf(String.fromCharCode(code)));
/** The largest zig-zagged delta a value may be: 32 bits. */
const MAX_STROKE_DELTA = 0xffffffff;
/** The most characters one value takes: 7 × 5 bits holds 32. */
const MAX_DIGITS_PER_VALUE = 7;

/**
 * Integers as text: each value as its difference from the value `stride`
 * places before it (the first `stride` from 0), so x follows x and y
 * follows y; the difference zig-zagged to a non-negative integer (0, −1,
 * 1, −2, … as 0, 1, 2, 3, …) and written five bits at a time, lowest first,
 * one character of STROKE_ALPHABET each, every character but a value's last
 * with 32 added. Throws for a value that is not a safe integer, or a
 * difference past 32 bits.
 */
export function encodeStrokeInts(values: readonly number[], stride: 1 | 2): string {
  let out = '';
  const prev = [0, 0];
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (!Number.isSafeInteger(v)) throw new RangeError(`Not an integer: ${v}`);
    const d = v - (prev[i % stride] ?? 0);
    prev[i % stride] = v;
    let z = d >= 0 ? 2 * d : -2 * d - 1;
    if (z > MAX_STROKE_DELTA) throw new RangeError(`Too large a step: ${d}`);
    do {
      const low = z % 32;
      z = Math.floor(z / 32);
      out += STROKE_ALPHABET[z > 0 ? low + 32 : low];
    } while (z > 0);
  }
  return out;
}

/**
 * The integers `encodeStrokeInts` wrote, or null when the text is not such
 * a list: a character outside the alphabet, a value left unfinished, one
 * past 32 bits, a count that is not a multiple of `stride`, or more than
 * `maxValues` values. Bounded by `maxValues`, and never throws.
 */
export function decodeStrokeInts(text: string, stride: 1 | 2, maxValues: number): number[] | null {
  if (typeof text !== 'string' || text.length > maxValues * MAX_DIGITS_PER_VALUE) return null;
  const out: number[] = [];
  const prev = [0, 0];
  let z = 0;
  let scale = 1;
  let digits = 0;
  for (let i = 0; i < text.length; i++) {
    const digit = STROKE_DIGIT[text.charCodeAt(i)] ?? -1;
    if (digit < 0 || ++digits > MAX_DIGITS_PER_VALUE) return null;
    z += (digit & 31) * scale;
    if (z > MAX_STROKE_DELTA) return null;
    if (digit & 32) {
      scale *= 32;
      continue;
    }
    if (out.length >= maxValues) return null;
    const slot = out.length % stride;
    const v = (prev[slot] ?? 0) + (z % 2 === 0 ? z / 2 : -(z + 1) / 2);
    prev[slot] = v;
    out.push(v);
    z = 0;
    scale = 1;
    digits = 0;
  }
  if (digits > 0 || out.length % stride !== 0) return null;
  return out;
}

/** Strokes by the object they were read from (its leaf), so an unchanged stroke is read once and stays the same object. */
const strokeByLeaf = new WeakMap<object, BrushStroke>();
/** The leaf a stroke writes: the stored leaf itself when it read unchanged. */
const leafByStroke = new WeakMap<BrushStroke, BrushStrokeLeaf>();

/**
 * The most points a stored stroke may hold and still be read (cut to
 * MAX_STROKE_POINTS); one with more is no stroke. Bounds the decoding.
 */
const MAX_READ_POINTS = 4 * MAX_STROKE_POINTS;

/** A stroke's numbers, held to their ranges. */
export interface StrokeData {
  readonly p: readonly number[];
  readonly s: number;
  readonly f: number;
  readonly w: number;
  readonly e: boolean;
  readonly r: readonly number[] | null;
  /** Whether it follows edges. */
  readonly g: boolean;
}

/** An integer in min..max, or null when not a finite number. */
function intIn(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * A stroke's numbers as they read: points and pressure rounded and
 * clamped, past MAX_STROKE_POINTS cut off, the settings clamped. Null when
 * they are no stroke: no point or an odd count of numbers, a number that
 * is not finite, a pressure list whose length is not the points', or a
 * setting missing.
 */
function strokeData(p: readonly unknown[], r: readonly unknown[] | null, s: unknown, f: unknown, w: unknown, e: boolean, g = false): StrokeData | null {
  if (p.length < 2 || p.length % 2 !== 0) return null;
  if (r && r.length !== p.length / 2) return null;
  if (typeof s !== 'number' || !Number.isFinite(s)) return null;
  if (typeof f !== 'number' || !Number.isFinite(f)) return null;
  if (typeof w !== 'number' || !Number.isFinite(w)) return null;
  const count = Math.min(p.length / 2, MAX_STROKE_POINTS);
  const points: number[] = [];
  for (let i = 0; i < count * 2; i++) {
    const n = intIn(p[i], -STROKE_UNIT, 2 * STROKE_UNIT);
    if (n === null) return null;
    points.push(n);
  }
  let pressure: number[] | null = null;
  if (r) {
    pressure = [];
    for (let i = 0; i < count; i++) {
      const n = intIn(r[i], 1, 100);
      if (n === null) return null;
      pressure.push(n);
    }
  }
  return {
    p: points,
    s: Math.min(MAX_STROKE_RADIUS, Math.max(MIN_STROKE_RADIUS, s)),
    f: Math.min(100, Math.max(0, f)),
    w: Math.min(100, Math.max(1, w)),
    e,
    r: pressure,
    g,
  };
}

/**
 * The numbers a stored stroke leaf holds; null when it is no stroke: not
 * an object, points or pressure that are not text `decodeStrokeInts` reads
 * (an array is not), or numbers that are no stroke.
 */
export function strokeDataFromLeaf(value: unknown): StrokeData | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { p, s, f, w, e, r, g } = value as Record<string, unknown>;
  if (typeof p !== 'string') return null;
  const points = decodeStrokeInts(p, 2, 2 * MAX_READ_POINTS);
  if (!points) return null;
  let pressure: number[] | null = null;
  if (r !== undefined && r !== null) {
    if (typeof r !== 'string') return null;
    pressure = decodeStrokeInts(r, 1, MAX_READ_POINTS);
    if (!pressure) return null;
  }
  return strokeData(points, pressure, s, f, w, e === 1 || e === true, g === 1 || g === true);
}

/** The leaf that stores the numbers. */
export function leafOf(d: StrokeData): BrushStrokeLeaf {
  return {
    p: encodeStrokeInts(d.p, 2),
    s: d.s,
    f: d.f,
    w: d.w,
    ...(d.e ? { e: 1 as const } : {}),
    ...(d.r ? { r: encodeStrokeInts(d.r, 1) } : {}),
    ...(d.g ? { g: 1 as const } : {}),
  };
}

/** Whether `value` holds exactly the leaf: the same keys and values. */
function isSameStrokeLeaf(value: object, leaf: BrushStrokeLeaf): boolean {
  const v = value as Record<string, unknown>;
  const keys = Object.keys(leaf) as (keyof BrushStrokeLeaf)[];
  return Object.keys(v).length === keys.length && keys.every((key) => v[key] === leaf[key]);
}

function sameNumbers(a: readonly number[] | null | undefined, b: readonly number[] | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.length === b.length && a.every((n, i) => b[i] === n);
}

/**
 * The stroke a leaf holds, or null when it holds none. A leaf that reads
 * unchanged is kept as the stroke's own leaf, and a leaf read before gives
 * back the same stroke: so a stroke keeps its identity from one recipe to
 * the next, and a recipe written to paths and read back decodes no stroke
 * twice.
 */
function strokeFrom(id: string, value: unknown): BrushStroke | null {
  if (typeof value !== 'object' || value === null) return null;
  const known = strokeByLeaf.get(value);
  if (known?.id === id) return known;
  const data = strokeDataFromLeaf(value);
  if (!data) return null;
  const made = leafOf(data);
  const leaf = isSameStrokeLeaf(value, made) ? (value as BrushStrokeLeaf) : made;
  const stroke: BrushStroke = { id, p: data.p, s: data.s, f: data.f, w: data.w, e: data.e, ...(data.r ? { r: data.r } : {}), ...(data.g ? { g: true as const } : {}) };
  strokeByLeaf.set(value, stroke);
  strokeByLeaf.set(leaf, stroke);
  leafByStroke.set(stroke, leaf);
  return stroke;
}

/** A stroke's shape without its ID, as `strokeValues` takes it: the points and pressure as numbers. */
export type BrushStrokeShape = Omit<BrushStroke, 'id'>;

export function shapeData(stroke: BrushStrokeShape): StrokeData | null {
  return strokeData(stroke.p ?? [], stroke.r ?? null, stroke.s, stroke.f, stroke.w, stroke.e === true, stroke.g === true);
}

/** The leaf a stroke writes: the one it was read from, else one made (and kept) for it; null for a stroke that is no stroke. */
export function strokeLeaf(stroke: BrushStroke): BrushStrokeLeaf | null {
  const known = leafByStroke.get(stroke);
  if (known) return known;
  const data = shapeData(stroke);
  if (!data) return null;
  const leaf = leafOf(data);
  leafByStroke.set(stroke, leaf);
  // Read back, the leaf gives this stroke only when it holds what the stroke does.
  const same =
    sameNumbers(data.p, stroke.p) &&
    sameNumbers(data.r, stroke.r) &&
    data.s === stroke.s &&
    data.f === stroke.f &&
    data.w === stroke.w &&
    data.e === stroke.e &&
    data.g === (stroke.g === true);
  if (same) strokeByLeaf.set(leaf, stroke);
  return leaf;
}

/** A brush's live strokes, in ID order, the oldest MAX_STROKES. */
export function strokesFrom(prefix: string, paths: Readonly<Record<string, unknown>>, ids: string[] | undefined): BrushStroke[] {
  const out: BrushStroke[] = [];
  for (const id of (ids ?? []).sort()) {
    if (out.length >= MAX_STROKES) break;
    const stroke = strokeFrom(id, paths[`${prefix}strokes.${id}`]);
    if (stroke) out.push(stroke);
  }
  return out;
}
