import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COPY_GROUPS,
  DEFAULT_RECIPE,
  groupOfPath,
  isDefaultRecipe,
  isGroupDefault,
  pickGroups,
  RECIPE_GROUPS,
  RECIPE_RANGES,
  recipeFromPaths,
  recipeHash,
  recipeToPaths,
  sanitizeRecipeValues,
} from './recipe';

describe('the rest of the recipe', () => {
  it('defaults to no local contrast, no sharpening and no noise reduction', () => {
    expect(DEFAULT_RECIPE.localContrast).toEqual({ large: 0, small: 0, haze: 0 });
    expect(DEFAULT_RECIPE.sharpness).toEqual({ amount: 0, radius: 1, edges: 0 });
    expect(DEFAULT_RECIPE.noise).toEqual({ luminance: 0, color: 0, detail: 50 });
    expect(DEFAULT_RECIPE.framing).toMatchObject({ angle: 0, flipV: false });
    expect(recipeHash(DEFAULT_RECIPE)).toBe('7f20cac1cb53c8fd');
  });

  it('clamps and round-trips', () => {
    const recipe = recipeFromPaths({
      'framing.angle': 60,
      'framing.flipV': true,
      'localContrast.haze': -200,
      'sharpness.amount': 200,
      'sharpness.radius': 0.1,
      'noise.detail': 'lots',
    });
    expect(recipe.framing.angle).toBe(45);
    expect(recipe.framing.flipV).toBe(true);
    expect(recipe.localContrast.haze).toBe(-150);
    expect(recipe.sharpness).toEqual({ amount: 150, radius: 0.5, edges: 0 });
    expect(recipe.noise.detail).toBe(50);
    expect(recipeFromPaths(JSON.parse(JSON.stringify(recipeToPaths(recipe))))).toEqual(recipe);
    expect(RECIPE_RANGES['sharpness.radius']).toEqual({ min: 0.5, max: 3, step: 0.1 });
    expect(isDefaultRecipe(recipe)).toBe(false);
    expect(recipeHash(recipeFromPaths({ 'noise.detail': 51 }))).not.toBe(recipeHash(DEFAULT_RECIPE));
  });
});

describe('recipe groups', () => {
  it('cover every path but pipeline, each in one group', () => {
    for (const path of Object.keys(recipeToPaths(DEFAULT_RECIPE))) {
      if (path === 'pipeline') expect(groupOfPath(path)).toBeNull();
      else expect(groupOfPath(path), path).not.toBeNull();
    }
    expect(groupOfPath('colorByHue.red.hue')).toBe('color');
    expect(groupOfPath('colorGrading.blending')).toBe('colorGrading');
    expect(groupOfPath('noise.color')).toBe('detail');
    expect(RECIPE_GROUPS.map((g) => g.id)).toHaveLength(12);
    expect(DEFAULT_COPY_GROUPS).not.toContain('framing');
    expect(DEFAULT_COPY_GROUPS).not.toContain('areas');
    expect(DEFAULT_COPY_GROUPS).toHaveLength(10);
  });

  it('pick values by group and tell defaults', () => {
    const recipe = recipeFromPaths({ 'tone.exposure': 1, 'framing.crop': { x: 0, y: 0, width: 0.5, height: 0.5 } });
    const tone = pickGroups(recipe, ['tone']);
    expect(Object.keys(tone).every((p) => p.startsWith('tone.'))).toBe(true);
    expect(tone['tone.exposure']).toBe(1);
    expect(pickGroups(recipe, ['framing'])['framing.crop']).toEqual({ x: 0, y: 0, width: 0.5, height: 0.5 });
    expect(isGroupDefault(recipe, 'tone')).toBe(false);
    expect(isGroupDefault(recipe, 'color')).toBe(true);
    expect(isGroupDefault(recipe, 'framing')).toBe(false);
  });

  it('sanitize values: unknown paths dropped, numbers clamped, invalid ones defaulted', () => {
    expect(
      sanitizeRecipeValues({ 'tone.exposure': 9, 'tone.contrast': 'x', 'not.a.path': 1, 'curves.red': [{ x: 0 }] }),
    ).toEqual({
      'tone.exposure': 5,
      'tone.contrast': 0,
      'curves.red': [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    });
    expect(sanitizeRecipeValues({ nope: 1 })).toEqual({});
  });
});

describe('finish', () => {
  it('adds the vignette shape and grain without changing hashes, in the finish group', () => {
    expect(recipeHash(recipeFromPaths({}))).toBe(recipeHash(DEFAULT_RECIPE));
    const shaped = recipeFromPaths({ 'finish.vignetteRoundness': 150, 'finish.grain.amount': 40, 'finish.grain.size': -3 });
    expect(shaped.finish).toMatchObject({ vignetteRoundness: 100, grain: { amount: 40, size: 0, roughness: 50 } });
    expect(recipeHash(shaped)).not.toBe(recipeHash(DEFAULT_RECIPE));
    for (const path of [
      'finish.vignetteSize',
      'finish.vignetteRoundness',
      'finish.vignetteFeather',
      'finish.grain.amount',
      'finish.grain.size',
      'finish.grain.roughness',
    ]) {
      expect(groupOfPath(path)).toBe('finish');
      expect(RECIPE_RANGES[path]).toBeDefined();
    }
    // The defaults reproduce the old vignette's falloff: midpoint 0.85, width 0.7 (engine/core/src/finish.rs).
    expect(0.25 + (0.95 * DEFAULT_RECIPE.finish.vignetteSize) / 100).toBeCloseTo(0.85, 10);
    expect(0.05 + (0.95 * DEFAULT_RECIPE.finish.vignetteFeather) / 100).toBeCloseTo(0.7, 10);
  });
});

describe('lens', () => {
  const LENS_PATHS = ['lens.profile', 'lens.distortion', 'lens.vignetting', 'lens.fringes'];

  it('defaults to the file’s own corrections and no manual ones, without changing hashes', () => {
    expect(DEFAULT_RECIPE.lens).toEqual({ profile: true, distortion: 0, vignetting: 0, fringes: 0 });
    expect(recipeFromPaths({}).lens).toEqual(DEFAULT_RECIPE.lens);
    expect(isDefaultRecipe(recipeFromPaths({ 'lens.profile': true }))).toBe(true);
    expect(recipeHash(recipeFromPaths({ 'lens.profile': true, 'lens.fringes': 0 }))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(isDefaultRecipe(recipeFromPaths({ 'lens.profile': false }))).toBe(false);
    expect(isDefaultRecipe(recipeFromPaths({ 'lens.distortion': 1 }))).toBe(false);
    expect(recipeHash(recipeFromPaths({ 'lens.vignetting': -1 }))).not.toBe(recipeHash(DEFAULT_RECIPE));
  });

  it('round trips through paths, its sliders −100..100 in steps of 1', () => {
    const recipe = recipeFromPaths({ 'lens.profile': false, 'lens.distortion': 25, 'lens.vignetting': -40, 'lens.fringes': 100 });
    expect(recipe.lens).toEqual({ profile: false, distortion: 25, vignetting: -40, fringes: 100 });
    const paths = recipeToPaths(recipe);
    expect(LENS_PATHS.map((p) => paths[p])).toEqual([false, 25, -40, 100]);
    expect(recipeFromPaths(JSON.parse(JSON.stringify(paths)))).toEqual(recipe);
    for (const path of LENS_PATHS.slice(1)) expect(RECIPE_RANGES[path]).toEqual({ min: -100, max: 100, step: 1 });
  });

  it('clamps out-of-range values and defaults wrong-typed ones', () => {
    const clamped = recipeFromPaths({ 'lens.distortion': 250, 'lens.vignetting': -101, 'lens.fringes': Number.NaN });
    expect(clamped.lens).toEqual({ profile: true, distortion: 100, vignetting: -100, fringes: 0 });
    const wrong = recipeFromPaths({ 'lens.profile': 'no', 'lens.distortion': '20', 'lens.vignetting': null, 'lens.fringes': {} });
    expect(wrong.lens).toEqual(DEFAULT_RECIPE.lens);
    expect(recipeFromPaths({ 'lens.profile': 0 }).lens.profile).toBe(true);
    expect(sanitizeRecipeValues({ 'lens.profile': 'off', 'lens.distortion': -300, 'lens.fringes': 'x', 'lens.other': 1 })).toEqual({
      'lens.profile': true,
      'lens.distortion': -100,
      'lens.fringes': 0,
    });
    expect(sanitizeRecipeValues({ 'lens.profile': false })).toEqual({ 'lens.profile': false });
  });

  it('is its own group, copied by default, picked and pasted whole', () => {
    for (const path of LENS_PATHS) expect(groupOfPath(path)).toBe('lens');
    expect(RECIPE_GROUPS.find((g) => g.id === 'lens')?.label).toBe('Lens');
    expect(DEFAULT_COPY_GROUPS).toContain('lens');
    const recipe = recipeFromPaths({ 'lens.profile': false, 'lens.distortion': 12, 'tone.exposure': 1 });
    const picked = pickGroups(recipe, ['lens']);
    expect(picked).toEqual({ 'lens.profile': false, 'lens.distortion': 12, 'lens.vignetting': 0, 'lens.fringes': 0 });
    expect(pickGroups(recipe, DEFAULT_COPY_GROUPS)).toMatchObject(picked);
    expect(isGroupDefault(recipe, 'lens')).toBe(false);
    expect(isGroupDefault(DEFAULT_RECIPE, 'lens')).toBe(true);
    // Pasted onto another photo, as Paste edits applies values.
    const target = recipeFromPaths({ 'lens.fringes': 30, 'tone.contrast': 5 });
    const pasted = recipeFromPaths({ ...recipeToPaths(target), ...sanitizeRecipeValues(picked) });
    expect(pasted.lens).toEqual({ profile: false, distortion: 12, vignetting: 0, fringes: 0 });
    expect(pasted.tone.contrast).toBe(5);
  });
});
