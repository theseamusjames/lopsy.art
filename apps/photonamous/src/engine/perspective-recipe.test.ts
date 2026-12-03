import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, RECIPE_RANGES } from '@lopsy/photos-core/library/recipe';
import { DEFAULT_FOCAL, FOCAL_MAX, FOCAL_MIN, G_MAX, PERSPECTIVE_NONE, tiltOf } from './perspective';
import { loadEngineForTests } from './engine-for-tests';

// The frame geometry is the engine's (lopsy_core::frame_geometry): its module, loaded before the cases are built.
await loadEngineForTests();

// perspective.ts keeps its own copy of the recipe's numbers (photos-core cannot import the app): they must agree.
describe('perspective and the recipe', () => {
  const NO_FRAMING = { rotate: 0, flipH: false } as const;

  it('has the recipe’s default and range of focal lengths', () => {
    expect(DEFAULT_FOCAL).toBe(DEFAULT_RECIPE.framing.perspective.focal);
    expect(PERSPECTIVE_NONE).toEqual(DEFAULT_RECIPE.framing.perspective);
    const focal = RECIPE_RANGES['framing.perspective.focal'];
    expect(focal).toBeDefined();
    expect(FOCAL_MIN).toBe(focal?.min);
    expect(FOCAL_MAX).toBe(focal?.max);
  });

  it('ends Vertical and Horizontal where the recipe does, at ±100', () => {
    for (const path of ['framing.perspective.vertical', 'framing.perspective.horizontal'] as const) {
      const range = RECIPE_RANGES[path];
      expect(range, path).toEqual({ min: -100, max: 100, step: 0.1 });
    }
    const at = (vertical: number, horizontal: number) => tiltOf({ vertical, horizontal, focal: DEFAULT_FOCAL }, NO_FRAMING);
    // The recipe's ends are the full tilt, and the maths holds a value past them to them.
    expect(at(100, 0)?.gy).toBeCloseTo(G_MAX, 12);
    expect(at(-100, 0)?.gy).toBeCloseTo(-G_MAX, 12);
    expect(at(0, 100)?.gx).toBeCloseTo(-G_MAX, 12);
    expect(at(0, -100)?.gx).toBeCloseTo(G_MAX, 12);
    expect(at(150, 0)).toEqual(at(100, 0));
    expect(at(0, -150)).toEqual(at(0, -100));
    expect(at(99.9, 0)).not.toEqual(at(100, 0));
  });
});
