/**
 * #2098: holding Cmd while dragging a new shape locks it to 1:1. Windows and
 * Linux keep the Meta (Super) key for the OS, so Ctrl does the same there.
 */
import { test, expect, type Page } from './fixtures';
import { createDocument, waitForStore, selectTool, docToScreen } from './helpers';

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Doc-space bounding box of the active layer's pixels with alpha > 127. */
async function opaqueBounds(page: Page): Promise<Bounds | null> {
  return page.evaluate(async () => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => {
        document: { activeLayerId: string; layers: Array<{ id: string; x: number; y: number }> };
      };
    };
    const doc = store.getState().document;
    const layer = doc.layers.find((l) => l.id === doc.activeLayerId);
    const readFn = (window as unknown as Record<string, unknown>).__readLayerPixels as (
      id?: string,
    ) => Promise<{ width: number; height: number; pixels: number[] } | null>;
    const res = await readFn(doc.activeLayerId);
    if (!res || res.width === 0 || !layer) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let y = 0; y < res.height; y++) {
      for (let x = 0; x < res.width; x++) {
        if ((res.pixels[(y * res.width + x) * 4 + 3] ?? 0) <= 127) continue;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
    if (minX === Infinity) return null;
    return { minX: minX + layer.x, minY: minY + layer.y, maxX: maxX + layer.x, maxY: maxY + layer.y };
  });
}

/** Drags a Rectangle from its centre (200, 150) to (260, 170), holding `key` throughout. */
async function dragRectangle(page: Page, key: 'Control' | 'Meta' | null): Promise<void> {
  await selectTool(page, 'shape');
  const toolbar = page.getByRole('toolbar', { name: 'Shape options' });
  await toolbar.locator('[aria-labelledby="shape-mode-label"]').selectOption({ label: 'Rectangle' });
  await toolbar.locator('[aria-labelledby="shape-output-label"]').selectOption('pixels');

  const start = await docToScreen(page, 200, 150);
  const end = await docToScreen(page, 260, 170);
  await page.mouse.move(start.x, start.y);
  if (key) await page.keyboard.down(key);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
  await page.waitForTimeout(300);
}

test.describe('Shape tool aspect lock modifier', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'a held modifier key needs a keyboard');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 400, 300, true);
    await page.waitForSelector('[data-testid="canvas-container"]');
    await page.waitForTimeout(300);
  });

  test('with no modifier the box follows the drag', async ({ page }) => {
    await dragRectangle(page, null);
    expect(await opaqueBounds(page)).toEqual({ minX: 140, minY: 130, maxX: 259, maxY: 169 });
  });

  for (const key of ['Control', 'Meta'] as const) {
    test(`holding ${key} locks the box to a square`, async ({ page }) => {
      await dragRectangle(page, key);
      await page.screenshot({ path: `e2e/screenshots/shape-aspect-lock-${key.toLowerCase()}.png` });
      // The shorter half-side (20) wins: 180..219 × 130..169.
      expect(await opaqueBounds(page)).toEqual({ minX: 180, minY: 130, maxX: 219, maxY: 169 });
    });
  }
});
