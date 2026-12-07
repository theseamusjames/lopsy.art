import { test, expect, type Page } from './fixtures';
import { waitForStore, createDocument, getEditorState } from './helpers';

// #1999: a group dragged toward the top of the Layers panel sometimes
// landed below Background, and once after Escape with the release over the
// canvas. Escape now cancels a drag, and a drag that ends cannot leave
// anything behind to steer the next one. The lifecycle cases a browser
// cannot stage (a release swallowed by another element, a second press
// before a release) are unit tests: useLayerDnd.lifecycle.test.ts.

test.use({ viewport: { width: 1280, height: 900 } });

async function panelIds(page: Page): Promise<string[]> {
  return page.locator('[data-layer-id]').evaluateAll((els) => els.map((el) => el.getAttribute('data-layer-id') ?? ''));
}

async function newGroup(page: Page): Promise<string> {
  const before = new Set(await panelIds(page));
  await page.locator('[aria-label="New Group"]').click();
  await expect.poll(async () => (await panelIds(page)).length).toBe(before.size + 1);
  return (await panelIds(page)).find((id) => !before.has(id))!;
}

async function pressGripAndMoveTo(page: Page, draggedId: string, y: number, x?: number): Promise<void> {
  const grip = page.locator(`[data-layer-id="${draggedId}"] [aria-label^="Drag to reorder"]`);
  const box = (await grip.boundingBox())!;
  const startX = box.x + box.width / 2;
  await page.mouse.move(startX, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(startX, box.y + box.height / 2 - 8, { steps: 2 });
  await page.mouse.move(x ?? startX, y, { steps: 8 });
}

test.describe('Layers panel drag cancel (#1999)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'the Layers panel drag needs the desktop layout');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 600, 400, false);
  });

  test('Escape mid-drag drops nothing, even released over the canvas below the last row', async ({ page }) => {
    const group = await newGroup(page);
    const order = (await getEditorState(page)).document.layerOrder;
    const undo = (await getEditorState(page)).undoStackLength;

    const listBox = (await page.getByTestId('layer-list').boundingBox())!;
    const canvasBox = (await page.getByTestId('canvas-container').boundingBox())!;
    // Below the last row, where a release would drop the group under Background.
    const belowRows = listBox.y + listBox.height - 10;
    await pressGripAndMoveTo(page, group, belowRows);
    await expect(page.locator('[data-drop-depth]')).toHaveCount(1);

    await page.keyboard.press('Escape');
    await expect(page.locator('[data-drop-depth]')).toHaveCount(0);
    await page.mouse.move(canvasBox.x + canvasBox.width / 2, belowRows, { steps: 4 });
    await page.mouse.up();

    const after = await getEditorState(page);
    expect(after.document.layerOrder).toEqual(order);
    expect(after.undoStackLength).toBe(undo);
  });

  test('the drag after a cancelled one drops where its own indicator is', async ({ page }) => {
    const group = await newGroup(page);
    const listBox = (await page.getByTestId('layer-list').boundingBox())!;
    await pressGripAndMoveTo(page, group, listBox.y + listBox.height - 10);
    await page.keyboard.press('Escape');
    await page.mouse.up();

    // Panel: Project, Group, Layer 1, Background. Drag the group down into
    // the gap under Layer 1 (its bottom half), above Background.
    const ids = await panelIds(page);
    const layer1 = ids[2]!;
    const background = ids[3]!;
    const layer1Box = (await page.locator(`[data-layer-id="${layer1}"]`).boundingBox())!;
    await pressGripAndMoveTo(page, group, layer1Box.y + layer1Box.height * 0.9);
    await expect(page.locator('[data-drop-depth]')).toHaveCount(1);
    await page.mouse.up();

    await expect.poll(() => panelIds(page)).toEqual([ids[0], layer1, group, background]);
  });
});
