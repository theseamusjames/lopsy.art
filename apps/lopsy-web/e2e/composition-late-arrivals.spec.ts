import { test, expect } from '@playwright/test';
import * as flow from './composition-late-arrivals.flow.ts';

// "Late Arrivals": an anti-design album cover for the made-up band Points
// Failure, built entirely through the editor UI (see e2e/GUIDE.md): a Solari
// departure-board photo dropped in, rotated, sliced into misregistered bands,
// glitched with Pixel Stretch and torn with a lasso mask; a halftone sun; a
// skewed live-text LATE and a tilted pink "arrivals"; a cascade of frozen
// error dialogs built from marquees, a gradient title bar and a wand-selected
// panel, duplicated as groups and rotated together; red-pen markup; a skewed
// tape band name; an advisory sticker; a grid-snapped barcode; grain and toner.
// It doubles as the capture script for
// tutorials/anti-design-late-arrivals-album-cover. Screenshots land in
// e2e/screenshots with a late-arrivals- prefix.

interface Bounds { x0: number; y0: number; x1: number; y1: number }

test.describe('composition: Late Arrivals anti-design album cover', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the cover through the UI', async ({ page }) => {
    test.setTimeout(2 * 60 * 60 * 1000);

    for (const step of [flow.s01, flow.s02, flow.s03, flow.s03b]) await step(page);

    // Two shoved slices undo back to the untouched photo and redo exactly.
    const slices = await flow.s04(page) as Record<'before' | 'done' | 'undone' | 'redone', string>;
    expect(slices.done).not.toEqual(slices.before);
    expect(slices.undone).toEqual(slices.before);
    expect(slices.redone).toEqual(slices.done);

    for (const step of [flow.s05, flow.s06, flow.s07, flow.s08, flow.s09, flow.s10, flow.s11]) await step(page);

    // Rotating three dialog groups at once, then undo and redo, is exact.
    const tilt = await flow.s12(page) as Record<'before' | 'after' | 'undone' | 'redone', Bounds>;
    expect(tilt.after).not.toEqual(tilt.before);
    expect(tilt.undone).toEqual(tilt.before);
    expect(tilt.redone).toEqual(tilt.after);

    for (const step of [flow.s13, flow.s14, flow.s15]) await step(page);

    // The grid-snapped barcode label lands exactly on the 16 px lattice.
    const label = await flow.s16(page) as Bounds;
    expect(label).toEqual({ x0: flow.BAR.x, y0: flow.BAR.y, x1: flow.BAR.x + flow.BAR.w - 1, y1: flow.BAR.y + flow.BAR.h - 1 });

    await flow.s17(page);

    // Four undos take back the sticker texture, the toner mask and blend; four redos restore them.
    const grain = await flow.s18(page) as Record<'done' | 'undone' | 'redone', Record<string, string>>;
    expect(grain.undone).not.toEqual(grain.done);
    expect(grain.redone).toEqual(grain.done);

    await flow.finish(page);
  });
});
