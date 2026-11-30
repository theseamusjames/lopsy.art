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

test.describe('the straighten grid', () => {
  const grid = (page: Page) => page.getByTestId('straighten-grid');
  /** Gone a moment after the last change: the grid's 800 ms, with room for a slow machine. */
  const GONE = { timeout: 5_000 };

  /** The Angle slider, its section open, and a point on its track at a share of its width. */
  async function angleSlider(page: Page) {
    await openSection(page, 'Straighten');
    const slider = edits(page).getByRole('slider', { name: 'Angle', exact: true });
    await slider.scrollIntoViewIfNeeded();
    const box = await slider.boundingBox();
    if (!box) throw new Error('no Angle slider');
    return { slider, at: (share: number) => ({ x: box.x + box.width * share, y: box.y + box.height / 2 }) };
  }

  test.beforeEach(async ({ page }) => {
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 900, 600);
    await waitForReady(page);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
  });

  test('shows over the photo while Angle is dragged, held still too, and goes a moment after it is let go', async ({ page }) => {
    const { at } = await angleSlider(page);
    await expect(grid(page)).toHaveCount(0);
    await page.mouse.move(at(0.5).x, at(0.5).y);
    await page.mouse.down();
    await page.mouse.move(at(0.6).x, at(0.6).y, { steps: 4 });
    await expect(grid(page)).toBeVisible();
    // Held still: it stays, and once the screen has caught up it covers the photo's rectangle exactly, level with the screen.
    await page.waitForTimeout(1_500);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await expect(grid(page)).toBeVisible();
    await expect(grid(page)).toHaveAttribute('aria-hidden', 'true');
    const box = await grid(page).boundingBox();
    const canvas = await page.getByTestId('edit-canvas').boundingBox();
    const image = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: { imageSize: () => { width: number; height: number } | null } }).__photonamousScreenEngine?.imageSize() ?? null);
    if (!box || !canvas || !image) throw new Error('no grid, canvas or image');
    expect(Math.abs(box.width / box.height - image.width / image.height), 'the grid has the photo’s shape').toBeLessThan(0.01);
    // A fitted photo sits in the middle of the stage.
    expect(Math.abs(box.x + box.width / 2 - (canvas.x + canvas.width / 2))).toBeLessThan(1.5);
    expect(Math.abs(box.y + box.height / 2 - (canvas.y + canvas.height / 2))).toBeLessThan(1.5);
    // Square cells, about twelve along the longer side, a line through the centre each way.
    const lines = await grid(page).evaluate((svg) => [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d') ?? ''));
    const centre = lines[2] ?? '';
    expect(centre.match(/M/g)).toHaveLength(2);
    expect((lines[0] ?? '').match(/M/g)?.length).toBeGreaterThanOrEqual(15);
    await page.mouse.up();
    await expect.poll(() => harnessSteps(page)).toHaveLength(1);
    await expect(grid(page)).toHaveCount(0, GONE);
  });

  test('shows a moment after an arrow-key step and after a typed value', async ({ page }) => {
    const { slider } = await angleSlider(page);
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(grid(page)).toBeVisible();
    await expect(grid(page)).toHaveCount(0, GONE);
    await setValue(page, 'Angle', '3');
    await expect(grid(page)).toBeVisible();
    await expect(grid(page)).toHaveCount(0, GONE);
    expect(await harnessSteps(page)).toHaveLength(2);
  });

  test('never shows for Level, nor for its undo', async ({ page }) => {
    await openSection(page, 'Straighten');
    let seen = false;
    // Watched in the page, so a grid shown for a single frame is seen too.
    await page.evaluate(() => {
      const w = window as unknown as { __gridSeen?: boolean };
      w.__gridSeen = false;
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="straighten-grid"]')) w.__gridSeen = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await drawLevelLine(page, { x: 200, y: 300 }, { x: 500, y: 330 });
    await expect.poll(() => harnessSteps(page)).toHaveLength(1);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => recipeAngle(page)).toBe(0);
    await page.waitForTimeout(1_000);
    seen = await page.evaluate(() => (window as unknown as { __gridSeen?: boolean }).__gridSeen === true);
    expect(seen, 'the grid never showed').toBe(false);
  });

  test('is never in the exported pixels: an export made while it shows is the export made after it has gone', async ({ page }) => {
    const { slider } = await angleSlider(page);
    await setValue(page, 'Angle', '4');
    await expect(grid(page)).toHaveCount(0, GONE);
    await slider.focus();
    // A key step shows the grid for a moment; the export starts in that moment (a slow machine may try again).
    let during: number | null = null;
    for (let attempt = 0; attempt < 3 && during === null; attempt++) {
      const steps = (await harnessSteps(page)).length;
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => harnessSteps(page)).toHaveLength(steps + 1);
      const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
      const isShown = await page.evaluate(() => {
        if (!document.querySelector('[data-testid="straighten-grid"]')) return false;
        const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Export');
        if (!button) throw new Error('no Export button');
        button.click();
        return true;
      });
      if (!isShown) continue;
      await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count);
      during = count;
    }
    if (during === null) throw new Error('the grid was gone before an export could start, three times');
    await expect(grid(page)).toHaveCount(0, GONE);
    const after = await exportJpeg(page);
    const same = await page.evaluate(
      async ({ during, after }) => {
        const exports = window.__photosHarness?.exports ?? [];
        const a = new Uint8Array(await (exports[during]?.blob.arrayBuffer() ?? Promise.resolve(new ArrayBuffer(0))));
        const b = new Uint8Array(await (exports[after]?.blob.arrayBuffer() ?? Promise.resolve(new ArrayBuffer(0))));
        return a.length > 0 && a.length === b.length && a.every((v, i) => v === b[i]);
      },
      { during, after },
    );
    expect(same, 'the two exports are the same bytes').toBe(true);
  });
});
