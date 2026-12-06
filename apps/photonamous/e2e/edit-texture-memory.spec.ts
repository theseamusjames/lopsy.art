import { expect, test, type Page } from './test';
import { openControl } from './edit-panel';
import { openGeneratedImage, openHarness, waitForReady } from './harness';
import { countEmptyTextureImages, countGpuTextures, emptyTextureImages, liveGpuTextures } from './gpu-textures';
import { suiteRenderer } from './gpu-args';
import { isScreenCurrent } from './screen-pictures';

/**
 * Straighten and Perspective change the document's size at every step: the
 * kept rectangle shrinks with the angle and with the tilt. The engine's
 * texture pool once kept two free textures of every size it had seen, so a
 * drag held two more document-sized textures with each picture, and a
 * phone's browser ended the page a few seconds in. The pool now bounds
 * what it keeps free (engine `gpu/pool_policy.rs`); this holds it to that
 * from the page, on both renderers, by counting the textures alive.
 *
 * On WebGL the pool allocates every texture with `texStorage2D`: WebKit's
 * GPU process holds about 250 MB more for a 40 MP photo in a phone-sized
 * window when they are allocated with `texImage2D` and no pixels. The
 * last test holds the engine to never making such a call.
 */

const STEPS = 30;
/** Steps after which the count has stopped rising: the pool keeps a few free textures under its floor. */
const WARM = 10;

test.beforeEach(async ({ page }) => {
  await countGpuTextures(page);
  await page.addInitScript(() => {
    localStorage.setItem('photonamous.edit-tools-open', JSON.stringify({ framing: true, perspective: true, tone: true }));
    localStorage.setItem('photonamous.edit-group', 'framing');
  });
});

async function setValue(page: Page, label: string, value: string): Promise<void> {
  await openControl(page, label);
  const box = page.getByLabel(`${label} value`, { exact: true });
  await box.fill(value);
  await box.press('Enter');
  // The first Vertical step makes the warped 3000 x 2000 picture for the first time: about 7 s on this Mac's
  // software WebGL and several times that on a CI runner, past the 30 s an expect waits by default.
  await expect.poll(() => isScreenCurrent(page), { timeout: 120_000 }).toBe(true);
}

for (const [label, valueAt] of [
  ['Angle', (i: number) => (1 + i * 0.3).toFixed(1)],
  ['Vertical', (i: number) => (5 + i * 1.3).toFixed(1)],
] as const) {
  test(`${label} changed ${STEPS} times leaves no more GPU textures than it did after ${WARM}`, { tag: '@measure' }, async ({ page }) => {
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

test('on WebGL, no texture is allocated by texImage2D without pixels', { tag: '@measure' }, async ({ page }) => {
  test.skip(suiteRenderer !== 'webgl', 'texImage2D is a WebGL call: the WebGPU build never makes one');
  await countEmptyTextureImages(page);
  await openHarness(page, { fullSize: 'held' });
  await openGeneratedImage(page, 3000, 2000);
  await waitForReady(page);
  // Each Angle makes new document-sized textures.
  for (let i = 0; i < 5; i += 1) await setValue(page, 'Angle', (1 + i * 0.3).toFixed(1));
  expect(await emptyTextureImages(page)).toBe(0);
  // The engine made textures through the wrapped context, so the hook saw its calls.
  expect(await liveGpuTextures(page)).toBeGreaterThan(0);
});
