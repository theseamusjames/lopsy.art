import { expect, test } from './test';
import { withExif } from './exif';
import { filterButton, generatedJpeg, importFiles, openFilterPanel, tickFilter, tiles } from './library';

/** Finding photos: text, a facet, a saved search and the date tree, on JPEGs with camera dates. */
test('find photos by text, camera, saved search and date', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();

  await importFiles(page, [
    { name: 'harbour.jpg', buffer: withExif(await generatedJpeg(page, 200, 320, 240), { capturedAt: '2025-06-14T09:30:00', make: 'FUJIFILM', model: 'X100VI' }) },
    { name: 'market.jpg', buffer: withExif(await generatedJpeg(page, 40, 320, 240), { capturedAt: '2025-06-14T11:00:00', make: 'FUJIFILM', model: 'X-T5' }) },
    { name: 'snow.jpg', buffer: withExif(await generatedJpeg(page, 300, 320, 240), { capturedAt: '2026-01-02T15:00:00', make: 'FUJIFILM', model: 'X100VI' }) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(3);

  // Free text.
  await page.getByRole('searchbox', { name: 'Find photos' }).fill('harbour');
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toHaveAttribute('title', 'harbour.jpg');
  await page.getByRole('searchbox', { name: 'Find photos' }).fill('');
  await expect(tiles(page)).toHaveCount(3);

  // A filter, with its count: the panel lists the six kinds as tabs, and the Camera tab its cameras.
  const panel = await openFilterPanel(page);
  await expect(panel.getByRole('tablist', { name: 'Kinds of filter' }).getByRole('tab')).toHaveText(['Rating', 'Colour label', 'Edits', 'File type', 'Camera', 'Lens']);
  await panel.getByRole('tab', { name: 'Camera' }).click();
  const cameras = panel.getByRole('tabpanel').getByRole('group', { name: 'Camera' });
  await expect(cameras.getByRole('checkbox')).toHaveCount(2);
  await expect(cameras.getByRole('checkbox', { name: /^X-T5 ?1 photo$/ })).toBeVisible();
  await expect(cameras.getByRole('checkbox', { name: /^X100VI ?2 photos$/ })).toBeVisible();
  // Ticking narrows the grid at once and keeps the panel open; the tab says what it is set to.
  await tickFilter(panel, 'Camera', /^X-T5/);
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toHaveAttribute('title', 'market.jpg');
  await expect(panel.getByRole('tab', { name: /^Camera ?X-T5$/ })).toBeVisible();
  await expect(panel.getByText('1 of 3 photos')).toBeVisible();
  await page.keyboard.press('Escape');
  // The button says what the filter is, and has focus again.
  await expect(filterButton(page)).toHaveAccessibleName('Filter: Camera, X-T5');
  await expect(filterButton(page)).toBeFocused();

  // The button keeps one width whatever it says, on any window.
  const setWidth = (await filterButton(page).boundingBox())?.width;
  await page.setViewportSize({ width: 1700, height: 800 });
  await expect(filterButton(page)).toHaveAccessibleName('Filter: Camera, X-T5');
  const clearPanel = await openFilterPanel(page);
  await clearPanel.getByRole('button', { name: 'Clear all filters' }).click();
  await expect(tiles(page)).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(filterButton(page)).toHaveAccessibleName('Filter');
  expect((await filterButton(page).boundingBox())?.width).toBe(setWidth);
  await tickFilter(await openFilterPanel(page), 'Camera', /^X-T5/);
  await page.keyboard.press('Escape');
  await expect(tiles(page)).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Saved as a search, then found again from the sidebar.
  await page.getByRole('button', { name: 'Save search' }).click();
  await page.getByRole('textbox', { name: 'Name this search' }).fill('The X-T5');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(3);
  await page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: /^The X-T5/ }).click();
  await expect(tiles(page)).toHaveCount(1);

  // The date tree: 2025, then June, then the 14th. Each arrow sits beside its row, in the row's list item.
  const nav = page.getByRole('navigation', { name: 'Library' });
  const arrowOf = (row: RegExp) =>
    nav.getByRole('listitem').filter({ has: page.getByRole('button', { name: row }) }).last().getByRole('button', { name: /^Open/ }).first();
  await arrowOf(/^2025/).click();
  await arrowOf(/^June/).click();
  await nav.getByRole('button', { name: /14 June 2025/ }).click();
  await expect(tiles(page)).toHaveCount(2);
  // The year's row, not its arrow ("Open 2026").
  await nav.getByRole('button', { name: /^2026/ }).click();
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toHaveAttribute('title', 'snow.jpg');
});
