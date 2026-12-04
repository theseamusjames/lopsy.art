import { test, expect } from '@playwright/test';
import * as flow from './composition-moray-eel.flow.ts';

// "Moray Eel": a skate-brand logo badge built entirely through the editor UI
// (see e2e/GUIDE.md). It doubles as the capture script for the tutorial
// tutorials/skate-moray-eel-skateboard-logo. Screenshots land in
// e2e/screenshots with a moray-eel- prefix.

const STOP = Number(process.env.MORAY_STOP ?? 999);

test.describe('composition: Moray Eel skate logo', () => {
  test.use({ viewport: { width: 1600, height: 1000 }, actionTimeout: 60000 });

  test('builds the badge through the UI', async ({ page }) => {
    test.setTimeout(4 * 60 * 60 * 1000);
    const log = (s: string) => console.log(`[moray] ${s}`);

    await flow.s01(page); log('s01');
    if (STOP <= 1) return;
    await flow.s02(page); log('s02');
    if (STOP <= 2) return;
    await flow.s03(page); log('s03');
    if (STOP <= 3) return;
    const rays = await flow.s04(page); log(`s04 ${JSON.stringify(rays)}`);
    expect(rays.undone).not.toBe(rays.before);
    expect(rays.redone).toBe(rays.before);
    if (STOP <= 4) return;
    await flow.s05(page); log('s05');
    if (STOP <= 5) return;
    log(`s06 ${JSON.stringify(await flow.s06(page))}`);
    if (STOP <= 6) return;
    for (const [i, st] of [[7, flow.s07], [8, flow.s08], [9, flow.s09], [10, flow.s10], [11, flow.s11], [12, flow.s12], [13, flow.s13]] as const) {
      await st(page); log(`s${i}`);
      if (STOP <= i) { log(JSON.stringify(await flow.layers(page), null, 1)); return; }
    }
    const hist = await flow.s14(page) as { before: string; moved: string; undone: string; back5: string; fwd5: string };
    log(`s14 ${JSON.stringify(hist)}`);
    expect(hist.moved).not.toBe(hist.before);
    expect(hist.undone).toBe(hist.before);
    if (STOP <= 14) return;
    await flow.s15(page); log('s15');
    if (STOP <= 15) return;
    const rt = await flow.s16(page, 'e2e/screenshots/Moray Eel.png', 'e2e/screenshots/moray-eel.lopsy');
    log(`s16 ${JSON.stringify(rt)}`);
    log(JSON.stringify(await flow.layers(page), null, 1));
    log(JSON.stringify(await flow.layers(page), null, 1));
  });
});
