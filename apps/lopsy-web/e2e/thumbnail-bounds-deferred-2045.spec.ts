import { test, expect, type Page } from './fixtures';
import { waitForStore, createDocument, docToScreen, skipOnWgpu } from './helpers';

skipOnWgpu(test, 'tells synchronous from deferred readPixels on the WebGL context');

// #2045 — since #2029 the Layers-panel thumbnail cut itself to the layer's
// content rect, and read that rect with the in-turn `getLayerContentBounds`,
// a synchronous `readPixels` on WebGL. The thumbnail refresh after every
// stroke and undo then blocked the main thread until the GPU had drained
// (1.6 s at 4K on SwiftShader), the stall #1790 had removed. The rect is now
// read deferred, into a pixel-pack buffer behind a fence, like the thumbnail.

interface ReadLog {
  __readPixelsLog: Array<{ w: number; h: number; sync: boolean }>;
  __countReadPixels: boolean;
}

async function installReadPixelsLog(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as ReadLog;
    w.__readPixelsLog = [];
    w.__countReadPixels = false;
    const proto = WebGL2RenderingContext.prototype;
    const original = proto.readPixels as (...args: unknown[]) => void;
    (proto as unknown as { readPixels: (...args: unknown[]) => void }).readPixels = function (
      this: WebGL2RenderingContext,
      ...args: unknown[]
    ) {
      // The deferred form reads into the bound pixel-pack buffer at an
      // offset (a number); the synchronous form into an array it returns.
      if (w.__countReadPixels) w.__readPixelsLog.push({ w: Number(args[2]), h: Number(args[3]), sync: typeof args[6] !== 'number' });
      return original.apply(this, args);
    };
  });
}

async function takeLog(page: Page, keepCounting: boolean): Promise<ReadLog['__readPixelsLog']> {
  return page.evaluate((on) => {
    const w = window as unknown as ReadLog;
    const log = w.__readPixelsLog;
    w.__readPixelsLog = [];
    w.__countReadPixels = on;
    return log;
  }, keepCounting);
}

/** Alpha at the centre of the active layer's Layers-panel thumbnail. */
async function thumbnailCentreAlpha(page: Page): Promise<number> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string } };
    };
    const id = store.getState().document.activeLayerId;
    const canvas = document.querySelector(`[data-layer-id="${id}"] canvas`) as HTMLCanvasElement | null;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return -1;
    return ctx.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3]!;
  });
}

/** The content-bounds strips: a 2048 × 2048 layer reduced to one row or one column. */
function strips(log: ReadLog['__readPixelsLog'], sync: boolean): number {
  return log.filter((r) => r.sync === sync && ((r.w === 2048 && r.h === 1) || (r.w === 1 && r.h === 2048))).length;
}

test('#2045: the thumbnail refresh after a stroke and an undo reads the content rect without blocking', async ({ page, isMobile }) => {
  test.skip(isMobile, 'layer panel requires sidebar, hidden on touch devices');
  await installReadPixelsLog(page);
  await page.goto('/');
  await waitForStore(page);
  await createDocument(page, 2048, 2048, true);
  await page.waitForSelector('[data-testid="canvas-container"]');
  await page.waitForTimeout(300);
  await page.locator('[aria-label="Add Layer"]').click();
  await page.waitForTimeout(200);

  await page.keyboard.press('b');
  await takeLog(page, true);
  // A stroke through the middle, so the thumbnail's centre turns opaque.
  const a = await docToScreen(page, 700, 1024);
  const b = await docToScreen(page, 1350, 1024);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 12, a.y);
  await page.mouse.up();

  await expect.poll(() => thumbnailCentreAlpha(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const afterStroke = await takeLog(page, true);
  // The rect was read, and only through the pixel-pack buffer.
  expect(strips(afterStroke, false)).toBeGreaterThan(0);
  expect(strips(afterStroke, true)).toBe(0);

  await page.keyboard.press('Control+z');
  await expect.poll(() => thumbnailCentreAlpha(page), { timeout: 10_000 }).toBe(0);
  await page.waitForTimeout(500);
  const afterUndo = await takeLog(page, false);
  expect(strips(afterUndo, true)).toBe(0);
});
