import { expect, test, type Page } from './test';
import { harnessSteps, imageStats, openGeneratedImage, openHarness, openTopBottomImage, settledPreview, waitForPreview, waitForReady } from './harness';
import { framesPass, isScreenCurrent, renderCount, shown } from './screen-pictures';

async function setValue(page: Page, label: string, value: string): Promise<void> {
  const readout = page.getByLabel(`${label} value`, { exact: true });
  await readout.fill(value);
  await readout.press('Enter');
}

function edits(page: Page) {
  return page.getByRole('complementary', { name: 'Edits' });
}

/** Opens one section of the Edit panel (one is open at a time). */
async function openSection(page: Page, title: string): Promise<void> {
  const button = edits(page).getByRole('button', { name: title, exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

/** The open version's recipe with Straighten's angle set, as one step (the harness's 'Test edit'). */
async function stepAngle(page: Page, angle: number): Promise<void> {
  await page.evaluate((angle) => {
    const w = window as unknown as { __photosHarness?: { recipe: { framing: Record<string, unknown> } | null }; __photosHarnessStep?: (recipe: unknown) => void };
    const recipe = w.__photosHarness?.recipe;
    if (!recipe || !w.__photosHarnessStep) throw new Error('no harness recipe');
    w.__photosHarnessStep({ ...recipe, framing: { ...recipe.framing, angle } });
  }, angle);
}

/** Straighten's angle in the open version's recipe. */
async function recipeAngle(page: Page): Promise<number | null> {
  return page.evaluate(() => {
    const angle = (window as unknown as { __photosHarness?: { recipe: { framing: { angle?: number } } | null } }).__photosHarness?.recipe?.framing.angle;
    return typeof angle === 'number' ? angle : null;
  });
}

/** Draws a line with the Level tool from `a` to `b`, in pixels from the tool's top-left. */
async function drawLevelLine(page: Page, a: { x: number; y: number }, b: { x: number; y: number }): Promise<void> {
  await page.getByRole('button', { name: 'Level Straighten' }).click();
  const tool = page.getByTestId('level-tool');
  const box = await tool.boundingBox();
  if (!box) throw new Error('no level tool');
  await page.mouse.move(box.x + a.x, box.y + a.y);
  await page.mouse.down();
  await page.mouse.move(box.x + b.x, box.y + b.y, { steps: 5 });
  await page.mouse.up();
  await expect(tool).toHaveCount(0);
}

async function exportJpeg(page: Page): Promise<number> {
  const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
  await page.getByRole('button', { name: 'Export' }).click();
  await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count);
  return count;
}

test.describe('Straighten, flip vertical, presets and detail', () => {
  test('straightening shrinks the export to the inscribed crop', async ({ page }) => {
    await openHarness(page);
    await openGeneratedImage(page);
    await waitForReady(page);
    await setValue(page, 'Angle', '10');
    expect(await page.evaluate(() => window.__photosHarness?.steps)).toEqual(['Straighten +10.0']);
    const index = await exportJpeg(page);
    const out = await imageStats(page, { kind: 'export', index });
    // 640×480 turned by 10° keeps 82.2 % of each side.
    expect(Math.abs(out.width - 526)).toBeLessThanOrEqual(2);
    expect(Math.abs(out.height - 394)).toBeLessThanOrEqual(2);
    expect(out.spread).toBeGreaterThan(10);

    await setValue(page, 'Angle', '0');
    const back = await exportJpeg(page);
    const full = await imageStats(page, { kind: 'export', index: back });
    expect([full.width, full.height]).toEqual([640, 480]);
  });

  test('the Level tool sets the angle from a drawn line', async ({ page }) => {
    await openHarness(page);
    await openGeneratedImage(page);
    await waitForReady(page);
    await drawLevelLine(page, { x: 200, y: 300 }, { x: 500, y: 330 });
    const angle = Number((await page.getByLabel('Angle value', { exact: true }).inputValue()).replace('−', '-'));
    expect(angle).toBeCloseTo(-5.7, 0);
  });

  test('Level levels the line drawn: the angle is the line’s, and the picture on screen is that angle’s, turned once', async ({ page }) => {
    // Straighten alone waits for the next picture (develop-engine.ts applyAngle); Level's angle is the line's all the same.
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 900, 600);
    await waitForReady(page);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await stepAngle(page, 3);
    await expect.poll(() => recipeAngle(page)).toBe(3);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const turns = (await renderCount(page, 'turns')) ?? 0;

    // A line 30 down over 300 across: levelAngle turns the photo by −5.71° more.
    await drawLevelLine(page, { x: 200, y: 300 }, { x: 500, y: 330 });
    const delta = Math.round(-((Math.atan2(30, 300) * 180) / Math.PI) * 100) / 100;
    expect(delta).toBe(-5.71);
    await expect.poll(() => recipeAngle(page)).toBe(Math.round((3 + delta) * 100) / 100);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await framesPass(page);
    expect(await renderCount(page, 'turns'), 'one turn for the levelled angle').toBe(turns + 1);
    const levelled = await shown(page);

    // The same angle set afresh is the same picture: what is on the screen is the levelled angle's.
    const angle = await recipeAngle(page);
    await stepAngle(page, 0);
    await expect.poll(() => recipeAngle(page)).toBe(0);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await stepAngle(page, angle ?? 0);
    await expect.poll(() => recipeAngle(page)).toBe(angle);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    expect((await shown(page)).equals(levelled), 'the screen shows the levelled angle').toBe(true);
  });

  test('Flip vertical turns the photo upside down', async ({ page }) => {
    await openHarness(page);
    await openTopBottomImage(page);
    await waitForReady(page);
    await waitForPreview(page, 0);
    const top = await imageStats(page, { kind: 'preview', index: 0, which: 'screen', half: 'top' });
    expect(top.red).toBeGreaterThan(top.blue + 50);
    await page.getByRole('button', { name: 'Flip vertical' }).click();
    expect(await page.evaluate(() => window.__photosHarness?.steps)).toEqual(['Flip vertical']);
    await waitForPreview(page, 1);
    const flipped = await imageStats(page, { kind: 'preview', index: 1, which: 'screen', half: 'top' });
    expect(flipped.blue).toBeGreaterThan(flipped.red + 50);
    const size = await imageStats(page, { kind: 'preview', index: 1, which: 'screen' });
    expect([size.width, size.height]).toEqual([400, 300]);
  });

  test('a preset previews on hover and applies as one step; a saved one lists', async ({ page }) => {
    await openHarness(page);
    await openGeneratedImage(page);
    await waitForReady(page);
    const presets = page.getByRole('list', { name: 'Presets' });
    await presets.getByRole('button', { name: 'Punchy', exact: true }).hover();
    // Hovering changes nothing in the edit.
    await expect(page.getByLabel('Contrast value', { exact: true })).toHaveValue('0');
    await presets.getByRole('button', { name: 'Punchy', exact: true }).click();
    // Punchy's Contrast, as re-tuned for the linear pipeline (packages/photos-core/src/library/presets.ts).
    await expect(page.getByLabel('Contrast value', { exact: true })).toHaveValue('+45');
    expect(await page.evaluate(() => window.__photosHarness?.steps)).toEqual(['Preset: Punchy']);

    await page.getByRole('button', { name: 'Save preset…' }).click();
    await page.getByLabel('Preset name').fill('My look');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(presets.getByRole('button', { name: 'My look', exact: true })).toBeVisible();
  });

  test('sharpening and local contrast change the render', async ({ page }) => {
    await openHarness(page);
    await openGeneratedImage(page);
    await waitForReady(page);
    await waitForPreview(page, 0);
    const before = await imageStats(page, { kind: 'preview', index: 0, which: 'screen' });
    await setValue(page, 'Haze', '80');
    await setValue(page, 'Sharpen', '120');
    const last = await settledPreview(page, 1);
    const after = await imageStats(page, { kind: 'preview', index: last, which: 'screen' });
    expect(Math.abs(after.mean - before.mean) + Math.abs(after.spread - before.spread)).toBeGreaterThan(3);
    expect(await page.evaluate(() => window.__photosHarness?.steps)).toEqual(['Haze +80', 'Sharpen +120']);
  });
});
