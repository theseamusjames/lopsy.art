import { describe, expect, it } from 'vitest';
import { STROKE_UNIT, type SpotFields } from '@lopsy/photos-core/library/recipe';
import type { AreaFrame } from '../engine/areas';
import { spotToDoc } from '../engine/spots';
import {
  cleanSpotSettings,
  fallbackOffset,
  movedSpot,
  radiusToSize,
  shapeFromStroke,
  sizeToRadius,
  spotPlace,
  steppedSpotSize,
  withSpotPlace,
} from './spot-edit';

const PLAIN: AreaFrame = { framing: { rotate: 0, flipH: false }, angle: 0, sourceWidth: 600, sourceHeight: 400, cropX: 0, cropY: 0 };
const TURNED: AreaFrame = { framing: { rotate: 270, flipH: false }, angle: -3, sourceWidth: 600, sourceHeight: 400, cropX: 20, cropY: 40 };
const DOC = { width: 600, height: 400 };
const SPOT: SpotFields = { mode: 'heal', shape: { kind: 'circle', cx: 0.5, cy: 0.5, r: 0.02 }, dx: 0.1, dy: 0.05, feather: 40, opacity: 100 };

describe('spot fixes in the Edit view', () => {
  it('makes a press a circle and a longer stroke a brushed shape', () => {
    const source = { width: 600, height: 400 };
    const dot = shapeFromStroke({ p: [10000, 5000], s: 0.02, f: 40, w: 100, e: false }, source);
    expect(dot).toEqual({ kind: 'circle', cx: 0.5, cy: 0.25, r: 0.02 });
    // A wobble within the radius (12 px) stays a circle.
    expect(shapeFromStroke({ p: [10000, 5000, 10200, 5100], s: 0.02, f: 40, w: 100, e: false }, source).kind).toBe('circle');
    const long = shapeFromStroke({ p: [0, 0, 10000, 0, 20000, 0], s: 0.02, f: 40, w: 100, e: false }, source);
    expect(long).toEqual({ kind: 'brush', p: [0, 0, 10000, 0, 20000, 0], r: 0.02 });
  });

  it('moves the target with the source left where it was, or the source alone', () => {
    for (const frame of [PLAIN, TURNED]) {
      const before = spotToDoc(SPOT, frame);
      const target = movedSpot(SPOT, frame, 'target', { x: 30, y: -10 });
      const after = spotToDoc(target, frame);
      expect(after.points[0]?.x).toBeCloseTo((before.points[0]?.x ?? 0) + 30, 6);
      expect(after.points[0]?.y).toBeCloseTo((before.points[0]?.y ?? 0) - 10, 6);
      // The source is where it was on the photo.
      expect((after.points[0]?.x ?? 0) + after.offset.x).toBeCloseTo((before.points[0]?.x ?? 0) + before.offset.x, 6);
      expect((after.points[0]?.y ?? 0) + after.offset.y).toBeCloseTo((before.points[0]?.y ?? 0) + before.offset.y, 6);
      const source = spotToDoc(movedSpot(SPOT, frame, 'source', { x: -5, y: 7 }), frame);
      expect(source.points[0]?.x).toBeCloseTo(before.points[0]?.x ?? 0, 6);
      expect(source.offset.x).toBeCloseTo(before.offset.x - 5, 6);
      expect(source.offset.y).toBeCloseTo(before.offset.y + 7, 6);
    }
  });

  it('moves a brushed shape point by point', () => {
    const brushed: SpotFields = { ...SPOT, shape: { kind: 'brush', p: [2000, 2000, 4000, 2000], r: 0.01 } };
    const moved = movedSpot(brushed, PLAIN, 'target', { x: 60, y: 0 });
    // 60 px of 600 is a tenth of the width, 2000 units.
    expect(moved.shape).toEqual({ kind: 'brush', p: [4000, 2000, 6000, 2000], r: 0.01 });
    expect(moved.dx).toBeCloseTo(SPOT.dx - 0.1, 9);
    expect(STROKE_UNIT).toBe(20000);
  });

  it('reads and sets its place as percent of the photo', () => {
    const place = spotPlace(SPOT, PLAIN, DOC);
    expect(place.across).toBeCloseTo(50);
    expect(place.down).toBeCloseTo(50);
    expect(place.sourceAcross).toBeCloseTo(60);
    expect(place.sourceDown).toBeCloseTo(55);
    const moved = withSpotPlace(SPOT, PLAIN, DOC, 'across', 25);
    expect(spotPlace(moved, PLAIN, DOC).across).toBeCloseTo(25);
    expect(spotPlace(moved, PLAIN, DOC).sourceAcross).toBeCloseTo(60);
    const source = withSpotPlace(SPOT, PLAIN, DOC, 'sourceDown', 80);
    expect(spotPlace(source, PLAIN, DOC).sourceDown).toBeCloseTo(80);
    expect(spotPlace(source, PLAIN, DOC).down).toBeCloseTo(50);
  });

  it('puts a source to the right, or the left at the right edge, when none is found', () => {
    expect(fallbackOffset({ points: [{ x: 100, y: 100 }], radius: 10, offset: { x: 0, y: 0 }, isCircle: true }, DOC)).toEqual({ x: 25, y: 0 });
    expect(fallbackOffset({ points: [{ x: 590, y: 100 }], radius: 10, offset: { x: 0, y: 0 }, isCircle: true }, DOC)).toEqual({ x: -25, y: 0 });
  });

  it('holds the tool’s settings to their ranges, and steps the size', () => {
    expect(cleanSpotSettings({ mode: 'clone', size: 900, feather: -4, opacity: 'x' })).toEqual({ mode: 'clone', size: 50, feather: 0, opacity: 100 });
    expect(cleanSpotSettings(null).mode).toBe('heal');
    expect(radiusToSize(sizeToRadius(3))).toBe(3);
    expect(steppedSpotSize(4, 1)).toBe(5);
    expect(steppedSpotSize(0.2, -1)).toBe(0.2);
  });
});
