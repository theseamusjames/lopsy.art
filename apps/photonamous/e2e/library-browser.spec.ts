import { expect, test, type Locator } from './test';
import { raiseExposure, waitForReady } from './harness';
import { filterRow, generatedJpeg, importFiles, openFilterPanel, tiles } from './library';
import { exportTab, startExport } from './export-dialog';

/**
 * The library in "This browser" storage (OPFS + IndexedDB), end to end:
 * import, rate, edit, and everything still there after a reload.
 */
test('This browser: import, rate, edit, reload, delete', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();

  await importFiles(page, [
    { name: 'first.jpg', buffer: await generatedJpeg(page, 20) },
    { name: 'second.jpg', buffer: await generatedJpeg(page, 200) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(2);

  // Rate the first one.
  const first = tiles(page).first();
  const id = (await first.getAttribute('data-asset-id')) ?? '';
  const tile = page.locator(`[data-asset-id="${id}"]`);
  await tile.click();
  await page.keyboard.press('4');
  await expect(tile).toHaveAttribute('data-rating', '4');
  const importedHash = (await tile.getAttribute('data-preview-hash')) ?? '';

  // Edit it: Exposure up, back to the library; the tile's preview follows the edit.
  await page.keyboard.press('Enter');
  await waitForReady(page, 60_000);
  await raiseExposure(page, 5);
  await expect(page.getByLabel('Exposure value')).toHaveValue('+0.50');
  // The way out reads Library, and says where it goes.
  const library = page.getByTestId('edit-view').getByRole('button', { name: 'Back to the library' });
  await expect(library).toHaveText('Library');
  await expect(library).toHaveAttribute('title', 'Back to the library (Esc)');
  await library.click();
  await expect(tile).toHaveAttribute('data-edited', 'true');
  await expect(tile).not.toHaveAttribute('data-preview-hash', importedHash, { timeout: 60_000 });
  const editedHash = (await tile.getAttribute('data-preview-hash')) ?? '';
  // Let the change reach storage before reloading.
  await expect(page.getByRole('button', { name: /Saved/ })).toBeVisible({ timeout: 30_000 });

  // Reload: the library reopens by itself with the rating and the edit.
  await page.reload();
  await expect(tiles(page)).toHaveCount(2, { timeout: 30_000 });
  await expect(tile).toHaveAttribute('data-rating', '4');
  await expect(tile).toHaveAttribute('data-edited', 'true');
  await expect(tile).toHaveAttribute('data-preview-hash', editedHash);

  // Export the edited one into the library's Exports folder, rendered by the engine.
  await tile.click();
  await page.getByRole('button', { name: /^Export 1/ }).click();
  // From a built-in preset, then saved as the user's own.
  await page.getByRole('combobox', { name: 'Export preset' }).selectOption({ label: 'Web, 2048 px, sRGB' });
  await expect(page.getByRole('radio', { name: /^JPEG/ })).toBeChecked();
  await page.getByRole('button', { name: 'Save these settings as a preset' }).click();
  await page.getByRole('textbox', { name: 'Preset name' }).fill('My web');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('combobox', { name: 'Export preset' })).toHaveValue(/.+/);
  await expect(page.getByRole('combobox', { name: 'Export preset' }).locator('option', { hasText: 'My web' })).toHaveCount(1);
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder name' }).fill('E2E');
  await startExport(page);
  await expect(page.getByText(/^Exported 1 photo\b/)).toBeVisible({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Done' }).click();
  const exported = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await (await (await (await root.getDirectoryHandle('photonamous')).getDirectoryHandle('Photonamous')).getDirectoryHandle('Exports')).getDirectoryHandle('E2E');
    const names: string[] = [];
    for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(name);
    return names;
  });
  expect(exported).toEqual([await tile.getAttribute('title')]);

  // Delete the other one; it stays gone after a reload.
  const ids = await tiles(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-asset-id') ?? ''));
  const otherId = ids.find((x) => x !== id) ?? '';
  expect(otherId).not.toBe('');
  await page.locator(`[data-asset-id="${otherId}"]`).click();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Move to the trash' }).click();
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Saved/ })).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(tiles(page)).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator(`[data-asset-id="${otherId}"]`)).toHaveCount(0);
});

/**
 * The grid's column clips what crosses into the details panel beside it,
 * so a menu or popover opened from the toolbar must open where the whole
 * of it can be seen and pressed: inside the window and short of the panel.
 */
test('the toolbar menus and the filters open clear of the details panel', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await importFiles(page, [{ name: 'one.jpg', buffer: await generatedJpeg(page, 120, 480, 320) }]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await tiles(page).first().click();
  const details = page.getByRole('complementary', { name: 'Details' });
  await expect(details).toBeVisible();

  /** Every part of `target` is in the window, left of the panel, and what a pointer there would press. */
  const expectInSight = async (target: Locator) => {
    await expect(target).toBeInViewport({ ratio: 1 });
    const panelLeft = (await details.boundingBox())?.x ?? 0;
    const box = await target.boundingBox();
    expect((box?.x ?? Infinity) + (box?.width ?? 0)).toBeLessThanOrEqual(panelLeft);
    const isHit = await target.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const y = r.top + r.height / 2;
      return [r.left + 2, r.left + r.width / 2, r.right - 2].every((x) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && el.contains(hit);
      });
    });
    expect(isHit, 'covered at its left edge, centre or right edge').toBe(true);
  };
  const expectMenuInSight = async (button: Locator, name: string) => {
    await button.click();
    const menu = page.getByRole('menu', { name });
    await expect(menu).toBeVisible();
    const items = menu.locator('[role^="menuitem"]');
    expect(await items.count()).toBeGreaterThan(0);
    for (const item of await items.all()) await expectInSight(item);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  };

  const more = page.getByRole('button', { name: 'More', exact: true });
  const presets = page.getByRole('button', { name: /^Presets/ });
  const group = filterRow(page).getByRole('button', { name: /^Group/ });
  const order = filterRow(page).getByRole('button', { name: /^Order/ });
  await expectMenuInSight(more, 'More');
  await expectMenuInSight(presets, 'Presets');
  await expectMenuInSight(group, 'Group by');
  await expectMenuInSight(order, 'Order by');

  // Narrow, with the panel still beside the grid: the row wraps, and the menus and the filter panel still open in sight.
  await page.setViewportSize({ width: 780, height: 700 });
  await expectMenuInSight(more, 'More');
  await expectMenuInSight(presets, 'Presets');
  await expectMenuInSight(group, 'Group by');
  await expectMenuInSight(order, 'Order by');
  await expectInSight(await openFilterPanel(page));
});
