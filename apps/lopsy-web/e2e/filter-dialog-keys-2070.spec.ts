// #2070 — a filter dialog opened from its menu left focus on <body>, so its
// Escape (cancel) and Enter (apply), which it handles on the dialog element,
// did nothing until the person clicked inside it. Select > Grow, Shrink and
// Feather use the same dialog. The dialog now takes focus as it opens.

import { test, expect } from './fixtures';
import { clickMenu, historyLabels, openDocument, settle } from './surface-helpers';

/** Menu → item → the dialog's accessible name. */
const FILTER_DIALOGS: ReadonlyArray<readonly [string, string, string]> = [
  ['Filter', 'Gaussian Blur...', 'Gaussian Blur'],
  ['Filter', 'Halftone...', 'Halftone'],
  ['Filter', 'Texture...', 'Texture'],
  ['Edit', 'Fill with Pattern...', 'Pattern Fill'],
  ['Edit', 'Fill with ASCII...', 'Fill with ASCII'],
  ['Filter', 'Color LUT...', 'Color LUT'],
];

test.describe('#2070 dialog keys work as soon as the dialog opens', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'menu bar dialogs are a desktop surface');
    await openDocument(page, 200, 150, false);
  });

  for (const [menu, item, name] of FILTER_DIALOGS) {
    test(`${menu} > ${item} takes focus and Escape cancels it`, async ({ page }) => {
      await clickMenu(page, menu, item);
      const dialog = page.getByRole('dialog', { name, exact: true });
      await expect(dialog).toBeVisible();
      await expect.poll(() => dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });
  }

  test('Filter > Gaussian Blur applies on Enter without a click', async ({ page }) => {
    const before = await historyLabels(page);
    await clickMenu(page, 'Filter', 'Gaussian Blur...');
    const dialog = page.getByRole('dialog', { name: 'Gaussian Blur', exact: true });
    await expect(dialog).toBeVisible();

    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect.poll(() => historyLabels(page)).toEqual([...before, 'Gaussian Blur']);
  });

  test('Select > Grow cancels on Escape and applies on Enter without a click', async ({ page }) => {
    // Grow needs room to grow into: select a block in the middle of the canvas.
    await page.keyboard.press('m');
    const canvas = page.locator('[data-testid="canvas-container"]');
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2 - 20, box.y + box.height / 2 - 20);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 20, { steps: 5 });
    await page.mouse.up();
    await settle(page);

    await clickMenu(page, 'Select', 'Grow…');
    const dialog = page.getByRole('dialog', { name: 'Grow Selection', exact: true });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    const before = await historyLabels(page);
    await clickMenu(page, 'Select', 'Grow…');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await historyLabels(page)).length).toBe(before.length + 1);
  });
});
