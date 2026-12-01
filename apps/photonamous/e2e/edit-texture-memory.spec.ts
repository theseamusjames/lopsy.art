import { expect, test, type Page } from './test';
import { openGeneratedImage, openHarness, waitForReady } from './harness';
import { countGpuTextures, liveGpuTextures } from './gpu-textures';
import { isScreenCurrent } from './screen-pictures';

/**
 * Straighten and Perspective change the document's size at every step: the
 * kept rectangle shrinks with the angle and with the tilt. The engine's
 * texture pool once kept two free textures of every size it had seen, so a
 * drag held two more document-sized textures with each picture, and a
 * phone's browser ended the page a few seconds in. The pool now bounds
 * what it keeps free (engine `gpu/pool_policy.rs`); this holds it to that
 * from the page, on both renderers, by counting the textures alive.
 */

const STEPS = 30;
/** Steps after which the count has stopped rising: the pool keeps a few free textures under its floor. */
const WARM = 10;

test.beforeEach(async ({ page }) => {
  await countGpuTextures(page);
  await page.addInitScript(() => {
    localStorage.setItem('photonamous.edit-sections', JSON.stringify(['framing', 'perspective', 'tone']));
  });
});

async function setValue(page: Page, label: string, value: string): Promise<void> {
  const box = page.getByLabel(`${label} value`, { exact: true });
  await box.fill(value);
  await box.press('Enter');
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
}

for (const [label, valueAt] of [
  ['Angle', (i: number) => (1 + i * 0.3).toFixed(1)],
  ['Vertical', (i: number) => (5 + i * 1.3).toFixed(1)],
] as const) {
  test(`${label} changed ${STEPS} times leaves no more GPU textures than it did after ${WARM}`, async ({ page }) => {
    // A Vertical step re-renders the warped 3000 x 2000 photo: about 6.5 s on
    // software WebGL, so 30 steps alone take over three minutes.
    test.setTimeout(420_000);
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 3000, 2000);
    await waitForReady(page);
    let warm = 0;
    for (let i = 0; i < STEPS; i += 1) {
      await setValue(page, label, valueAt(i));
      if (i === WARM - 1) warm = await liveGpuTextures(page);
    }
    const end = await liveGpuTextures(page);
    console.log(`${label}: ${warm} textures after ${WARM} steps, ${end} after ${STEPS}`);
    // Before the bound: two more with every step, 40 more here.
    expect(end).toBeLessThanOrEqual(warm + 4);
  });
}
