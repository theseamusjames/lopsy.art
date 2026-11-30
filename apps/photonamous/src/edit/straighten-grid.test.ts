import { describe, expect, it } from 'vitest';
import { GRID_PATHS, draftShowsGrid, isStraightenGridShown } from './straighten-grid';
import { perspectiveSliderChanges } from './perspective-controls';

describe('the straighten grid', () => {
  it('is shown for Straighten’s Angle and Perspective’s Vertical and Horizontal, not its focal length', () => {
    expect([...GRID_PATHS]).toEqual(['framing.angle', 'framing.perspective.vertical', 'framing.perspective.horizontal']);
    expect(draftShowsGrid({ 'framing.perspective.focal': 35 })).toBe(false);
  });

  it('shows for whichever stored path a seen Perspective slider writes', () => {
    // After a quarter turn the Vertical slider writes the stored horizontal (perspective-controls.ts).
    for (const framing of [{ rotate: 0, flipH: false }, { rotate: 90, flipH: false }, { rotate: 270, flipH: true }] as const) {
      for (const path of ['framing.perspective.vertical', 'framing.perspective.horizontal']) {
        expect(draftShowsGrid(perspectiveSliderChanges(framing, path, 4.5))).toBe(true);
      }
    }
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

  it('never shows where it is not allowed (Level, Guides, Crop, Before, a photo not ready)', () => {
    expect(isStraightenGridShown({ draft: { 'framing.angle': 1 }, isLingering: true, isAllowed: false })).toBe(false);
  });
});
