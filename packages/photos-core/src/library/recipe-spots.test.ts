import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COPY_GROUPS,
  DEFAULT_RECIPE,
  MAX_SPOTS,
  STROKE_UNIT,
  addSpot,
  groupOfPath,
  isDefaultRecipe,
  liveSpots,
  pickGroups,
  recipeFromPaths,
  recipeHash,
  recipeToPaths,
  recipeWithChanges,
  removeSpot,
  removedAreaValues,
  sanitizeRecipeValues,
  spotPath,
  spotValues,
  type Recipe,
  type SpotFields,
} from './recipe';

const CIRCLE: SpotFields = { mode: 'heal', shape: { kind: 'circle', cx: 0.4, cy: 0.6, r: 0.02 }, dx: 0.05, dy: -0.01, feather: 40, opacity: 100 };
const BRUSHED: SpotFields = {
  mode: 'clone',
  shape: { kind: 'brush', p: [1000, 2000, 1500, 2100, 2200, 2300], r: 0.01 },
  dx: -0.1,
  dy: 0.2,
  feather: 10,
  opacity: 70,
};

function withSpots(...spots: [string, SpotFields][]): Recipe {
  return recipeFromPaths(Object.assign({}, ...spots.map(([id, s]) => spotValues(id, s))));
}

describe('spot fixes in the recipe', () => {
  it('a recipe without spots keeps its hash, and is the default', () => {
    expect(DEFAULT_RECIPE.spots).toEqual({});
    expect(Object.keys(recipeToPaths(DEFAULT_RECIPE)).some((p) => p.startsWith('spots.'))).toBe(false);
    expect(isDefaultRecipe(recipeFromPaths({}))).toBe(true);
  });

  it('reads back a circle and a brushed spot as written', () => {
    const recipe = withSpots(['aaaa00000001', CIRCLE], ['aaaa00000002', BRUSHED]);
    const spots = liveSpots(recipe);
    expect(spots.map((s) => s.id)).toEqual(['aaaa00000001', 'aaaa00000002']);
    expect(spots[0]).toEqual({ id: 'aaaa00000001', ...CIRCLE });
    expect(spots[1]).toEqual({ id: 'aaaa00000002', ...BRUSHED });
    // The brushed shape's points are stored as text, like a brush stroke's.
    expect(typeof (recipeToPaths(recipe)[spotPath('aaaa00000002', 'shape')] as { p: unknown }).p).toBe('string');
    // Written to paths and read back, it is the same.
    expect(liveSpots(recipeFromPaths(recipeToPaths(recipe)))).toEqual(spots);
    expect(isDefaultRecipe(recipe)).toBe(false);
    expect(recipeHash(recipe)).not.toBe(recipeHash(DEFAULT_RECIPE));
  });

  it('clamps what it reads and drops a spot with no shape or source', () => {
    const recipe = recipeFromPaths({
      'spots.a1.shape': { cx: 9, cy: -9, r: 2 },
      'spots.a1.source': { dx: 5, dy: -5 },
      'spots.a1.mode': 'smudge',
      'spots.a1.feather': 400,
      'spots.a1.opacity': -3,
      'spots.b2.shape': { cx: 0.5, cy: 0.5, r: 0.1 },
      'spots.c3.source': { dx: 0, dy: 0 },
      'spots.d4.shape': { p: '!!', r: 0.1 },
      'spots.d4.source': { dx: 0, dy: 0 },
    });
    const spots = liveSpots(recipe);
    expect(spots.map((s) => s.id)).toEqual(['a1']);
    expect(spots[0]).toEqual({ id: 'a1', mode: 'heal', shape: { kind: 'circle', cx: 1.5, cy: -0.5, r: 0.25 }, dx: 1, dy: -1, feather: 100, opacity: 1 });
  });

  it('a tombstone deletes a spot, and a whole-recipe write that leaves one out writes its tombstone', () => {
    const recipe = withSpots(['a1', CIRCLE], ['b2', BRUSHED]);
    const gone = recipeWithChanges(recipe, removeSpot('a1'));
    expect(liveSpots(gone).map((s) => s.id)).toEqual(['b2']);
    expect(removedAreaValues(recipe, gone)).toEqual({ 'spots.a1.deleted': true });
  });

  it('keeps the spots record through a change that does not touch it', () => {
    const recipe = withSpots(['a1', CIRCLE], ['b2', BRUSHED]);
    const next = recipeWithChanges(recipe, { 'tone.exposure': 1 });
    expect(next.spots).toBe(recipe.spots);
    const moved = recipeWithChanges(recipe, { [spotPath('a1', 'source')]: { dx: 0.1, dy: 0.1 } });
    expect(moved.spots).not.toBe(recipe.spots);
    expect(moved.spots['b2']).toBe(recipe.spots['b2']);
    expect(moved.spots['a1']?.shape).toBe(recipe.spots['a1']?.shape);
  });

  it('holds MAX_SPOTS', () => {
    const values: Record<string, unknown> = {};
    for (let i = 0; i < MAX_SPOTS + 3; i++) Object.assign(values, spotValues(`s${String(i).padStart(4, '0')}`, CIRCLE));
    const recipe = recipeFromPaths(values);
    expect(liveSpots(recipe)).toHaveLength(MAX_SPOTS);
    expect(addSpot(recipe, 'zzzz', CIRCLE)).toBeNull();
    expect(addSpot(DEFAULT_RECIPE, 'zzzz', CIRCLE)).not.toBeNull();
  });

  it('refuses an ID too long for the journal', () => {
    expect(() => spotValues('x'.repeat(17), CIRCLE)).toThrow();
  });

  it('is its own Copy edits group, not copied by default', () => {
    expect(groupOfPath('spots.a1.shape')).toBe('spots');
    expect(DEFAULT_COPY_GROUPS).not.toContain('spots');
    const recipe = withSpots(['a1', CIRCLE]);
    const picked = pickGroups(recipe, ['spots']);
    expect(Object.keys(picked).sort()).toEqual(['spots.a1.feather', 'spots.a1.mode', 'spots.a1.opacity', 'spots.a1.shape', 'spots.a1.source']);
    expect(liveSpots(recipeWithChanges(DEFAULT_RECIPE, picked))).toEqual(liveSpots(recipe));
  });

  it('sanitizes spot leaves one by one', () => {
    expect(
      sanitizeRecipeValues({
        'spots.a1.feather': 300,
        'spots.a1.mode': 'blur',
        'spots.a1.source': { dx: 'x' },
        'spots.a1.shape': { p: [1, 2], r: 0.1 },
        'spots.a1.other': 1,
        'spots.a1.deleted': 'yes',
        'spots.b2.shape': { p: 'AA', r: 0.5 },
      }),
    ).toEqual({ 'spots.a1.feather': 100, 'spots.a1.deleted': false, 'spots.b2.shape': { p: 'AA', r: 0.25 } });
  });

  it('keeps brushed points within a stroke’s range', () => {
    const far: SpotFields = { ...BRUSHED, shape: { kind: 'brush', p: [-5 * STROKE_UNIT, 0, 9 * STROKE_UNIT, 1], r: 0.01 } };
    const spot = liveSpots(withSpots(['a1', far]))[0];
    expect(spot?.shape.kind === 'brush' && spot.shape.p).toEqual([-STROKE_UNIT, 0, 2 * STROKE_UNIT, 1]);
  });
});
