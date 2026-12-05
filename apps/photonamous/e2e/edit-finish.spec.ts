import { expect, test, type Page } from './test';
import { imageStats, openGeneratedImage, openHarness, waitForReady } from './harness';
import { openTool } from './edit-panel';

const VIGNETTE_SLIDERS = ['Vignette', 'Midpoint', 'Roundness', 'Feather'];

/**
 * The Finish group (spec 5.4): Vignette, its shape, and Grain. Grain is seeded per
 * photo, so two exports of the same photo have exactly the same grain.
 */

async function setValue(page: Page, label: string, value: string): Promise<void> {
  await openTool(page, VIGNETTE_SLIDERS.includes(label) ? 'Vignette' : 'Grain');
  const readout = page.getByLabel(`${label} value`);
  await readout.fill(value);
  await readout.press('Enter');
}

/** How much a flat grey photo of this size varies once Grain is at 100. */
async function grainSpread(page: Page, width: number, height: number): Promise<number> {
  await openHarness(page);
  await openGeneratedImage(page, width, height, 'image/png', ['#808080', '#808080', '#808080']);
  await waitForReady(page);
  await setValue(page, 'Grain', '100');
  await exportBytes(page, 0);
  return (await imageStats(page, { kind: 'export', index: 0 })).spread;
}

async function exportBytes(page: Page, index: number): Promise<string> {
  await page.getByRole('button', { name: 'Export' }).click();
  await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, index);
  return page.evaluate(async (n) => {
    const blob = window.__photosHarness?.exports[n]?.blob;
    if (!blob) throw new Error('no export');
    const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }, index);
}

test('grain is the same in every export of a photo, and the vignette shape changes the corners', async ({ page }) => {
  await openHarness(page);
  // A flat mid grey: grain is the only texture, the vignette the only gradient.
  await openGeneratedImage(page, 480, 320, 'image/png', ['#808080', '#808080', '#808080']);
  await waitForReady(page);

  const plain = await exportBytes(page, 0);
  await setValue(page, 'Grain', '60');
  const grainy = await exportBytes(page, 1);
  const again = await exportBytes(page, 2);
  expect(grainy).not.toBe(plain);
  expect(again).toBe(grainy);
  expect((await imageStats(page, { kind: 'export', index: 1 })).spread).toBeGreaterThan((await imageStats(page, { kind: 'export', index: 0 })).spread);

  await setValue(page, 'Grain', '0');
  await setValue(page, 'Vignette', '60');
  await exportBytes(page, 3);
  const vignette = await imageStats(page, { kind: 'export', index: 3 });
  await setValue(page, 'Midpoint', '10');
  await exportBytes(page, 4);
  const smaller = await imageStats(page, { kind: 'export', index: 4 });
  // A positive vignette darkens; a smaller midpoint darkens more of the frame.
  expect(vignette.mean).toBeLessThan(128);
  expect(smaller.mean).toBeLessThan(vignette.mean);
});

test('grain is sized on the frame, not in pixels: a small photo\'s is finer and fainter in its own pixels', async ({ page }) => {
  // The same settings on a photo four times as wide: each of its pixels is four times as much of a grain cell,
  // so pixel for pixel it varies more. In pixels of the photo's own, the two would vary alike.
  const small = await grainSpread(page, 400, 260);
  const large = await grainSpread(page, 1600, 1040);
  expect(small).toBeGreaterThan(0);
  expect(large).toBeGreaterThan(1.5 * small);
});
