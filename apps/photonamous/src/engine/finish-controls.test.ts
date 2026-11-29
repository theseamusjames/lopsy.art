import { describe, expect, it } from 'vitest';
import { DEFAULT_VIGNETTE_FEATHER, DEFAULT_VIGNETTE_SIZE } from '@lopsy/photos-core/library/recipe';
import { finishKey, finishValues, GRAIN_REFERENCE_EDGE, grainPattern, grainScale, grainSeed } from './finish-controls';

describe('finish controls', () => {
  it('seeds grain from the asset ID, the same every time and exact in a float32', () => {
    const seed = grainSeed('01a1ee8b-f58f-78f8-8e8c-95d8e879fbcb');
    expect(grainSeed('01a1ee8b-f58f-78f8-8e8c-95d8e879fbcb')).toBe(seed);
    expect(grainSeed('another-photo')).not.toBe(seed);
    expect(seed).toBeLessThanOrEqual(0xffffff);
    expect(Float32Array.from([seed])[0]).toBe(seed);
  });

  it('clears the pass with no vignette and no grain', () => {
    expect(finishValues({ vignette: 0 }, 7, 1)).toBeNull();
    expect(finishValues({ vignette: 0, grain: { amount: 0, size: 40, roughness: 10 } }, 7, 1)).toBeNull();
    expect(finishKey({ vignette: 0 }, 7, 1)).toBe('none');
  });

  it('packs the nine floats, with defaults for recipes saved before the shape controls', () => {
    expect(Array.from(finishValues({ vignette: -30 }, 7, 0.5) ?? [])).toEqual([
      30,
      Math.fround(DEFAULT_VIGNETTE_SIZE),
      0,
      Math.fround(DEFAULT_VIGNETTE_FEATHER),
      0,
      25,
      50,
      7,
      0.5,
    ]);
    expect(
      Array.from(
        finishValues(
          { vignette: 20, vignetteSize: 70, vignetteRoundness: -40, vignetteFeather: 10, grain: { amount: 35, size: 60, roughness: 80 } },
          123,
          1,
        ) ?? [],
      ),
    ).toEqual([-20, 70, -40, 10, 35, 60, 80, grainPattern(123, { amount: 35, size: 60, roughness: 80 }), 1]);
  });

  it('sizes grain on a reference frame, by the photo\'s longer side at full size', () => {
    // A photo as large as the reference at its own size: one document pixel is one reference pixel.
    expect(grainScale(1, { width: GRAIN_REFERENCE_EDGE, height: 5333 })).toBe(1);
    expect(grainScale(1, { width: 5333, height: GRAIN_REFERENCE_EDGE })).toBe(1);
    // A photo a quarter as wide has grain a quarter the size in its own pixels; its working image, less again.
    expect(grainScale(1, { width: 2000, height: 1333 })).toBe(0.25);
    expect(grainScale(0.5, { width: 2000, height: 1333 })).toBe(0.125);
    // A larger photo's cells are more of its pixels.
    expect(grainScale(1, { width: 12000, height: 8000 })).toBe(1.5);
    // The same share of the frame at every size the photo is drawn at: scale over drawn width is constant.
    const full = { width: 6000, height: 4000 };
    expect(grainScale(0.5, full) / 3000).toBeCloseTo(grainScale(1, full) / 6000, 12);
    // Before a photo's size is known, the scale it is drawn at.
    expect(grainScale(0.5, null)).toBe(0.5);
  });

  it('draws another pattern when any grain slider moves, and the same one for the same settings', () => {
    const grain = { amount: 40, size: 25, roughness: 50 };
    const pattern = grainPattern(7, grain);
    expect(grainPattern(7, { ...grain })).toBe(pattern);
    expect(Float32Array.from([pattern])[0]).toBe(pattern);
    const others = [
      grainPattern(7, { ...grain, amount: 41 }),
      grainPattern(7, { ...grain, size: 26 }),
      grainPattern(7, { ...grain, roughness: 51 }),
      grainPattern(8, grain),
      // A typed value between two whole ones is its own setting.
      grainPattern(7, { ...grain, amount: 40.5 }),
    ];
    expect(new Set([pattern, ...others]).size).toBe(others.length + 1);
    // Back to the first setting, back to the first pattern.
    expect(grainPattern(7, { ...grain, amount: 41 - 1 })).toBe(pattern);
    // Many settings, few collisions: 200 neighbouring ones are all different.
    const many = new Set(Array.from({ length: 200 }, (_, i) => grainPattern(7, { amount: i, size: 25, roughness: 50 })));
    expect(many.size).toBe(200);
  });

  it('changes key with the working size', () => {
    expect(finishKey({ vignette: 10 }, 1, 0.5)).not.toBe(finishKey({ vignette: 10 }, 1, 1));
  });
});
