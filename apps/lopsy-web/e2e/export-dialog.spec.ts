import { test, expect } from './fixtures';
import { waitForStore, createDocument, drawRect, settled } from './helpers';

test.describe('Export Dialog', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 200, 150, false);
    await settled(page);
    await drawRect(page, 20, 20, 80, 60, { r: 0, g: 120, b: 255 });
    await settled(page);
  });

  test('File > Export… opens the Export dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'File' }).click();
    await settled(page);
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    await settled(page);

    // The dialog should be visible with its heading
    await expect(page.getByRole('dialog', { name: 'Export' })).toBeVisible();

    await page.screenshot({ path: 'e2e/screenshots/export-dialog-open.png' });
  });

  test('dialog shows format buttons', async ({ page }) => {
    await page.getByRole('button', { name: 'File' }).click();
    await settled(page);
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    await settled(page);

    const dialog = page.getByRole('dialog', { name: 'Export' });
    await expect(dialog.getByRole('button', { name: 'PNG' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'JPEG' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'WebP' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'BMP' })).toBeVisible();

    await page.screenshot({ path: 'e2e/screenshots/export-dialog-png.png' });
  });

  test('quality slider is hidden when PNG is selected', async ({ page }) => {
    await page.getByRole('button', { name: 'File' }).click();
    await settled(page);
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    await settled(page);

    const dialog = page.getByRole('dialog', { name: 'Export' });

    // PNG is the default format — quality range slider should not be present
    // (PNG has a Regular/High toggle instead, which also has a "Quality" label)
    await expect(dialog.locator('[aria-label="Quality value"]')).not.toBeVisible();

    await page.screenshot({ path: 'e2e/screenshots/export-dialog-png-no-quality.png' });
  });

  test('quality slider appears when JPEG is selected', async ({ page }) => {
    await page.getByRole('button', { name: 'File' }).click();
    await settled(page);
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    await settled(page);

    const dialog = page.getByRole('dialog', { name: 'Export' });

    // Switch to JPEG
    await dialog.getByRole('button', { name: 'JPEG' }).click();
    await settled(page);

    // Quality range slider should now be visible for lossy format
    await expect(dialog.locator('[aria-label="Quality value"]')).toBeVisible();

    await page.screenshot({ path: 'e2e/screenshots/export-dialog-jpeg-quality.png' });
  });

  test('dimensions display shows document size', async ({ page }) => {
    await page.getByRole('button', { name: 'File' }).click();
    await settled(page);
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    await settled(page);

    const dialog = page.getByRole('dialog', { name: 'Export' });

    // Document is 200×150 — dimensions should be displayed
    await expect(dialog.getByText('200 × 150 px')).toBeVisible();

    await page.screenshot({ path: 'e2e/screenshots/export-dialog-dimensions.png' });
  });

  test('Cancel button closes the dialog', async ({ page }) => {
    await page.getByRole('button', { name: 'File' }).click();
    await settled(page);
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    await settled(page);

    const dialog = page.getByRole('dialog', { name: 'Export' });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await settled(page);

    await expect(dialog).not.toBeVisible();

    await page.screenshot({ path: 'e2e/screenshots/export-dialog-closed.png' });
  });

  test('Export button triggers file download', async ({ page }) => {
    const downloadPromise = page.waitForEvent('download');

    await page.getByRole('button', { name: 'File' }).click();
    await settled(page);
    await page.getByRole('menuitem', { name: 'Export…' }).click();
    await settled(page);

    const dialog = page.getByRole('dialog', { name: 'Export' });
    await dialog.getByRole('button', { name: 'Export' }).click();

    const download = await downloadPromise;
    // Default format is PNG, filename defaults to document name 'lopsy'
    expect(download.suggestedFilename()).toBe('lopsy.png');

    await page.screenshot({ path: 'e2e/screenshots/export-dialog-downloaded.png' });
  });
});
