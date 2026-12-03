import { describe, expect, it } from 'vitest';
import { newId } from './ids';
import {
  addArea,
  addComponent,
  areaEffectPath,
  areaEffectPaths,
  BASE_COMPONENT,
  COLOR_CURVES,
  COMPONENT_KINDS,
  componentPath,
  DEFAULT_EFFECTS,
  DEFAULT_RECIPE,
  duplicateArea,
  isDefaultEffects,
  liveAreas,
  MASK_OPS,
  RECIPE_RANGES,
  recipeFromPaths,
  recipeHash,
  recipeToPaths,
  recipeWithChanges,
  removeArea,
  removeComponent,
  strokeValues,
  STROKE_UNIT,
  type Area,
  type Recipe,
  type RecipePath,
} from './recipe';

/** A sequence of numbers in 0..1 from a seed (mulberry32): the same edits on every run. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;

/** One area ID per number, the same each time it is asked for (an ID's time is its place). */
const ids = new Map<number, string>();
const areaId = (n: number): string => {
  const known = ids.get(n);
  if (known) return known;
  const id = newId(Date.UTC(2026, 0, 1) + n * 1000);
  ids.set(n, id);
  return id;
};

const pick = <T,>(next: Random, list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;

/** The value at a dotted path of a recipe or an area's effects. */
function valueAt(values: object | undefined, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], values);
}

/** What the plain read gives: the recipe flattened, the changes over it, read back. */
function plain(recipe: Recipe, changes: Readonly<Record<string, unknown>>): Recipe {
  return recipeFromPaths({ ...recipeToPaths(recipe), ...changes });
}

const TOP_PATHS = Object.keys(RECIPE_RANGES).filter((path) => !path.startsWith('areas.'));
const AREA_FIELDS = ['amount', 'invert', 'name', 'adjustments.exposure', 'adjustments.contrast', 'adjustments.saturation', 'adjustments.tint'];

/** A value of any kind a stored leaf may hold: in range, out of range, of the wrong type, missing. */
function anyValue(next: Random): unknown {
  const r = next();
  if (r < 0.35) return Math.round((next() * 400 - 200) * 100) / 100;
  if (r < 0.45) return 0;
  if (r < 0.5) return -0;
  if (r < 0.55) return null;
  if (r < 0.6) return 'junk';
  if (r < 0.65) return true;
  if (r < 0.7) return Number.NaN;
  if (r < 0.75) return { x: 1 };
  if (r < 0.8) return 'x'.repeat(130);
  return Math.round(next() * 100);
}

function anyCurve(next: Random): unknown {
  const r = next();
  if (r < 0.3)
    return [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
  if (r < 0.7)
    return [
      { x: 0, y: Math.round(next() * 20) / 100 },
      { x: 0.5, y: Math.round(next() * 100) / 100 },
      { x: 1, y: 1 },
    ];
  if (r < 0.85) return [{ x: 0.5, y: 0.5 }];
  return null;
}

/** A colour curve: neutral, a bump that a hue curve wraps, a line saturation by lightness takes, or junk. */
function anyColorCurve(next: Random): unknown {
  const r = next();
  if (r < 0.25) return [];
  if (r < 0.55) return [{ x: 0.1, y: 0.5 }, { x: 0.3, y: Math.round(next() * 100) / 100 }, { x: 0.95, y: 0.5 }];
  if (r < 0.8) return [{ x: 0, y: Math.round(next() * 100) / 100 }, { x: 1, y: 0.5 }];
  if (r < 0.9) return [{ x: 0.5, y: 0.5 }];
  return 'junk';
}

function anyGeometry(next: Random): unknown {
  const r = next();
  if (r < 0.4) return { x0: next(), y0: next(), x1: next() * 3 - 1, y1: next() * 3 - 1 };
  if (r < 0.75) return { cx: next(), cy: next(), rx: next() * 5, ry: next(), angle: next() * 400 - 200, feather: next() * 120 };
  if (r < 0.85) return { x0: 0.5, y0: 0.5, x1: 0.5, y1: 0.5 };
  return anyValue(next);
}

function anyRange(next: Random): unknown {
  const r = next();
  if (r < 0.45) return { lo: next() * 120, hi: next() * 100, soft: next() * 100 };
  if (r < 0.9) return { hue: next() * 360, chroma: next() * 120, range: next() * 100, soft: next() * 100 };
  return anyValue(next);
}

function anyStroke(next: Random): { p: number[]; s: number; f: number; w: number; e: boolean } {
  const n = 1 + Math.floor(next() * 12);
  const p: number[] = [];
  for (let i = 0; i < n; i++) p.push(Math.round(next() * STROKE_UNIT), Math.round(next() * STROKE_UNIT));
  return { p, s: 0.001 + next() * 0.1, f: Math.round(next() * 100), w: 1 + Math.round(next() * 99), e: next() < 0.2 };
}

let idTime = Date.UTC(2026, 10, 1);
let shortCount = 0;
const nextAreaId = (): string => newId((idTime += 1000));
const nextShortId = (): string => `s${(shortCount++).toString(36).padStart(6, '0')}`;

/** The component IDs of an area: its base, and every part ID its leaves name (live or not). */
function componentIds(recipe: Recipe, areaId: string, changes: Readonly<Record<string, unknown>>): string[] {
  const ids = new Set<string>([BASE_COMPONENT]);
  for (const path of [...Object.keys(recipeToPaths(recipe)), ...Object.keys(changes)]) {
    const m = new RegExp(`^areas\\.${areaId}\\.parts\\.([^.]+)\\.`).exec(path);
    if (m?.[1]) ids.add(m[1]);
  }
  return [...ids];
}

/** Stroke leaves the recipe holds for a component, by path. */
function strokePaths(recipe: Recipe, areaId: string, componentId: string): string[] {
  const prefix = `${componentPath(areaId, componentId)}strokes.`;
  return Object.keys(recipeToPaths(recipe)).filter((path) => path.startsWith(prefix));
}

/** One edit, of any kind a leaf can have: what a draft, a commit, an undo or a merge brings. */
function randomEdit(next: Random, recipe: Recipe): Record<string, unknown> {
  const areas = liveAreas(recipe);
  const area = areas.length > 0 ? pick(next, areas) : undefined;
  const r = next();
  if (!area || r < 0.08) {
    const made = addArea(recipe, pick(next, COMPONENT_KINDS), nextAreaId(), next() < 0.5 ? 'Sky' : '');
    return made ? made.values : { 'tone.exposure': anyValue(next) };
  }
  const id = area.id;
  if (r < 0.2) return { [pick(next, TOP_PATHS)]: anyValue(next) };
  if (r < 0.23) return { [`curves.${pick(next, ['luminance', 'red', 'green', 'blue'])}`]: anyCurve(next) };
  if (r < 0.25) return { [`colorCurves.${pick(next, COLOR_CURVES)}`]: anyColorCurve(next) };
  if (r < 0.33) return { [`areas.${id}.${pick(next, AREA_FIELDS)}`]: anyValue(next) };
  if (r < 0.43) {
    const effect = pick(next, areaEffectPaths());
    const value = effect.startsWith('curves.') ? anyCurve(next) : effect.startsWith('colorCurves.') ? anyColorCurve(next) : anyValue(next);
    return { [areaEffectPath(id, effect)]: value };
  }
  const component = pick(next, componentIds(recipe, id, {}));
  const prefix = componentPath(id, component);
  if (r < 0.5) return { [`${prefix}geometry`]: anyGeometry(next) };
  if (r < 0.56) return { [`${prefix}range`]: anyRange(next) };
  if (r < 0.66) return strokeValues(id, component, nextShortId(), anyStroke(next));
  if (r < 0.7) {
    const strokes = strokePaths(recipe, id, component);
    if (strokes.length === 0) return { [`${prefix}strokes.${nextShortId()}`]: anyValue(next) };
    const path = pick(next, strokes);
    // A stroke replaced (grown while painted), removed, or broken.
    if (next() < 0.4) return { [path]: strokeValues(id, component, 'x', anyStroke(next))[`${prefix}strokes.x`] };
    return { [path]: next() < 0.6 ? null : anyValue(next) };
  }
  if (r < 0.76) return { [`${prefix}kind`]: pick(next, [...COMPONENT_KINDS, 'none', 'junk']) };
  if (r < 0.8) return component === BASE_COMPONENT ? { [`${prefix}invert`]: next() < 0.5 } : { [`${prefix}op`]: pick(next, [...MASK_OPS, 'junk']) };
  if (r < 0.86) {
    const made = addComponent(recipe, id, pick(next, COMPONENT_KINDS), nextShortId(), pick(next, MASK_OPS));
    return made ? made.values : { [`areas.${id}.amount`]: anyValue(next) };
  }
  if (r < 0.9) return removeComponent(recipe, id, component);
  if (r < 0.92) return { [`${componentPath(id, component)}deleted`]: next() < 0.7 };
  if (r < 0.95) {
    const copy = duplicateArea(recipe, id, nextAreaId());
    return copy ? copy.values : removeArea(id);
  }
  if (r < 0.98) return removeArea(id);
  // Several at once: an area brought back and another leaf.
  return { [`areas.${id}.deleted`]: false, [pick(next, TOP_PATHS)]: anyValue(next) };
}

describe('recipeToPaths', () => {
  it('flattens a recipe once: the same frozen record for the same recipe, equal to a fresh flatten', () => {
    const recipe = plain(DEFAULT_RECIPE, { ...addArea(DEFAULT_RECIPE, 'brush', areaId(1))?.values, 'tone.exposure': 0.5 });
    const paths = recipeToPaths(recipe);
    expect(recipeToPaths(recipe)).toBe(paths);
    expect(Object.isFrozen(paths)).toBe(true);
    expect(() => {
      (paths as Record<string, unknown>)['tone.exposure'] = 1;
    }).toThrow(TypeError);
    // A copy of the recipe is another object, flattened on its own: to the same leaves.
    const copy = structuredClone(recipe);
    expect(recipeToPaths(copy)).not.toBe(paths);
    expect(recipeToPaths(copy)).toEqual(paths);
  });

  it('lists the live areas once per areas record, frozen', () => {
    const recipe = plain(DEFAULT_RECIPE, { ...addArea(DEFAULT_RECIPE, 'radial', areaId(2))?.values, ...addArea(DEFAULT_RECIPE, 'linear', areaId(3))?.values });
    const areas = liveAreas(recipe);
    expect(areas.map((a) => a.id)).toEqual([areaId(2), areaId(3)]);
    expect(liveAreas(recipe)).toBe(areas);
    expect(liveAreas(recipeWithChanges(recipe, { 'tone.exposure': 1 }))).toBe(areas);
    expect(Object.isFrozen(areas)).toBe(true);
  });
});

describe("an area's own effects", () => {
  const id = areaId(10);
  const made = addArea(DEFAULT_RECIPE, 'radial', id);
  if (!made) throw new Error('no area');

  it('are one shared value for every area that has none, what no leaves read as', () => {
    const second = addArea(DEFAULT_RECIPE, 'brush', areaId(11));
    const recipe = plain(DEFAULT_RECIPE, { ...made.values, ...second?.values });
    const [a, b] = liveAreas(recipe);
    expect(a?.effects).toBe(b?.effects);
    expect(a?.effects).toBe(DEFAULT_EFFECTS);
    expect(isDefaultEffects(DEFAULT_EFFECTS)).toBe(true);
    expect(Object.isFrozen(a?.effects)).toBe(true);
    expect(Object.isFrozen(a?.effects.tone)).toBe(true);
  });

  it('read every leaf as the plain read does: defaults, nulls, junk and the identity curve share it; anything else is read', () => {
    const shared = liveAreas(plain(DEFAULT_RECIPE, made.values))[0]?.effects;
    const cases: [RecipePath, unknown, boolean][] = [
      ['tone.whites', 0, true],
      ['tone.whites', null, true],
      ['tone.whites', 'junk', true],
      ['tone.whites', Number.NaN, true],
      ['tone.whites', 12, false],
      ['tone.whites', -0, false],
      ['tone.blacks', 1000, false],
      ['colorGrading.blending', 50, true],
      ['colorGrading.blending', 49, false],
      ['sharpness.radius', 1, true],
      ['sharpness.radius', 0.1, false],
      ['finish.vignetteSize', DEFAULT_RECIPE.finish.vignetteSize, true],
      ['noise.detail', 50, true],
      ['curves.red', [{ x: 0, y: 0 }, { x: 1, y: 1 }], true],
      ['curves.red', [{ x: 0.5, y: 0.5 }], true],
      ['curves.red', 'junk', true],
      ['curves.red', [{ x: 0, y: 0.1 }, { x: 1, y: 1 }], false],
      ['colorCurves.hueByHue', [], true],
      ['colorCurves.hueByHue', [{ x: 0.2, y: 0.5 }], true],
      ['colorCurves.hueByHue', [{ x: 0.2, y: 0.7 }], false],
      ['colorCurves.saturationByLightness', [{ x: 0.2, y: 0.7 }], true],
    ];
    for (const [effect, value, isShared] of cases) {
      const area = liveAreas(plain(DEFAULT_RECIPE, { ...made.values, [areaEffectPath(id, effect)]: value }))[0];
      expect(valueAt(area?.effects, effect), `${effect} = ${String(value)}`).toEqual(valueAt(recipeFromPaths({ [effect]: value }), effect));
      expect(area?.effects === shared, `${effect} = ${String(value)} shares the default`).toBe(isShared);
    }
  });
});

describe('recipeWithChanges', () => {
  it('reads what the plain read does, over random edits of every kind of leaf', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const next = seeded(seed);
      let recipe: Recipe = DEFAULT_RECIPE;
      for (let step = 0; step < 150; step++) {
        const count = next() < 0.8 ? 1 : 2 + Math.floor(next() * 3);
        let changes: Record<string, unknown> = {};
        for (let i = 0; i < count; i++) changes = { ...changes, ...randomEdit(next, recipe) };
        const reused = recipeWithChanges(recipe, changes);
        const expected = plain(recipe, changes);
        expect(reused, `seed ${seed} step ${step}: ${JSON.stringify(changes).slice(0, 300)}`).toEqual(expected);
        expect(recipeToPaths(reused)).toEqual(recipeToPaths(expected));
        expect(recipeHash(reused)).toBe(recipeHash(expected));
        // Each area no change names is the one it was.
        const named = new Set(Object.keys(changes).flatMap((path) => /^areas\.([^.]+)\./.exec(path)?.[1] ?? []));
        for (const area of liveAreas(reused)) {
          const before = recipe.areas[area.id];
          if (before && !named.has(area.id)) expect(area, `seed ${seed} step ${step}: area ${area.id} is kept`).toBe(before);
        }
        // The next edit starts from the reused recipe, as the Edit view's next draft does; every few, from the plain one.
        recipe = next() < 0.8 ? reused : expected;
      }
      expect(liveAreas(recipe).length, `seed ${seed} made areas`).toBeGreaterThan(0);
    }
    // 1,800 edits, each read twice and compared whole: seconds on a slow runner.
  }, 60_000);

  it('keeps every area and the record itself for an edit that names no area, and only the others for one that does', () => {
    const first = addArea(DEFAULT_RECIPE, 'brush', areaId(20));
    const second = addArea(DEFAULT_RECIPE, 'color', areaId(21));
    const recipe = plain(DEFAULT_RECIPE, { ...first?.values, ...second?.values, ...strokeValues(areaId(20), BASE_COMPONENT, 'a1', { p: [1, 2, 3, 4], s: 0.01, f: 50, w: 80, e: false }) });
    const slid = recipeWithChanges(recipe, { 'tone.exposure': 0.4 });
    expect(slid.tone.exposure).toBe(0.4);
    expect(slid.areas).toBe(recipe.areas);
    expect(liveAreas(slid)).toBe(liveAreas(recipe));
    const painted = recipeWithChanges(recipe, strokeValues(areaId(20), BASE_COMPONENT, 'a2', { p: [5, 6], s: 0.02, f: 10, w: 90, e: true }));
    expect(painted.areas).not.toBe(recipe.areas);
    expect(painted.areas[areaId(21)]).toBe(recipe.areas[areaId(21)]);
    expect(painted.areas[areaId(20)]).not.toBe(recipe.areas[areaId(20)]);
    // The stroke that was there stays the same object too.
    const strokesOf = (r: Recipe) => {
      const c = r.areas[areaId(20)]?.components[0];
      return c?.kind === 'brush' ? c.strokes : [];
    };
    expect(strokesOf(painted)[0]).toBe(strokesOf(recipe)[0]);
    expect(strokesOf(painted)).toHaveLength(2);
  });

  it('reads again an area it did not read itself, and drops one a new older area pushes past MAX_AREAS', () => {
    const made = addArea(DEFAULT_RECIPE, 'radial', areaId(30));
    const recipe = plain(DEFAULT_RECIPE, made?.values ?? {});
    const area = recipe.areas[areaId(30)] as Area;
    // Made by hand, out of its ranges: not something a read made, so it is read from its leaves.
    const byHand = { ...recipe, areas: { [area.id]: { ...area, amount: 150, name: 'n'.repeat(150) } } } as Recipe;
    const read = recipeWithChanges(byHand, { 'tone.contrast': 10 });
    expect(read).toEqual(plain(byHand, { 'tone.contrast': 10 }));
    expect(read.areas[area.id]?.amount).toBe(100);

    let full: Recipe = DEFAULT_RECIPE;
    for (let i = 0; i < 8; i++) full = recipeWithChanges(full, addArea(full, 'linear', areaId(100 + i))?.values ?? {});
    expect(liveAreas(full)).toHaveLength(8);
    // An area whose ID is older than all of them, as a merge can bring.
    const older = addArea(DEFAULT_RECIPE, 'brush', areaId(50));
    const merged = recipeWithChanges(full, older?.values ?? {});
    expect(merged).toEqual(plain(full, older?.values ?? {}));
    expect(liveAreas(merged).map((a) => a.id)).toEqual([areaId(50), ...liveAreas(full).slice(0, 7).map((a) => a.id)]);
  });
});
