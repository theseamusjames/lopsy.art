import { test, expect, type Page } from './fixtures';
import { createDocument, docToScreen, gestureSettled, waitForStore } from './helpers';

async function drag(page: Page, y: number): Promise<void> {
  const from = await docToScreen(page, 60, y);
  const to = await docToScreen(page, 340, y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await gestureSettled(page);
}

/** The alphas, 0 to 255, of the painted layer at `ys` in the middle of the document. */
async function alphas(page: Page, ys: number[]): Promise<number[]> {
  return page.evaluate(async (ys) => {
    const w = window as unknown as {
      __editorStore: { getState: () => { document: { activeLayerId: string; layers: Array<{ id: string; x: number; y: number }> } } };
      __readLayerPixels: (id: string) => Promise<{ width: number; height: number; pixels: number[] }>;
    };
    const { document: doc } = w.__editorStore.getState();
    const { width, height, pixels } = await w.__readLayerPixels(doc.activeLayerId);
    const layer = doc.layers.find((l) => l.id === doc.activeLayerId)!;
    return ys.map((y) => (y - layer.y < 0 || y - layer.y >= height ? 0 : pixels[((y - layer.y) * width + 200 - layer.x) * 4 + 3]!));
  }, ys);
}

/** The page's clock, which says when a wash has dried, `ms` on. */
async function wait(page: Page, ms: number): Promise<void> {
  await page.evaluate((ms) => {
    const now = performance.now.bind(performance);
    performance.now = () => now() + ms;
  }, ms);
}

test('strokes of a wash merge while it is wet, and each is undone alone', async ({ page }) => {
  await page.goto('/');
  await waitForStore(page);
  await createDocument(page, 400, 300, true);
  await page.evaluate(() => {
    const w = window as unknown as {
      __uiStore: { getState: () => { setActiveTool: (t: string) => void } };
      __toolSettingsStore: { getState: () => { setBrushSetting: (key: string, value: number | boolean) => void } };
    };
    w.__uiStore.getState().setActiveTool('brush');
    const { setBrushSetting } = w.__toolSettingsStore.getState();
    for (const [key, value] of Object.entries({ size: 60, opacity: 50, hardness: 100, isWash: true })) setBrushSetting(key, value);
  });
  // The middle of the first stroke, where they overlap, the middle of the second, and of a third.
  const places = [100, 120, 140, 160, 180];
  await drag(page, 100);
  const first = await alphas(page, places);
  await drag(page, 140);
  const merged = await alphas(page, places);
  for (const at of merged.slice(0, 4)) expect(Math.abs(at - first[0]!)).toBeLessThanOrEqual(1);

  await wait(page, 60_000);
  await drag(page, 180);
  const glazed = await alphas(page, places);
  expect(glazed[3]).toBeGreaterThan(first[0]! * 1.3);

  const undo = (): Promise<void> => page.evaluate(() => (window as unknown as { __editorStore: { getState: () => { undo: () => void } } }).__editorStore.getState().undo());
  await undo();
  await expect.poll(() => alphas(page, places)).toEqual(merged);
  await undo();
  await expect.poll(() => alphas(page, places)).toEqual(first);
});
