/**
 * Edit > Fill with ASCII... through the UI: a lasso selection, the dialog's
 * controls, Preview, Regenerate, Apply and Cancel. The command behind Apply
 * (paint.ascii-fill) and its refusals are in e2e/api/ascii-fill.spec.ts.
 */
import { test, expect, type Page } from './fixtures';
import { docToScreen } from './helpers';
import { dragMarquee, historyLabels, openDocument, settle } from './surface-helpers';
import { openMenuDialog, setFilterValue } from './surface-helpers-filters';
import { serveFontsOffline } from './font-fixtures';
import type { Locator } from '@playwright/test';

interface FillLayer {
  name: string;
  text: string;
  fontFamily: string;
}

interface Point {
  x: number;
  y: number;
}

async function fillLayers(page: Page): Promise<FillLayer[]> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<FillLayer & { type: string }> } };
    };
    return store.getState().document.layers
      .filter((l) => l.type === 'text')
      .map((l) => ({ name: l.name, text: l.text, fontFamily: l.fontFamily }));
  });
}

async function activeLayerName(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string | null; layers: Array<{ id: string; name: string }> } };
    };
    const doc = store.getState().document;
    return doc.layers.find((l) => l.id === doc.activeLayerId)?.name ?? null;
  });
}

/** Draws a freehand selection through the points with the Lasso tool. */
async function lasso(page: Page, points: readonly Point[]): Promise<void> {
  await page.keyboard.press('l');
  const [first, ...rest] = await Promise.all(points.map((p) => docToScreen(page, p.x, p.y)));
  if (!first) throw new Error('a lasso needs points');
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const point of rest) await page.mouse.move(point.x, point.y, { steps: 4 });
  await page.mouse.up();
  await settle(page);
}

/** An irregular blob: wider at the top left, with a notch on the right. */
const BLOB: readonly Point[] = [
  { x: 60, y: 60 }, { x: 180, y: 30 }, { x: 330, y: 70 }, { x: 250, y: 140 },
  { x: 350, y: 220 }, { x: 200, y: 270 }, { x: 90, y: 230 }, { x: 40, y: 150 },
];

function openDialog(page: Page): Promise<Locator> {
  return openMenuDialog(page, 'Edit', 'Fill with ASCII...', 'Fill with ASCII');
}

async function pickFont(page: Page, dialog: Locator, family: string): Promise<void> {
  await dialog.locator('button[aria-haspopup="listbox"]').click();
  await page.locator('input[aria-label="Search fonts"]').fill(family);
  const item = page.locator('[role="option"]').filter({ hasText: new RegExp(`^${family}$`) }).first();
  await item.waitFor({ state: 'visible', timeout: 5000 });
  await item.click();
}

async function previewText(page: Page): Promise<string> {
  await expect.poll(async () => (await fillLayers(page)).length, { timeout: 15_000 }).toBe(1);
  return (await fillLayers(page))[0]?.text ?? '';
}

function rowShape(text: string): string {
  return text.split('\n').map((line) => `${line.length - line.trimStart().length}:${line.length}`).join(' ');
}

test.describe('Edit > Fill with ASCII...', () => {
  // The font fixtures answer jsDelivr with 404, which sends the loader to the WOFF2 they serve.
  test.use({ allowConsoleErrors: [/Failed to load resource/] });

  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'the menu bar and its dialogs are the desktop layout');
    await serveFontsOffline(page);
    await openDocument(page, 400, 300);
  });

  test('previews random ASCII in a lasso selection, regenerates it, and Apply keeps what was shown', async ({ page }) => {
    await lasso(page, BLOB);
    const historyBefore = await historyLabels(page);
    const dialog = await openDialog(page);
    await pickFont(page, dialog, 'Azeret Mono');
    await setFilterValue(dialog, 'Size', 14);
    await expect(dialog.getByLabel('Characters')).toHaveValue('');
    await expect(dialog.getByLabel('Order')).toHaveValue('random');

    await dialog.getByLabel('Preview').check();
    const first = await previewText(page);
    const drawn = new Set(first.replace(/\s/g, ''));
    expect(drawn.size).toBeGreaterThan(30);
    expect([...drawn].every((ch) => ch >= '!' && ch <= '~')).toBe(true);
    expect([...drawn].some((ch) => /[^A-Za-z0-9]/.test(ch))).toBe(true);
    // The blob is not a rectangle: its rows start and end in different places.
    expect(new Set(first.split('\n').map((line) => line.length)).size).toBeGreaterThan(3);
    // A preview is in no history step.
    expect(await historyLabels(page)).toEqual(historyBefore);

    await dialog.getByRole('button', { name: 'Regenerate' }).click();
    await expect.poll(async () => (await fillLayers(page))[0]?.text, { timeout: 15_000 }).not.toBe(first);
    const second = await previewText(page);
    expect(rowShape(second)).toBe(rowShape(first));

    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await historyLabels(page)).at(-1), { timeout: 15_000 }).toBe('ASCII Fill');
    const applied = await fillLayers(page);
    expect(applied).toHaveLength(1);
    expect(applied[0]?.name).toBe('ASCII Fill 1');
    expect(applied[0]?.text).toBe(second);
    expect(await historyLabels(page)).toEqual([...historyBefore, 'ASCII Fill']);
  });

  test('Cancel takes the preview away and leaves the document as it was', async ({ page }) => {
    await lasso(page, BLOB);
    const historyBefore = await historyLabels(page);
    const dialog = await openDialog(page);
    await dialog.getByLabel('Preview').check();
    await previewText(page);

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await settle(page, 300);
    expect(await fillLayers(page)).toEqual([]);
    expect(await historyLabels(page)).toEqual(historyBefore);
    expect(await activeLayerName(page)).toBe('Layer 1');
  });

  test('typed characters limit Random to them, and Regenerate is offered for Random only', async ({ page }) => {
    await dragMarquee(page, 40, 30, 320, 210);
    const dialog = await openDialog(page);
    await pickFont(page, dialog, 'Azeret Mono');
    await dialog.getByLabel('Characters').fill('#@');
    await dialog.getByLabel('Preview').check();
    expect((await previewText(page)).replace(/\s/g, '')).toMatch(/^[#@]+$/);
    await expect(dialog.getByRole('button', { name: 'Regenerate' })).toBeVisible();

    await dialog.getByLabel('Order').selectOption('tile');
    await expect(dialog.getByRole('button', { name: 'Regenerate' })).toBeHidden();
    await expect.poll(async () => new Set((await fillLayers(page))[0]?.text.split('\n')).size, { timeout: 15_000 }).toBe(1);
    expect((await fillLayers(page))[0]?.text.split('\n')[0]).toMatch(/^(#@)+#?$/);

    await dialog.getByLabel('Trace edges').check();
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect.poll(async () => (await historyLabels(page)).at(-1), { timeout: 15_000 }).toBe('ASCII Fill');

    // The dialog opens again with the settings of the fill just applied.
    const again = await openDialog(page);
    await expect(again.getByLabel('Characters')).toHaveValue('#@');
    await expect(again.getByLabel('Order')).toHaveValue('tile');
    await expect(again.getByLabel('Trace edges')).toBeChecked();
    await again.getByRole('button', { name: 'Cancel' }).click();
  });

  test('a preview with nothing to show says why in the dialog', async ({ page }) => {
    await dragMarquee(page, 40, 30, 52, 36);
    const dialog = await openDialog(page);
    await setFilterValue(dialog, 'Size', 60);
    await dialog.getByLabel('Preview').check();
    await expect(dialog.getByRole('status')).toHaveText('That area is too small for a character at this size: lower Size.');
    expect(await fillLayers(page)).toEqual([]);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });
});
