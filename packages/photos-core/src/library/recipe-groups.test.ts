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
  it("defaults to no local contrast, and to the photo's own sharpening and noise reduction (unset)", () => {
    expect(DEFAULT_RECIPE.localContrast).toEqual({ large: 0, small: 0, haze: 0 });
    expect(DEFAULT_RECIPE.sharpness).toEqual({ amount: null, radius: 1, edges: null });
    expect(DEFAULT_RECIPE.noise).toEqual({ luminance: null, color: null, detail: 50 });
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
    expect(recipe.sharpness).toEqual({ amount: 150, radius: 0.5, edges: null });
    expect(recipe.noise.detail).toBe(50);
    expect(recipeFromPaths(JSON.parse(JSON.stringify(recipeToPaths(recipe))))).toEqual(recipe);
    expect(RECIPE_RANGES['sharpness.radius']).toEqual({ min: 0.5, max: 3, step: 0.1 });
    expect(isDefaultRecipe(recipe)).toBe(false);
    expect(recipeHash(recipeFromPaths({ 'noise.detail': 51 }))).not.toBe(recipeHash(DEFAULT_RECIPE));
  });
});

describe("sharpening and noise reduction left to the photo's default", () => {
  const FOUR = ['sharpness.amount', 'sharpness.edges', 'noise.luminance', 'noise.color'];

  it('read a missing, null or broken value as unset, and clamp a number, 0 included', () => {
    const read = recipeFromPaths({ 'sharpness.amount': null, 'sharpness.edges': 'x', 'noise.luminance': Number.NaN });
    expect(read.sharpness).toEqual({ amount: null, radius: 1, edges: null });
    expect(read.noise).toEqual({ luminance: null, color: null, detail: 50 });
    const set = recipeFromPaths({ 'sharpness.amount': 0, 'sharpness.edges': 400, 'noise.luminance': -5, 'noise.color': 30 });
    expect(set.sharpness).toEqual({ amount: 0, radius: 1, edges: 150 });
    expect(set.noise).toEqual({ luminance: 0, color: 30, detail: 50 });
  });

  it('carry null through paths, JSON, pickGroups and sanitizeRecipeValues', () => {
    const recipe = recipeFromPaths({ 'sharpness.amount': 0, 'noise.color': 30, 'tone.exposure': 1 });
    const paths = recipeToPaths(recipe);
    expect(FOUR.map((p) => paths[p])).toEqual([0, null, null, 30]);
    expect(recipeFromPaths(JSON.parse(JSON.stringify(paths)))).toEqual(recipe);
    const detail = pickGroups(recipe, ['detail']);
    expect(detail).toEqual({
      'sharpness.amount': 0,
      'sharpness.radius': 1,
      'sharpness.edges': null,
      'noise.luminance': null,
      'noise.color': 30,
      'noise.detail': 50,
    });
    expect(sanitizeRecipeValues(detail)).toEqual(detail);
    expect(sanitizeRecipeValues({ 'sharpness.amount': null, 'noise.color': 'x', 'noise.luminance': 500 })).toEqual({
      'sharpness.amount': null,
      'noise.color': null,
      'noise.luminance': 150,
    });
  });

  it('count as default only while unset, and keep the default hash', () => {
    expect(isGroupDefault(DEFAULT_RECIPE, 'detail')).toBe(true);
    expect(isDefaultRecipe(recipeFromPaths({ 'sharpness.amount': null }))).toBe(true);
    expect(recipeHash(recipeFromPaths({ 'noise.color': null }))).toBe('7f20cac1cb53c8fd');
    // An explicit 0 is a value of its own.
    expect(isGroupDefault(recipeFromPaths({ 'sharpness.amount': 0 }), 'detail')).toBe(false);
    expect(isDefaultRecipe(recipeFromPaths({ 'sharpness.amount': 0 }))).toBe(false);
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
    expect(RECIPE_GROUPS.map((g) => g.id)).toHaveLength(14);
    expect(DEFAULT_COPY_GROUPS).not.toContain('framing');
    expect(DEFAULT_COPY_GROUPS).not.toContain('areas');
    expect(DEFAULT_COPY_GROUPS).not.toContain('spots');
    expect(DEFAULT_COPY_GROUPS).toHaveLength(11);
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

  it('defaults to the file’s own choice and no manual corrections, without changing hashes', () => {
    expect(DEFAULT_RECIPE.lens).toEqual({ profile: null, distortion: 0, vignetting: 0, fringes: 0 });
    expect(recipeFromPaths({}).lens).toEqual(DEFAULT_RECIPE.lens);
    expect(isDefaultRecipe(recipeFromPaths({ 'lens.profile': null }))).toBe(true);
    expect(recipeHash(recipeFromPaths({ 'lens.profile': null, 'lens.fringes': 0 }))).toBe(recipeHash(DEFAULT_RECIPE));
    // Set either way, the switch is an edit: a file whose data opens off renders differently with it on.
    expect(isDefaultRecipe(recipeFromPaths({ 'lens.profile': true }))).toBe(false);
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
    expect(clamped.lens).toEqual({ profile: null, distortion: 100, vignetting: -100, fringes: 0 });
    const wrong = recipeFromPaths({ 'lens.profile': 'no', 'lens.distortion': '20', 'lens.vignetting': null, 'lens.fringes': {} });
    expect(wrong.lens).toEqual(DEFAULT_RECIPE.lens);
    expect(recipeFromPaths({ 'lens.profile': 0 }).lens.profile).toBe(null);
    expect(sanitizeRecipeValues({ 'lens.profile': 'off', 'lens.distortion': -300, 'lens.fringes': 'x', 'lens.other': 1 })).toEqual({
      'lens.profile': null,
      'lens.distortion': -100,
      'lens.fringes': 0,
    });
    expect(sanitizeRecipeValues({ 'lens.profile': false })).toEqual({ 'lens.profile': false });
    expect(sanitizeRecipeValues({ 'lens.profile': true })).toEqual({ 'lens.profile': true });
    expect(sanitizeRecipeValues({ 'lens.profile': null })).toEqual({ 'lens.profile': null });
  });

  it('is its own group, copied by default, picked and pasted whole', () => {
    for (const path of LENS_PATHS) expect(groupOfPath(path)).toBe('lens');
    expect(RECIPE_GROUPS.find((g) => g.id === 'lens')?.label).toBe('Lens');
    expect(DEFAULT_COPY_GROUPS).toContain('lens');
    const recipe = recipeFromPaths({ 'lens.profile': false, 'lens.distortion': 12, 'tone.exposure': 1 });
    const picked = pickGroups(recipe, ['lens']);
    expect(picked).toMatchObject({ 'lens.profile': false, 'lens.distortion': 12, 'lens.vignetting': 0, 'lens.fringes': 0 });
    // Defringe is part of the Lens group (recipe-defringe.test.ts).
    expect(Object.keys(picked).filter((p) => !p.startsWith('lens.') && !p.startsWith('defringe.'))).toEqual([]);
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

describe('perspective', () => {
  const PERSPECTIVE_PATHS = ['framing.perspective.vertical', 'framing.perspective.horizontal', 'framing.perspective.focal'];

  it('defaults to none at 28 mm, without changing hashes', () => {
    expect(DEFAULT_RECIPE.framing.perspective).toEqual({ vertical: 0, horizontal: 0, focal: 28 });
    expect(recipeFromPaths({}).framing.perspective).toEqual(DEFAULT_RECIPE.framing.perspective);
    // Pinned from before the perspective was added: a recipe stored without it keeps its hash and its previews.
    const before: [Record<string, unknown>, string][] = [
      [{}, '7f20cac1cb53c8fd'],
      [{ 'tone.exposure': 1, 'tone.contrast': 20, 'framing.crop': { x: 0.1, y: 0.2, width: 0.5, height: 0.6 } }, 'e3517525e5d59f8b'],
      [{ 'framing.rotate': 90, 'framing.flipH': true, 'framing.flipV': true, 'framing.angle': 3.5 }, '07c2d717aa85ad11'],
      [{ 'lens.distortion': 12, 'lens.profile': false, 'curves.red': [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }] }, '27ebc8c5887605f7'],
      [
        {
          'areas.a1.kind': 'radial',
          'areas.a1.geometry': { cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.3, angle: 0, feather: 50 },
          'areas.a1.adjustments.exposure': 0.5,
          'areas.a1.fx.tone.whites': 10,
        },
        '1ad0e3cc029eca4c',
      ],
    ];
    for (const [paths, hash] of before) {
      expect(recipeHash(recipeFromPaths(paths))).toBe(hash);
      // Written out at its defaults, the perspective still counts for nothing.
      expect(recipeHash(recipeFromPaths({ ...paths, 'framing.perspective.vertical': 0, 'framing.perspective.focal': 28 }))).toBe(hash);
    }
    expect(isDefaultRecipe(recipeFromPaths({ 'framing.perspective.vertical': 0.1 }))).toBe(false);
    expect(isDefaultRecipe(recipeFromPaths({ 'framing.perspective.horizontal': -5 }))).toBe(false);
    expect(recipeHash(recipeFromPaths({ 'framing.perspective.focal': 50 }))).not.toBe(recipeHash(DEFAULT_RECIPE));
  });

  it('round trips through paths, with its ranges', () => {
    const recipe = recipeFromPaths({ 'framing.perspective.vertical': 32.5, 'framing.perspective.horizontal': -12.3, 'framing.perspective.focal': 50 });
    expect(recipe.framing.perspective).toEqual({ vertical: 32.5, horizontal: -12.3, focal: 50 });
    const paths = recipeToPaths(recipe);
    expect(PERSPECTIVE_PATHS.map((p) => paths[p])).toEqual([32.5, -12.3, 50]);
    expect(recipeFromPaths(JSON.parse(JSON.stringify(paths)))).toEqual(recipe);
    expect(RECIPE_RANGES['framing.perspective.vertical']).toEqual({ min: -100, max: 100, step: 0.1 });
    expect(RECIPE_RANGES['framing.perspective.horizontal']).toEqual({ min: -100, max: 100, step: 0.1 });
    expect(RECIPE_RANGES['framing.perspective.focal']).toEqual({ min: 14, max: 200, step: 1 });
  });

  it('clamps out-of-range values and defaults wrong-typed ones', () => {
    const clamped = recipeFromPaths({ 'framing.perspective.vertical': 250, 'framing.perspective.horizontal': -101, 'framing.perspective.focal': 8 });
    expect(clamped.framing.perspective).toEqual({ vertical: 100, horizontal: -100, focal: 14 });
    expect(recipeFromPaths({ 'framing.perspective.focal': 600 }).framing.perspective.focal).toBe(200);
    const wrong = recipeFromPaths({ 'framing.perspective.vertical': '20', 'framing.perspective.horizontal': Number.NaN, 'framing.perspective.focal': null });
    expect(wrong.framing.perspective).toEqual(DEFAULT_RECIPE.framing.perspective);
    // The whole group as one object is not a leaf: it reads as the defaults.
    expect(recipeFromPaths({ 'framing.perspective': { vertical: 10, horizontal: 0, focal: 28 } }).framing.perspective).toEqual(DEFAULT_RECIPE.framing.perspective);
    expect(sanitizeRecipeValues({ 'framing.perspective.vertical': -300, 'framing.perspective.focal': 'wide' })).toEqual({
      'framing.perspective.vertical': -100,
      'framing.perspective.focal': 28,
    });
  });

  it('belongs to Framing: left out of Copy edits by default, picked and pasted with the rest of it', () => {
    for (const path of PERSPECTIVE_PATHS) expect(groupOfPath(path)).toBe('framing');
    const recipe = recipeFromPaths({ 'framing.perspective.vertical': 18, 'framing.angle': 2, 'tone.exposure': 1 });
    expect(Object.keys(pickGroups(recipe, DEFAULT_COPY_GROUPS)).filter((p) => p.startsWith('framing.'))).toEqual([]);
    const picked = pickGroups(recipe, ['framing']);
    expect(picked).toMatchObject({ 'framing.perspective.vertical': 18, 'framing.perspective.horizontal': 0, 'framing.perspective.focal': 28, 'framing.angle': 2 });
    expect(isGroupDefault(recipe, 'framing')).toBe(false);
    expect(isGroupDefault(recipeFromPaths({ 'framing.perspective.focal': 35 }), 'framing')).toBe(false);
    const target = recipeFromPaths({ 'framing.perspective.horizontal': 30, 'tone.contrast': 5 });
    const pasted = recipeFromPaths({ ...recipeToPaths(target), ...sanitizeRecipeValues(picked) });
    expect(pasted.framing.perspective).toEqual({ vertical: 18, horizontal: 0, focal: 28 });
    expect(pasted.tone.contrast).toBe(5);
  });
});
