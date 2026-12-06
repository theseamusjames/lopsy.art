import { expect, test, type Page } from './test';
import { harnessSteps, openGeneratedImage, openHarness, waitForReady } from './harness';
import { railButton, showGroup, tool } from './edit-panel';

/**
 * Starred: the star in a tool's heading keeps a copy of the whole tool in
 * the Starred view, in the panel's order; the copy and the tool are one set
 * of controls on one edit, and the copy folds by itself. Starts as a new
 * user does, with nothing stored. (A copy unstarred inside Starred, and a
 * starred tool the photo does not have: stars.test.ts.)
 */
test.use({ storageState: { cookies: [], origins: [] } });

async function open(page: Page): Promise<void> {
  await openHarness(page);
  await openGeneratedImage(page);
  await waitForReady(page);
}

function panel(page: Page) {
  return page.getByTestId('edit-panel');
}

function star(page: Page, title: string) {
  return panel(page).getByRole('button', { name: `Star ${title}`, exact: true });
}

/** The copies in Starred, by name, top to bottom. */
function copies(page: Page): Promise<(string | null)[]> {
  return panel(page)
    .locator('[data-group="starred"] > section[aria-label]')
    .evaluateAll((sections) => sections.map((s) => s.getAttribute('aria-label')));
}

test('a star keeps a copy of the tool in Starred, in the panel’s order; both are the same controls', async ({ page }) => {
  await open(page);
  await expect(railButton(page, 'Starred')).toHaveAttribute('title', 'Starred: a copy of each tool you starred');

  // Empty, Starred says how to star.
  await railButton(page, 'Starred').click();
  await expect(panel(page).getByTestId('panel-band')).toHaveText('Starred');
  await expect(panel(page)).toContainText('Nothing starred yet. Press the star in a tool’s heading to keep a copy of the tool here.');

  // The star is the heading's last button, after Reset and the eye; starring changes nothing else on screen.
  await showGroup(page, 'Finish');
  const grainStar = star(page, 'Grain');
  await expect(grainStar).toHaveAttribute('aria-pressed', 'false');
  await expect(grainStar).toHaveAttribute('title', 'Star Grain');
  const last = await tool(page, 'Grain').locator('header button').last().getAttribute('aria-label');
  expect(last).toBe('Star Grain');
  await grainStar.click();
  await expect(grainStar).toHaveAttribute('aria-pressed', 'true');
  await expect(grainStar).toHaveAttribute('title', 'Unstar Grain');
  await expect(panel(page).getByTestId('panel-band')).toHaveText('Finish');
  // Starred in the order of the panel, whenever each was starred: Tone before Grain.
  await showGroup(page, 'Light');
  await star(page, 'Tone').click();
  await railButton(page, 'Starred').click();
  await expect.poll(() => copies(page)).toEqual(['Tone', 'Grain']);
  // The first copy starts open, as a group's first tool does; the rest folded.
  const toneHeading = panel(page).getByRole('button', { name: 'Tone', exact: true });
  await expect(toneHeading).toHaveAttribute('aria-expanded', 'true');
  await expect(panel(page).getByRole('button', { name: 'Grain', exact: true })).toHaveAttribute('aria-expanded', 'false');

  // One edit: a change in the copy is the tool's.
  const exposure = panel(page).getByLabel('Exposure value', { exact: true });
  await exposure.fill('1');
  await exposure.press('Enter');
  await expect(tool(page, 'Tone')).toHaveAttribute('data-in-use', 'true');
  await expect(panel(page).getByTestId('panel-band')).toHaveText('Starred1 in use');
  // A copy folds by itself: folded in Starred, Tone stays open in Light and shows what the copy did.
  await toneHeading.click();
  await expect(toneHeading).toHaveAttribute('aria-expanded', 'false');
  await showGroup(page, 'Light');
  await expect(toneHeading).toHaveAttribute('aria-expanded', 'true');
  await expect(tool(page, 'Tone')).toHaveAttribute('data-in-use', 'true');
  await expect(panel(page).getByLabel('Exposure value', { exact: true })).toHaveValue('+1.00');
  expect(await harnessSteps(page)).toEqual(['Exposure +1.00']);

  // The stars and the copies' folds are kept on this device.
  await page.reload();
  await open(page);
  await railButton(page, 'Starred').click();
  await expect.poll(() => copies(page)).toEqual(['Tone', 'Grain']);
  await expect(toneHeading).toHaveAttribute('aria-expanded', 'false');
  await expect(panel(page).getByRole('button', { name: 'Grain', exact: true })).toHaveAttribute('aria-expanded', 'false');
});
