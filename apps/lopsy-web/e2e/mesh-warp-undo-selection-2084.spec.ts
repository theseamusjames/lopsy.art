import { test, expect, type Page } from './fixtures';
import {
  addLayer,
  createDocument,
  docToScreen,
  getEditorState,
  getPixelAt,
  gestureSettled,
  setActiveLayer,
  setForegroundColor,
  settled,
  waitForStore,
} from './helpers';

/**
 * #2084 — ⌘Z inside a Mesh Warp session restored the undone entry's own
 * marquee. The warp is written through the selection mask, so the preview
 * went flat under a still-bent grid and Apply committed no warp at all.
 */

async function dragDoc(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<void> {
  const a = await docToScreen(page, x0, y0);
  const b = await docToScreen(page, x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await gestureSettled(page);
}

async function editFill(page: Page): Promise<void> {
  await page.locator('nav[aria-label="Application menu"]').getByRole('button', { name: 'Edit', exact: true }).click();
  await page.locator('[role="menu"][aria-label="Edit"]').getByRole('menuitem', { name: /^Fill(\s*⇧F5)?$/ }).click();
  await settled(page);
}

async function selectionBounds(page: Page): Promise<{ x: number; y: number; width: number; height: number } | null> {
  return page.evaluate(() => {
    const s = (window as unknown as {
      __editorStore: { getState: () => { selection: { active: boolean; bounds: { x: number; y: number; width: number; height: number } | null } } };
    }).__editorStore.getState().selection;
    return s.active ? s.bounds : null;
  });
}

/** Steps 1–5 of the issue: a black rectangle on Layer 1, a red box on a second layer, and a marquee round the rectangle. */
async function setUp(page: Page): Promise<{ baseId: string; redId: string }> {
  await createDocument(page, 800, 600, false);
  await page.waitForSelector('[data-testid="canvas-container"]');
  await settled(page);
  const baseId = (await getEditorState(page)).document.activeLayerId;
  await setActiveLayer(page, baseId);
  await page.locator('[data-tool-id="marquee-rect"]').click();
  await setForegroundColor(page, 0, 0, 0);
  await dragDoc(page, 200, 200, 600, 400);
  await editFill(page);
  await page.keyboard.press('Control+d');
  await settled(page);

  const redId = await addLayer(page);
  await setForegroundColor(page, 255, 0, 0);
  await page.locator('[data-tool-id="marquee-rect"]').click();
  await dragDoc(page, 20, 500, 120, 560);
  await editFill(page);
  await page.keyboard.press('Control+d');
  await settled(page);
  expect((await getPixelAt(page, 70, 530, redId)).a).toBe(255);

  await setActiveLayer(page, baseId);
  await page.locator('[data-tool-id="marquee-rect"]').click();
  await dragDoc(page, 150, 150, 650, 450);
  return { baseId, redId };
}

async function openMeshWarp(page: Page, isPreview: boolean): Promise<ReturnType<Page['locator']>> {
  await page.keyboard.press('v');
  await page.locator('button:has-text("Mesh Warp")').click();
  const controls = page.locator('[role="group"][aria-label="Mesh warp controls"]');
  await expect(controls).toBeVisible();
  if (isPreview) await controls.getByLabel('Preview').check();
  await settled(page);
  return controls;
}

test.describe('Mesh Warp keeps its selection across ⌘Z (#2084)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'needs the desktop menu bar and layers panel');
    await page.goto('/');
    await waitForStore(page);
  });

  test('with Preview on, the preview stays bent after ⌘Z and Apply commits the warp', async ({ page }) => {
    const { baseId, redId } = await setUp(page);
    const sessionBounds = await selectionBounds(page);
    const controls = await openMeshWarp(page, true);

    // The inner handle at (317, 250), straight up 80 px: the rectangle's top bends up.
    await dragDoc(page, 317, 250, 317, 170);
    expect((await getPixelAt(page, 317, 185, baseId)).a).toBeGreaterThan(0);
    const warped = await getPixelAt(page, 317, 185, baseId);

    await page.keyboard.press('Control+z');
    await settled(page);
    expect((await getPixelAt(page, 70, 530, redId)).a).toBe(0);
    await expect(controls.getByLabel('Preview')).toBeChecked();
    expect(await selectionBounds(page)).toEqual(sessionBounds);
    expect(await getPixelAt(page, 317, 185, baseId)).toEqual(warped);

    await controls.locator('button:has-text("Apply")').click();
    await settled(page);
    await page.screenshot({ path: 'e2e/screenshots/mesh-warp-undo-selection-2084.png' });
    expect(await getPixelAt(page, 317, 185, baseId)).toEqual(warped);
    expect((await getPixelAt(page, 70, 530, redId)).a).toBe(0);
  });

  test('with Preview off, Apply after ⌘Z still warps the rectangle', async ({ page }) => {
    const { baseId, redId } = await setUp(page);
    const sessionBounds = await selectionBounds(page);
    const controls = await openMeshWarp(page, false);

    await dragDoc(page, 317, 250, 317, 170);
    expect((await getPixelAt(page, 317, 185, baseId)).a).toBe(0);

    await page.keyboard.press('Control+z');
    await settled(page);
    expect((await getPixelAt(page, 70, 530, redId)).a).toBe(0);
    expect(await selectionBounds(page)).toEqual(sessionBounds);

    await controls.locator('button:has-text("Apply")').click();
    await settled(page);
    expect((await getPixelAt(page, 317, 185, baseId)).a).toBeGreaterThan(0);
  });
});
