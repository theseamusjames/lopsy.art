import { test, expect } from '@playwright/test';
import * as flow from './composition-andean-yarns.flow.ts';

// "Andean Yarns": a maximalist editorial magazine cover built entirely
// through the editor UI (see e2e/GUIDE.md): a cochineal ground with a woven
// lattice, aguayo side bands, a five-colour masthead, an alpaca photo masked
// into an arched window, radial-symmetry rosettes, yarn pom-poms and cover
// lines. It doubles as the capture script for
// tutorials/maximalist-andean-yarns-magazine-cover. Screenshots land in
// e2e/screenshots with an andean-yarns- prefix.

test.describe('composition: Andean Yarns maximalist magazine cover', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the cover through the UI', async ({ page }) => {
    test.setTimeout(4 * 60 * 60 * 1000);

    for (const step of [flow.s01, flow.s02, flow.s22, flow.s03, flow.s04]) await step(page);

    // The mirrored band lands flush with the right edge once Snap to Layers is on.
    const bands = await flow.s05(page) as { right: { x0: number; x1: number } };
    expect(bands.right.x1).toBe(1199);

    for (const step of [flow.s06, flow.s07, flow.s08]) await step(page);
    for (const step of flow.MIDDLE_STEPS) await step(page);
    for (const step of flow.FINISH_STEPS) await step(page);

    // Undo x3 / redo x3 over the grouped, grid-snapped move gives back the
    // exact pixels on both sides.
    const history = await flow.s26(page) as { before: string; moved: string; undone: string; redone: string };
    expect(history.moved).not.toBe(history.before);
    expect(history.undone).toBe(history.before);
    expect(history.redone).toBe(history.moved);

    await flow.finish(page);
  });
});
