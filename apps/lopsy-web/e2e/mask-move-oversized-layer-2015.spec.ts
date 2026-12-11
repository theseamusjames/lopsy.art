import { test, expect, type Page } from './fixtures';
import {
  waitForStore,
  createDocument,
  docToScreen,
  getEditorState,
  setForegroundColor,
  gestureSettled,
  settled,
} from './helpers';
import { findTransformHandle } from './text-edit-helpers';

/**
 * #2015: a layer bigger than the canvas (here a full-canvas fill turned
 * 30°) keeps a canvas-sized mask. Masked to an ellipse and moved down, the
 * part of the layer that hung above the canvas slid on and showed unmasked
 * across the top, because the strip the move uncovered was filled white.
 * It takes the mask's edge instead, so it stays hidden.
 */

const DOC = { width: 400, height: 300 };
const RED: [number, number, number] = [255, 0, 0];
const WHITE: [number, number, number] = [255, 255, 255];

async function dragDoc(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<void> {
  const start = await docToScreen(page, x0, y0);
  const end = await docToScreen(page, x1, y1);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await gestureSettled(page);
}

async function editFill(page: Page): Promise<void> {
  await page.locator('nav[aria-label="Application menu"]').getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('[role="menu"][aria-label="Edit"]').getByRole('menuitem', { name: /^Fill(\s*⇧F5)?$/ }).click();
  await settled(page);
}

async function compositeAt(page: Page, x: number, y: number): Promise<[number, number, number]> {
  return page.evaluate(async ({ x, y }) => {
    const w = window as unknown as {
      __readCompositedPixels: () => Promise<{ width: number; height: number; pixels: number[] }>;
      __editorStore: { getState: () => { document: { width: number; height: number }; viewport: { zoom: number; panX: number; panY: number } } };
    };
    const p = await w.__readCompositedPixels();
    const { document: doc, viewport: vp } = w.__editorStore.getState();
    const sx = Math.floor((x + 0.5 - doc.width / 2) * vp.zoom + vp.panX + p.width / 2);
    const sy = Math.floor((y + 0.5 - doc.height / 2) * vp.zoom + vp.panY + p.height / 2);
    const i = ((p.height - 1 - sy) * p.width + sx) * 4;
    return [p.pixels[i] ?? 0, p.pixels[i + 1] ?? 0, p.pixels[i + 2] ?? 0] as [number, number, number];
  }, { x, y });
}

function expectNear(actual: [number, number, number], expected: [number, number, number], tol = 2): void {
  for (let i = 0; i < 3; i++) expect(Math.abs(actual[i]! - expected[i]!)).toBeLessThanOrEqual(tol);
}

/** Fill Layer 1 red and turn it 30° with the Move tool, so it hangs past every canvas edge. */
async function rotateRedLayer(page: Page): Promise<void> {
  await setForegroundColor(page, 255, 0, 0);
  await editFill(page);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('v');
  await settled(page);
  const rotate = await findTransformHandle(page, 'rotate-top-right', { x: DOC.width + 14, y: -14 }, 40);
  const pivot = await docToScreen(page, DOC.width / 2, DOC.height / 2);
  const radius = Math.hypot(rotate.x - pivot.x, rotate.y - pivot.y);
  const from = Math.atan2(rotate.y - pivot.y, rotate.x - pivot.x);
  await page.mouse.move(rotate.x, rotate.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const angle = from - ((30 * Math.PI) / 180) * (i / 10);
    await page.mouse.move(pivot.x + radius * Math.cos(angle), pivot.y + radius * Math.sin(angle));
  }
  await page.mouse.up();
  await gestureSettled(page);
  await page.keyboard.press('Enter');
  await settled(page);
  await page.keyboard.press('Control+d');
  await settled(page);
}

test.describe('Moving a layer that hangs past the canvas keeps its mask (#2015)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'needs the desktop menu bar and layers panel');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, DOC.width, DOC.height, false);
    await page.waitForSelector('[data-testid="canvas-container"]');
    await settled(page);
  });

  test('the off-canvas part a nudge brings on stays hidden outside the mask', async ({ page }) => {
    await rotateRedLayer(page);
    const { document: doc } = await getEditorState(page);
    const layer = doc.layers.find((l) => l.id === doc.activeLayerId);
    expect(layer).toBeDefined();
    // The turned layer hangs above the canvas: that is what a downward move uncovers.
    expect(layer!.y).toBeLessThan(-40);
    expect(layer!.height).toBeGreaterThan(DOC.height + 80);

    await page.locator('[data-tool-id="marquee-ellipse"]').click();
    await dragDoc(page, 140, 100, 260, 200);
    await page.locator('[aria-label="Add Mask"]').click();
    await settled(page);
    await page.keyboard.press('Control+d');
    // Leave mask edit mode, so the composite shows no overlay.
    await page.locator(`[data-layer-id="${doc.activeLayerId}"]`).click();
    await settled(page);

    expectNear(await compositeAt(page, 200, 150), RED);
    expectNear(await compositeAt(page, 200, 20), WHITE);

    await page.keyboard.press('v');
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowDown');
    await settled(page);
    await page.screenshot({ path: 'e2e/screenshots/mask-move-oversized-layer-2015.png' });

    // The ellipse moved 50 px down with the layer.
    expectNear(await compositeAt(page, 200, 200), RED);
    expectNear(await compositeAt(page, 200, 90), WHITE);
    // The strip the move uncovered stays hidden, across its whole width.
    for (const x of [20, 120, 200, 280, 380]) {
      for (const y of [5, 25, 45]) expectNear(await compositeAt(page, x, y), WHITE);
    }
  });
});
