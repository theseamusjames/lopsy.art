import { clickFocusesButtons, expect, test, type Page } from './test';
import { imageStats, openGeneratedImage, openHarness, waitForReady } from './harness';
import { showGroup, showTool } from './edit-panel';

/**
 * The Edit view's rail (icons down the right edge) and the panels it
 * shows, and the Edit panel's tools, which start folded but a group's
 * first. The other
 * specs run with every section already open (playwright.config.ts); this
 * one starts as a new user does, with nothing stored.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('a group’s first tool starts open and the rest folded, any number open at once, mark the ones in use and what is open is remembered', async ({ page }) => {
  await openHarness(page);
  await openGeneratedImage(page);
  await waitForReady(page);
  const edits = page.getByRole('complementary', { name: 'Edits' });

  // In the panel's order; the first of each group starts open.
  const firsts = new Set(['Straighten', 'Tone', 'White balance', 'Local contrast', 'Lens corrections', 'Vignette']);
  const titles = [
    'Straighten',
    'Perspective',
    'Tone',
    'Curves',
    'White balance',
    'Vibrance & saturation',
    'Color by hue',
    'Color curves',
    'Color Grading',
    'Local contrast',
    'Sharpening',
    'Denoise',
    'Lens corrections',
    'Edge Fringing',
    'Vignette',
    'Grain',
  ];
  for (const title of titles) {
    await showTool(page, title);
    await expect(edits.getByRole('button', { name: title, exact: true })).toHaveAttribute('aria-expanded', firsts.has(title) ? 'true' : 'false');
  }

  // Any number open at once: opening Curves folds nothing.
  await showGroup(page, 'Light');
  const tone = edits.getByRole('button', { name: 'Tone', exact: true });
  const curves = edits.getByRole('button', { name: 'Curves', exact: true });
  await expect(tone).toHaveAttribute('aria-expanded', 'true');
  await expect(edits.getByLabel('Exposure value', { exact: true })).toBeVisible();
  await expect(edits.getByLabel('Contrast value', { exact: true })).toBeVisible();
  await curves.click();
  await expect(curves).toHaveAttribute('aria-expanded', 'true');
  await expect(tone).toHaveAttribute('aria-expanded', 'true');
  await expect(edits.getByLabel('Exposure value', { exact: true })).toBeVisible();
  await expect(edits.getByRole('button', { expanded: true })).toHaveCount(2);
  await curves.click();
  await expect(curves).toHaveAttribute('aria-expanded', 'false');
  await expect(tone).toHaveAttribute('aria-expanded', 'true');

  // A section in use says so beside its name, folded or open; Reset is in the heading either way.
  const toneSection = edits.getByRole('region', { name: 'Tone', exact: true });
  await expect(toneSection).toHaveAttribute('data-in-use', 'false');
  await expect(toneSection.getByRole('button', { name: 'Reset Tone' })).toBeDisabled();
  const exposure = edits.getByLabel('Exposure value', { exact: true });
  await exposure.fill('1');
  await exposure.press('Enter');
  await expect(toneSection).toHaveAttribute('data-in-use', 'true');
  await expect(toneSection.getByRole('heading')).toHaveText('Tone, in use');
  await tone.click();
  await expect(edits.getByLabel('Exposure value', { exact: true })).toHaveCount(0);
  await expect(toneSection).toHaveAttribute('data-in-use', 'true');
  await toneSection.getByRole('button', { name: 'Reset Tone' }).click();
  await expect(toneSection).toHaveAttribute('data-in-use', 'false');
  await expect(toneSection.getByRole('heading')).toHaveText('Tone');
  await expect(edits.getByRole('button', { expanded: true })).toHaveCount(0);

  // What is open is kept on this device: Finish's first folded and its second open, Light's first folded and Curves
  // open, back after a reload and another group.
  await curves.click();
  await showGroup(page, 'Finish');
  await edits.getByRole('button', { name: 'Vignette', exact: true }).click();
  await edits.getByRole('button', { name: 'Grain', exact: true }).click();
  await page.reload();
  await openGeneratedImage(page);
  await waitForReady(page);
  await expect(edits.getByRole('button', { name: 'Vignette', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(edits.getByRole('button', { name: 'Grain', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await showGroup(page, 'Light');
  await expect(edits.getByRole('button', { name: 'Tone', exact: true })).toHaveAttribute('aria-expanded', 'false');
  await expect(edits.getByRole('button', { name: 'Curves', exact: true })).toHaveAttribute('aria-expanded', 'true');
});

/** The mean brightness of the photo as the Edit view shows it, 0..255, from a screenshot decoded in the page. */
async function shownMean(page: Page): Promise<number> {
  const shot = await page.getByTestId('edit-view').locator('canvas').first().screenshot();
  return page.evaluate(async (png) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += (data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0);
    return sum / ((data.length / 4) * 3);
  }, shot.toString('base64'));
}

test('a section’s eye shows the photo without that section, and the edit keeps it', async ({ page }) => {
  await openHarness(page);
  await openGeneratedImage(page);
  await waitForReady(page);
  const edits = page.getByRole('complementary', { name: 'Edits' });
  const badge = page.getByTestId('hidden-badge');

  // Every section that changes how the photo looks has an eye; Straighten and Perspective are framing and have none.
  for (const title of [
    'Tone',
    'Curves',
    'Local contrast',
    'White balance',
    'Vibrance & saturation',
    'Color by hue',
    'Color curves',
    'Color Grading',
    'Sharpening',
    'Denoise',
    'Lens corrections',
    'Edge Fringing',
    'Vignette',
    'Grain',
  ]) {
    await showTool(page, title);
    await expect(edits.getByRole('button', { name: `Hide ${title}`, exact: true })).toHaveAttribute('aria-pressed', 'false');
  }
  await showGroup(page, 'Framing');
  await expect(edits.getByRole('button', { name: 'Straighten', exact: true })).toBeVisible();
  await expect(edits.getByRole('button', { name: 'Hide Straighten' })).toHaveCount(0);
  await expect(edits.getByRole('button', { name: 'Hide Perspective' })).toHaveCount(0);
  await showGroup(page, 'Light');

  const unedited = await shownMean(page);
  // Tone, Light's first tool, starts open.
  await expect(edits.getByRole('button', { name: 'Tone', exact: true })).toHaveAttribute('aria-expanded', 'true');
  const exposure = edits.getByLabel('Exposure value', { exact: true });
  await exposure.fill('2');
  await exposure.press('Enter');
  await expect.poll(() => shownMean(page)).toBeGreaterThan(unedited + 40);
  const edited = await shownMean(page);

  // The eye: the photo without Tone, said on the photo and in the heading; Tone's controls wait.
  const eye = edits.getByRole('button', { name: 'Hide Tone', exact: true });
  const toneSection = edits.getByRole('region', { name: 'Tone', exact: true });
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  if (clickFocusesButtons) await expect(eye).toBeFocused();
  await expect(badge).toHaveText('Without Tone');
  await expect(toneSection.getByRole('heading')).toHaveText('Tone, in use, hidden');
  await expect.poll(() => shownMean(page)).toBeLessThan(unedited + 10);
  await expect(edits.getByRole('slider', { name: 'Exposure' })).toBeDisabled();
  await expect(toneSection.getByRole('button', { name: 'Reset Tone' })).toBeDisabled();
  await expect(toneSection.getByRole('button', { name: 'Auto Tone' })).toBeDisabled();

  // The other tools work as before, and Tone stays hidden while it is folded and while another group is shown.
  await edits.getByRole('button', { name: 'Tone', exact: true }).click();
  await expect(toneSection).toHaveAttribute('data-hidden', 'true');
  await showGroup(page, 'Color');
  await edits.getByRole('button', { name: 'Vibrance & saturation', exact: true }).click();
  await expect(edits.getByRole('slider', { name: 'Vibrance' })).toBeEnabled();
  await expect(badge).toHaveText('Without Tone');
  await edits.getByRole('button', { name: 'Hide Vibrance & saturation', exact: true }).click();
  await expect(badge).toHaveText('Without Tone and Vibrance & saturation');
  await edits.getByRole('button', { name: 'Hide Vibrance & saturation', exact: true }).click();
  await showGroup(page, 'Light');
  await expect(toneSection).toHaveAttribute('data-hidden', 'true');

  // Only what is shown changed: the edit, its history and an export keep Tone.
  expect(await page.evaluate(() => window.__photosHarness?.steps)).toEqual(['Exposure +2.00']);
  await page.getByRole('button', { name: 'Export' }).click();
  await page.waitForFunction(() => (window.__photosHarness?.exports.length ?? 0) > 0, undefined, { timeout: 60_000 });
  const exported = await imageStats(page, { kind: 'export', index: 0 });
  expect(exported.mean).toBeGreaterThan(unedited + 40);

  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
  await expect(badge).toHaveCount(0);
  await expect(toneSection.getByRole('heading')).toHaveText('Tone, in use');
  await expect.poll(() => shownMean(page)).toBeGreaterThan(edited - 5);
});

test('the rail shows a group, the masks or the spot fixes one at a time, keeps the one shown on a second press, and has Edit in Lopsy under them', async ({ page }) => {
  await openHarness(page);
  await openGeneratedImage(page);
  await waitForReady(page);
  const toolbar = page.getByRole('toolbar', { name: 'Tools' });
  const light = toolbar.getByRole('button', { name: 'Light', exact: true });
  const finish = toolbar.getByRole('button', { name: 'Finish', exact: true });
  const mask = toolbar.getByRole('button', { name: 'Mask', exact: true });
  const spots = toolbar.getByRole('button', { name: 'Spot fixes', exact: true });
  const hide = toolbar.getByRole('button', { name: 'Hide the right column', exact: true });
  const panel = page.getByRole('complementary', { name: 'Edits' });

  // The rail is the last thing at the right edge, its buttons one above the other: the groups, Mask and Spot fixes, Edit in Lopsy, and Hide at the foot.
  const [bar, finishBox, maskBox, spotsBox, lopsyBox, hideBox] = await Promise.all([
    toolbar.boundingBox(),
    finish.boundingBox(),
    mask.boundingBox(),
    spots.boundingBox(),
    toolbar.getByRole('button', { name: 'Edit in Lopsy' }).boundingBox(),
    hide.boundingBox(),
  ]);
  const width = page.viewportSize()?.width ?? 0;
  expect(Math.round((bar?.x ?? 0) + (bar?.width ?? 0))).toBe(width);
  expect(Math.round(bar?.width ?? 0)).toBe(47);
  expect(Math.round(maskBox?.width ?? 0)).toBe(32);
  expect(maskBox?.y ?? 0).toBeGreaterThan(finishBox?.y ?? 0);
  expect(spotsBox?.y ?? 0).toBeGreaterThan(maskBox?.y ?? 0);
  expect((lopsyBox?.y ?? 0) - (spotsBox?.y ?? 0)).toBeGreaterThan(0);
  expect((lopsyBox?.y ?? 0) - (spotsBox?.y ?? 0)).toBeLessThan(50);
  expect(Math.round((hideBox?.y ?? 0) + (hideBox?.height ?? 0))).toBeGreaterThan(Math.round((bar?.y ?? 0) + (bar?.height ?? 0)) - 16);

  // Light is shown at first.
  await expect(light).toHaveAttribute('aria-pressed', 'true');
  await expect(mask).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.getByRole('button', { name: 'Tone', exact: true })).toBeVisible();
  await expect(panel.getByRole('region', { name: 'Mask', exact: true })).toHaveCount(0);

  // Mask takes its place, with focus on Add a mask, the one button of a panel with no mask yet.
  await mask.click();
  await expect(mask).toHaveAttribute('aria-pressed', 'true');
  await expect(light).toHaveAttribute('aria-pressed', 'false');
  await expect(panel.getByRole('region', { name: 'Mask', exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Tone', exact: true })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Add a mask', exact: true })).toBeFocused();

  // Pressing the one shown keeps it: Hide is what gives the photo the room.
  await mask.click();
  await expect(mask).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('region', { name: 'Mask', exact: true })).toBeVisible();

  await light.click();
  await expect(panel.getByRole('button', { name: 'Tone', exact: true })).toBeVisible();

  // M opens the Mask panel from wherever, with a new mask.
  await page.getByRole('group', { name: 'Photo' }).focus();
  await page.keyboard.press('m');
  await expect(mask).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: 'Mask 1', exact: true })).toHaveAttribute('aria-expanded', 'true');

  // H opens Spot fixes in its place, and H again goes back to the Edit panel's group.
  await page.getByRole('group', { name: 'Photo' }).focus();
  await page.keyboard.press('h');
  await expect(spots).toHaveAttribute('aria-pressed', 'true');
  await expect(mask).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('spot-panel')).toBeVisible();
  await page.keyboard.press('h');
  await expect(page.getByTestId('spot-panel')).toHaveCount(0);
  await expect(light).toHaveAttribute('aria-pressed', 'true');
});
