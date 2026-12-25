/**
 * #2076 — the Gradient tool on a layer mask wrote its stops' colours into
 * the mask, which is read by its red channel: a green stop hid the layer
 * and a red one revealed it. A stop now goes onto the mask as its grey,
 * the value Edit → Fill gives the same colour (0.299 R + 0.587 G + 0.114 B),
 * and the canvas in mask edit mode shows the mask that is stored.
 */
import { test, expect, type Page } from './fixtures';
import {
  waitForStore,
  createDocument,
  setForegroundColor,
  docToScreen,
  getEditorState,
  gestureSettled,
  settled,
} from './helpers';

const GREEN_GREY = Math.round(0.587 * 255); // 150
const RED_GREY = Math.round(0.299 * 255); // 76

async function setStopHex(page: Page, index: number, hex: string): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Gradient Editor' });
  await dialog.getByTestId(`gradient-stop-${index}`).click();
  const field = dialog.getByLabel('Hex color');
  await field.fill(hex);
  await field.press('Enter');
}

async function dragOnDoc(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<void> {
  const start = await docToScreen(page, x0, y0);
  const end = await docToScreen(page, x1, y1);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await gestureSettled(page);
}

/** The mask's bytes along one row, read from the GPU through the lazy mask read. */
async function maskRow(page: Page, layerId: string, y: number, xs: number[]): Promise<number[]> {
  return page.evaluate(async ({ lid, y, xs }) => {
    const w = window as unknown as Record<string, unknown>;
    const engine = (w.__engineState as { getEngine: () => unknown }).getEngine();
    const bridge = w.__wasmBridge as { readMaskTexture: (e: unknown, id: string) => Promise<Uint8Array | null> };
    const store = w.__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; mask: { width: number } | null }> } };
    };
    const mask = store.getState().document.layers.find((l) => l.id === lid)?.mask;
    const bytes = await bridge.readMaskTexture(engine, lid);
    if (!mask || !bytes) return [];
    return xs.map((x) => bytes[y * mask.width + x] ?? -1);
  }, { lid: layerId, y, xs });
}

/** What the page shows at a document point, from a screenshot: no forced render. */
async function shownAt(page: Page, x: number, y: number): Promise<[number, number, number]> {
  const screen = await docToScreen(page, x, y);
  const png = await page.screenshot({ clip: { x: Math.round(screen.x), y: Math.round(screen.y), width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0]!, d[1]!, d[2]!] as [number, number, number];
  }, png.toString('base64'));
}

test.describe('#2076 — a gradient on a layer mask masks by each stop\'s luminance', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'layer panel requires sidebar, hidden on touch devices');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 400, 400, false);
    await page.waitForSelector('[data-testid="canvas-container"]');
    await settled(page);
  });

  test('green → red stops write their greys, and mask edit mode shows them', async ({ page }) => {
    const layerId = (await getEditorState(page)).document.activeLayerId!;

    await setForegroundColor(page, 0xff, 0x80, 0x20);
    await page.click('button:has-text("Edit")');
    await page.getByRole('menuitem', { name: 'Fill', exact: true }).click();
    await settled(page);

    await page.locator('[aria-label="Add Mask"]').click();
    await expect(page.locator('[aria-label="Edit mask for Layer 1"]')).toHaveAttribute('aria-pressed', 'true');

    await page.locator('[data-tool-id="gradient"]').click();
    await page.getByLabel('Type').selectOption('linear');
    await page.getByTestId('gradient-advanced-btn').click();
    await setStopHex(page, 0, '00FF00');
    await setStopHex(page, 1, 'FF0000');
    await page.getByRole('dialog', { name: 'Gradient Editor' }).getByRole('button', { name: 'Done' }).click();

    await dragOnDoc(page, 50, 200, 350, 200);

    // Before the start the mask is the first stop's grey, past the end the
    // last's, and the middle is between them. Red-channel stops would give
    // 0 and 255 here.
    const [left, mid, right] = await maskRow(page, layerId, 200, [10, 200, 390]);
    expect(left).toBeGreaterThanOrEqual(GREEN_GREY - 2);
    expect(left).toBeLessThanOrEqual(GREEN_GREY + 2);
    expect(right).toBeGreaterThanOrEqual(RED_GREY - 2);
    expect(right).toBeLessThanOrEqual(RED_GREY + 2);
    expect(mid).toBeGreaterThan(RED_GREY + 10);
    expect(mid).toBeLessThan(GREEN_GREY - 10);

    // Still in mask edit mode: the canvas shows the whole layer under the
    // translucent blue mask overlay, stronger where the mask hides more.
    // The layer is orange so the overlay's blue (0, 100, 255) stands out;
    // on the issue's #2050FF layer it is nearly the layer's own colour.
    await page.screenshot({ path: 'e2e/screenshots/mask-gradient-luminance-edit-mode.png' });
    const editLeft = await shownAt(page, 10, 200);
    const editRight = await shownAt(page, 390, 200);
    expect(editLeft[2]).toBeGreaterThan(0x20 + 20);
    expect(editRight[2]).toBeGreaterThan(editLeft[2] + 15);

    // Leaving mask edit mode applies the mask over the white background:
    // the more the mask hides, the higher the blue channel.
    await page.locator(`[data-layer-id="${layerId}"]`).getByText('Layer 1', { exact: true }).click();
    await expect(page.locator('[aria-label="Edit mask for Layer 1"]')).toHaveAttribute('aria-pressed', 'false');
    await settled(page);
    await page.screenshot({ path: 'e2e/screenshots/mask-gradient-luminance-applied.png' });
    const appliedLeft = await shownAt(page, 10, 200);
    const appliedRight = await shownAt(page, 390, 200);
    // Neither end is fully shown (blue 0x20) or fully hidden (white).
    expect(appliedLeft[2]).toBeGreaterThan(0x20 + 40);
    expect(appliedRight[2]).toBeLessThan(235);
    expect(appliedRight[2]).toBeGreaterThan(appliedLeft[2] + 30);
  });
});
