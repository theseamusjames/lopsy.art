import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EFFECTS,
  DEFAULT_RECIPE,
  RECIPE_RANGES,
  areaEffectPaths,
  isRecipePath,
  rangeForPath,
  recipeFromPaths,
  recipeToPaths,
  recipeWithChanges,
  sanitizeRecipeValues,
} from './recipe';
import { LEAVES, MAX_PROFILE_ID_LENGTH, clamp } from './recipe-schema';

describe('the recipe schema', () => {
  it('describes every fixed leaf the default recipe flattens to, and no other', () => {
    const fixed = Object.keys(recipeToPaths(DEFAULT_RECIPE));
    expect(LEAVES.map((e) => e.path)).toEqual(fixed);
    for (const path of fixed) expect(isRecipePath(path), path).toBe(true);
    expect(isRecipePath('tone.exposur')).toBe(false);
  });

  it('gives every numeric leaf a range, and the range is what the parser holds it to', () => {
    for (const { path, leaf } of LEAVES) {
      if (leaf.kind !== 'number' && leaf.kind !== 'photoDefault') continue;
      const range = RECIPE_RANGES[path];
      expect(range, path).toEqual(leaf.range);
      const read = recipeToPaths(recipeFromPaths({ [path]: 1e9 }))[path];
      expect(read, path).toBe(leaf.range.max);
    }
  });

  it('refuses to clamp a path that has no range', () => {
    expect(() => clamp('tone.exposur', 1, 0)).toThrow(/No range/);
    expect(() => clamp('areas.a.fx.tone.exposure', 1, 0)).toThrow(/No range/);
    expect(clamp('areas.a.fx.tone.whites', 400, 0)).toBe(150);
    expect(rangeForPath('framing.crop')).toBeUndefined();
  });

  it("gives an area's own effects exactly the leaves marked for areas", () => {
    const own: Record<string, unknown> = {};
    const walk = (node: unknown, prefix: string) => {
      if (Array.isArray(node) || typeof node !== 'object' || node === null) own[prefix.slice(0, -1)] = node;
      else for (const [key, child] of Object.entries(node)) walk(child, `${prefix}${key}.`);
    };
    walk(DEFAULT_EFFECTS, '');
    expect(Object.keys(own)).toEqual(areaEffectPaths());
    expect(Object.isFrozen(DEFAULT_EFFECTS.tone)).toBe(true);
  });

  it('reads a white balance of As shot with a shift as custom', () => {
    expect(recipeFromPaths({ 'whiteBalance.mode': 'asShot', 'whiteBalance.temperature': 12 }).whiteBalance.mode).toBe('custom');
    expect(recipeFromPaths({ 'whiteBalance.mode': 'asShot', 'whiteBalance.tint': -3 }).whiteBalance.mode).toBe('custom');
    expect(recipeFromPaths({ 'whiteBalance.mode': 'custom' }).whiteBalance.mode).toBe('custom');
    expect(recipeFromPaths({}).whiteBalance.mode).toBe('asShot');
  });

  it('copies a crop and keeps a profile ID of a sane length', () => {
    const crop = { x: 0.1, y: 0.1, width: 0.5, height: 0.5, extra: 'kept out' };
    expect(recipeFromPaths({ 'framing.crop': crop }).framing.crop).toEqual({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 });
    expect(recipeFromPaths({ 'profile.id': 'x'.repeat(MAX_PROFILE_ID_LENGTH + 1) }).profile.id).toBe('standard');
    expect(recipeWithChanges(DEFAULT_RECIPE, { 'profile.id': 'dcp:0123456789abcdef' }).profile.id).toBe('dcp:0123456789abcdef');
  });

  it('sanitizes a fixed leaf alone as the parser reads it, and drops the pipeline and unknown paths', () => {
    expect(sanitizeRecipeValues({ 'tone.exposure': 9, pipeline: 7, 'tone.nonsense': 1, 'framing.rotate': 45 })).toEqual({
      'tone.exposure': 5,
      'framing.rotate': 0,
    });
  });
});
