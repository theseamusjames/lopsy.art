import { describe, expect, it } from 'vitest';
import { DEFAULT_BRUSH_MARKS, brushMarksOf, brushMarksSaid, isBrushMarkKey } from './brush-mark-settings';
import { clampBrushSetting } from './brush-settings';

describe('how a brush marks', () => {
  it('is all off by default, and nothing is said of it', () => {
    expect(Object.values(DEFAULT_BRUSH_MARKS).every((v) => !v)).toBe(true);
    expect(brushMarksOf({})).toEqual(DEFAULT_BRUSH_MARKS);
    expect(brushMarksSaid(DEFAULT_BRUSH_MARKS)).toEqual({});
  });

  it('is brought into range, one field or all', () => {
    const wild = { dryLook: 900, streakiness: Number.NaN, fineLines: 'yes' } as unknown as Parameters<typeof brushMarksOf>[0];
    expect(brushMarksOf(wild)).toEqual({ ...DEFAULT_BRUSH_MARKS, dryLook: 100 });
    expect([clampBrushSetting('dryLook', -4), clampBrushSetting('fineLines', true), clampBrushSetting('streakiness', 35)]).toEqual([0, true, 35]);
    expect([isBrushMarkKey('dryLook'), isBrushMarkKey('size')]).toEqual([true, false]);
  });
});
