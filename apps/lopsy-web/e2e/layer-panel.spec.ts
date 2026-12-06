import { test, expect, type Page } from './fixtures';

/**
 * The Layer Effects drawer on the page. The mask row, the Add Mask button,
 * the effects buttons and the drawer's own controls are unit tests:
 * src/panels/LayerPanel/LayerPanel.test.ts and
 * src/panels/LayerEffectsPanel/LayerEffectsPanel.test.ts.
 */

async function createDocument(page: Page, width = 400, height = 300, transparent = false) {
  await page.evaluate(
    ({ w, h, t }) => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => { createDocument: (w: number, h: number, t: boolean) => void };
      };
      store.getState().createDocument(w, h, t);
    },
    { w: width, h: height, t: transparent },
  );
  await page.waitForFunction(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: unknown[] }; undoStack: unknown[] };
    } | undefined;
    if (!store) return false;
    const s = store.getState();
    return s.document.layers.length > 0 && s.undoStack.length > 0;
  });
}

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(isMobile, 'layer panel requires sidebar, hidden on touch devices');
  await page.goto('/');
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>).__editorStore);
  await createDocument(page);
});

test.describe('Effects Drawer', () => {
  test('effects drawer does not resize the canvas container', async ({ page }) => {
    const container = page.locator('[data-testid="canvas-container"]');
    const sizeBefore = await container.boundingBox();

    await page.locator('button[title="Layer effects"]').first().click();
    await expect(page.getByTestId('effects-drawer')).toBeVisible();

    const sizeAfter = await container.boundingBox();
    expect(sizeAfter!.width).toBe(sizeBefore!.width);
    expect(sizeAfter!.height).toBe(sizeBefore!.height);
  });

  test('effects drawer is positioned to the left of the sidebar', async ({ page }) => {
    await page.locator('button[title="Layer effects"]').first().click();

    const drawer = page.getByTestId('effects-drawer');
    await expect(drawer.getByText('Layer Effects')).toBeVisible();
    const drawerBox = await drawer.boundingBox();
    const panelBox = await page.locator('[aria-label="Add Layer"]').boundingBox();
    expect(drawerBox!.x + drawerBox!.width).toBeLessThanOrEqual(panelBox!.x + 1);
  });
});
