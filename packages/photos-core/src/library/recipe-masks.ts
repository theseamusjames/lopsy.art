/**
 * A recipe's areas (masks, spec 5.4): their types, their leaves, how they
 * read from paths and the values that add, change and remove them. An
 * area's mask is a list of components combined in order: the first in the
 * area's own leaves (`areas.<id>.kind`, `geometry`, `range`,
 * `strokes.<strokeId>`), the others as parts
 * (`areas.<id>.parts.<partId>.…`), each with a tombstone of its own, so
 * components and strokes added on two devices both survive. Part and
 * stroke IDs are short (`newShortId`), which keeps the longest path within
 * the journal's limit. An area's own effects are `areas.<id>.fx.<path>`
 * (`AreaEffects`, the schema's `fx` leaves).
 */

import type { Json } from './types';
import {
  AREA_FX,
  AREA_ID,
  AREA_PATH,
  DEFAULT_EFFECTS,
  isComponentId,
  EFFECT_LEAVES,
  PART_FIELD,
  STROKE_FIELD,
  clamp,
  readEffects,
  readLeaf,
  recipeLeafJson,
  writeLeaves,
  type AreaEffects,
  type AreaPath,
  type Recipe,
  type RecipeFields,
  type RecipePath,
  type RecipeLeaf,
} from './recipe-schema';
import { removedSpotValues, type Spot } from './recipe-spots';
import { leafOf, shapeData, strokeDataFromLeaf, strokeLeaf, strokesFrom, type BrushStroke, type BrushStrokeShape } from './recipe-strokes';

/** What a mask component is: a gradient, an ellipse, painted strokes, or a range of the photo's brightness or colour. */
export type ComponentKind = 'linear' | 'radial' | 'brush' | 'brightness' | 'color';
/** The kinds a new area can start from: any component's. */
export type AreaKind = ComponentKind;
export const COMPONENT_KINDS: readonly ComponentKind[] = ['linear', 'radial', 'brush', 'brightness', 'color'];

/**
 * How a component after the first combines with the mask so far (m) and
 * its own value (v): `add` is the union (m + v − m·v), `subtract` cuts it
 * away (m·(1 − v)), `intersect` keeps the overlap (m·v).
 */
export type MaskOp = 'add' | 'subtract' | 'intersect';
export const MASK_OPS: readonly MaskOp[] = ['add', 'subtract', 'intersect'];

/** The ID of the component held in the area's own leaves (`areas.<id>.kind` and the rest): the first slot. */
export const BASE_COMPONENT = 'base';

/** The most components a mask holds; past it, the newest are dropped. */
export const MAX_COMPONENTS = 8;
/** The most brush components a mask holds; past it, the newest brushes are dropped. */
export const MAX_BRUSHES = 3;

/**
 * A brightness range: where the photo's lightness (OkLab L of the photo
 * before any edit, 0..100) lies between `lo` and `hi`, fading over `soft`
 * on either side. Each 0..100, `lo` <= `hi`.
 */
export interface BrightnessRange {
  readonly lo: number;
  readonly hi: number;
  readonly soft: number;
  /**
   * Smoothness, 1..100 (absent is 0, the range worked out pixel by pixel
   * as before): the range evened out over the parts of the photo that look
   * alike, so noise no longer takes pixels in and out of it while an edge
   * stays where it is (`lopsy_core::mask`, "Smoothing"). Only a value above
   * 0 is stored, so a range without it keeps its leaf, and its recipe its
   * hash. A colour range's is the same.
   */
  readonly smooth?: number;
}

/**
 * A colour range: where the photo's chromaticity (of the photo before any
 * edit) lies within `range` of the colour at `hue` degrees (0..360) and
 * `chroma` (0..100), fading over `soft` (0..100) past it; `range` 1..100.
 */
export interface ColorRange {
  readonly hue: number;
  readonly chroma: number;
  readonly range: number;
  readonly soft: number;
  /** Smoothness, as a brightness range's. */
  readonly smooth?: number;
}
/**
 * One component of a mask. `id` is BASE_COMPONENT for the first slot, else
 * the part's ID. The first component's `op` is always 'add'.
 */
export type MaskComponent = { readonly id: string; readonly op: MaskOp } & (
  | { readonly kind: 'linear'; readonly geometry: LinearGeometry }
  | { readonly kind: 'radial'; readonly geometry: RadialGeometry }
  /** Live strokes in ID order (the order they were painted). */
  | { readonly kind: 'brush'; readonly strokes: readonly BrushStroke[] }
  | { readonly kind: 'brightness'; readonly range: BrightnessRange }
  | { readonly kind: 'color'; readonly range: ColorRange }
);

/**
 * A linear component: full effect on the (x0, y0) side, none past (x1, y1),
 * fading in between. Points are normalized to the unrotated source image
 * (like `CropRect`) and may lie outside it (-1..2).
 */
export interface LinearGeometry {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * A radial component: an ellipse centred on (cx, cy) with radii rx, ry (as
 * fractions of the source image's width and height), turned by `angle`
 * degrees, softened over `feather` percent of its radius. Normalized to
 * the unrotated source image.
 */
export interface RadialGeometry {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly angle: number;
  readonly feather: number;
}

export interface AreaAdjustments {
  readonly exposure: number;
  readonly contrast: number;
  readonly highlights: number;
  readonly shadows: number;
  readonly temperature: number;
  readonly tint: number;
  readonly saturation: number;
  /** Large-detail local contrast. */
  readonly localContrast: number;
}

export const AREA_ADJUSTMENTS: readonly (keyof AreaAdjustments)[] = [
  'exposure',
  'contrast',
  'highlights',
  'shadows',
  'temperature',
  'tint',
  'saturation',
  'localContrast',
];

/** A local adjustment (spec 5.4 Areas, spec 7). */
export type Area = {
  readonly id: string;
  /** Inverts where the area applies. */
  readonly invert: boolean;
  /** How much of the adjustments apply, 0..100. */
  readonly amount: number;
  readonly name: string;
  readonly adjustments: AreaAdjustments;
  /**
   * The area's own further edits (whites, blacks, vibrance, curves, colour
   * by hue, colour grading, local contrast, sharpness, noise and finish).
   * Rendered as the area's layer: the photo with all its other edits, run
   * through these, laid over it through the area's mask. Leaves are
   * `areas.<id>.fx.<recipe path>`. Here a sharpness or noise leaf left null
   * is none (0): an area has no photo default of its own, so a 0 there
   * reads back as null, one value for none.
   */
  readonly effects: AreaEffects;
  /**
   * The mask, combined in order: the base (BASE_COMPONENT) first unless
   * its slot is empty (`kind: 'none'`), then the live parts in creation
   * order. None is a mask of 0 (with Invert, the whole photo). Invert and
   * Amount apply after them.
   */
  readonly components: readonly MaskComponent[];
};

/** The most live areas a recipe holds; past it, the newest are dropped. */
export const MAX_AREAS = 8;

/** An area's built-in adjustments, each as `value` gives it. */
function adjustmentsOf(value: (key: keyof AreaAdjustments) => number): AreaAdjustments {
  return {
    exposure: value('exposure'),
    contrast: value('contrast'),
    highlights: value('highlights'),
    shadows: value('shadows'),
    temperature: value('temperature'),
    tint: value('tint'),
    saturation: value('saturation'),
    localContrast: value('localContrast'),
  };
}

/** The leaf of area `areaId` that holds its own value of the recipe path `path`. */
export function areaEffectPath(areaId: string, path: RecipePath): AreaPath {
  return `areas.${areaId}.${AREA_FX}${path}`;
}

/** The leaves an area can have of its own, by recipe path. */
const EFFECT_BY_PATH = new Map(EFFECT_LEAVES.map((e) => [e.path as string, e]));
/** Each area's leaves, by the area object, as a recipe's are kept by the recipe. */
const pathsByArea = new WeakMap<Area, Readonly<Record<string, RecipeLeaf>>>();

/**
 * An area's leaves, by full recipe path: its base component in the area's
 * own leaves (`kind`, `geometry`, …), its other components as parts, and
 * its own effects under `fx.`. Worked out once per area object, and frozen.
 */
export function areaPaths(area: Area): Readonly<Record<string, RecipeLeaf>> {
  const known = pathsByArea.get(area);
  if (known) return known;
  const p = `areas.${area.id}.`;
  const components = area.components;
  const base = components.find((c) => c.id === BASE_COMPONENT);
  const out: Record<string, RecipeLeaf> = {};
  if (base) componentLeaves(p, base, out);
  else out[`${p}kind`] = 'none';
  out[`${p}invert`] = area.invert;
  out[`${p}amount`] = area.amount;
  out[`${p}name`] = area.name;
  for (const key of AREA_ADJUSTMENTS) out[`${p}adjustments.${key}`] = area.adjustments[key];
  writeLeaves(area.effects, EFFECT_LEAVES, `${p}${AREA_FX}`, out);
  for (const c of components) {
    if (c === base) continue;
    const pp = `${p}parts.${c.id}.`;
    componentLeaves(pp, c, out);
    out[`${pp}op`] = c.op;
  }
  Object.freeze(out);
  pathsByArea.set(area, out);
  return out;
}

/** A component's kind and shape, under `prefix` (its `componentPath`). */
function componentLeaves(prefix: string, c: MaskComponent, out: Record<string, RecipeLeaf>): void {
  out[`${prefix}kind`] = c.kind;
  switch (c.kind) {
    case 'linear':
    case 'radial':
      out[`${prefix}geometry`] = c.geometry;
      return;
    case 'brightness':
    case 'color':
      out[`${prefix}range`] = c.range;
      return;
    case 'brush':
      for (const stroke of c.strokes) {
        const leaf = strokeLeaf(stroke);
        if (leaf) out[`${prefix}strokes.${stroke.id}`] = leaf;
      }
      return;
    default:
      return unknownKind(c);
  }
}

/** A kind no case handles: the union grew and a switch did not. */
function unknownKind(value: never): never {
  throw new Error(`Unknown mask component kind: ${String((value as { kind?: unknown }).kind)}`);
}

/** The one object leaf that holds a component's shape, by kind; null for a brush, whose strokes are a leaf each. */
const SHAPE_FIELD: Readonly<Record<ComponentKind, 'geometry' | 'range' | null>> = {
  linear: 'geometry',
  radial: 'geometry',
  brightness: 'range',
  color: 'range',
  brush: null,
};

function shapeField(kind: ComponentKind): 'geometry' | 'range' | null {
  return SHAPE_FIELD[kind];
}

/** The live areas in order, by the record that holds them (a recipe's `areas`). */
const liveByRecord = new WeakMap<Readonly<Record<string, Area>>, readonly Area[]>();

/** The live areas in creation order (their IDs are time-ordered). Worked out once per `areas` record, and frozen. */
export function liveAreas(recipe: Recipe): readonly Area[] {
  const record = recipe.areas;
  const known = liveByRecord.get(record);
  if (known) return known;
  const list = Object.freeze(Object.values(record).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  liveByRecord.set(record, list);
  return list;
}

/** The leaves of component `componentId` of area `areaId` start with this: the area's own for BASE_COMPONENT, else its part's. */
export function componentPath(areaId: string, componentId: string): string {
  return componentId === BASE_COMPONENT ? `areas.${areaId}.` : `areas.${areaId}.parts.${componentId}.`;
}

/** The component with this ID; undefined when the area has none such. */
export function findComponent(area: Area | undefined, componentId: string): MaskComponent | undefined {
  return area?.components.find((c) => c.id === componentId);
}

/** Whether the mask is one linear or radial component, which the engine renders analytically. */
export function isSimpleArea(area: Area): boolean {
  const only = area.components.length === 1 ? area.components[0] : undefined;
  return only?.kind === 'linear' || only?.kind === 'radial';
}

function isComponentKind(value: unknown): value is ComponentKind {
  return typeof value === 'string' && (COMPONENT_KINDS as readonly string[]).includes(value);
}

function isMaskOp(value: unknown): value is MaskOp {
  return typeof value === 'string' && (MASK_OPS as readonly string[]).includes(value);
}

const LINEAR_KEYS = ['x0', 'y0', 'x1', 'y1'] as const;
const RADIAL_KEYS = ['cx', 'cy', 'rx', 'ry', 'angle', 'feather'] as const;
const BRIGHTNESS_KEYS = ['lo', 'hi', 'soft'] as const;
const COLOR_KEYS = ['hue', 'chroma', 'range', 'soft'] as const;

/** The object's numbers at `keys`, each clamped to the range of 'areas.*.<leaf>.<key>'; null when one is missing or not finite. */
function numbersFrom<K extends string>(value: unknown, keys: readonly K[], leaf: 'geometry' | 'range'): Record<K, number> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const out = {} as Record<K, number>;
  for (const key of keys) {
    const n = v[key];
    if (typeof n !== 'number' || !Number.isFinite(n)) return null;
    out[key] = clamp(`areas.*.${leaf}.${key}`, n, n);
  }
  return out;
}

/** Linear geometry, clamped to its ranges; null when malformed or degenerate. */
function linearFrom(value: unknown): LinearGeometry | null {
  const g = numbersFrom(value, LINEAR_KEYS, 'geometry');
  // Both ends at one point give no direction.
  if (!g || Math.hypot(g.x1 - g.x0, g.y1 - g.y0) < 1e-4) return null;
  return { x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1 };
}

/** Radial geometry, clamped to its ranges; null when malformed. */
function radialFrom(value: unknown): RadialGeometry | null {
  const g = numbersFrom(value, RADIAL_KEYS, 'geometry');
  return g ? { cx: g.cx, cy: g.cy, rx: g.rx, ry: g.ry, angle: g.angle, feather: g.feather } : null;
}

/**
 * A range's Smoothness as it is kept: `{ smooth }` when the object holds a
 * finite number that clamps above 0, else nothing (absent, 0, or broken
 * all read as 0, the range as it was before Smoothness).
 */
function smoothFrom(value: unknown): { readonly smooth?: number } {
  const n = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).smooth : undefined;
  if (typeof n !== 'number' || !Number.isFinite(n)) return {};
  const smooth = clamp('areas.*.range.smooth', n, 0);
  return smooth > 0 ? { smooth } : {};
}

/** A brightness range, clamped, with `lo` and `hi` in order; null when malformed. */
function brightnessFrom(value: unknown): BrightnessRange | null {
  const r = numbersFrom(value, BRIGHTNESS_KEYS, 'range');
  if (!r) return null;
  return { lo: Math.min(r.lo, r.hi), hi: Math.max(r.lo, r.hi), soft: r.soft, ...smoothFrom(value) };
}

/** A colour range, clamped; null when malformed. */
function colorFrom(value: unknown): ColorRange | null {
  const r = numbersFrom(value, COLOR_KEYS, 'range');
  return r ? { hue: r.hue, chroma: r.chroma, range: r.range, soft: r.soft, ...smoothFrom(value) } : null;
}


/** The component of the kind whose leaves start with `prefix`; null when its shape is malformed. */
function componentFrom(
  kind: ComponentKind,
  id: string,
  op: MaskOp,
  prefix: string,
  paths: Readonly<Record<string, unknown>>,
  strokeIds: string[] | undefined,
): MaskComponent | null {
  switch (kind) {
    case 'linear': {
      const geometry = linearFrom(paths[`${prefix}geometry`]);
      return geometry ? { id, op, kind, geometry } : null;
    }
    case 'radial': {
      const geometry = radialFrom(paths[`${prefix}geometry`]);
      return geometry ? { id, op, kind, geometry } : null;
    }
    case 'brightness': {
      const range = brightnessFrom(paths[`${prefix}range`]);
      return range ? { id, op, kind, range } : null;
    }
    case 'color': {
      const range = colorFrom(paths[`${prefix}range`]);
      return range ? { id, op, kind, range } : null;
    }
    case 'brush':
      return { id, op, kind, strokes: strokesFrom(prefix, paths, strokeIds) };
    default:
      return unknownKind(kind);
  }
}

/** What an area's paths hold besides its fixed leaves: the IDs of its parts, and of each component's strokes. */
interface AreaIndex {
  readonly parts: Set<string>;
  /** Stroke IDs by component ID (BASE_COMPONENT for the base's). */
  readonly strokes: Map<string, string[]>;
}

/**
 * What a read may keep of the recipe the paths were flattened from
 * (`recipeWithChanges`): its `areas` record, and those of its areas whose
 * leaves in the paths are exactly their own, by ID.
 */
export interface KeptAreas {
  readonly record: Readonly<Record<string, Area>>;
  readonly areas: ReadonlyMap<string, Area>;
  /** The recipe's spots, kept when they read back as the same spot objects. */
  readonly spots?: Readonly<Record<string, Spot>>;
}

/**
 * The areas the paths hold: tombstoned and malformed ones dropped, then the
 * oldest MAX_AREAS kept. An area `kept` holds is taken as it is in place of
 * reading its leaves, and when the record would hold the same areas as
 * `kept`'s, it is that record.
 */
export function areasFrom(paths: Readonly<Record<string, unknown>>, kept: KeptAreas | null): Readonly<Record<string, Area>> {
  // One pass finds every area, part and stroke; an area then reads only its own leaves.
  const index = new Map<string, AreaIndex>();
  for (const path of Object.keys(paths)) {
    if (!path.startsWith('areas.')) continue;
    const m = AREA_PATH.exec(path);
    const id = m?.[1];
    const field = m?.[2];
    if (id === undefined || field === undefined) continue;
    let entry = index.get(id);
    if (!entry) {
      entry = { parts: new Set(), strokes: new Map() };
      index.set(id, entry);
    }
    // A kept area's leaves are not read.
    if (kept?.areas.has(id)) continue;
    let component = BASE_COMPONENT;
    let rest = field;
    const part = PART_FIELD.exec(field);
    if (part?.[1] !== undefined && part[2] !== undefined) {
      // A part cannot take the base's ID.
      if (part[1] === BASE_COMPONENT) continue;
      component = part[1];
      rest = part[2];
      entry.parts.add(component);
    }
    const stroke = STROKE_FIELD.exec(rest)?.[1];
    if (stroke === undefined) continue;
    const strokes = entry.strokes.get(component);
    if (strokes) strokes.push(stroke);
    else entry.strokes.set(component, [stroke]);
  }
  const out: Record<string, Area> = {};
  let count = 0;
  for (const id of [...index.keys()].sort()) {
    if (count >= MAX_AREAS) break;
    const area = kept?.areas.get(id) ?? areaFrom(id, paths, index.get(id) ?? { parts: new Set(), strokes: new Map() });
    if (!area) continue;
    out[id] = area;
    count++;
  }
  return kept && isSameRecord(out, kept.record) ? kept.record : out;
}

/** Whether two records of areas hold the same area objects under the same IDs. */
function isSameRecord(a: Readonly<Record<string, Area>>, b: Readonly<Record<string, Area>>): boolean {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every((id) => Object.prototype.hasOwnProperty.call(b, id) && b[id] === a[id]);
}

/** The areas `areaFrom` made: each reads back from its own leaves (`areaPaths`) as the same area. */
export const readAreas = new WeakSet<Area>();

/**
 * The area, or null when it is deleted, its `kind` is neither a
 * component's nor 'none', or its base's shape is malformed and no part is
 * live (so a corrupt area never turns into an empty mask, which with
 * Invert would cover the whole photo). Only a base `kind` of 'none' (what
 * Remove writes) makes an empty mask. A part whose shape is malformed is
 * left out of the mask, and a malformed base with live parts leaves the
 * parts alone; past MAX_COMPONENTS, or MAX_BRUSHES brushes, the newest are.
 */
function areaFrom(id: string, paths: Readonly<Record<string, unknown>>, index: AreaIndex): Area | null {
  const p = `areas.${id}.`;
  if (paths[`${p}deleted`] === true) return null;
  const kind = paths[`${p}kind`];
  if (kind !== 'none' && !isComponentKind(kind)) return null;
  const components: MaskComponent[] = [];
  let brushes = 0;
  const take = (componentKind: ComponentKind, componentId: string, op: MaskOp, prefix: string) => {
    if (componentKind === 'brush' && brushes >= MAX_BRUSHES) return;
    // The first component starts the mask, whatever its part says.
    const c = componentFrom(componentKind, componentId, components.length === 0 ? 'add' : op, prefix, paths, index.strokes.get(componentId));
    if (!c) return;
    if (componentKind === 'brush') brushes++;
    components.push(c);
  };
  if (kind !== 'none') take(kind, BASE_COMPONENT, 'add', p);
  for (const partId of [...index.parts].sort()) {
    if (components.length >= MAX_COMPONENTS) break;
    const pp = `${p}parts.${partId}.`;
    if (paths[`${pp}deleted`] === true) continue;
    const partKind = paths[`${pp}kind`];
    const op = paths[`${pp}op`];
    if (isComponentKind(partKind) && isMaskOp(op)) take(partKind, partId, op, pp);
  }
  if (kind !== 'none' && components.length === 0) return null;
  const name = paths[`${p}name`];
  const adjustments = adjustmentsOf((key) => clamp(`${p}adjustments.${key}`, paths[`${p}adjustments.${key}`], 0));
  const area: Area = {
    id,
    invert: paths[`${p}invert`] === true,
    amount: clamp(`${p}amount`, paths[`${p}amount`], 100),
    name: typeof name === 'string' ? name.slice(0, 100) : '',
    adjustments,
    effects: readEffects(paths, `${p}${AREA_FX}`),
    components,
  };
  readAreas.add(area);
  return area;
}

/** A leaf of an area, as `recipeFromPaths` would read it on its own; undefined to drop it. */
export function areaLeafJson(path: string, value: unknown): Json | undefined {
  const m = AREA_PATH.exec(path);
  const field = m?.[2];
  if (field === undefined) return undefined;
  if (field === 'deleted') return value === true;
  if (field === 'kind') return value === 'none' || isComponentKind(value) ? value : undefined;
  if (field === 'invert') return value === true;
  if (field === 'name') return typeof value === 'string' ? value.slice(0, 100) : '';
  if (field === 'amount') return clamp(path, value, 100);
  if (field.startsWith('adjustments.')) {
    return (AREA_ADJUSTMENTS as readonly string[]).includes(field.slice('adjustments.'.length)) ? clamp(path, value, 0) : undefined;
  }
  if (field.startsWith(AREA_FX)) {
    const effect = EFFECT_BY_PATH.get(field.slice(AREA_FX.length));
    return effect ? recipeLeafJson(readLeaf(effect.leaf, value)) : undefined;
  }
  const part = PART_FIELD.exec(field);
  if (part?.[1] !== undefined && part[2] !== undefined) {
    if (part[1] === BASE_COMPONENT) return undefined;
    const partField = part[2];
    if (partField === 'deleted') return value === true;
    // A part is never empty: removing one is its tombstone.
    if (partField === 'kind') return isComponentKind(value) ? value : undefined;
    if (partField === 'op') return isMaskOp(value) ? value : undefined;
    return shapeLeafJson(partField, value);
  }
  return shapeLeafJson(field, value);
}

/** A component's shape leaf (geometry, range or a stroke) as it reads on its own; undefined to drop it. */
function shapeLeafJson(field: string, value: unknown): Json | undefined {
  // The kind is not known here: a shape that fits any kind is kept, and checked again when read.
  if (field === 'geometry') {
    const g = radialFrom(value) ?? linearFrom(value);
    return g ? recipeLeafJson(g) : undefined;
  }
  if (field === 'range') {
    const r = colorFrom(value) ?? brightnessFrom(value);
    return r ? recipeLeafJson(r) : undefined;
  }
  if (STROKE_FIELD.test(field)) {
    // Null removes a stroke; a stroke that is malformed is dropped, so it removes nothing.
    if (value === null) return null;
    const data = strokeDataFromLeaf(value);
    return data ? recipeLeafJson(leafOf(data)) : undefined;
  }
  return undefined;
}

export interface NewArea {
  readonly id: string;
  /** Recipe values that create it, for `editRecipe` or `applyRecipeValues`. */
  readonly values: Record<string, Json>;
}

/** Where a new linear or radial component starts: across or over the middle of the image. */
const NEW_LINEAR: LinearGeometry = { x0: 0.5, y0: 0.25, x1: 0.5, y1: 0.75 };
const NEW_RADIAL: RadialGeometry = { cx: 0.5, cy: 0.5, rx: 0.25, ry: 0.25, angle: 0, feather: 50 };
/** A new brightness range: the brighter half, softly. */
export const DEFAULT_BRIGHTNESS_RANGE: BrightnessRange = { lo: 50, hi: 100, soft: 10 };
/** A new colour range: a moderate blue, a sky's. */
export const DEFAULT_COLOR_RANGE: ColorRange = { hue: 250, chroma: 30, range: 30, soft: 20 };

/** A new component of the kind; a brush starts with no strokes. */
function newComponent(kind: ComponentKind, id: string, op: MaskOp): MaskComponent {
  switch (kind) {
    case 'linear':
      return { id, op, kind, geometry: NEW_LINEAR };
    case 'radial':
      return { id, op, kind, geometry: NEW_RADIAL };
    case 'brightness':
      return { id, op, kind, range: DEFAULT_BRIGHTNESS_RANGE };
    case 'color':
      return { id, op, kind, range: DEFAULT_COLOR_RANGE };
    case 'brush':
      return { id, op, kind, strokes: [] };
    default:
      return unknownKind(kind);
  }
}

/** Leaves as recipe values, each copied into plain JSON. */
function leafValues(leaves: Readonly<Record<string, RecipeLeaf>>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [path, value] of Object.entries(leaves)) out[path] = recipeLeafJson(value);
  return out;
}

/**
 * A new area with neutral adjustments whose mask is one component of the
 * kind (a gradient or an ellipse over the middle of the image, a brush with
 * no strokes, DEFAULT_BRIGHTNESS_RANGE or DEFAULT_COLOR_RANGE); null when
 * the recipe already holds MAX_AREAS. `id` is normally `newId()`.
 */
export function addArea(recipe: Recipe, kind: AreaKind, id: string, name = ''): NewArea | null {
  if (!AREA_ID.test(id)) throw new Error(`Invalid area ID: ${id}`);
  if (liveAreas(recipe).length >= MAX_AREAS) return null;
  const area: Area = {
    id,
    invert: false,
    amount: 100,
    name,
    adjustments: adjustmentsOf(() => 0),
    effects: DEFAULT_EFFECTS,
    components: [newComponent(kind, BASE_COMPONENT, 'add')],
  };
  const values: Record<string, Json> = { [`areas.${id}.deleted`]: false };
  // A new area's own effects are all at their defaults, which a missing leaf reads as: they are not written.
  for (const [path, value] of Object.entries(areaPaths(area))) {
    if (!path.startsWith(`areas.${id}.${AREA_FX}`)) values[path] = recipeLeafJson(value);
  }
  return { id, values };
}

export interface NewComponent {
  /** BASE_COMPONENT when it filled the empty base slot, else the new part's ID. */
  readonly id: string;
  /** Recipe values that create it, for `editRecipe`. */
  readonly values: Record<string, Json>;
}

/**
 * A new component of the kind for the live area `areaId`, combined by
 * `op`: the base when the mask is empty (its base slot 'none' and no live
 * part), else a new part `partId` (normally `newShortId()`). Null when
 * there is no such area, or the mask already holds MAX_COMPONENTS, or
 * MAX_BRUSHES brushes for a brush. Throws for an invalid `partId` or one
 * longer than MAX_COMPONENT_ID_LENGTH.
 */
export function addComponent(recipe: Recipe, areaId: string, kind: ComponentKind, partId: string, op: MaskOp): NewComponent | null {
  if (!isComponentId(partId) || partId === BASE_COMPONENT) throw new Error(`Invalid component ID: ${partId}`);
  if (!isMaskOp(op)) throw new Error(`Invalid mask op: ${String(op)}`);
  const area = recipe.areas[areaId];
  if (!area || area.components.length >= MAX_COMPONENTS) return null;
  if (kind === 'brush' && area.components.filter((c) => c.kind === 'brush').length >= MAX_BRUSHES) return null;
  const isBase = area.components.length === 0;
  const component = newComponent(kind, isBase ? BASE_COMPONENT : partId, isBase ? 'add' : op);
  const prefix = componentPath(areaId, component.id);
  const leaves: Record<string, RecipeLeaf> = {};
  if (!isBase) leaves[`${prefix}deleted`] = false;
  componentLeaves(prefix, component, leaves);
  if (!isBase) leaves[`${prefix}op`] = op;
  return { id: component.id, values: leafValues(leaves) };
}

/** The nulls that remove every live stroke of a brush component; none for any other. */
function strokeNulls(areaId: string, component: MaskComponent | undefined): Record<string, Json> {
  const out: Record<string, Json> = {};
  if (component?.kind !== 'brush') return out;
  const prefix = componentPath(areaId, component.id);
  for (const stroke of component.strokes) out[`${prefix}strokes.${stroke.id}`] = null;
  return out;
}

/**
 * The values that remove a component from area `areaId`: a part's
 * tombstone, or for the base an empty slot (`kind: 'none'`) and its
 * strokes removed, so a brush that fills the slot later starts clean.
 */
export function removeComponent(recipe: Recipe, areaId: string, componentId: string): Record<string, Json> {
  if (componentId !== BASE_COMPONENT) return { [`${componentPath(areaId, componentId)}deleted`]: true };
  const base = findComponent(recipe.areas[areaId], BASE_COMPONENT);
  return { [`areas.${areaId}.kind`]: 'none', ...strokeNulls(areaId, base) };
}

/**
 * The value that adds or replaces stroke `strokeId` (normally
 * `newShortId()`) of brush component `componentId`: its leaf, the points
 * and pressure encoded, rounded and clamped as they read. Throws for an
 * invalid or too long ID, or a stroke that is no stroke.
 */
export function strokeValues(areaId: string, componentId: string, strokeId: string, stroke: BrushStrokeShape): Record<string, Json> {
  if (!isComponentId(strokeId)) throw new Error(`Invalid stroke ID: ${strokeId}`);
  if (!isComponentId(componentId)) throw new Error(`Invalid component ID: ${componentId}`);
  const data = shapeData(stroke);
  if (!data) throw new Error('Invalid stroke');
  return { [`${componentPath(areaId, componentId)}strokes.${strokeId}`]: recipeLeafJson(leafOf(data)) };
}

/** The values that remove every live stroke of brush component `componentId`; none when it is not a brush of the area. */
export function clearStrokesValues(recipe: Recipe, areaId: string, componentId: string): Record<string, Json> {
  return strokeNulls(areaId, findComponent(recipe.areas[areaId], componentId));
}

/**
 * A copy of the live area `sourceId` under a new ID: its mask (every
 * component, part and stroke; parts keep their IDs, under the new area),
 * amount, invert, adjustments and own effects, and its name with " copy"
 * when it has one. Null when there is no such area or the recipe already
 * holds MAX_AREAS.
 */
export function duplicateArea(recipe: Recipe, sourceId: string, id: string): NewArea | null {
  if (!AREA_ID.test(id)) throw new Error(`Invalid area ID: ${id}`);
  const source = recipe.areas[sourceId];
  if (!source || liveAreas(recipe).length >= MAX_AREAS) return null;
  const name = source.name.trim() ? `${source.name.trim()} copy`.slice(0, 100) : '';
  const copy: Area = { ...source, id, name };
  const values: Record<string, Json> = { [`areas.${id}.deleted`]: false, ...leafValues(areaPaths(copy)) };
  return { id, values };
}

/** The values that delete an area (a tombstone, so a concurrent edit cannot bring it back). */
export function removeArea(id: string): Record<string, Json> {
  return { [`areas.${id}.deleted`]: true };
}

/**
 * Values that remove from `current` what `next` leaves out, since a missing
 * leaf is otherwise left as is: what a whole-recipe write needs. An area
 * not in `next` gets its tombstone; for an area in both, a part `next` no
 * longer has gets its, a stroke it no longer has a null, and a component
 * whose kind changed (or a base now empty) a null for the shape leaf it no
 * longer uses. A spot fix not in `next` gets its tombstone too.
 */
export function removedAreaValues(current: Pick<RecipeFields, 'areas' | 'spots'>, next: Pick<RecipeFields, 'areas' | 'spots'>): Record<string, Json> {
  // Spot fixes the same way: a spot `next` no longer has gets its tombstone.
  const out: Record<string, Json> = removedSpotValues(current, next);
  for (const [id, area] of Object.entries(current.areas)) {
    const after = next.areas[id];
    if (!after) {
      Object.assign(out, removeArea(id));
      continue;
    }
    for (const c of area.components) {
      const kept = findComponent(after, c.id);
      const prefix = componentPath(id, c.id);
      if (!kept && c.id !== BASE_COMPONENT) {
        out[`${prefix}deleted`] = true;
        continue;
      }
      const field = shapeField(c.kind);
      if (field && (!kept || shapeField(kept.kind) !== field)) out[`${prefix}${field}`] = null;
      if (c.kind !== 'brush') continue;
      const strokes = new Set(kept?.kind === 'brush' ? kept.strokes.map((s) => s.id) : []);
      for (const stroke of c.strokes) if (!strokes.has(stroke.id)) out[`${prefix}strokes.${stroke.id}`] = null;
    }
  }
  return out;
}
