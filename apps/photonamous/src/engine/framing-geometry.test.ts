import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import { toFramed } from './crop';
import { editedSize, framingTilt } from './framing-geometry';
import { geometryCropSize, tiltOf } from './perspective';
import { effectiveFraming } from './recipe-to-adjustments';
import { loadEngineForTests } from './engine-for-tests';

// The frame geometry is the engine's (lopsy_core::frame_geometry): its module, loaded before the cases are built.
await loadEngineForTests();


type Framing = Recipe['framing'];

function framing(patch: Partial<Framing> = {}): Framing {
  return { ...DEFAULT_RECIPE.framing, ...patch };
}

describe('editedSize', () => {
  it('is the photo’s size until it is turned or cropped', () => {
    expect(editedSize(6000, 4000, framing())).toEqual({ width: 6000, height: 4000 });
    expect(editedSize(6000, 4000, framing({ rotate: 90 }))).toEqual({ width: 4000, height: 6000 });
    expect(editedSize(6000, 4000, framing({ rotate: 180 }))).toEqual({ width: 6000, height: 4000 });
    expect(editedSize(6000, 4000, framing({ flipV: true, rotate: 270 }))).toEqual({ width: 4000, height: 6000 });
  });

  it('takes the crop in, in the photo’s own frame', () => {
    const crop = { x: 0.25, y: 0, width: 0.5, height: 1 };
    expect(editedSize(6000, 4000, framing({ crop }))).toEqual({ width: 3000, height: 4000 });
    // Turned a quarter, the same crop is a band across the upright picture.
    expect(editedSize(6000, 4000, framing({ rotate: 90, crop }))).toEqual({ width: 4000, height: 3000 });
  });

  it('a straightened photo loses its corners', () => {
    const size = editedSize(6000, 4000, framing({ angle: 5 }));
    expect(size.width).toBeLessThan(6000);
    expect(size.height).toBeLessThan(4000);
    expect(size.width / size.height).toBeCloseTo(1.5, 1);
  });

  it('is what it was before perspective for a photo without one, whatever its framing', () => {
    const crops = [null, { x: 0.1, y: 0.05, width: 0.6, height: 0.7 }];
    for (const rotate of [0, 90, 180, 270] as const) {
      for (const flipH of [false, true]) {
        for (const angle of [0, 3.3, -12, 45]) {
          for (const crop of crops) {
            // Straighten's crop alone (no tilt), the crop framed by the recipe's Rotate and Flip.
            const isTurned = rotate === 90 || rotate === 270;
            const rect = crop ? toFramed(crop, { rotate, flipH }) : null;
            const old = geometryCropSize(rect, null, angle, isTurned ? 4000 : 6000, isTurned ? 6000 : 4000);
            expect(editedSize(6000, 4000, framing({ rotate, flipH, angle, crop }))).toEqual(old);
          }
        }
      }
    }
  });

  it('takes the perspective in as the engine’s layout does, the framing moving it with the picture', () => {
    const perspective = { vertical: 70, horizontal: -30, focal: 24 };
    for (const rotate of [0, 90, 180, 270] as const) {
      for (const flipH of [false, true]) {
        for (const flipV of [false, true]) {
          for (const angle of [0, -6]) {
            for (const crop of [null, { x: 0, y: 0.2, width: 0.9, height: 0.5 }]) {
              const f = framing({ rotate, flipH, flipV, angle, crop, perspective });
              const effective = effectiveFraming(f);
              const isTurned = effective.rotate === 90 || effective.rotate === 270;
              const rect = crop ? toFramed(crop, effective) : null;
              const expected = geometryCropSize(rect, tiltOf(perspective, effective), angle, isTurned ? 4000 : 6000, isTurned ? 6000 : 4000);
              const size = editedSize(6000, 4000, f);
              expect(size).toEqual(expected);
              // Unturned, never larger than without the perspective, and smaller for the whole frame. (Turned it may
              // be larger: a picture widened at one end can hold a larger upright rectangle once turned.)
              if (angle !== 0) continue;
              const without = editedSize(6000, 4000, framing({ rotate, flipH, flipV, crop }));
              expect(size.width).toBeLessThanOrEqual(without.width);
              expect(size.height).toBeLessThanOrEqual(without.height);
              if (!crop) expect(size.width).toBeLessThan(without.width);
            }
          }
        }
      }
    }
  });
});

describe('framingTilt', () => {
  it('is the recipe’s perspective in the framed image; none at 0, 0 and for a recipe without one', () => {
    const effective = { rotate: 90, flipH: true } as const;
    const perspective = { vertical: 12, horizontal: 40, focal: 50 };
    expect(framingTilt(framing({ perspective }), effective)).toEqual(tiltOf(perspective, effective));
    expect(framingTilt(framing(), effective)).toBeNull();
    const { perspective: _, ...old } = framing();
    expect(framingTilt(old as Framing, effective)).toBeNull();
    expect(editedSize(6000, 4000, old as Framing)).toEqual({ width: 6000, height: 4000 });
  });
});
