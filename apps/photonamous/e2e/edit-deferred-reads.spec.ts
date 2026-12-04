import { expect, test, type Page } from './test';
import { suiteRenderer } from './gpu-args';
import { openFlatImage, openHarness, waitForPreview, waitForReady } from './harness';
import { maskPanel, newMask } from './masks';
import { framesPass, isScreenCurrent, renderCount } from './screen-pictures';

/**
 * The Edit view's reads of the engine never block the page on the GPU
 * (#1897, #1898).
 *
 * - The pixel readout's read, armed by a hover move, is dropped when a
 *   press starts a stroke or a pan before it is due, so it never lands in
 *   the gesture; and the readout of a pointer that hovers reads the frame
 *   as drawn, through the engine's deferred read.
 * - The histogram read after a commit, and the readout's, go through the
 *   engine's deferred read on WebGL: `readPixels` into a pixel-pack buffer
 *   behind a fence (the call's last argument is an offset), never the
 *   synchronous `readPixels` into an array, which waits for everything the
 *   GPU has queued.
 *
 * A hook on `WebGL2RenderingContext.prototype.readPixels` logs every read
 * with its JavaScript stack, which names the engine export that made it.
 * Nothing here waits on a time except the press held still, which is
 * longer than the readout's 100 ms on purpose.
 */

interface ReadLog {
  /** Whether the read went into a pixel-pack buffer (an offset), not into an array. */
  readonly isPacked: boolean;
  readonly width: number;
  readonly height: number;
  readonly stack: string;
}

declare global {
  interface Window {
    __readPixelsLog?: ReadLog[];
  }
}

/** Logs every WebGL `readPixels` of the page from its first script. */
async function hookReadPixels(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Error.stackTraceLimit = 200;
    const log: ReadLog[] = [];
    window.__readPixelsLog = log;
    if (typeof WebGL2RenderingContext === 'undefined') return;
    const proto = WebGL2RenderingContext.prototype as unknown as { readPixels: (...args: unknown[]) => void };
    const original = proto.readPixels;
    proto.readPixels = function (this: unknown, ...args: unknown[]) {
      log.push({ isPacked: typeof args[6] === 'number', width: Number(args[2]), height: Number(args[3]), stack: new Error().stack ?? '' });
      return original.apply(this, args);
    };
  });
}

/** The reads logged since the last call, emptied. */
async function takeReads(page: Page): Promise<ReadLog[]> {
  return page.evaluate(() => (window.__readPixelsLog ?? []).splice(0));
}

/** The reads one engine export made: its stack names the glue function. */
const readsOf = (reads: readonly ReadLog[], exportName: string) => reads.filter((r) => r.stack.includes(exportName));

const parkedReads = (page: Page): Promise<number> => page.evaluate(() => window.__photonamousParkedReads?.() ?? 0);

/** A point on the photo, in page pixels, at fractions of the canvas (the photo fills its middle). */
async function onPhoto(page: Page, fx: number, fy: number): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId('edit-canvas').boundingBox();
  if (!box) throw new Error('no canvas');
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

/**
 * Hovers onto the photo and presses at once, as a person who moves to
 * where they paint does: the hover arms the readout's read. The press is
 * held still for longer than the readout's 100 ms, then dragged and let
 * go, and the pointer leaves the photo.
 */
async function hoverThenDrag(page: Page): Promise<void> {
  const from = await onPhoto(page, 0.4, 0.5);
  const to = await onPhoto(page, 0.6, 0.5);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.waitForTimeout(250);
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

async function openPhoto(page: Page): Promise<void> {
  await hookReadPixels(page);
  await openHarness(page, { fullSize: 'held' });
  await openFlatImage(page, '#b4b4b4');
  await waitForReady(page);
  await waitForPreview(page, 0);
  await page.mouse.move(2, 2);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
}

/** Waits until nothing the gesture started is still to be drawn or read. */
async function settle(page: Page): Promise<void> {
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  await expect.poll(() => parkedReads(page)).toBe(0);
  await framesPass(page);
}

test.describe('Reads that never block the page', () => {
  test('a brush stroke pressed straight after a hover makes no readout read (#1897)', async ({ page }) => {
    await openPhoto(page);
    await page.getByRole('button', { name: 'Mask', exact: true }).click();
    await newMask(page, 'Brush');
    await expect(page.getByRole('group', { name: 'Mask 1 brush' })).toBeVisible();
    await expect(maskPanel(page)).toBeVisible();
    await settle(page);
    const samples = await renderCount(page, 'sampleReads');
    await takeReads(page);

    await hoverThenDrag(page);
    await expect.poll(() => page.evaluate(() => [...(window.__photosHarness?.steps ?? [])].at(-1))).toBe('Mask 1: brush stroke');
    await settle(page);

    expect(await renderCount(page, 'sampleReads'), 'the readout read nothing during the stroke').toBe(samples);
    const reads = await takeReads(page);
    expect(readsOf(reads, 'sampleColor'), 'no readout read reached the engine').toEqual([]);
    const blocking = reads.filter((r) => !r.isPacked);
    expect(blocking.map((r) => `${r.width}×${r.height}`), 'no synchronous readPixels during the stroke').toEqual([]);
  });

  test('a pan pressed straight after a hover makes no readout read (#1897)', async ({ page }) => {
    await openPhoto(page);
    const samples = await renderCount(page, 'sampleReads');
    await takeReads(page);

    await hoverThenDrag(page);
    await settle(page);

    expect(await renderCount(page, 'sampleReads'), 'the readout read nothing during the pan').toBe(samples);
    expect(readsOf(await takeReads(page), 'sampleColor')).toEqual([]);
  });

  test('the readout of a pointer that hovers reads through the deferred read (#1897, #1898)', async ({ page }) => {
    test.skip(suiteRenderer !== 'webgl', 'The deferred read is the WebGL engine’s: WebGPU reads nothing synchronously');
    await openPhoto(page);
    await takeReads(page);
    const at = await onPhoto(page, 0.5, 0.5);
    await page.mouse.move(at.x, at.y);
    await expect(page.getByTestId('pixel-readout')).toHaveText(/^R \d+ G \d+ B \d+$/);
    const reads = readsOf(await takeReads(page), 'sampleColor');
    expect(reads.length, 'the readout read the engine').toBeGreaterThan(0);
    expect(reads.filter((r) => !r.isPacked), 'every readout read went through a pixel-pack buffer').toEqual([]);
  });

  test('the histogram read after a slider is let go is not a blocking readPixels (#1898)', async ({ page }) => {
    test.skip(suiteRenderer !== 'webgl', 'The deferred read is the WebGL engine’s: WebGPU reads nothing synchronously');
    await openPhoto(page);
    const histograms = (await renderCount(page, 'histogramReads')) ?? 0;
    await takeReads(page);

    const slider = page.getByTestId('edit-panel').getByRole('slider', { name: 'Exposure', exact: true });
    await slider.scrollIntoViewIfNeeded();
    const box = await slider.boundingBox();
    if (!box) throw new Error('no Exposure slider');
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.5, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, y, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(() => [...(window.__photosHarness?.steps ?? [])].length)).toBe(1);
    await expect.poll(async () => (await renderCount(page, 'histogramReads')) ?? 0).toBeGreaterThan(histograms);
    await settle(page);

    const reads = readsOf(await takeReads(page), 'readDevelopHistogram');
    expect(reads.length, 'the histogram was read').toBeGreaterThan(0);
    expect(reads.filter((r) => !r.isPacked).map((r) => `${r.width}×${r.height}`), 'every histogram read went through a pixel-pack buffer').toEqual([]);
  });
});
