/**
 * Pictures of the Export dialog, and sample exports, for looking at: the
 * dialog with one photo and with several, a fixed size on a background, a
 * border with rounded corners, and the film edge whole and close up (its
 * corner and the middle of its left edge at the file's own pixels and
 * twice that). The photos are the JPEGs in EXPORT_PHOTOS, imported into a
 * library in this browser; the first is the one the single exports use.
 * See export-samples.config.ts for how to run it.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chooseExportDestination, exportTab, startExport } from './export-dialog';
import { importStrip } from './library';

const here = dirname(fileURLToPath(import.meta.url));
const photosDir = process.env.EXPORT_PHOTOS ?? '';
const outDir = process.env.EXPORT_OUT ?? join(here, '../test-results/export-samples');

async function crop(page: Page, bytes: Buffer, rect: { x: number; y: number; width: number; height: number }, scale: number): Promise<Buffer> {
  const out = await page.evaluate(
    async ({ data, rect, scale }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)]), rect.x, rect.y, rect.width, rect.height);
      const canvas = new OffscreenCanvas(rect.width * scale, rect.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { data: Array.from(bytes), rect, scale },
  );
  return Buffer.from(out);
}

async function previewDrawn(page: Page): Promise<void> {
  const image = page.getByTestId('export-preview-image');
  await expect(page.locator('[data-pending="false"][aria-busy="false"]').filter({ has: image })).toBeVisible({ timeout: 120_000 });
}

async function exported(page: Page): Promise<Buffer> {
  await chooseExportDestination(page, 'download');
  const coming = page.waitForEvent('download', { timeout: 300_000 });
  await startExport(page);
  const file = await coming;
  const bytes = await readFile(await file.path());
  await file.delete();
  await page.getByRole('button', { name: 'Done' }).click();
  return bytes;
}

async function border(page: Page, percent: string, colour: string | null): Promise<void> {
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('spinbutton', { name: 'Border width (%)' }).fill(percent);
  if (colour !== null) await page.getByRole('textbox', { name: 'Border colour: hex value' }).fill(colour);
}

test('pictures of the Export dialog and sample exports', async ({ page }) => {
  test.skip(photosDir === '', 'EXPORT_PHOTOS is not set: a folder of JPEGs to export');
  mkdirSync(outDir, { recursive: true });
  const names = readdirSync(photosDir).filter((n) => /\.jpe?g$/i.test(n)).sort();
  expect(names.length, `JPEGs in ${photosDir}`).toBeGreaterThan(0);
  const save = (name: string, bytes: Buffer) => writeFileSync(join(outDir, name), bytes);

  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await page.getByRole('button', { name: /Import photos/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles(names.map((name) => ({ name, mimeType: 'image/jpeg', buffer: readFileSync(join(photosDir, name)) })));
  await page.getByRole('button', { name: new RegExp(`^Import ${names.length} photo`) }).click();
  await expect(importStrip(page)).toHaveCount(0, { timeout: 120_000 });
  await page.getByRole('button', { name: /^All photos/ }).click();
  const first = page.locator(`[role="gridcell"][title="${names[0]}"]`);
  const open = async () => {
    // Each picture starts from the defaults, not from the last export's choices.
    await page.evaluate(() => localStorage.removeItem('photonamous.exportSettings'));
    await first.click();
    await page.getByRole('button', { name: /^Export 1/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  };

  // The dialog as it opens, and each of its tabs.
  await open();
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-1-as-it-opens.png') });
  for (const tab of ['Border', 'Details', 'Save to', 'Size'] as const) {
    await exportTab(page, tab);
    await page.screenshot({ path: join(outDir, `dialog-1-tab-${tab.toLowerCase().replace(' ', '-')}.png`) });
  }

  // A fixed size: Portrait 4:5 on white, enlarged to fill.
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('checkbox', { name: /^Don’t enlarge/ }).uncheck();
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-2-fixed-size.png') });
  save('export-fixed-portrait-white.jpg', await exported(page));

  // A fixed square with a border that hugs the photo.
  await open();
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('combobox', { name: 'Shape' }).selectOption('square');
  await page.getByRole('checkbox', { name: /^Don’t enlarge/ }).uncheck();
  await page.getByRole('textbox', { name: 'Background: hex value' }).fill('#e9e4da');
  await exportTab(page, 'Border');
  await border(page, '3', '#ffffff');
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-3-fixed-size-and-border.png') });
  save('export-fixed-square-border.jpg', await exported(page));

  // A border with rounded corners outside and inside.
  await open();
  await exportTab(page, 'Border');
  await border(page, '5', '#1c2b3a');
  await page.getByRole('spinbutton', { name: 'Outer corner radius' }).fill('4');
  await page.getByRole('spinbutton', { name: 'Inner corner radius' }).fill('2');
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-4-border-rounded.png') });
  save('export-border-rounded.jpg', await exported(page));

  // The film edge, as a lossless file, whole and close up.
  await open();
  await page.getByRole('radio', { name: /^PNG/ }).check();
  await page.getByRole('radio', { name: /^8-bit/ }).check();
  await exportTab(page, 'Border');
  await border(page, '6', null);
  await page.getByRole('checkbox', { name: /^Film edge/ }).check();
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-5-film-edge.png') });
  const film = await exported(page);
  save('export-film-edge.png', film);
  const width = film.readUInt32BE(16);
  const height = film.readUInt32BE(20);
  const band = Math.round((Math.min(width, height) * 0.06) / 1.12);
  const side = 360;
  const near = Math.max(0, band - side / 3);
  save('film-edge-corner-1x.png', await crop(page, film, { x: near, y: near, width: side, height: side }, 1));
  save('film-edge-corner-3x.png', await crop(page, film, { x: band - 60, y: band - 60, width: 160, height: 160 }, 3));
  save('film-edge-left-1x.png', await crop(page, film, { x: near, y: Math.round(height / 2 - side / 2), width: side, height: side }, 1));
  save('film-edge-top-3x.png', await crop(page, film, { x: Math.round(width / 2 - 80), y: band - 60, width: 160, height: 160 }, 3));
  save('film-edge-bottom-right-1x.png', await crop(page, film, { x: width - near - side, y: height - near - side, width: side, height: side }, 1));

  // The same photo with a plain border of the same size and colour, to tell the two apart.
  await open();
  await page.getByRole('radio', { name: /^PNG/ }).check();
  await page.getByRole('radio', { name: /^8-bit/ }).check();
  await exportTab(page, 'Border');
  await border(page, '6', '#0b0b0c');
  await previewDrawn(page);
  const plain = await exported(page);
  save('export-plain-dark-border.png', plain);
  save('plain-border-corner-3x.png', await crop(page, plain, { x: band - 60, y: band - 60, width: 160, height: 160 }, 3));

  // Choices that cannot be exported (a border too wide for the fixed size), seen from another tab: the dialog says why, and the button is off.
  await open();
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
  await page.getByRole('spinbutton', { name: 'Border width (px)' }).fill('600');
  await exportTab(page, 'Size');
  await page.screenshot({ path: join(outDir, 'dialog-8-cannot-be-exported.png') });
  await page.getByRole('button', { name: /^Can’t export yet/ }).click();
  await page.screenshot({ path: join(outDir, 'dialog-8b-cannot-be-exported-its-tab.png') });
  await page.keyboard.press('Escape');

  // Finished: what was done, and Done.
  await open();
  await chooseExportDestination(page, 'both');
  const finished = page.waitForEvent('download', { timeout: 300_000 });
  await startExport(page);
  await (await finished).delete();
  await expect(page.getByTestId('export-result')).toContainText('Exported 1 photo');
  await page.screenshot({ path: join(outDir, 'dialog-9-finished.png') });
  await page.getByRole('button', { name: 'Done' }).click();

  // Several photos: the strip under the preview.
  if (names.length > 1) {
    await page.evaluate(() => localStorage.removeItem('photonamous.exportSettings'));
    await first.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.getByRole('button', { name: new RegExp(`^Export ${names.length}`) }).click();
    await exportTab(page, 'Size');
    await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
    await page.getByRole('combobox', { name: 'Shape' }).selectOption('story');
    await page.getByRole('checkbox', { name: /^Don’t enlarge/ }).uncheck();
    await exportTab(page, 'Border');
    await border(page, '3', '#ffffff');
    await exportTab(page, 'Size');
    await page.getByRole('textbox', { name: 'Background: hex value' }).fill('#101418');
    await page.getByRole('radiogroup', { name: 'Photo to preview' }).getByRole('radio').nth(1).click();
    await previewDrawn(page);
    await page.screenshot({ path: join(outDir, 'dialog-6-several-photos.png') });
    await page.getByRole('button', { name: 'Where the export goes' }).click();
    await page.screenshot({ path: join(outDir, 'dialog-7-where-it-goes.png') });
  }
});
