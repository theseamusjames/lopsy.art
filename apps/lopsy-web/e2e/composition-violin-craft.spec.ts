import { test, expect } from '@playwright/test';
import * as flow from './composition-violin-craft.flow.ts';

// "Violin Craft": a blueprint-style editorial magazine cover built entirely
// through the editor UI (see e2e/GUIDE.md): a cyanotype sheet with a drafting
// grid, a violin drawn with the Pen tool and outlined with Selection → Path
// contours, a cyanotype photo inset masked into a callout circle, dimension
// lines, draftsman's notes, a title block and a redline stamp whose lettering
// runs on a circular path. It doubles as the capture script for
// tutorials/blueprint-violin-craft-magazine-cover. Screenshots land in
// e2e/screenshots with a violin-craft- prefix.

test.describe('composition: Violin Craft blueprint magazine cover', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the cover through the UI', async ({ page }) => {
    test.setTimeout(4 * 60 * 60 * 1000);

    for (const step of [flow.s01, flow.s02, flow.s03, flow.s04, flow.s05, flow.s06, flow.s07]) await step(page);

    // The flipped f-hole lands as the exact mirror of the first about the centre line.
    const fholes = await flow.s08(page) as { symmetric: boolean };
    expect(fholes.symmetric).toBe(true);

    for (const step of [flow.s09, flow.s10, flow.s11, flow.s12, flow.s13, flow.s14, flow.s15, flow.s16, flow.s17, flow.s18, flow.s19, flow.s20]) await step(page);

    // A grid-snapped move of the whole Violin Drawing group, undone and redone,
    // gives back the exact pixels on both sides.
    const move = await flow.s21(page) as { before: string; moved: string; undone: string; redone: string; back: string };
    expect(move.moved).not.toBe(move.before);
    expect(move.undone).toBe(move.before);
    expect(move.redone).toBe(move.moved);
    expect(move.back).toBe(move.before);

    await flow.s22(page);
    await flow.finish(page);
  });
});
