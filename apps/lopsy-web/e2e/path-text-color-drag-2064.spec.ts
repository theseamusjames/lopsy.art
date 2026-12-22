// #2064 — dragging the Text color picker over large path text re-rasterized
// the text on a Canvas2D and uploaded the whole ink box on every
// pointer-move. During the drag (the picker's press to its release) the
// re-render now waits out the time its last upload's bytes take, and the
// colour the drag ends on is the one drawn.
//
// Uploads are recorded by hooking WebGL2's texSubImage2D: a path-text
// re-render uploads the ink box (megabytes); nothing else in this drag
// uploads anything that large. The throttle paces by the render's 8-bit
// RGBA bytes; on a float layer texture the engine converts them to halves
// first, so the call carries twice that, and the spacing is checked against
// the upload's width × height × 4. Under SwiftShader each move already waits
// for a slow frame, so how many renders the throttle saves depends on the
// machine (the unit tests in src/engine-wasm pin that); what this checks in
// the browser is the real picker's burst, the spacing, and the final colour.

import { test, expect, type Page } from './fixtures';
import { createDocument, docToScreen, setToolOption, waitForStore } from './helpers';

/** Bytes of a texSubImage2D upload above which it is the path text's ink box. */
const LARGE_UPLOAD_BYTES = 1_000_000;
const MOVES = 30;

/** The throttle's pace (src/engine-wasm/path-text-throttle.ts `UPLOAD_BYTES_PER_MS`). */
const UPLOAD_BYTES_PER_MS = 64 * 1024;

interface Upload {
  at: number;
  /** The upload's width × height × 4: the RGBA8 bytes the throttle counts. */
  rgba8Bytes: number;
}

declare global {
  interface Window {
    __largeUploads?: Upload[];
  }
}

async function clickDoc(page: Page, x: number, y: number): Promise<void> {
  const p = await docToScreen(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
}

async function textLayer(page: Page): Promise<{ id: string; pathId?: string; x: number; y: number }> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; type: string; pathId?: string; x: number; y: number }> } };
    };
    const layer = store.getState().document.layers.find((l) => l.type === 'text');
    if (!layer) throw new Error('no text layer');
    return { id: layer.id, pathId: layer.pathId, x: layer.x, y: layer.y };
  });
}

/** The colour of the layer's fully covered pixels, as the most common opaque RGB. */
async function solidColor(page: Page, layerId: string): Promise<[number, number, number] | null> {
  return page.evaluate(async (id) => {
    const read = (window as unknown as Record<string, unknown>).__readLayerPixels as (id: string) => Promise<{ pixels: number[] }>;
    const { pixels } = await read(id);
    const counts = new Map<string, number>();
    for (let i = 0; i < pixels.length; i += 4) {
      if ((pixels[i + 3] ?? 0) < 255) continue;
      const key = `${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let best: string | null = null;
    let most = 0;
    for (const [key, n] of counts) {
      if (n > most) {
        best = key;
        most = n;
      }
    }
    return best ? (best.split(',').map(Number) as [number, number, number]) : null;
  }, layerId);
}

function hexToRgb(hex: string): [number, number, number] {
  const v = hex.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

test.describe('#2064 text colour drag on path text', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'text options bar requires desktop viewport');
    await page.addInitScript((threshold) => {
      window.__largeUploads = [];
      const original = WebGL2RenderingContext.prototype.texSubImage2D;
      WebGL2RenderingContext.prototype.texSubImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        const data = args.find((a): a is ArrayBufferView => ArrayBuffer.isView(a));
        if (data && data.byteLength > threshold) {
          const [, , , , width, height] = args;
          window.__largeUploads?.push({ at: performance.now(), rgba8Bytes: Number(width) * Number(height) * 4 });
        }
        return (original as (...a: unknown[]) => void).apply(this, args);
      } as typeof original;
    }, LARGE_UPLOAD_BYTES);
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 3200, 1200, true);
    await page.waitForTimeout(300);
  });

  test('spaces the re-renders by their upload during the drag, and ends on the colour picked', async ({ page }) => {
    // A straight path across the document.
    await page.keyboard.press('p');
    await clickDoc(page, 100, 700);
    await clickDoc(page, 3100, 700);
    await page.locator('[aria-label="Commit path"]').click();
    await page.waitForTimeout(200);

    await page.keyboard.press('t');
    await setToolOption(page, 'Size', 400);
    await clickDoc(page, 200, 300);
    await page.keyboard.type('HELLO WORLD');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);

    const before = await textLayer(page);
    const pathId = await page.evaluate(() => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { paths: Array<{ id: string }> } };
      return store.getState().paths[0]!.id;
    });
    await page.locator('[aria-label="Text path"]').selectOption(pathId);
    await expect.poll(async () => {
      const l = await textLayer(page);
      return l.pathId === pathId && (l.x !== before.x || l.y !== before.y);
    }, { timeout: 15000 }).toBe(true);
    await page.waitForTimeout(400);

    const colorButton = page.getByRole('toolbar', { name: 'Text options' }).locator('[aria-label="Text color"]');
    await colorButton.click();
    const picker = page.getByRole('dialog', { name: 'Text color picker' });
    await expect(picker).toBeVisible();
    const sv = picker.getByRole('slider', { name: 'Saturation and brightness' });
    const box = (await sv.boundingBox())!;

    const uploadsBefore = await page.evaluate(() => window.__largeUploads?.length ?? 0);
    await page.mouse.move(box.x + 4, box.y + box.height - 4);
    await page.mouse.down();
    for (let move = 1; move <= MOVES; move++) {
      const t = move / MOVES;
      await page.mouse.move(box.x + 4 + t * (box.width - 8), box.y + box.height - 4 - t * (box.height - 8));
      await page.waitForTimeout(30);
    }
    const duringDrag = await page.evaluate((from) => (window.__largeUploads ?? []).slice(from), uploadsBefore);
    await page.mouse.up();
    const finalHex = await picker.locator('[aria-label="Hex color"]').inputValue();
    await page.waitForTimeout(800);
    const all = await page.evaluate((from) => (window.__largeUploads ?? []).slice(from), uploadsBefore);

    // The drag re-renders as it goes, never more than once a move, and once more after it.
    expect(duringDrag.length).toBeGreaterThan(1);
    expect(all.length).toBeLessThanOrEqual(MOVES + 1);
    // Each upload of the drag waits out the time its predecessor's bytes take (a little slack for the clock).
    for (let i = 1; i < duringDrag.length; i++) {
      const gap = duringDrag[i]!.at - duringDrag[i - 1]!.at;
      expect(gap).toBeGreaterThanOrEqual(duringDrag[i - 1]!.rgba8Bytes / UPLOAD_BYTES_PER_MS - 2);
    }

    await colorButton.click();
    await expect(picker).toBeHidden();
    const layer = await textLayer(page);
    const drawn = await solidColor(page, layer.id);
    expect(drawn).not.toBeNull();
    const want = hexToRgb(finalHex);
    for (let c = 0; c < 3; c++) expect(Math.abs(drawn![c]! - want[c]!)).toBeLessThanOrEqual(2);
  });
});
