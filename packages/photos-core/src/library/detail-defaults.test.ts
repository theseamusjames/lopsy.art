import { describe, expect, it } from 'vitest';
import { RAW_DETAIL_DEFAULTS, detailDefaults, detailOf, isRawFormat, photoFacts, type PhotoFacts } from './detail-defaults';
import { DEFAULT_RECIPE, recipeFromPaths } from './recipe';
import type { Asset } from './types';

const raw = (iso: number | null): PhotoFacts => ({ format: 'raf', iso });
const NONE = { sharpen: 0, edges: 0, noise: 0, colorNoise: 0 };

describe('detailDefaults', () => {
  it("is each row of the table at that row's ISO", () => {
    for (const { iso, ...values } of RAW_DETAIL_DEFAULTS) expect(detailDefaults(raw(iso)), `ISO ${iso}`).toEqual(values);
    expect(detailDefaults(raw(3200))).toEqual({ sharpen: 35, edges: 30, noise: 15, colorNoise: 40 });
  });

  it('interpolates in stops between rows, rounded to whole numbers', () => {
    // 1131 is half a stop above 800 (log2(1131 / 800) ≈ 0.4995).
    expect(detailDefaults(raw(1131))).toEqual({ sharpen: 40, edges: 15, noise: 5, colorNoise: 32 });
    // A quarter of a stop past 6400 toward 12800.
    expect(detailDefaults(raw(6400 * 2 ** 0.25))).toEqual({ sharpen: 34, edges: 43, noise: 21, colorNoise: 46 });
  });

  it('holds the first row below ISO 400 and the last above 25600', () => {
    expect(detailDefaults(raw(100))).toEqual(detailDefaults(raw(400)));
    expect(detailDefaults(raw(51200))).toEqual({ sharpen: 30, edges: 60, noise: 30, colorNoise: 60 });
  });

  it('takes an unknown ISO as 400', () => {
    for (const iso of [null, 0, -100, Number.NaN, Number.POSITIVE_INFINITY]) expect(detailDefaults(raw(iso)), String(iso)).toEqual(detailDefaults(raw(400)));
  });

  it('is nothing for a photo that is not RAW, or for no photo', () => {
    for (const format of ['jpeg', 'png', 'webp', 'lopsy'] as const) expect(detailDefaults({ format, iso: 6400 })).toEqual(NONE);
    expect(detailDefaults(null)).toEqual(NONE);
    for (const format of ['raf', 'dng', 'arw', 'cr2', 'nef'] as const) expect(isRawFormat(format)).toBe(true);
  });
});

describe('photoFacts', () => {
  it('reads the format and ISO from the asset', () => {
    const asset = { format: 'nef', exposure: { iso: 800, shutter: null, aperture: null, focalLength: null } } as Pick<Asset, 'format' | 'exposure'>;
    expect(photoFacts(asset)).toEqual({ format: 'nef', iso: 800 });
    expect(photoFacts({ format: 'jpeg', exposure: null })).toEqual({ format: 'jpeg', iso: null });
  });
});

describe('detailOf', () => {
  it("replaces each unset leaf with the photo's default and keeps a set one, 0 included", () => {
    const recipe = recipeFromPaths({ 'sharpness.amount': 0, 'noise.color': 70, 'sharpness.radius': 2 });
    expect(detailOf(recipe, raw(3200))).toEqual({ amount: 0, radius: 2, edges: 30, luminance: 15, color: 70, detail: 50 });
    expect(detailOf(recipe, { format: 'jpeg', iso: 3200 })).toEqual({ amount: 0, radius: 2, edges: 0, luminance: 0, color: 70, detail: 50 });
  });

  it('gives an untouched RAW its row and an area (no facts) nothing', () => {
    expect(detailOf(DEFAULT_RECIPE, raw(400))).toEqual({ amount: 40, radius: 1, edges: 0, luminance: 0, color: 25, detail: 50 });
    expect(detailOf(DEFAULT_RECIPE, null)).toEqual({ amount: 0, radius: 1, edges: 0, luminance: 0, color: 0, detail: 50 });
  });
});
