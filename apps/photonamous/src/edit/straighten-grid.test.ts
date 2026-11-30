import { describe, expect, it } from 'vitest';
import { GRID_PATHS, draftShowsGrid, isStraightenGridShown } from './straighten-grid';

describe('the straighten grid', () => {
  it('is shown for Straighten’s Angle alone today', () => {
    expect([...GRID_PATHS]).toEqual(['framing.angle']);
  });

  it('shows while a grid path is dragged, and not for another slider', () => {
    expect(draftShowsGrid({ 'framing.angle': 2.5 })).toBe(true);
    expect(draftShowsGrid({ 'tone.exposure': 0.3 })).toBe(false);
    expect(draftShowsGrid({ 'lens.distortion': 10 })).toBe(false);
    expect(draftShowsGrid(null)).toBe(false);
    expect(isStraightenGridShown({ draft: { 'framing.angle': 2.5 }, isLingering: false, isAllowed: true })).toBe(true);
  });

  it('shows for its moment after a committed change, with nothing dragged', () => {
    expect(isStraightenGridShown({ draft: null, isLingering: true, isAllowed: true })).toBe(true);
    expect(isStraightenGridShown({ draft: null, isLingering: false, isAllowed: true })).toBe(false);
  });

  it('never shows where it is not allowed (Level, Crop, Before, a photo not ready)', () => {
    expect(isStraightenGridShown({ draft: { 'framing.angle': 1 }, isLingering: true, isAllowed: false })).toBe(false);
  });
});
