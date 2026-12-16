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

interface ThumbnailInk {
  /** Columns and rows of the thumbnail canvas with any alpha, or null when it has none. */
  columns: [number, number] | null;
  rows: [number, number] | null;
  /** Width of the inked columns as a share of the canvas width, 0 to 1. */
  widthShare: number;
  maxAlpha: number;
}

/**
 * Where the active layer's Layers-panel thumbnail has ink. A thumbnail cut
 * to the layer's content rect spreads a wide stroke across the canvas; one
 * read from the whole document-sized texture shrinks it to the stroke's
 * share of the document (#2028). Reads the whole canvas, not one pixel: a
 * one-pixel strip is drawn on a row that depends on where the strip is
 * centred, not on whether the thumbnail is right.
 */
async function thumbnailInk(page: Page): Promise<ThumbnailInk> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string } };
    };
    const id = store.getState().document.activeLayerId;
    const canvas = document.querySelector(`[data-layer-id="${id}"] canvas`) as HTMLCanvasElement | null;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) throw new Error(`no thumbnail canvas for the active layer ${id}`);
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let x0 = width, y0 = height, x1 = -1, y1 = -1, maxAlpha = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const a = data[(y * width + x) * 4 + 3]!;
        if (a === 0) continue;
        maxAlpha = Math.max(maxAlpha, a);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    return x1 < 0
      ? { columns: null, rows: null, widthShare: 0, maxAlpha }
      : { columns: [x0, x1] as [number, number], rows: [y0, y1] as [number, number], widthShare: (x1 - x0 + 1) / width, maxAlpha };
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
  // A stroke across the middle, 650 px of the document's 2048: cut to its
  // content rect the thumbnail is a strip across the whole canvas, read from
  // the whole texture it covers a third of it.
  const a = await docToScreen(page, 700, 1024);
  const b = await docToScreen(page, 1350, 1024);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 12, a.y);
  await page.mouse.up();

  await expect
    .poll(async () => (await thumbnailInk(page)).widthShare, {
      message: 'the thumbnail shows the stroke cut to its content rect, across the canvas',
      timeout: 10_000,
    })
    .toBeGreaterThan(0.8)
    .catch(async (e: Error) => {
      throw new Error(`${e.message}\nThe thumbnail's ink: ${JSON.stringify(await thumbnailInk(page))}`);
    });
  await page.waitForTimeout(500);
  const afterStroke = await takeLog(page, true);
  // The rect was read, and only through the pixel-pack buffer.
  expect(strips(afterStroke, false)).toBeGreaterThan(0);
  expect(strips(afterStroke, true)).toBe(0);

  await page.keyboard.press('Control+z');
  await expect
    .poll(async () => (await thumbnailInk(page)).maxAlpha, { message: 'the thumbnail is clear after the undo', timeout: 10_000 })
    .toBe(0)
    .catch(async (e: Error) => {
      throw new Error(`${e.message}\nThe thumbnail's ink: ${JSON.stringify(await thumbnailInk(page))}`);
    });
  await page.waitForTimeout(500);
  const afterUndo = await takeLog(page, false);
  expect(strips(afterUndo, true)).toBe(0);
});
