import { expect, test, type Page } from './test';
import { showGroup } from './edit-panel';
import { harnessSteps, imageStats, previewCount, settledPreview, waitForPreview, waitForReady } from './harness';
import { clickPhoto, clientAt, coloursAt, luma, openPictures, photoBox, type PhotoBox, type Rgb } from './mask-probe';

/**
 * Spot fixes: a dark blot in the middle of a blue-grey picture whose right
 * quarter is white. A click heals it with a source chosen nearby (never in
 * the white), on screen and in the stored preview; Clone with its source
 * moved by its field copies the white there; Delete takes it away; the
 * spot's outlines are drawn on the stage only.
 */

const GROUND = '#6f8296';
const BLOT = { x: 0.5, y: 0.5 };

async function openBlot(page: Page): Promise<PhotoBox> {
  await openPictures(page, [
    { color: GROUND, x: 0, y: 0, width: 1, height: 1 },
    { color: '#ffffff', x: 0.75, y: 0, width: 0.25, height: 1 },
    { color: '#000000', x: 0.47, y: 0.46, width: 0.06, height: 0.08 },
  ]);
  await waitForReady(page);
  await waitForPreview(page, 0);
  return photoBox(page);
}

/** The rail's Spot fixes button: it opens the panel. */
function spotTool(page: Page) {
  return page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Spot fixes', exact: true });
}

/** Opens Spot fixes, or, while it is open, closes it by showing the Edit panel's Light. */
async function toggleSpots(page: Page): Promise<void> {
  if ((await spotTool(page).getAttribute('aria-pressed')) === 'true') await showGroup(page, 'Light');
  else await spotTool(page).click();
}

function spotPanel(page: Page) {
  return page.getByTestId('spot-panel');
}

async function setValue(page: Page, group: string, label: string, value: string): Promise<void> {
  const box = spotPanel(page).getByRole('group', { name: group, exact: true }).getByLabel(`${label} value`, { exact: true });
  await box.fill(value);
  await box.press('Enter');
}

async function spotsOf(page: Page): Promise<{ mode: string; dx: number; dy: number }[]> {
  return page.evaluate(() => {
    const recipe = window.__photosHarness?.recipe as { spots?: Record<string, { mode: string; dx: number; dy: number }> } | null | undefined;
    return Object.values(recipe?.spots ?? {}).map((s) => ({ mode: s.mode, dx: s.dx, dy: s.dy }));
  });
}

/** The colour at the blot, read with no outline over it: Spot fixes closed (the photo moves as the panel goes, so its box is found again). */
async function blotColour(page: Page): Promise<Rgb> {
  const [c] = await coloursAt(page, await photoBox(page), [BLOT]);
  return c ?? { r: 0, g: 0, b: 0 };
}

const GROUND_LUMA = (0x6f + 0x82 + 0x96) / 3;

test.describe('Spot fixes', () => {
  test('a click heals the blot from a source nearby, on screen and in the preview, as one step', async ({ page }) => {
    const box = await openBlot(page);
    expect(luma(await blotColour(page))).toBeLessThan(30);
    await toggleSpots(page);
    await expect(spotPanel(page)).toBeVisible();
    await setValue(page, 'New spots', 'Size', '14');
    const previews = await previewCount(page);
    await clickPhoto(page, box, BLOT);
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: heal']);
    const [spot] = await spotsOf(page);
    expect(spot?.mode).toBe('heal');
    // The source keeps to the blue-grey: never as far right as the white.
    expect(0.5 + (spot?.dx ?? 1) + 0.07).toBeLessThan(0.75);
    // The outlines show on the stage while the tool is open.
    await expect(page.getByTestId('spot-handles').locator('[data-spot-id]')).toHaveCount(1);
    // Closed, the photo shows no outline, and the blot is gone.
    await toggleSpots(page);
    await expect(page.getByTestId('spot-handles')).toHaveCount(0);
    await expect.poll(async () => Math.abs(luma(await blotColour(page)) - GROUND_LUMA), { timeout: 15_000 }).toBeLessThan(12);
    // The stored preview has it too: its middle is the ground's colour, not the blot's.
    const last = await settledPreview(page, previews);
    const centre = await imageStats(page, { kind: 'preview', index: last, which: 'screen', half: 'centre' });
    expect(Math.abs(centre.mean - GROUND_LUMA)).toBeLessThan(14);
  });

  test('Clone with its source moved onto the white by its field copies the white; Delete takes the spot away', async ({ page }) => {
    const box = await openBlot(page);
    await toggleSpots(page);
    const panel = spotPanel(page);
    await panel.getByRole('radio', { name: 'Clone' }).click();
    await setValue(page, 'New spots', 'Size', '12');
    await clickPhoto(page, box, BLOT);
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: clone']);
    // The new spot is selected: its own settings and its place.
    await expect(panel.getByRole('group', { name: 'Spot 1', exact: true })).toBeVisible();
    await setValue(page, 'Spot 1', 'Source across', '88');
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: clone', 'Spot fix: move source']);
    await toggleSpots(page);
    await expect.poll(async () => luma(await blotColour(page)), { timeout: 15_000 }).toBeGreaterThan(235);
    await toggleSpots(page);
    // Delete, with the spot chosen in the list.
    await panel.locator('[data-spot-id]').first().focus();
    await page.keyboard.press('Delete');
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: clone', 'Spot fix: move source', 'Spot fix: delete']);
    expect(await spotsOf(page)).toEqual([]);
    await expect.poll(async () => luma(await blotColour(page)), { timeout: 15_000 }).toBeLessThan(30);
  });

  test('a drag paints a brushed spot that heals a line along it', async ({ page }) => {
    await openPictures(page, [
      { color: GROUND, x: 0, y: 0, width: 1, height: 1 },
      { color: '#ffffff', x: 0.75, y: 0, width: 0.25, height: 1 },
      { color: '#101010', x: 0.25, y: 0.495, width: 0.4, height: 0.012 },
    ]);
    await waitForReady(page);
    await waitForPreview(page, 0);
    const box = await photoBox(page);
    const ON_LINE = [{ x: 0.3, y: 0.5 }, { x: 0.45, y: 0.5 }, { x: 0.6, y: 0.5 }];
    expect((await coloursAt(page, box, ON_LINE)).map(luma).every((l) => l < 40)).toBe(true);
    await toggleSpots(page);
    await setValue(page, 'New spots', 'Size', '4');
    const from = await clientAt(page, box, { x: 0.24, y: 0.5 });
    const to = await clientAt(page, box, { x: 0.66, y: 0.5 });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 24 });
    await page.mouse.up();
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: heal']);
    const kinds = await page.evaluate(() => {
      const recipe = window.__photosHarness?.recipe as { spots?: Record<string, { shape: { kind: string } }> } | null | undefined;
      return Object.values(recipe?.spots ?? {}).map((s) => s.shape.kind);
    });
    expect(kinds).toEqual(['brush']);
    await toggleSpots(page);
    await expect
      .poll(async () => (await coloursAt(page, await photoBox(page), ON_LINE)).map((c) => Math.abs(luma(c) - GROUND_LUMA)).every((d) => d < 16), { timeout: 15_000 })
      .toBe(true);
  });

  test('dragging the source moves it, and the eye shows the photo without its spot fixes', async ({ page }) => {
    const box = await openBlot(page);
    await toggleSpots(page);
    await spotPanel(page).getByRole('radio', { name: 'Clone' }).click();
    await setValue(page, 'New spots', 'Size', '12');
    await clickPhoto(page, box, BLOT);
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: clone']);
    const [before] = await spotsOf(page);
    // The source's outline, dragged from its centre a tenth of the photo down.
    const source = page.getByTestId('spot-handles').locator('[data-spot-id] circle').first();
    const at = await source.boundingBox();
    if (!at) throw new Error('no source outline');
    const from = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + box.height * 0.1, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: clone', 'Spot fix: move source']);
    const [after] = await spotsOf(page);
    expect(after?.dx).toBeCloseTo(before?.dx ?? 0, 3);
    expect((after?.dy ?? 0) - (before?.dy ?? 0)).toBeCloseTo(0.1, 1);
    // The eye: the blot shows again, and the badge says why; the edit keeps the spot.
    await spotPanel(page).getByRole('button', { name: 'Hide Spot fixes' }).click();
    await expect(page.getByTestId('hidden-badge')).toHaveText('Without Spot fixes');
    await toggleSpots(page);
    await expect.poll(async () => luma(await blotColour(page)), { timeout: 15_000 }).toBeLessThan(30);
    expect(await spotsOf(page)).toHaveLength(1);
  });
});
