// #1968 — The Shape options' Fill and Stroke swatches were both named
// "Color: rgb(…)", so a screen reader (or a script) could not tell them
// apart once both colours were set. Each swatch now says what it is for.

import { test, expect } from './fixtures';
import { createDocument, selectTool, waitForStore } from './helpers';

test.describe('#1968 swatch names', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'the options bar swatches are desktop-only');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 400, 300, false);
  });

  test('Shape Fill and Stroke swatches have distinct names', async ({ page }) => {
    await selectTool(page, 'shape');
    const options = page.getByRole('toolbar', { name: 'Shape options' });
    const addFill = options.getByRole('button', { name: 'Add fill color' });
    if (await addFill.isVisible()) {
      await addFill.click();
      await page.keyboard.press('Escape');
    }
    await options.getByRole('button', { name: 'Add stroke color' }).click();
    await page.keyboard.press('Escape');

    await expect(options.getByRole('button', { name: /^Fill color: rgb\(\d+, \d+, \d+\)$/ })).toHaveCount(1);
    await expect(options.getByRole('button', { name: 'Stroke color: rgb(0, 0, 0)' })).toHaveCount(1);
    await expect(options.getByRole('button', { name: /^Color:/ })).toHaveCount(0);

    // The named Stroke swatch opens the stroke's picker, with its Remove button.
    await options.getByRole('button', { name: /^Stroke color:/ }).click();
    await expect(page.getByRole('button', { name: 'Remove stroke' })).toBeVisible();
  });

  test('the Color panel names its foreground and background swatches', async ({ page }) => {
    await expect(page.getByRole('button', { name: /^Foreground color: rgb\(/ })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^Background color: rgb\(/ })).toHaveCount(1);
  });
});
