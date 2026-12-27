import { test, expect } from '@playwright/test';
import * as flow from './composition-spoke-theory.flow.ts';

// "Spoke Theory": a kinetic-art landing page for a bicycle tune-up shop, built
// entirely through the editor UI (see e2e/GUIDE.md): moiré rings from two
// offset sets of Shape-tool circles, a wheel laced with radial-symmetry brush
// lines and a Difference ghost, Copy Merged strobe echoes, strobe-echo type
// with a recoloured word, type bound to a circular path, a tilted ticker
// group, three service cards with pasted, scaled wheel icons, a halftone
// footer and grain. It doubles as the capture script for
// tutorials/kinetic-bicycle-tune-up-website-landing-page. Screenshots land in
// e2e/screenshots with a spoke-theory- prefix.

interface Bounds { x0: number; y0: number; x1: number; y1: number }

test.describe('composition: Spoke Theory kinetic landing page', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the page through the UI', async ({ page }) => {
    test.setTimeout(2 * 60 * 60 * 1000);

    for (const step of [flow.s01, flow.s02, flow.s03, flow.s04, flow.s05, flow.s06]) await step(page);

    // A grid-snapped move of the wheel group and both echoes, undone and redone, is exact.
    const move = await flow.s07(page) as Record<'before' | 'after' | 'undone' | 'redone' | 'hubAfter' | 'hubRedone', Bounds>;
    expect(move.after.x0).toBeGreaterThan(move.before.x0);
    expect(move.undone).toEqual(move.before);
    expect(move.redone).toEqual(move.after);
    expect(move.hubRedone).toEqual(move.hubAfter);

    for (const step of [flow.s08, flow.s09]) await step(page);

    // The badge text rides the circle beside the headline instead of sitting where it was typed.
    const badge = await flow.s09b(page) as Bounds;
    expect(Math.abs((badge.x0 + badge.x1) / 2 - flow.BADGE.x)).toBeLessThan(20);
    expect(Math.abs((badge.y0 + badge.y1) / 2 - flow.BADGE.y)).toBeLessThan(20);

    for (const step of [flow.s10, flow.s11, flow.s12, flow.s13, flow.s14]) await step(page);

    // Four undos take the grain layer back to empty; four redos restore it exactly.
    const grain = await flow.s15(page) as Record<'before' | 'done' | 'undone' | 'redone', { grain: string; props: string }>;
    expect(grain.done).not.toEqual(grain.before);
    expect(grain.undone).toEqual(grain.before);
    expect(grain.redone).toEqual(grain.done);

    await flow.finish(page);
  });
});
