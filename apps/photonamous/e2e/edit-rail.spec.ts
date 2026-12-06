import { expect, test, type Page } from './test';
import { harnessSteps, openGeneratedImage, openHarness, waitForReady } from './harness';
import { edits, rail, railButton, showGroup, tool } from './edit-panel';
import { openPictures } from './mask-probe';

/**
 * The right-hand column: the rail of groups down its edge, the group a
 * press shows under its band, the histogram across the whole column, and
 * Hide, which leaves the rail and gives the photo the width. Starts as a
 * new user does, with nothing stored.
 */
test.use({ storageState: { cookies: [], origins: [] } });

async function open(page: Page): Promise<void> {
  await openHarness(page);
  await openGeneratedImage(page);
  await waitForReady(page);
}

const GROUPS = ['Light', 'Color', 'Detail', 'Lens', 'Framing', 'Finish'] as const;

test('the rail shows one group at a time, names it in a band, and marks the groups in use', async ({ page }) => {
  await open(page);
  const panel = page.getByTestId('edit-panel');

  // Icons only, every one named, and a tooltip that lists what the group holds.
  // Starred, the six groups with Framing first, Mask, Spot fixes, Edit in Lopsy and Hide.
  await expect(rail(page).getByRole('button')).toHaveText(Array(GROUPS.length + 5).fill(''));
  const order = await rail(page).locator('button[data-tool]').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('data-tool')));
  expect(order).toEqual(['starred', 'framing', 'light', 'color', 'detail', 'lens', 'finish', 'mask', 'spot', 'column']);
  for (const group of GROUPS) await expect(railButton(page, group)).toBeVisible();
  await expect(railButton(page, 'Light')).toHaveAttribute('title', 'Light: Tone, Curves');
  await expect(railButton(page, 'Detail')).toHaveAttribute('title', 'Detail: Local contrast, Sharpening, Denoise');
  await expect(railButton(page, 'Finish')).toHaveAttribute('title', 'Finish: Vignette, Grain');
  await expect(railButton(page, 'Mask')).toHaveAttribute('title', 'Mask: adjust part of the photo (M linear, ⇧M radial)');
  await expect(railButton(page, 'Spot fixes')).toHaveAttribute('title', 'Spot fixes: heal or clone away dust and blemishes (H; [ and ] size the next spot)');
  await expect(rail(page).getByRole('button', { name: 'Hide the right column' })).toHaveAttribute('title', 'Hide the histogram and tools (P)');

  // A first visit shows Light, its first tool open and the rest folded.
  await expect(railButton(page, 'Light')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByTestId('panel-band')).toHaveText('Light');
  await expect(panel.getByRole('region', { name: 'Light', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { expanded: true })).toHaveText(['Tone']);
  await expect(panel.getByRole('button', { expanded: false })).toHaveText(['Curves']);

  // Finish in its place: its two tools, the first open, and nothing of Light's.
  await railButton(page, 'Finish').click();
  await expect(railButton(page, 'Finish')).toHaveAttribute('aria-pressed', 'true');
  await expect(railButton(page, 'Light')).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.getByTestId('panel-band')).toHaveText('Finish');
  await expect(panel.getByRole('button', { expanded: true })).toHaveText(['Vignette']);
  await expect(panel.getByRole('button', { expanded: false })).toHaveText(['Grain']);
  await expect(panel.getByRole('button', { name: 'Tone', exact: true })).toHaveCount(0);
  // A press on the group shown changes nothing: Hide is what closes the column.
  await railButton(page, 'Finish').click();
  await expect(railButton(page, 'Finish')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel).toBeVisible();

  // A tool in use: a dot on its heading, its group's band counts it, and the rail's button gains a dot and says so.
  await panel.getByRole('button', { name: 'Grain', exact: true }).click();
  const grain = panel.getByLabel('Grain value', { exact: true });
  await grain.fill('30');
  await grain.press('Enter');
  await expect(tool(page, 'Grain')).toHaveAttribute('data-in-use', 'true');
  await expect(panel.getByTestId('panel-band')).toHaveText('Finish1 in use');
  await expect(rail(page).getByRole('button', { name: 'Finish, in use', exact: true })).toBeVisible();
  await expect(railButton(page, 'Light')).toHaveAccessibleName('Light');

  // Reset all at the foot of the group puts its tools back, as one step.
  const resetAll = panel.getByRole('button', { name: 'Reset all in Finish', exact: true });
  await expect(resetAll).toHaveText('Reset all');
  await resetAll.click();
  await expect(tool(page, 'Grain')).toHaveAttribute('data-in-use', 'false');
  await expect(railButton(page, 'Finish')).toHaveAccessibleName('Finish');
  await expect(resetAll).toBeDisabled();
  expect(await harnessSteps(page)).toEqual(['Grain +30', 'Reset Finish']);

  // Color starts with the profile; Detail holds Local contrast; Framing holds Straighten and Perspective. Crop, Rotate and Flip stay in the top bar.
  await showGroup(page, 'Color');
  await expect(panel.getByRole('combobox', { name: 'Profile' })).toBeVisible();
  await expect(panel.getByRole('button', { expanded: true })).toHaveText(['White balance']);
  await expect(panel.getByRole('button', { expanded: false })).toHaveText(['Vibrance & saturation', 'Color by hue', 'Color curves', 'Color Grading']);
  await showGroup(page, 'Detail');
  await expect(panel.getByRole('button', { expanded: true })).toHaveText(['Local contrast']);
  await expect(panel.getByRole('button', { expanded: false })).toHaveText(['Sharpening', 'Denoise']);
  await showGroup(page, 'Framing');
  await expect(panel.getByRole('button', { expanded: true })).toHaveText(['Straighten']);
  await expect(panel.getByRole('button', { expanded: false })).toHaveText(['Perspective']);
  await expect(page.getByRole('button', { name: 'Crop', exact: true })).toBeVisible();
  // The group shown is kept for the next visit.
  await page.reload();
  await open(page);
  await expect(railButton(page, 'Framing')).toHaveAttribute('aria-pressed', 'true');
});

test('the histogram is a band across the whole column, above the panel and the rail, in every view', async ({ page }) => {
  await open(page);
  const histogram = page.getByTestId('histogram');
  const [chart, column, bar] = await Promise.all([histogram.locator('svg').first().boundingBox(), edits(page).boundingBox(), rail(page).boundingBox()]);
  if (!chart || !column || !bar) throw new Error('no histogram, column or rail');
  // As wide as the panel and the rail together, less its margins; 104 px tall; the rail starts under it.
  expect(chart.height).toBeCloseTo(104, 0);
  expect(chart.width).toBeGreaterThan(column.width - 40);
  expect(bar.y).toBeGreaterThan(chart.y + chart.height);
  // The legend is one line, spread across the chart's width: its first key at the left end, its last at the right.
  const keys = await histogram.locator('li').evaluateAll((items) => items.map((li) => li.getBoundingClientRect()));
  expect(new Set(keys.map((k) => Math.round(k.top))).size).toBe(1);
  expect(Math.abs((keys[0]?.left ?? 0) - chart.x)).toBeLessThan(8);
  expect(Math.abs((keys[keys.length - 1]?.right ?? 0) - (chart.x + chart.width))).toBeLessThan(8);
  for (const view of ['Detail', 'Mask', 'Spot fixes'] as const) {
    await railButton(page, view).click();
    await expect(histogram).toBeVisible();
    // The chart never makes the column wider than it is.
    expect((await edits(page).boundingBox())?.width).toBeCloseTo(column.width, 0);
  }
});

test('hidden, the column leaves the picture by hue where the histogram was, and a press on it shows the column', async ({ page }) => {
  // Half red, half blue. (By lightness for a picture without colour: hue-bar.test.ts.)
  await openPictures(page, [
    { color: '#c82828', x: 0, y: 0, width: 0.5, height: 1 },
    { color: '#2848c8', x: 0.5, y: 0, width: 0.5, height: 1 },
  ]);
  await waitForReady(page);
  await rail(page).getByRole('button', { name: 'Hide the right column', exact: true }).click();
  const bar = page.getByTestId('hue-bar');
  await expect(bar).toHaveAccessibleName('Show the histogram');
  await expect(bar).toHaveAccessibleDescription(/^The picture by hue: Red [^,]+, .*Blue [^,]+/, { timeout: 30_000 });
  await expect(bar.locator('[data-step]')).toHaveCount(0);
  // Its band is as wide as the rail and under the same top as the histogram's chart was.
  const [barBox, railBox] = await Promise.all([bar.boundingBox(), rail(page).boundingBox()]);
  expect(barBox?.width).toBeLessThanOrEqual((railBox?.width ?? 0) + 1);
  // A press shows the column again.
  await bar.click();
  await expect(page.getByTestId('histogram')).toBeVisible();
});

test('Hide leaves the rail where it was and gives the photo the width; Show, a group or P brings the column back, and it is remembered', async ({ page }) => {
  await open(page);
  const hide = rail(page).getByRole('button', { name: 'Hide the right column', exact: true });
  const canvas = page.getByTestId('edit-canvas');
  const finish = railButton(page, 'Finish');
  const [wide, finishAt] = await Promise.all([canvas.boundingBox(), finish.boundingBox()]);

  await hide.click();
  const show = rail(page).getByRole('button', { name: 'Show the right column', exact: true });
  await expect(show).toBeVisible();
  await expect(page.getByTestId('edit-panel')).toHaveCount(0);
  await expect(page.getByTestId('histogram')).toHaveCount(0);
  // Nothing is pressed while the column is hidden, and the buttons stay where they were.
  await expect(rail(page).getByRole('button', { pressed: true })).toHaveCount(0);
  expect((await finish.boundingBox())?.y).toBeCloseTo(finishAt?.y ?? 0, 0);
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeGreaterThan((wide?.width ?? 0) + 290);

  // Remembered on the device.
  await page.reload();
  await open(page);
  await expect(show).toBeVisible();
  await expect(page.getByTestId('edit-panel')).toHaveCount(0);

  // A press on a group brings the column back on that group.
  await finish.click();
  await expect(finish).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('panel-band')).toHaveText('Finish');
  await expect(hide).toBeVisible();

  // P hides it and shows it again, and focus left in the panel goes to the rail's button.
  await page.getByTestId('edit-panel').getByRole('button', { name: 'Vignette', exact: true }).focus();
  await page.keyboard.press('p');
  await expect(show).toBeFocused();
  await expect(page.getByTestId('edit-panel')).toHaveCount(0);
  await page.keyboard.press('p');
  await expect(page.getByTestId('panel-band')).toHaveText('Finish');

  // Mask and Spot fixes bring it back on their own views.
  await hide.click();
  await railButton(page, 'Mask').click();
  await expect(page.getByRole('region', { name: 'Mask', exact: true })).toBeVisible();
  await hide.click();
  await page.getByRole('group', { name: 'Photo' }).focus();
  await page.keyboard.press('h');
  await expect(page.getByTestId('spot-panel')).toBeVisible();
});
