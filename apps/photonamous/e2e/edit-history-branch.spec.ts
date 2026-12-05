import { expect, test, type Page } from './test';
import { openControl, showGroup } from './edit-panel';
import { waitForReady } from './harness';
import { generatedJpeg, importFiles, tiles } from './library';

/**
 * The History list after going back and editing again, on the real library
 * ("This browser"): the steps the new edits replaced stay listed but are
 * not steps to go to, and clicking a later step lands on that step.
 */
async function setValue(page: Page, label: string, value: string): Promise<void> {
  await openControl(page, label);
  const readout = page.getByTestId('edit-view').getByLabel(`${label} value`, { exact: true });
  await readout.fill(value);
  await readout.press('Enter');
}

test('History: after going back and editing again, a click lands on the step clicked', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await importFiles(page, [{ name: 'alpha.jpg', buffer: await generatedJpeg(page, 20) }]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  const tile = tiles(page).first();
  await tile.hover();
  await tile.getByRole('button', { name: /^Edit / }).click();
  await waitForReady(page, 60_000);
  const edit = page.getByTestId('edit-view');
  const history = edit.getByTestId('history-list');
  const step = (name: string | RegExp) => history.getByRole('button', { name });
  const value = (label: string) => edit.getByLabel(`${label} value`, { exact: true });

  // Three steps, then back to the first: the other two are undone.
  await setValue(page, 'Exposure', '1');
  await setValue(page, 'Contrast', '20');
  await setValue(page, 'Vibrance', '30');
  await step('Exposure +1.00').click();
  await showGroup(page, 'Light');
  await expect(value('Contrast')).toHaveValue('0');

  // Three new steps replace them.
  await setValue(page, 'Shadows', '10');
  await setValue(page, 'Highlights', '-15');
  await setValue(page, 'Whites', '5');
  await expect(step(/^Whites/)).toHaveAttribute('aria-current', 'step');

  // Clicking the first of the new steps lands on it, and nothing replaced comes back.
  await step(/^Shadows/).click();
  await expect(step(/^Shadows/)).toHaveAttribute('aria-current', 'step');
  await expect(value('Shadows')).toHaveValue('+10');
  await expect(value('Highlights')).toHaveValue('0');
  await expect(value('Whites')).toHaveValue('0');
  await expect(value('Contrast')).toHaveValue('0');
  await showGroup(page, 'Color');
  await expect(value('Vibrance')).toHaveValue('0');
  await showGroup(page, 'Light');

  // The steps just undone can be gone to again; redo stops at the one clicked.
  await step(/^Highlights/).click();
  await expect(step(/^Highlights/)).toHaveAttribute('aria-current', 'step');
  await expect(value('Highlights')).toHaveValue('−15');
  await expect(value('Whites')).toHaveValue('0');

  // The replaced steps say so, and a click on one changes nothing.
  const replaced = step('Contrast +20 (undone, replaced by later edits)');
  await expect(replaced).toHaveAttribute('aria-disabled', 'true');
  await expect(step('Vibrance +30 (undone, replaced by later edits)')).toHaveAttribute('aria-disabled', 'true');
  // Playwright will not click what says it is disabled unless told to.
  await replaced.click({ force: true });
  await expect(step(/^Highlights/)).toHaveAttribute('aria-current', 'step');
  await expect(value('Contrast')).toHaveValue('0');
  await expect(value('Highlights')).toHaveValue('−15');
});
