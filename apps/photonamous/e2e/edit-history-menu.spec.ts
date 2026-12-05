import { expect, test, type Page } from './test';
import { openGeneratedImage, openHarness, waitForReady } from './harness';
import { generatedJpeg, importFiles } from './library';
import { isScreenCurrent, shown } from './screen-pictures';

/**
 * History's menu (three dots on its heading): Revert to original, and
 * Reset to current values, which keeps the photo as it is and History to
 * the steps in effect. Each asks first; neither can be undone.
 */

const edit = (page: Page) => page.getByTestId('edit-view');
const historyRows = (page: Page) => edit(page).getByTestId('history-list').getByRole('button');
const menuButton = (page: Page) => edit(page).getByRole('button', { name: 'History options' });
const menu = (page: Page) => page.getByRole('menu', { name: 'History options' });

async function setValue(page: Page, label: string, value: string): Promise<void> {
  const readout = edit(page).getByLabel(`${label} value`, { exact: true });
  await readout.fill(value);
  await readout.press('Enter');
}

/** The photo as the screen shows it, once the screen is current. */
async function settledPicture(page: Page): Promise<Buffer> {
  await expect.poll(() => isScreenCurrent(page), { timeout: 30_000 }).toBe(true);
  return shown(page);
}

/** Chooses an item of History's menu and confirms it in its dialog. */
async function runMenuItem(page: Page, name: 'Revert to original' | 'Reset to current values'): Promise<void> {
  await menuButton(page).click();
  await menu(page).getByRole('menuitem', { name: new RegExp(`^${name}`) }).click();
  await page.getByRole('dialog', { name: `${name}?` }).getByRole('button', { name, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('the History menu in the harness: asked first, Reset keeps the picture and the steps in effect, Revert the original', async ({ page }) => {
  test.setTimeout(120_000);
  await openHarness(page, { fullSize: 'held' });
  await openGeneratedImage(page);
  await waitForReady(page);
  const unedited = await settledPicture(page);
  const contrast = edit(page).getByLabel('Contrast value', { exact: true });
  const status = page.getByTestId('edit-status');

  // With no edits, both items say there is nothing to do. The menu works from the keyboard and Escape closes it.
  await menuButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(menu(page).getByRole('menuitem', { name: /^Revert to original/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(menu(page).getByRole('menuitem', { name: /^Reset to current values/ })).toContainText('Nothing to remove: every step is in effect');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();

  // Contrast +10 then +14, and Exposure raised and put back.
  await setValue(page, 'Contrast', '10');
  await setValue(page, 'Contrast', '14');
  await setValue(page, 'Exposure', '1');
  await setValue(page, 'Exposure', '0');
  await expect(historyRows(page)).toHaveText(['Exposure 0.00', 'Exposure +1.00', 'Contrast +14', 'Contrast +10', 'Original']);
  const edited = await settledPicture(page);
  expect(edited.equals(unedited)).toBe(false);

  // The dialog opens on Cancel; Escape and Cancel change nothing.
  await menuButton(page).click();
  await menu(page).getByRole('menuitem', { name: /^Reset to current values/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Reset to current values?' });
  await expect(dialog).toContainText('only the +14 step is left');
  await expect(dialog).toContainText('This cannot be undone');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await menuButton(page).click();
  await menu(page).getByRole('menuitem', { name: /^Reset to current values/ }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(historyRows(page)).toHaveCount(5);

  // Reset to current values: one step left, at its current value, and the same picture.
  await runMenuItem(page, 'Reset to current values');
  await expect(historyRows(page)).toHaveText(['Contrast +14', 'Original']);
  await expect(contrast).toHaveValue('+14');
  expect((await settledPicture(page)).equals(edited)).toBe(true);
  await menuButton(page).click();
  await expect(menu(page).getByRole('menuitem', { name: /^Reset to current values/ })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  // Undo takes the kept step back to the original's value, then there is nothing before it; Redo brings it back.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(contrast).toHaveValue('0');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(status).toHaveText('Nothing to undo');
  await expect(contrast).toHaveValue('0');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(contrast).toHaveValue('+14');

  // Revert to original: the unedited picture, History back to Original alone, and Undo has nothing.
  await runMenuItem(page, 'Revert to original');
  await expect(historyRows(page)).toHaveText(['Original']);
  await expect(contrast).toHaveValue('0');
  expect((await settledPicture(page)).equals(unedited)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(status).toHaveText('Nothing to undo');
  await expect(contrast).toHaveValue('0');
});

test('Reset to current values in the library: previews stay current, the result survives a reload, another version is untouched', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await importFiles(page, [{ name: 'first.jpg', buffer: await generatedJpeg(page, 20, 480, 320) }]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  const first = page.locator('[role="gridcell"][title="first.jpg"]');
  await expect(first).toBeVisible();

  // A second version, edited from the grid: the sibling that must not change.
  await first.click({ button: 'right' });
  await page.getByRole('menu', { name: 'Photo actions' }).getByRole('menuitem', { name: 'New version' }).click();
  await page.getByRole('dialog', { name: 'New version' }).getByRole('button', { name: 'Create' }).click();
  const sibling = page.locator('[role="gridcell"][title="first.jpg (Original)"]');
  await expect(sibling).toBeVisible();
  await sibling.click();
  await page.getByRole('button', { name: 'Presets', exact: true }).click();
  await page.getByRole('menu', { name: 'Presets' }).getByRole('menuitem', { name: 'Monochrome' }).click();
  await expect(sibling).toHaveAttribute('data-preview-state', 'current', { timeout: 60_000 });
  const siblingHash = (await sibling.getAttribute('data-preview-hash')) ?? '';

  const openEdit = async () => {
    await first.hover();
    await first.getByRole('button', { name: /^Edit / }).click();
    await waitForReady(page, 60_000);
  };
  const leaveEdit = async () => {
    await edit(page).getByRole('button', { name: 'Back' }).click();
    await expect(edit(page)).toHaveCount(0);
  };

  await openEdit();
  await setValue(page, 'Contrast', '10');
  await setValue(page, 'Contrast', '14');
  await expect(historyRows(page)).toHaveText(['Contrast +14', 'Contrast +10', 'Original']);
  await leaveEdit();
  await expect(first).toHaveAttribute('data-preview-state', 'current', { timeout: 60_000 });
  const editedHash = (await first.getAttribute('data-preview-hash')) ?? '';
  expect(editedHash).not.toBe('');

  await openEdit();
  await runMenuItem(page, 'Reset to current values');
  await expect(historyRows(page)).toHaveText(['Contrast +14', 'Original']);
  await leaveEdit();
  // The recipe did not change, so its previews are still the current ones: nothing to render again.
  await expect(first).toHaveAttribute('data-preview-state', 'current');
  await expect(first).toHaveAttribute('data-preview-hash', editedHash);

  await page.reload();
  await expect(first).toHaveAttribute('data-preview-hash', editedHash, { timeout: 30_000 });
  await openEdit();
  await expect(historyRows(page)).toHaveText(['Contrast +14', 'Original']);
  await expect(edit(page).getByLabel('Contrast value', { exact: true })).toHaveValue('+14');
  await leaveEdit();
  await first.getByRole('button', { name: '2 versions' }).click();
  await expect(sibling).toHaveAttribute('data-preview-hash', siblingHash);
  await expect(sibling).toHaveAttribute('data-edited', 'true');
});
