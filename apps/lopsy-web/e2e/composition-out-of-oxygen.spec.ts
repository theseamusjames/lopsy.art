import { test, expect } from '@playwright/test';
import * as flow from './composition-out-of-oxygen.flow.ts';

// "Out of Oxygen": a skeuomorphic sci-fi movie poster drawn as a spacecraft
// life-support panel, built entirely through the editor UI (see e2e/GUIDE.md):
// brushed gunmetal from Add Noise + Motion Blur, Alt-dragged rivets, a dropped
// Earth photo scaled and masked into a porthole, radial-symmetry bolts and dial
// ticks, a Perspective-tipped switch guard, selection add/subtract/intersect
// warning zones, a rotated needle, text on a Pen path, a pasted-in-place screw,
// Skew hazard stripes, grime and scratches, a Vignette adjustment and a group
// scale. It doubles as the capture script for
// tutorials/skeuomorphic-oxygen-gauge-movie-poster. Screenshots land in
// e2e/screenshots with an out-of-oxygen- prefix.

interface Bounds { x0: number; y0: number; x1: number; y1: number }

test.describe('composition: Out of Oxygen movie poster', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the poster through the UI', async ({ page }) => {
    test.setTimeout(2 * 60 * 60 * 1000);

    await flow.s01(page);

    // Two undos take back the last two rivet copies; two redos restore them exactly.
    const rivets = await flow.s02(page) as Record<'done' | 'undone' | 'redone', string>;
    expect(rivets.undone).not.toEqual(rivets.done);
    expect(rivets.redone).toEqual(rivets.done);

    // The dropped photo is scaled to 70 % (840 px) from its corner handle.
    const earth = await flow.s03(page) as { width: number; height: number };
    expect(earth.width).toBe(840);
    expect(earth.height).toBe(840);

    for (const step of [flow.s04, flow.s05]) await step(page);

    // The rotated needle's pivot is back on the dial centre: its tip points at 7 on the scale.
    const gauge = await flow.s06(page) as { opts: string[]; needle: Bounds };
    expect(gauge.opts).toContain('Path 1');
    const tip = flow.onDial(flow.NEEDLE_V, 372);
    expect(Math.abs(gauge.needle.x0 - tip.x)).toBeLessThan(6);
    expect(Math.abs(gauge.needle.y1 - tip.y)).toBeLessThan(6);

    for (const step of [flow.s07, flow.s08, flow.s09, flow.s10]) await step(page);

    // Scaling the gauge group to 90 % and moving it centres the dial on G_FINAL; undo/redo are exact.
    const g = await flow.s11(page) as Record<'before' | 'after' | 'undone' | 'redone', { dial: Bounds }>;
    const w0 = g.before.dial.x1 - g.before.dial.x0;
    const w1 = g.after.dial.x1 - g.after.dial.x0;
    expect(Math.abs(w1 - w0 * flow.GAUGE_SCALE)).toBeLessThan(4);
    expect(Math.abs((g.after.dial.y0 + g.after.dial.y1) / 2 - flow.G_FINAL.y)).toBeLessThan(3);
    expect(g.undone).not.toEqual(g.after);
    expect(g.redone).toEqual(g.after);

    await flow.finish(page);
  });
});
