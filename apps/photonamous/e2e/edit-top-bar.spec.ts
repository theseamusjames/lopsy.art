import { expect, test, type Page } from './test';
import { openGeneratedImage, openHarness, waitForReady } from './harness';

/**
 * The top bar's left end: the left column's button and the way out side by
 * side at the column's edge, open or folded, and the file's name where the
 * photo starts. Starts as a new user does, with nothing stored. (The
 * library's way out, "Library", is in library-browser.spec.ts.)
 */
test.use({ storageState: { cookies: [], origins: [] } });

async function open(page: Page): Promise<void> {
  await openHarness(page);
  await openGeneratedImage(page);
  await waitForReady(page);
}

test('the left column’s button and the way out sit together at the bar’s left end; the name starts where the photo does', async ({ page }) => {
  await open(page);
  const left = page.getByTestId('bar-left');
  const back = left.getByRole('button', { name: 'Back', exact: true });
  const name = page.getByRole('heading', { level: 1 });
  const column = page.getByRole('complementary', { name: 'Presets, versions and history' });

  // Open: the button that folds the column, then Back, in one cell as wide as the column.
  await expect(left.getByRole('button')).toHaveText(['', 'Back']);
  await expect(left.getByRole('button').first()).toHaveAccessibleName('Hide the left column');
  const [cell, columnBox, nameBox] = await Promise.all([left.boundingBox(), column.boundingBox(), name.boundingBox()]);
  if (!cell || !columnBox || !nameBox) throw new Error('no bar cell, column or name');
  expect(cell.x + cell.width).toBeLessThanOrEqual(columnBox.x + columnBox.width + 1);
  // The name starts past the column, over the photo.
  expect(nameBox.x).toBeGreaterThanOrEqual(columnBox.x + columnBox.width - 1);

  // Folded: the column is a strip, the two buttons still together, the name moves left with the photo.
  await left.getByRole('button', { name: 'Hide the left column', exact: true }).click();
  await expect(left.getByRole('button').first()).toHaveAccessibleName('Show the left column');
  await expect(back).toBeVisible();
  const [folded, nameFolded] = await Promise.all([left.boundingBox(), name.boundingBox()]);
  expect(folded?.x).toBeCloseTo(cell.x, 0);
  expect(nameFolded?.x ?? 0).toBeLessThan(nameBox.x - 100);
  const [toggleBox, backBox] = await Promise.all([left.getByRole('button').first().boundingBox(), back.boundingBox()]);
  // Back follows the column's button with a small gap.
  expect((backBox?.x ?? 0) - ((toggleBox?.x ?? 0) + (toggleBox?.width ?? 0))).toBeLessThan(12);
});
