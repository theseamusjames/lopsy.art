import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE, recipeFromPaths, spotValues, type SpotFields } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from './areas';
import { SPOT_HEADER, offsetFromDoc, offsetToDoc, spotToDoc, spotsKey, spotsValues } from './spots';

const PLAIN: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 600, sourceHeight: 400, cropX: 0, cropY: 0 };
const TURNED: AreaFrame = { framing: { rotate: 90, flipH: true }, angle: 5, sourceWidth: 600, sourceHeight: 400, cropX: 30, cropY: 12 };

const CIRCLE: SpotFields = { mode: 'heal', shape: { kind: 'circle', cx: 0.5, cy: 0.25, r: 0.02 }, dx: 0.1, dy: 0, feather: 40, opacity: 80 };
const BRUSHED: SpotFields = { mode: 'clone', shape: { kind: 'brush', p: [2000, 4000, 4000, 4000], r: 0.01 }, dx: 0, dy: -0.05, feather: 0, opacity: 100 };

describe('spot fixes for the engine', () => {
  it('puts a circle in document pixels with its source offset', () => {
    const doc = spotToDoc(CIRCLE, PLAIN);
    expect(doc.isCircle).toBe(true);
    expect(doc.points).toEqual([{ x: 300, y: 100 }]);
    // A fraction of the long edge.
    expect(doc.radius).toBeCloseTo(12);
    // A tenth of the source's width.
    expect(doc.offset.x).toBeCloseTo(60);
    expect(doc.offset.y).toBeCloseTo(0);
  });

  it('sends nothing without spots, and each spot’s header and points in order', () => {
    expect(spotsValues(DEFAULT_RECIPE, PLAIN)).toBeNull();
    expect(spotsKey(DEFAULT_RECIPE, PLAIN)).toBe('none');
    const recipe = recipeFromPaths({ ...spotValues('a1', CIRCLE), ...spotValues('b2', BRUSHED) });
    const values = spotsValues(recipe, PLAIN);
    expect(values).not.toBeNull();
    const v = Array.from(values ?? []);
    expect(v.slice(0, SPOT_HEADER)).toEqual([0, 1, expect.closeTo(0.8, 5), expect.closeTo(0.4, 5), expect.closeTo(60, 3), expect.closeTo(0, 3), expect.closeTo(12, 4), 1]);
    const second = SPOT_HEADER + 2;
    expect(v.slice(second, second + SPOT_HEADER)).toEqual([1, 0, 1, 0, expect.closeTo(0, 3), expect.closeTo(-20, 3), expect.closeTo(6, 4), 2]);
    expect(v.slice(second + SPOT_HEADER)).toEqual([60, 80, 120, 80]);
  });

  it('follows rotate, flip, straighten and crop, and maps an offset there and back', () => {
    const doc = spotToDoc(CIRCLE, TURNED);
    const back = offsetFromDoc(doc.points[0] ?? { x: 0, y: 0 }, doc.offset, TURNED);
    expect(back.dx).toBeCloseTo(0.1, 9);
    expect(back.dy).toBeCloseTo(0, 9);
    const there = offsetToDoc(doc.points[0] ?? { x: 0, y: 0 }, back.dx, back.dy, TURNED);
    expect(there.x).toBeCloseTo(doc.offset.x, 9);
    expect(there.y).toBeCloseTo(doc.offset.y, 9);
    // A quarter turn: the source's width runs down the document.
    expect(Math.abs(doc.offset.y)).toBeGreaterThan(Math.abs(doc.offset.x));
  });

  it('keys by the frame and every spot', () => {
    const recipe = recipeFromPaths(spotValues('a1', CIRCLE));
    const moved = recipeFromPaths(spotValues('a1', { ...CIRCLE, dx: 0.2 }));
    expect(spotsKey(recipe, PLAIN)).toBe(spotsKey(recipeFromPaths(spotValues('a1', CIRCLE)), PLAIN));
    expect(spotsKey(recipe, PLAIN)).not.toBe(spotsKey(moved, PLAIN));
    expect(spotsKey(recipe, PLAIN)).not.toBe(spotsKey(recipe, TURNED));
  });
});
