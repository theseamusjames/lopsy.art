import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from './test';
import { openHarness, waitForReady } from './harness';

/**
 * A small crop of a RAW photo needs its full resolution once applied: the
 * Edit view starts loading it while the crop is still being drawn (the
 * engine's prepareCrop), so applying it shows the crop sharp at its final
 * size. The Crop tool's fields are the photo's own pixels throughout, so
 * nothing in it moves when the full size replaces the working image.
 * The page holds the working image (`openHarness`'s `fullSize: 'held'`),
 * so the crop is what asks for the full size, as on a phone, and not the
 * Edit view a moment after the photo opens.
 *
 * A real Fujifilm RAF (40 MP X-Trans): the samples are not in the
 * repository; point LOPSY_RAF_SAMPLES at a directory of them
 * (github.com/theseamusjames/sample-raf-images).
 */
const samples = process.env.LOPSY_RAF_SAMPLES;

function firstSample(): string | null {
  if (!samples || !existsSync(samples)) return null;
  const name = readdirSync(samples)
    .filter((f) => f.toLowerCase().endsWith('.raf'))
    .sort()[0];
  return name ? join(samples, name) : null;
}

interface CropFields {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function cropFields(crop: Locator): Promise<CropFields> {
  const value = async (label: string) => Number(await crop.getByRole('spinbutton', { name: label, exact: true }).inputValue());
  return { x: await value('Left'), y: await value('Top'), width: await value('Width'), height: await value('Height') };
}

async function documentSize(page: Page): Promise<{ width: number; height: number }> {
  return page.evaluate(() => {
    const engine = window.__photonamousScreenEngine;
    if (!engine) throw new Error('no screen engine (a development build is needed)');
    return engine.documentSize();
  });
}

async function isSettled(page: Page): Promise<boolean> {
  return page.evaluate(() => window.__photonamousScreenEngine?.isSettled() ?? false);
}

/** Drags the crop's bottom-right corner to `fraction` of the crop frame's width and height, from its top-left corner. */
async function dragCornerTo(page: Page, crop: Locator, fraction: number): Promise<void> {
  const rect = await crop.getByTestId('crop-rect').boundingBox();
  const corner = await crop.locator('[data-handle="se"]').boundingBox();
  if (!rect || !corner) throw new Error('no crop frame');
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width * fraction, rect.y + rect.height * fraction, { steps: 8 });
  await page.mouse.up();
}

test.describe('Crop on a RAF', () => {
  const sample = firstSample();
  test.skip(!sample, 'Set LOPSY_RAF_SAMPLES to a directory of RAF files to run this test');
  test.setTimeout(15 * 60_000);

  test.beforeEach(async ({ page }) => {
    await openHarness(page, { fullSize: 'held' });
    await page.getByTestId('harness-file').setInputFiles(sample ?? '');
    await waitForReady(page, 120_000);
    // Held on its working image, far below 50 %.
    expect(await isSettled(page)).toBe(false);
  });

  test('a small crop loads the full resolution while it is drawn, and is applied as drawn', async ({ page }) => {
    const edit = page.getByTestId('edit-view');
    const badge = edit.getByTestId('loading-badge');
    await edit.getByTitle('Crop (R)', { exact: true }).click();
    const crop = page.getByTestId('crop-tool');
    await expect(crop).toBeVisible();

    // The whole photo in its own pixels, not the working image's.
    const whole = await cropFields(crop);
    const working = await documentSize(page);
    expect(whole.width).toBeGreaterThan(working.width * 1.5);
    // Opening Crop loads nothing.
    await page.waitForTimeout(1000);
    await expect(badge).toHaveCount(0);
    expect(await isSettled(page)).toBe(false);

    // A crop an eighth of the photo across: shown, once applied, well past 50 %.
    await dragCornerTo(page, crop, 0.125);
    await expect(badge).toHaveText('Loading full resolution…', { timeout: 10_000 });
    await expect(crop).toBeVisible();
    const drawn = await cropFields(crop);
    const frame = await crop.getByTestId('crop-rect').boundingBox();
    expect(drawn.width).toBeLessThan(whole.width / 4);

    // The full size comes in while Crop is open: the document is the photo's own size, and nothing in the tool moved.
    await expect.poll(() => isSettled(page), { timeout: 10 * 60_000, intervals: [500] }).toBe(true);
    await expect(badge).toHaveCount(0);
    await expect(crop).toBeVisible();
    expect(await documentSize(page)).toEqual({ width: whole.width, height: whole.height });
    expect(await cropFields(crop)).toEqual(drawn);
    const frameAfter = await crop.getByTestId('crop-rect').boundingBox();
    if (!frame || !frameAfter) throw new Error('no crop frame');
    for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(frameAfter[key] - frame[key])).toBeLessThanOrEqual(1);

    // Applied: the crop drawn, at full size, shown at once at its final fit with nothing left to load.
    await crop.getByRole('button', { name: 'Done' }).click();
    await expect(crop).toHaveCount(0);
    expect(await documentSize(page)).toEqual({ width: drawn.width, height: drawn.height });
    await expect(badge).toHaveCount(0);
    const zoom = await edit.getByTestId('zoom-readout').inputValue();
    expect(Number(zoom.replace('%', ''))).toBeGreaterThanOrEqual(50);
    await page.waitForTimeout(1000);
    await expect(edit.getByTestId('zoom-readout')).toHaveValue(zoom);
    expect(await page.evaluate(() => window.__photosHarness?.steps)).toEqual(['Crop']);
  });

  test('a large crop loads nothing, and a small one cancelled leaves the photo as it was', async ({ page }) => {
    const edit = page.getByTestId('edit-view');
    const badge = edit.getByTestId('loading-badge');
    await edit.getByTitle('Crop (R)', { exact: true }).click();
    const crop = page.getByTestId('crop-tool');
    await expect(crop).toBeVisible();
    const whole = await cropFields(crop);

    // Most of the photo: shown far below 50 % once applied.
    await dragCornerTo(page, crop, 0.8);
    await page.waitForTimeout(1500);
    await expect(badge).toHaveCount(0);
    expect(await isSettled(page)).toBe(false);

    // Smaller: it starts. Cancelled, the photo is whole and uncropped, and stays so when the full size comes.
    await dragCornerTo(page, crop, 0.1);
    await expect(badge).toHaveText('Loading full resolution…', { timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(crop).toHaveCount(0);
    await expect.poll(() => isSettled(page), { timeout: 10 * 60_000, intervals: [500] }).toBe(true);
    expect(await documentSize(page)).toEqual({ width: whole.width, height: whole.height });
    expect(await page.evaluate(() => window.__photosHarness?.steps ?? [])).toEqual([]);
  });

  test('a small crop applied before its full resolution has come shows at its final size, and only sharpens', async ({ page }) => {
    const edit = page.getByTestId('edit-view');
    const badge = edit.getByTestId('loading-badge');
    const readout = edit.getByTestId('zoom-readout');
    await edit.getByTitle('Crop (R)', { exact: true }).click();
    const crop = page.getByTestId('crop-tool');
    await dragCornerTo(page, crop, 0.125);
    const drawn = await cropFields(crop);
    await crop.getByRole('button', { name: 'Done' }).click();
    await expect(crop).toHaveCount(0);
    // Still loading: the working image, enlarged to the crop's final fit.
    await expect(badge).toHaveText('Loading full resolution…');
    expect(await isSettled(page)).toBe(false);
    const early = Number((await readout.inputValue()).replace('%', ''));
    expect(early).toBeGreaterThanOrEqual(50);

    await expect.poll(() => isSettled(page), { timeout: 10 * 60_000, intervals: [500] }).toBe(true);
    await expect(badge).toHaveCount(0);
    expect(await documentSize(page)).toEqual({ width: drawn.width, height: drawn.height });
    const late = Number((await readout.inputValue()).replace('%', ''));
    expect(Math.abs(late - early)).toBeLessThanOrEqual(1);
  });
});
