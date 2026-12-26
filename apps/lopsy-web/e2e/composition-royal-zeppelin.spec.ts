import { test, expect } from '@playwright/test';
import * as flow from './composition-royal-zeppelin.flow.ts';

// "Royal Zeppelin": a vaporwave editorial magazine cover built entirely
// through the editor UI (see e2e/GUIDE.md): a dusk sky, a sun cut into slats,
// neon mountains, a grid put into perspective with the Move tool, a 1933
// airship photo cut out with the Lasso and duotoned by a Gradient Map on its
// group, glitch slices, a neon masthead behind the fin, a tilted script title,
// vertical katakana, a Windows 95 dialog, a barcode, scanlines and grain. It
// doubles as the capture script for
// tutorials/vaporwave-royal-zeppelin-magazine-cover. Screenshots land in
// e2e/screenshots with a royal-zeppelin- prefix.

interface Bounds { x0: number; y0: number; x1: number; y1: number }

test.describe('composition: Royal Zeppelin vaporwave magazine cover', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the cover through the UI', async ({ page }) => {
    test.setTimeout(2 * 60 * 60 * 1000);

    for (const step of [flow.s01, flow.s02, flow.s03, flow.s04, flow.s05, flow.s06, flow.s07, flow.s08, flow.s09]) await step(page);

    // A grid-snapped move of the Cover Line group, undone and redone, puts
    // the deck back exactly and returns it exactly.
    const move = await flow.s10(page) as { before: Bounds; after: Bounds; undone: Bounds; redone: Bounds };
    expect(move.after.y0).toBeLessThan(move.before.y0);
    expect(move.undone).toEqual(move.before);
    expect(move.redone).toEqual(move.after);

    // The katakana are set vertically: a tall, narrow column on the right margin.
    const kata = await flow.s11(page) as { k: Bounds };
    expect(kata.k.y1 - kata.k.y0).toBeGreaterThan(5 * (kata.k.x1 - kata.k.x0));
    expect(kata.k.x1).toBeLessThanOrEqual(1216);

    for (const step of [flow.s12, flow.s13]) await step(page);

    // Four undos take the grain layer back to empty; four redos restore it exactly.
    const grain = await flow.s14(page) as Record<'before' | 'done' | 'undone' | 'redone', { grain: string; props: string }>;
    expect(grain.done).not.toEqual(grain.before);
    expect(grain.undone).toEqual(grain.before);
    expect(grain.redone).toEqual(grain.done);

    await flow.finish(page);
  });
});
