import { describe, expect, it } from 'vitest';
import { detailOf } from '@lopsy/photos-core/library/detail-defaults';
import { DEFAULT_RECIPE, recipeFromPaths, type RecipeFields } from '@lopsy/photos-core/library/recipe';
import { defringeValues, detailKey, detailValues, localContrastValues } from './detail-controls';

const JPEG = { format: 'jpeg', iso: null } as const;

describe('detailValues', () => {
  it('is off for a photo that is not RAW, and packs seven floats', () => {
    expect(detailValues(detailOf(DEFAULT_RECIPE, JPEG), 1)).toBeNull();
    const r: RecipeFields = { ...DEFAULT_RECIPE, sharpness: { amount: 60, radius: 1.2, edges: 30 }, noise: { luminance: 10, color: 25, detail: 50 } };
    expect(Array.from(detailValues(detailOf(r, JPEG), 0.5) ?? []).map((v) => Math.round(v * 100) / 100)).toEqual([60, 1.2, 30, 10, 25, 50, 0.5]);
  });

  it('runs for noise reduction alone', () => {
    const r = recipeFromPaths({ 'sharpness.amount': 0, 'noise.color': 20 });
    expect(detailValues(detailOf(r, JPEG), 1)).not.toBeNull();
  });

  it("gives an untouched RAW at ISO 3200 that ISO's defaults", () => {
    const facts = { format: 'dng', iso: 3200 } as const;
    expect(Array.from(detailValues(detailOf(DEFAULT_RECIPE, facts), 1) ?? [])).toEqual([35, 1, 30, 15, 40, 50, 1]);
    // An explicit 0 on that RAW turns its sharpening off and keeps the rest.
    const off = recipeFromPaths({ 'sharpness.amount': 0 });
    expect(Array.from(detailValues(detailOf(off, facts), 1) ?? [])).toEqual([0, 1, 30, 15, 40, 50, 1]);
    // An area's own effects (no photo facts) left unset are none.
    expect(detailValues(detailOf(DEFAULT_RECIPE, null), 1)).toBeNull();
  });
});

describe('localContrastValues', () => {
  it('is off by default and packs four floats', () => {
    expect(localContrastValues(DEFAULT_RECIPE, 1)).toBeNull();
    const r: RecipeFields = { ...DEFAULT_RECIPE, localContrast: { large: 20, small: -10, haze: 35 } };
    expect(Array.from(localContrastValues(r, 1) ?? [])).toEqual([20, -10, 35, 1]);
    const d = detailOf(DEFAULT_RECIPE, JPEG);
    expect(detailKey(d, r, 1)).not.toBe(detailKey(d, DEFAULT_RECIPE, 1));
  });

  it("keys the photo's resolved detail, so the same recipe on another ISO is sent again", () => {
    const r = DEFAULT_RECIPE;
    expect(detailKey(detailOf(DEFAULT_RECIPE, { format: 'raf', iso: 400 }), r, 1)).not.toBe(detailKey(detailOf(DEFAULT_RECIPE, { format: 'raf', iso: 6400 }), r, 1));
  });
});

describe('defringeValues', () => {
  it('is off with both amounts at 0, and packs seven floats with the pixel scale', () => {
    expect(defringeValues(DEFAULT_RECIPE, 1)).toBeNull();
    const hues: RecipeFields = { ...DEFAULT_RECIPE, defringe: { ...DEFAULT_RECIPE.defringe, purpleHue: 290 } };
    expect(defringeValues(hues, 1)).toBeNull();
    const r: RecipeFields = { ...DEFAULT_RECIPE, defringe: { purple: 60, purpleHue: 300, purpleWidth: 40, green: 0, greenHue: 150, greenWidth: 50 } };
    expect(Array.from(defringeValues(r, 0.5) ?? [])).toEqual([60, 300, 40, 0, 150, 50, 0.5]);
    const d = detailOf(DEFAULT_RECIPE, JPEG);
    expect(detailKey(d, r, 1)).not.toBe(detailKey(d, DEFAULT_RECIPE, 1));
  });
});
