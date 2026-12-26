import { test, expect } from '@playwright/test';
import * as flow from './composition-cake-layers.flow.ts';

// "Cake Layers": a deconstructivist birthday card built entirely through the
// editor UI (see e2e/GUIDE.md): a concrete card with an embossed grain, an ink
// slab skewed, tilted and cracked apart, a halftone field tinted with Color
// Overlay, an exploded layer cake (Shape rectangles, Skew, Perspective, Mesh
// Warp, hard drop shadows as side faces), copy-pasted candles, type laid on the
// slab and split along its crack, a sliced BIRTHDAY, spec labels, construction
// geometry and a Difference-blend bar. It doubles as the capture script for
// tutorials/deconstructivist-cake-layers-birthday-card. Screenshots land in
// e2e/screenshots with a cake-layers- prefix.

test.describe('composition: Cake Layers deconstructivist birthday card', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the card through the UI', async ({ page }) => {
    test.setTimeout(4 * 60 * 60 * 1000);

    for (const step of [
      flow.s01, flow.s02, flow.s03, flow.s03b, flow.s04, flow.s05, flow.s05b, flow.s05c, flow.s06, flow.s07,
      flow.s08, flow.s09, flow.s10, flow.s10b, flow.s10c, flow.s11, flow.s11b, flow.s12, flow.s13, flow.s14,
    ]) await step(page);

    // Undoing every step of the Difference bar gives back the exact pixels,
    // and redoing them gives back the bar.
    const bar = await flow.s15(page) as { steps: number; undoOk: boolean; redoOk: boolean };
    expect(bar.steps).toBeGreaterThan(0);
    expect(bar.undoOk).toBe(true);
    expect(bar.redoOk).toBe(true);

    await flow.s16(page);

    // A grid-snapped move of the whole Cake group, undone and redone, is exact.
    const move = await flow.s17(page) as { movedDiffers: boolean; undoOk: boolean; redoOk: boolean; backOk: boolean };
    expect(move.movedDiffers).toBe(true);
    expect(move.undoOk).toBe(true);
    expect(move.redoOk).toBe(true);
    expect(move.backOk).toBe(true);

    await flow.finish(page);
  });
});
