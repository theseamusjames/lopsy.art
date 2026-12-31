// #2072 — dragging an anchor or a handle of a path with the Pen tool
// re-rasterized the text bound to that path and uploaded its whole ink box
// on every pointer-move: the Text color and slider drags were paced
// (#2064), path edits were not. The Pen tool's edit drag is now a burst of
// the same throttle: each re-render waits out the time its last upload's
// bytes take, and the shape the drag ends on is the one drawn.
//
// Uploads are recorded by hooking WebGL2's texSubImage2D, as in
// path-text-color-drag-2064.spec.ts, which says why the spacing is checked
// against width × height × 4. An ink box over 4 MB arrives in several calls,
// one row band each (texture_pool.rs `tex_sub_image_2d_as_halves`), counted
// here as one render. A piece is told by its rectangle, not its timing: under
// SwiftShader, and more so with the suite's other worker busy, a call can
// stall for hundreds of ms on either side. Under SwiftShader each move
// already waits for a slow frame, so the unit tests in src/tools/path pin
// that the drag starts and ends the burst; this checks the real Pen drag,
// the spacing, and that the text follows the final curve.

import { test, expect, type Page } from './fixtures';
import { createDocument, docToScreen, setToolOption, waitForStore } from './helpers';

/** Bytes of a texSubImage2D upload above which it is the path text's ink box. */
const LARGE_UPLOAD_BYTES = 1_000_000;
const MOVES = 20;

/** The throttle's pace (src/engine-wasm/path-text-throttle.ts `UPLOAD_BYTES_PER_MS`). */
const UPLOAD_BYTES_PER_MS = 64 * 1024;

interface Upload {
  at: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** The upload's width × height × 4: the RGBA8 bytes the throttle counts. */
  rgba8Bytes: number;
}

declare global {
  interface Window {
    __largeUploads?: Upload[];
  }
}

interface LayerPlacement {
  id: string;
  pathId?: string;
  x: number;
  y: number;
}

/**
 * One re-render's upload, from the texSubImage2D calls that carried it: the
 * engine splits a large ink box into row bands, each starting on the row the
 * previous band ended, at the same x and width.
 */
function renders(uploads: readonly Upload[]): Upload[] {
  const out: Upload[] = [];
  for (const u of uploads) {
    const last = out[out.length - 1];
    if (last && u.x === last.x && u.width === last.width && u.y === last.y + last.height) {
      last.rgba8Bytes += u.rgba8Bytes;
      last.height += u.height;
    } else {
      out.push({ ...u });
    }
  }
  return out;
}

async function clickDoc(page: Page, x: number, y: number): Promise<void> {
  const p = await docToScreen(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
}

async function textLayer(page: Page): Promise<LayerPlacement> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; type: string; pathId?: string; x: number; y: number }> } };
    };
    const layer = store.getState().document.layers.find((l) => l.type === 'text');
    if (!layer) throw new Error('no text layer');
    return { id: layer.id, pathId: layer.pathId, x: layer.x, y: layer.y };
  });
}

/** The top edge of the layer's opaque pixels, in document rows. */
async function inkTop(page: Page, layerId: string): Promise<number | null> {
  return page.evaluate(async (id) => {
    const read = (window as unknown as Record<string, unknown>).__readLayerPixels as (
      id: string,
    ) => Promise<{ pixels: number[]; width: number; height: number; x?: number; y?: number }>;
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; y: number }> } };
    };
    const { pixels, width } = await read(id);
    const layer = store.getState().document.layers.find((l) => l.id === id);
    for (let i = 3; i < pixels.length; i += 4) {
      if ((pixels[i] ?? 0) > 128) return Math.floor((i - 3) / 4 / width) + (layer?.y ?? 0);
    }
    return null;
  }, layerId);
}

test.describe('#2072 Pen-tool drag on a path with bound text', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'text options bar requires desktop viewport');
    await page.addInitScript((threshold) => {
      window.__largeUploads = [];
      const original = WebGL2RenderingContext.prototype.texSubImage2D;
      WebGL2RenderingContext.prototype.texSubImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
        const data = args.find((a): a is ArrayBufferView => ArrayBuffer.isView(a));
        const at = performance.now();
        const result = (original as (...a: unknown[]) => void).apply(this, args);
        if (data && data.byteLength > threshold) {
          const [x, y, width, height] = args.slice(2, 6).map(Number) as [number, number, number, number];
          window.__largeUploads?.push({ at, x, y, width, height, rgba8Bytes: width * height * 4 });
        }
        return result;
      } as typeof original;
    }, LARGE_UPLOAD_BYTES);
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 3200, 1600, true);
    await page.waitForTimeout(300);
  });

  test('spaces the re-renders by their upload while an anchor is dragged, and draws the final curve', async ({ page }) => {
    // A straight path across the document.
    await page.keyboard.press('p');
    await clickDoc(page, 100, 1000);
    await clickDoc(page, 3100, 1000);
    await page.locator('[aria-label="Commit path"]').click();
    await page.waitForTimeout(200);

    await page.keyboard.press('t');
    await setToolOption(page, 'Size', 300);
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
    const bound = await textLayer(page);
    const topBefore = await inkTop(page, bound.id);
    expect(topBefore).not.toBeNull();

    // Back to the Pen tool, with the path selected, and drag its end anchor up.
    await page.keyboard.press('Escape');
    await page.keyboard.press('p');
    await page.evaluate((id) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => { selectedPathId: string | null };
      };
      if (store.getState().selectedPathId !== id) throw new Error('path not selected');
    }, pathId);

    const start = await docToScreen(page, 3100, 1000);
    const end = await docToScreen(page, 3100, 300);
    const uploadsBefore = await page.evaluate(() => window.__largeUploads?.length ?? 0);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    let lastMoveAt = 0;
    for (let move = 1; move <= MOVES; move++) {
      const t = move / MOVES;
      if (move === MOVES) lastMoveAt = await page.evaluate(() => performance.now());
      await page.mouse.move(start.x + t * (end.x - start.x), start.y + t * (end.y - start.y));
      await page.waitForTimeout(30);
    }
    const uploadsSince = (from: number) => page.evaluate((f) => (window.__largeUploads ?? []).slice(f), from);
    const duringDrag = renders(await uploadsSince(uploadsBefore));
    await page.mouse.up();
    // The burst ends on pointer-up and the next frame draws the final curve; under load that frame can be seconds away.
    await expect.poll(async () => {
      const r = renders(await uploadsSince(uploadsBefore));
      return r.length > 0 && r[r.length - 1]!.at >= lastMoveAt;
    }, { timeout: 20000 }).toBe(true);
    await page.waitForTimeout(500);
    const all = renders(await uploadsSince(uploadsBefore));

    // The text follows the drag, never more than once a move, and once more after it.
    expect(duringDrag.length).toBeGreaterThan(0);
    expect(all.length).toBeLessThanOrEqual(MOVES + 1);
    // Each upload of the drag waits out the time its predecessor's bytes take (a little slack for the clock).
    for (let i = 1; i < duringDrag.length; i++) {
      const gap = duringDrag[i]!.at - duringDrag[i - 1]!.at;
      expect(gap).toBeGreaterThanOrEqual(duringDrag[i - 1]!.rgba8Bytes / UPLOAD_BYTES_PER_MS - 2);
    }
    // The final curve is drawn: an upload comes after the last move.
    expect(all[all.length - 1]!.at).toBeGreaterThanOrEqual(lastMoveAt);

    // The text climbs with the end anchor: its ink now reaches well above the straight line's.
    const topAfter = await inkTop(page, bound.id);
    expect(topAfter).not.toBeNull();
    expect(topAfter!).toBeLessThan(topBefore! - 200);
  });
});
