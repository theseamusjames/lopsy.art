import { expect, test, type Page } from './test';
import { showGroup } from './edit-panel';
import { harnessSteps, imageStats, previewCount, settledPreview, waitForPreview, waitForReady } from './harness';
import { clickPhoto, clientAt, coloursAt, luma, openPictures, photoBox, type PhotoBox, type Rgb } from './mask-probe';

/**
 * Spot fixes: a dark blot in the middle of a blue-grey picture whose right
 * quarter is white. A click heals it with a source chosen nearby (never in
 * the white), on screen and in the stored preview; Clone with its source
 * dragged onto the white copies the white there; Delete takes it away; the
 * spot's outlines are drawn on the stage only. The panel is one list, a
 * row a spot: a row unfolds to its spot's form, its trash deletes it, and
 * the selected one is filled and the only one outlined on the photo.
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
  return page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: /^Spot fixes(, in use)?$/ });
}

/** Opens Spot fixes, or, while it is open, closes it by showing the Edit panel's Light. */
async function toggleSpots(page: Page): Promise<void> {
  if ((await spotTool(page).getAttribute('aria-pressed')) === 'true') await showGroup(page, 'Light');
  else await spotTool(page).click();
}

function spotPanel(page: Page) {
  return page.getByTestId('spot-panel');
}

/** A spot's row in the list: its heading's button is named "Spot n, Heal" (or Clone). */
function spotRow(page: Page, n: number) {
  return spotPanel(page).getByRole('button', { name: new RegExp(`^Spot ${n} ?, `) });
}

/** The next spot's size, a press of ] or [ at a time (a quarter larger or smaller), with Spot fixes open. */
async function sizeNextSpot(page: Page, presses: number): Promise<void> {
  await spotTool(page).focus();
  for (let i = 0; i < Math.abs(presses); i++) await page.keyboard.press(presses > 0 ? ']' : '[');
}

/** Unfolds Spot `n`'s row (which selects it) and picks Clone in its form. */
async function cloneSpot(page: Page, n: number): Promise<void> {
  const row = spotRow(page, n);
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await spotPanel(page).getByRole('group', { name: `Spot ${n}`, exact: true }).getByRole('radio', { name: 'Clone' }).click();
}

/** Drags the selected spot's source outline from its centre to `to` on the photo. */
async function dragSource(page: Page, box: PhotoBox, to: { x: number; y: number }): Promise<void> {
  const source = page.getByTestId('spot-handles').locator('[data-spot-id][data-selected] circle').first();
  const at = await source.boundingBox();
  if (!at) throw new Error('no source outline');
  const end = await clientAt(page, box, to);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
}

async function spotsOf(page: Page): Promise<{ mode: string; dx: number; dy: number; r: number }[]> {
  return page.evaluate(() => {
    const recipe = window.__photosHarness?.recipe as { spots?: Record<string, { mode: string; dx: number; dy: number; shape: { r: number } }> } | null | undefined;
    return Object.values(recipe?.spots ?? {}).map((s) => ({ mode: s.mode, dx: s.dx, dy: s.dy, r: s.shape.r }));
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
    // Seven presses of ]: 3 % of the long edge about a quarter larger each time (each size kept to a tenth), 13.9 %.
    await sizeNextSpot(page, 7);
    const previews = await previewCount(page);
    await clickPhoto(page, box, BLOT);
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: heal']);
    const [spot] = await spotsOf(page);
    expect(spot?.mode).toBe('heal');
    expect((spot?.r ?? 0) * 200).toBeCloseTo(13.9, 1);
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

  test('Clone with its source dragged onto the white copies the white; Delete takes the spot away', async ({ page }) => {
    const box = await openBlot(page);
    await toggleSpots(page);
    const panel = spotPanel(page);
    // 3 % four times about a quarter larger.
    await sizeNextSpot(page, 4);
    await clickPhoto(page, box, BLOT);
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: heal']);
    // The new spot is the list's row, selected; its form, unfolded, makes it Clone.
    await cloneSpot(page, 1);
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: heal', 'Spot 1: clone']);
    await dragSource(page, box, { x: 0.88, y: 0.5 });
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: heal', 'Spot 1: clone', 'Spot fix: move source']);
    await toggleSpots(page);
    await expect.poll(async () => luma(await blotColour(page)), { timeout: 15_000 }).toBeGreaterThan(235);
    await toggleSpots(page);
    // Delete, with the spot's row focused in the list.
    await panel.locator('[data-spot-id]').first().focus();
    await page.keyboard.press('Delete');
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: heal', 'Spot 1: clone', 'Spot fix: move source', 'Spot fix: delete']);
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
    // One press of [: 3 % about a quarter smaller.
    await sizeNextSpot(page, -1);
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
    await sizeNextSpot(page, 4);
    await clickPhoto(page, box, BLOT);
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: heal']);
    await cloneSpot(page, 1);
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: heal', 'Spot 1: clone']);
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
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: heal', 'Spot 1: clone', 'Spot fix: move source']);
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

  test('the list: a row a spot, the selected one filled and the only one outlined; a row unfolds, folds and is deleted by its trash', async ({ page }) => {
    const box = await openBlot(page);
    await toggleSpots(page);
    const panel = spotPanel(page);
    // No spot yet: one line, in the middle of the panel.
    const empty = panel.getByText('Click the photo to add a spot.');
    await expect(empty).toBeVisible();
    const offMiddle = await panel.evaluate((el) => {
      const words = el.querySelector('p')?.getBoundingClientRect();
      const room = el.querySelector('[data-empty]')?.getBoundingClientRect();
      return words && room && room.height > 200 ? Math.abs(words.top + words.height / 2 - (room.top + room.height / 2)) : Infinity;
    });
    expect(offMiddle).toBeLessThan(2);
    await clickPhoto(page, box, { x: 0.2, y: 0.25 });
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: heal']);
    await clickPhoto(page, box, { x: 0.3, y: 0.75 });
    await expect.poll(() => harnessSteps(page), { timeout: 30_000 }).toEqual(['Spot fix: heal', 'Spot fix: heal']);
    await expect(empty).toHaveCount(0);
    // Two rows, folded, the kind after each name; the new one is selected, and only its outline is drawn.
    // Named by the words it shows, a hidden comma between them (the browser may put a space before it).
    await expect(spotRow(page, 1)).toHaveAccessibleName(/^Spot 1 ?, Heal$/);
    await expect(spotRow(page, 2)).toHaveAccessibleName(/^Spot 2 ?, Heal$/);
    await expect(spotRow(page, 1)).toHaveAttribute('aria-expanded', 'false');
    const rows = panel.locator('[data-spot-row]');
    const selectedRow = panel.locator('[data-spot-row]:has(section[data-selected])');
    await expect(selectedRow).toHaveCount(1);
    const second = (await rows.nth(1).getAttribute('data-spot-row')) ?? '';
    await expect(selectedRow).toHaveAttribute('data-spot-row', second);
    const handles = page.getByTestId('spot-handles');
    await expect(handles.locator('[data-spot-id][data-selected]')).toHaveAttribute('data-spot-id', second);
    const unselected = handles.locator('[data-spot-id]:not([data-selected])');
    await expect(unselected).toHaveCount(1);
    expect(await unselected.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
    // Unfolding Spot 1 selects it and shows its form, which has no place sliders: the spot moves by dragging.
    await spotRow(page, 1).click();
    await expect(spotRow(page, 1)).toHaveAttribute('aria-expanded', 'true');
    const first = (await rows.first().getAttribute('data-spot-row')) ?? '';
    await expect(selectedRow).toHaveAttribute('data-spot-row', first);
    const form = panel.getByRole('group', { name: 'Spot 1', exact: true });
    await expect(form.getByRole('slider', { name: 'Size' })).toBeVisible();
    await expect(form.getByRole('slider', { name: 'Across' })).toHaveCount(0);
    // Spot 2's trash deletes it, as one step.
    await panel.getByRole('button', { name: 'Delete Spot 2' }).click();
    await expect.poll(() => harnessSteps(page)).toEqual(['Spot fix: heal', 'Spot fix: heal', 'Spot fix: delete']);
    await expect(rows).toHaveCount(1);
    // Folding the selected row selects none: no row filled, no outline.
    await spotRow(page, 1).click();
    await expect(spotRow(page, 1)).toHaveAttribute('aria-expanded', 'false');
    await expect(selectedRow).toHaveCount(0);
    await expect(handles.locator('[data-spot-id][data-selected]')).toHaveCount(0);
    // The rail's Spot fixes button has its dot while the photo has a spot fix.
    await expect(page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Spot fixes, in use' })).toBeVisible();
  });
});
