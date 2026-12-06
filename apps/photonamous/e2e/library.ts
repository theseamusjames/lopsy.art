import { expect, type Locator, type Page } from '@playwright/test';

/** Draws a JPEG in the page with OffscreenCanvas and returns its bytes. */
export async function generatedJpeg(page: Page, hue: number, width = 800, height = 600): Promise<Buffer> {
  const bytes = await page.evaluate(
    async ({ hue, width, height }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      const g = ctx.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, `hsl(${hue} 60% 30%)`);
      g.addColorStop(1, `hsl(${(hue + 60) % 360} 60% 60%)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#f0f0f0';
      ctx.beginPath();
      ctx.arc(width * 0.65, height * 0.4, height * 0.2, 0, Math.PI * 2);
      ctx.fill();
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { hue, width, height },
  );
  return Buffer.from(bytes);
}

/** A toast's message (the toasts that are not errors sit in a polite status region). */
export function toast(page: Page, message: string | RegExp): Locator {
  return page.getByRole('status').getByText(message);
}

/** The strip at the bottom of the library while an import runs, and after one that did not go cleanly. */
export function importStrip(page: Page): Locator {
  return page.getByRole('region', { name: 'Import' });
}

/**
 * Imports new photos through Import photos → Choose photos, and waits for
 * the import to end cleanly. The strip shows it from the click until then;
 * a toast says the outcome. An earlier import's toast may still be up, so
 * the strip going is what says this one is over.
 */
export async function importFiles(page: Page, files: { name: string; buffer: Buffer }[]): Promise<void> {
  await page.getByRole('button', { name: /Import photos/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles(files.map((f) => ({ name: f.name, mimeType: 'image/jpeg', buffer: f.buffer })));
  await page.getByRole('button', { name: new RegExp(`^Import ${files.length} photo`) }).click();
  // A second a photo, and never under a minute: CI's runners import 120 photos in 45 to 65 seconds.
  await expect(importStrip(page)).toHaveCount(0, { timeout: Math.max(60_000, files.length * 1000) });
  await expect(toast(page, new RegExp(`^Imported ${files.length} photo`))).toBeVisible();
}

/** The row over the grid: the search field, Filter, Group, Order and its direction, Save search. */
export function filterRow(page: Page): Locator {
  return page.getByRole('group', { name: 'Filters' });
}

/** The Filter button of a wide window's row, whatever it says ("Filter", "Filter: Rating, 2 stars or more", "Filter: 2 filters"). */
export function filterButton(page: Page): Locator {
  return filterRow(page).getByRole('button', { name: /^Filter(:|$)/ });
}

/** Opens the filter panel from the Filter button and returns it. */
export async function openFilterPanel(page: Page): Promise<Locator> {
  await filterButton(page).click();
  const panel = page.getByRole('dialog', { name: 'Filter', exact: true });
  await expect(panel).toBeVisible();
  return panel;
}

/**
 * Ticks (or unticks) one choice of one kind in the open filter panel: the
 * kind's tab ("Rating", "Colour label", "Edits", "File type", "Camera",
 * "Lens"), then its checkbox. The panel stays open.
 */
export async function tickFilter(panel: Locator, kind: string, choice: string | RegExp, isOn = true): Promise<void> {
  await panel.getByRole('tab', { name: new RegExp(`^${kind}`) }).click();
  await panel.getByRole('tabpanel').getByRole('checkbox', { name: choice }).setChecked(isOn);
}

/** Sets a filter from a wide window's row: opens the panel, ticks the choice, closes it with Escape. */
export async function setFilter(page: Page, kind: string, choice: string | RegExp): Promise<void> {
  const panel = await openFilterPanel(page);
  await tickFilter(panel, kind, choice);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

/** Orders the grid from a wide window's Order menu, by the order's full name ("Date taken", "File name", "Rating"…). */
export async function orderBy(page: Page, order: string): Promise<void> {
  await filterRow(page).getByRole('button', { name: /^Order/ }).click();
  await page.getByRole('menu', { name: 'Order by' }).getByRole('menuitemradio', { name: order, exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Order by' })).toHaveCount(0);
}

/** The arrow beside Order that reverses the direction, named for the direction on show ("Newest first (click to reverse)"). */
export function orderDirection(page: Page): Locator {
  return filterRow(page).getByRole('button', { name: /\(click to reverse\)$/ });
}

export function tiles(page: Page) {
  return page.locator('[data-asset-id]');
}

/** The "N photos" count under the grid's title. */
export async function shownCount(page: Page): Promise<number> {
  const text = (await page.locator('h1 + span').first().textContent()) ?? '';
  return Number(text.replace(/[^\d].*$/, ''));
}
