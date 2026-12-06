/**
 * Reset to current values (pure): which of a version's history steps are
 * in effect now, and with which of their writes. The recipe stays exactly
 * as it is; the history keeps, from Original, only the changes that make
 * it differ from the original, each in the step that set its current value.
 *
 * The rule, by recipe path (a leaf: 'tone.exposure', 'areas.<id>.amount'):
 *
 * - A path is in effect when its value now differs from the original's.
 *   A path of a mask, mask part or spot fix that is not live now has no
 *   effect, but for the tombstone of one the original had (its deletion).
 * - A path in effect goes to the step that set its current value: the
 *   newest active step that wrote that value. Undone steps are never in
 *   effect. A value no step in the list set (a step from before the
 *   history's start, another device's that came late) goes to one step
 *   first, EARLIER_CHANGES.
 * - A mask, part or spot fix made in the history is one step with its
 *   making: its shape, kind, geometry, ranges and the like go to the step
 *   that made it (the newest active step that wrote its `deleted: false`),
 *   so undoing a later step never leaves one half made. Its settings (a
 *   mask's adjustments, effects, amount, invert and name; a spot fix's
 *   mode, feather and opacity) and brush strokes stay with the steps that
 *   set them, unless they hold what its making wrote. One the original had
 *   is taken path by path, as the fixed leaves are.
 * - A step keeps its place and its label, with only its paths in effect;
 *   a step with none is removed.
 */

import {
  BASE_COMPONENT,
  componentPath,
  findComponent,
  recipeHash,
  recipeLeafJson,
  recipeToPaths,
  recipeWithChanges,
  removedAreaValues,
  type Recipe,
} from './recipe';
import { AREA_FX } from './recipe-schema';
import type { Json } from './types';

/** A history step as the planner reads it: its writes merged, as recipe paths. */
export interface PlanStep {
  readonly id: string;
  readonly label: string;
  readonly active: boolean;
  readonly fields: Readonly<Record<string, Json>>;
}

export interface CompactionInput {
  readonly original: Recipe;
  readonly current: Recipe;
  /** Every path's value in the original and now, as stored (a path not written is absent). */
  readonly originalPaths: Readonly<Record<string, Json>>;
  readonly currentPaths: Readonly<Record<string, Json>>;
  /** The history's steps, oldest first, undone ones included. */
  readonly steps: readonly PlanStep[];
}

export interface CompactedStep {
  readonly label: string;
  /** The step's paths in effect, at their current values. */
  readonly fields: Readonly<Record<string, Json>>;
  /** The step it comes from; null for EARLIER_CHANGES. */
  readonly from: string | null;
}

export interface CompactionPlan {
  /** Oldest first: what the history becomes. */
  readonly steps: readonly CompactedStep[];
  /** Every path in `steps`, at its original value: what the edit is before them. */
  readonly before: Readonly<Record<string, Json>>;
  /** Whether the history changes: a step removed, or EARLIER_CHANGES added. */
  readonly removesAny: boolean;
}

/** The label of the step that holds values no listed step set. */
export const EARLIER_CHANGES = 'Earlier changes';

const AREA_PATH = /^areas\.([^.]+)\.(.*)$/;
const PART_PATH = /^parts\.([^.]+)\.(.*)$/;
const SPOT_PATH = /^spots\.([^.]+)\.(.*)$/;

function sameJson(a: Json | undefined, b: Json | undefined): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (x === y) return true;
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
  return JSON.stringify(x) === JSON.stringify(y);
}

const isStroke = (rest: string): boolean => rest.startsWith('strokes.');

/** A spot fix's own settings, undone to the default without taking the spot away; its shape and source are its making. */
const SPOT_SETTINGS: ReadonlySet<string> = new Set(['mode', 'feather', 'opacity']);

/** A mask's own settings: undone to the original's (absent: the default) without unmaking the mask. */
function isAreaSetting(rest: string): boolean {
  return rest === 'invert' || rest === 'amount' || rest === 'name' || rest.startsWith('adjustments.') || rest.startsWith(AREA_FX);
}

/** Where a path in effect goes: dropped, to the step that set it, or to the step that made its mask, part or spot. */
type Placement =
  | { readonly kind: 'drop' }
  | { readonly kind: 'path' }
  /** A setting of something the history made: its making's step when that wrote this value. */
  | { readonly kind: 'setting'; readonly made: readonly string[] }
  | { readonly kind: 'made'; readonly made: readonly string[] };

const DROP: Placement = { kind: 'drop' };
const BY_PATH: Placement = { kind: 'path' };

function place(path: string, input: CompactionInput): Placement {
  const area = AREA_PATH.exec(path);
  if (area) {
    const [, id = '', rest = ''] = area;
    const inOriginal = input.original.areas[id];
    const now = input.current.areas[id];
    if (!now) return rest === 'deleted' && inOriginal ? BY_PATH : DROP;
    const areaMade = `areas.${id}.deleted`;
    const part = PART_PATH.exec(rest);
    if (part) {
      const [, partId = '', partRest = ''] = part;
      const partInOriginal = findComponent(inOriginal, partId);
      if (!findComponent(now, partId)) return partRest === 'deleted' && partInOriginal ? BY_PATH : DROP;
      if (partInOriginal) return BY_PATH;
      const made = [`areas.${id}.parts.${partId}.deleted`, ...(inOriginal ? [] : [areaMade])];
      return isStroke(partRest) ? { kind: 'setting', made } : { kind: 'made', made };
    }
    if (inOriginal) return BY_PATH;
    return isAreaSetting(rest) || isStroke(rest) ? { kind: 'setting', made: [areaMade] } : { kind: 'made', made: [areaMade] };
  }
  const spot = SPOT_PATH.exec(path);
  if (spot) {
    const [, id = '', rest = ''] = spot;
    const inOriginal = input.original.spots[id];
    if (!input.current.spots[id]) return rest === 'deleted' && inOriginal ? BY_PATH : DROP;
    if (inOriginal) return BY_PATH;
    const made = [`spots.${id}.deleted`];
    return SPOT_SETTINGS.has(rest) ? { kind: 'setting', made } : { kind: 'made', made };
  }
  return BY_PATH;
}

export function planCompaction(input: CompactionInput): CompactionPlan {
  const active = input.steps.filter((s) => s.active);
  /** The newest active step that wrote `value` to `path`. */
  const setter = (path: string, value: Json | undefined): PlanStep | undefined => {
    for (let i = active.length - 1; i >= 0; i--) {
      const step = active[i] as PlanStep;
      if (Object.prototype.hasOwnProperty.call(step.fields, path) && sameJson(step.fields[path], value)) return step;
    }
    return undefined;
  };
  /** The step that made a mask, part or spot: the newest active one that wrote its `deleted: false`. */
  const maker = (made: readonly string[]): PlanStep | undefined => {
    for (const path of made) {
      const step = setter(path, false);
      if (step) return step;
    }
    return undefined;
  };

  const kept = new Map<string, Record<string, Json>>();
  const earlier: Record<string, Json> = {};
  const before: Record<string, Json> = {};
  const paths = new Set([...Object.keys(input.originalPaths), ...Object.keys(input.currentPaths)]);
  for (const path of paths) {
    // The pipeline is the version's, never an edit's.
    if (path === 'pipeline') continue;
    const value = input.currentPaths[path] ?? null;
    if (sameJson(value, input.originalPaths[path])) continue;
    const placement = place(path, input);
    if (placement.kind === 'drop') continue;
    let step: PlanStep | undefined;
    if (placement.kind === 'made') {
      step = maker(placement.made) ?? setter(path, value);
    } else if (placement.kind === 'setting') {
      const making = maker(placement.made);
      step = making && sameJson(making.fields[path], value) ? making : setter(path, value);
    } else {
      step = setter(path, value);
    }
    before[path] = input.originalPaths[path] ?? null;
    if (!step) {
      earlier[path] = value;
      continue;
    }
    let fields = kept.get(step.id);
    if (!fields) {
      fields = {};
      kept.set(step.id, fields);
    }
    fields[path] = value;
  }

  const steps: CompactedStep[] = [];
  if (Object.keys(earlier).length > 0) steps.push({ label: EARLIER_CHANGES, fields: earlier, from: null });
  for (const step of input.steps) {
    const fields = kept.get(step.id);
    if (fields) steps.push({ label: step.label, fields, from: step.id });
  }
  const removesAny = Object.keys(earlier).length > 0 || input.steps.some((s) => !kept.has(s.id));
  return { steps, before, removesAny };
}

/** One state of a history kept as whole recipes (the app's in-memory ones): the recipe after the step. */
export interface RecipeState {
  readonly label: string;
  readonly recipe: Recipe;
  readonly active: boolean;
}

/** What a step from `before` to `after` wrote: the leaves it changed, a new mask's, part's or spot's making, and what it removed. */
function stepFields(before: Recipe, after: Recipe): Record<string, Json> {
  const was = recipeToPaths(before);
  const now = recipeToPaths(after);
  const out: Record<string, Json> = { ...removedAreaValues(before, after) };
  for (const [path, value] of Object.entries(now)) if (!sameJson(recipeLeafJson(value), was[path] === undefined ? null : recipeLeafJson(was[path]))) out[path] = recipeLeafJson(value);
  for (const path of Object.keys(was)) if (!(path in now) && !(path in out)) out[path] = null;
  for (const area of Object.values(after.areas)) {
    const old = before.areas[area.id];
    if (!old) out[`areas.${area.id}.deleted`] = false;
    for (const c of area.components) if (c.id !== BASE_COMPONENT && !findComponent(old, c.id)) out[`${componentPath(area.id, c.id)}deleted`] = false;
  }
  for (const id of Object.keys(after.spots)) if (!before.spots[id]) out[`spots.${id}.deleted`] = false;
  return out;
}

/**
 * Reset to current values for a history kept as whole recipes: the states
 * from `original` that the kept steps make, each with its label, oldest
 * first; null when nothing would go, or when the kept steps would not end
 * at `current` exactly (then the history is left as it is).
 */
export function compactRecipeStates(original: Recipe, states: readonly RecipeState[], current: Recipe): RecipeState[] | null {
  const steps: PlanStep[] = [];
  let before = original;
  states.forEach((state, i) => {
    steps.push({ id: `step-${i}`, label: state.label, active: state.active, fields: stepFields(before, state.recipe) });
    before = state.recipe;
  });
  const leaves = (recipe: Recipe): Record<string, Json> =>
    Object.fromEntries(Object.entries(recipeToPaths(recipe)).map(([path, value]) => [path, recipeLeafJson(value)]));
  const plan = planCompaction({ original, current, originalPaths: leaves(original), currentPaths: leaves(current), steps });
  if (!plan.removesAny) return null;
  const out: RecipeState[] = [];
  let recipe = original;
  for (const step of plan.steps) {
    recipe = recipeWithChanges(recipe, step.fields);
    out.push({ label: step.label, recipe, active: true });
  }
  return recipeHash(recipe) === recipeHash(current) ? out : null;
}
