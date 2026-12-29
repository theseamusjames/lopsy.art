import { test, expect } from '@playwright/test';
import * as flow from './composition-pneumatic-express.flow.ts';

// "Pneumatic Express": a retro-futurist World's Fair travel poster built
// entirely through the editor UI (see e2e/GUIDE.md): an airbrushed sunburst
// sky, a ringed dome and spire, Shift-added marquee skylines with
// pattern-filled windows, a perspective promenade, glass tubes on pylons, a
// chrome capsule drawn level then grouped, scaled, rotated and slid into its
// tube (plus a duplicated, flipped copy), a group mask that sinks the tubes
// into the dome, copy-pasted portal collars, and a navy title band with League
// Gothic, Michroma and text bound to Pen-drawn arcs. It doubles as the capture
// script for tutorials/retro-futurist-pneumatic-express-travel-poster.
// Screenshots land in e2e/screenshots with a pneumatic-express- prefix.

interface Bounds { x0: number; y0: number; x1: number; y1: number }

test.describe('composition: Pneumatic Express travel poster', { tag: '@expensive' }, () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('builds the poster through the UI', async ({ page }) => {
    test.setTimeout(2 * 60 * 60 * 1000);
    process.env.PE_URL ??= '/';

    for (const step of [flow.s01, flow.s02, flow.s03, flow.s04, flow.s05, flow.s06, flow.s07, flow.s08, flow.s09, flow.s09b, flow.s10]) {
      await step(page);
    }

    // The capsule group scales, rotates and slides as one; undoing the slide
    // and the rotation, then redoing both, lands it exactly where it was.
    const cap = await flow.s11(page) as Record<string, Bounds>;
    expect(cap.b1!.x1 - cap.b1!.x0).toBeLessThan(cap.b0!.x1 - cap.b0!.x0);
    expect(cap.undo1).toEqual(cap.b2);
    expect(cap.undo2).toEqual(cap.b1);
    expect(cap.redo).toEqual(cap.b3);

    await flow.s11b(page);

    const line = await flow.s12(page) as { type: string; hasMask: boolean };
    expect(line).toEqual({ type: 'group', hasMask: true });

    for (const step of [flow.s12b, flow.s13, flow.s14]) await step(page);

    // Grid snapping lands the band marquee, drawn 7 px low, on y = 1450.
    const band = await flow.s15(page) as Bounds;
    expect(band.y0).toBe(flow.BAND_Y);

    for (const step of [flow.s16, flow.s17, flow.s18]) await step(page);
    await flow.finish(page);
  });
});
