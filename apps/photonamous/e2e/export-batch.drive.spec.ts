import { readFile } from 'node:fs/promises';
import { BLOB_BODY_SKIP, expect, test } from './test';
import { addWatermark, chooseExportDestination, chooseSharpening, exportTab, startExport } from './export-dialog';
import { decodeInPage, regionStats } from './export-photo';
import { openSeededLibrary } from './seeded-drive';
import { jpegSize, zipEntries } from './zip-read';

/**
 * A large export from a library in Google Drive (photos-core's fake
 * Drive, seeded with fifty photos): the dialog's strip reads only the
 * thumbnails near its view, and Save and download puts all fifty in the
 * export's folder in Drive and in one zip, with Drive's ordinary file
 * calls and nothing else; with output sharpening and a watermark on too.
 */

test.skip(BLOB_BODY_SKIP.skip, BLOB_BODY_SKIP.reason);

const COUNT = 50;

interface DriveFile {
  readonly id: string;
  readonly name: string;
  readonly parents?: readonly string[];
  readonly appProperties?: Readonly<Record<string, string>>;
}

test('Google Drive: fifty photos are saved to one folder and downloaded as one zip', async ({ page }) => {
  test.setTimeout(900_000);
  // A short window, so the grid behind the dialog has not read every thumbnail itself.
  await page.setViewportSize({ width: 1280, height: 520 });
  const { drive, library, watch } = await openSeededLibrary(page, COUNT, { exportable: true });
  const names = [...library.names].sort();
  await watch.quiet();
  const readByGrid = new Set(watch.reads.map((read) => read.index));
  expect(readByGrid.size, 'thumbnails the grid read').toBeLessThan(COUNT - 10);

  await page.getByRole('gridcell').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: new RegExp(`^Export ${COUNT}`) }).click();
  await expect(page.getByRole('dialog', { name: new RegExp(`^Export ${COUNT} photo`) })).toBeVisible();
  await expect(page.getByTestId('export-count')).toHaveText('50 exports');
  const strip = page.getByRole('radiogroup', { name: 'Photo to preview. All 50 are exported.' });
  await expect(strip.getByRole('radio')).toHaveCount(COUNT);

  // Opening the dialog reads the strip's first thumbnails, not all fifty: the last is read when End brings it into view.
  await watch.quiet();
  const lastIndex = library.names.indexOf((await strip.getByRole('radio').last().getAttribute('aria-label')) ?? '');
  expect(lastIndex).toBeGreaterThanOrEqual(0);
  const readOnOpening = new Set(watch.reads.map((read) => read.index));
  expect(readOnOpening.size, 'thumbnails read with the dialog open').toBeLessThan(COUNT);
  expect(readOnOpening.has(lastIndex)).toBe(false);
  await strip.getByRole('radio').first().focus();
  await page.keyboard.press('End');
  await expect(strip.getByRole('radio').last()).toBeChecked();
  await expect.poll(() => watch.reads.some((read) => read.index === lastIndex)).toBe(true);
  expect(watch.peak(), 'thumbnail reads under way at once').toBeLessThanOrEqual(6);

  await chooseExportDestination(page, 'both');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Fifty');
  const before = drive.requests.length;
  const began = Date.now();
  const coming = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  const file = await coming;
  expect(file.suggestedFilename()).toBe('Fifty.zip');
  const entries = zipEntries(await readFile(await file.path()));
  expect([...entries.keys()].sort()).toEqual(names);
  for (const [name, bytes] of entries) expect(jpegSize(bytes), name).toEqual({ width: 160, height: 120 });
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos to Photonamous › Exports › Fifty in Google Drive, and downloaded as Fifty.zip.', { timeout: 120_000 });
  await expect(page.getByRole('progressbar', { name: 'Export progress' })).toHaveAttribute('aria-valuenow', '50');
  console.log(`fifty photos to the fake Drive and one zip: ${((Date.now() - began) / 1000).toFixed(1)} s`);

  // All fifty are in Drive, in the export's one folder, each once and tagged as an export.
  const listed = await drive.fetch('https://www.googleapis.com/drive/v3/files?q=trashed%20%3D%20false&pageSize=1000&fields=files(id,name,parents,appProperties)', {
    headers: { Authorization: 'Bearer test-token' },
  });
  const { files } = (await listed.json()) as { files: DriveFile[] };
  const folders = files.filter((f) => f.name === 'Fifty');
  expect(folders).toHaveLength(1);
  const exports = files.filter((f) => f.parents?.includes(folders[0]?.id ?? ''));
  expect(exports.map((f) => f.name).sort()).toEqual(names);
  for (const exported of exports) {
    expect(exported.appProperties?.['lp.role']).toBe('export');
    expect(jpegSize(drive.contentOf(exported.id) ?? new Uint8Array())).toEqual({ width: 160, height: 120 });
  }

  // Each export is one upload; nothing was asked of Drive but its ordinary file calls.
  const made = drive.requests.slice(before).map((request) => `${request.method} ${request.url.pathname}`);
  expect(made.filter((line) => !/^(GET|POST|PATCH|PUT|OPTIONS) \/(upload\/)?drive\/v3\/(files|changes|about)/.test(line))).toEqual([]);
  expect(made.some((line) => /zip|archive/i.test(line))).toBe(false);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Show in Drive' })).toBeVisible();

  // One photo of the fifty cannot be saved (Drive refuses its upload): the rest are exported, and the dialog names the one that was not.
  const refused = names[6] ?? '';
  await page.context().route(/\/upload\/drive\/v3\/files/, async (route) => {
    if (!(route.request().postData() ?? '').includes(refused)) return route.fallback();
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 403, message: 'The user’s Drive storage quota has been exceeded.', errors: [{ reason: 'storageQuotaExceeded' }] } }),
    });
  });
  await page.getByRole('button', { name: 'New export' }).click();
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Forty-nine');
  const partial = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  const partialZip = zipEntries(await readFile(await (await partial).path()));
  expect([...partialZip.keys()].sort()).toEqual(names.filter((name) => name !== refused));
  await expect(page.getByTestId('export-result')).toHaveText(
    'Exported 49 photos to Photonamous › Exports › Forty-nine in Google Drive, and downloaded as Forty-nine.zip. 1 failed.',
    { timeout: 120_000 },
  );
  console.log(`one of fifty refused: ${await page.getByRole('dialog').getByRole('alert').textContent()}`);
  await expect(page.getByRole('dialog').getByRole('alert').getByRole('listitem')).toHaveText([new RegExp(`^${refused.replace('.', '\\.')}: .+`)]);
});

test('Google Drive: fifty photos with sharpening and a watermark are saved to one folder and downloaded as one zip, each marked', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const { drive, library } = await openSeededLibrary(page, COUNT, { exportable: true });
  const names = [...library.names].sort();
  await page.getByRole('gridcell').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: new RegExp(`^Export ${COUNT}`) }).click();
  await expect(page.getByRole('dialog', { name: new RegExp(`^Export ${COUNT} photo`) })).toBeVisible();

  // The seeded photos are 160 × 120 and of one colour each: a mark of 10 % (12 px) at the bottom right, 4 px in, is plain to find.
  await chooseSharpening(page, 'Screen', 'Standard');
  await addWatermark(page, { text: '© Photonamous', size: 10 });
  await chooseExportDestination(page, 'both');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Marked fifty');
  const before = drive.requests.length;
  const began = Date.now();
  const coming = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  const file = await coming;
  expect(file.suggestedFilename()).toBe('Marked fifty.zip');
  const entries = zipEntries(await readFile(await file.path()));
  expect([...entries.keys()].sort()).toEqual(names);
  for (const [name, bytes] of entries) expect(jpegSize(bytes), name).toEqual({ width: 160, height: 120 });
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos to Photonamous › Exports › Marked fifty in Google Drive, and downloaded as Marked fifty.zip.', { timeout: 120_000 });
  console.log(`fifty photos sharpened and marked to the fake Drive and one zip: ${((Date.now() - began) / 1000).toFixed(1)} s`);

  // Each carries the mark: bright ink at its bottom right, its top left still the photo's one colour.
  for (const name of [names[0] ?? '', names[1] ?? '', names[2] ?? '', names[3] ?? '', names[24] ?? '', names[COUNT - 1] ?? '']) {
    const pixels = await decodeInPage(page, entries.get(name) ?? Buffer.alloc(0));
    const flat = regionStats(pixels, { x: 4, y: 4, width: 60, height: 40 });
    const corner = { x: 60, y: 96, width: 96, height: 20 };
    // The least of R, G and B: white lifts all three, so this is far above the photo's own where the mark is.
    let brightest = 0;
    for (let y = corner.y; y < corner.y + corner.height; y++) {
      for (let x = corner.x; x < corner.x + corner.width; x++) {
        const at = (y * pixels.width + x) * pixels.channels;
        brightest = Math.max(brightest, Math.min(pixels.data[at] ?? 0, pixels.data[at + 1] ?? 0, pixels.data[at + 2] ?? 0));
      }
    }
    expect(flat.spread, `${name}: away from the mark, the photo's colour`).toBeLessThanOrEqual(6);
    expect(brightest - Math.min(...flat.mean), `${name}: the mark's white at the bottom right`).toBeGreaterThan(40);
  }

  // All fifty are in Drive, in the export's one folder, each once, tagged as an export, and the same file as the zip's.
  const listed = await drive.fetch('https://www.googleapis.com/drive/v3/files?q=trashed%20%3D%20false&pageSize=1000&fields=files(id,name,parents,appProperties)', {
    headers: { Authorization: 'Bearer test-token' },
  });
  const { files } = (await listed.json()) as { files: DriveFile[] };
  const folders = files.filter((f) => f.name === 'Marked fifty');
  expect(folders).toHaveLength(1);
  const exports = files.filter((f) => f.parents?.includes(folders[0]?.id ?? ''));
  expect(exports.map((f) => f.name).sort()).toEqual(names);
  for (const exported of exports) {
    expect(exported.appProperties?.['lp.role']).toBe('export');
    expect(Buffer.from(drive.contentOf(exported.id) ?? new Uint8Array()).equals(entries.get(exported.name) ?? Buffer.alloc(0)), `${exported.name} in Drive is the zip's`).toBe(true);
  }

  // Nothing was asked of Drive but its ordinary file calls.
  const made = drive.requests.slice(before).map((request) => `${request.method} ${request.url.pathname}`);
  expect(made.filter((line) => !/^(GET|POST|PATCH|PUT|OPTIONS) \/(upload\/)?drive\/v3\/(files|changes|about)/.test(line))).toEqual([]);

  // One photo of the fifty cannot be saved: the rest are exported, marked, and the dialog names the one that was not.
  const refused = names[6] ?? '';
  await page.context().route(/\/upload\/drive\/v3\/files/, async (route) => {
    if (!(route.request().postData() ?? '').includes(refused)) return route.fallback();
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 403, message: 'The user’s Drive storage quota has been exceeded.', errors: [{ reason: 'storageQuotaExceeded' }] } }),
    });
  });
  await page.getByRole('button', { name: 'New export' }).click();
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Marked forty-nine');
  const partial = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  const partialZip = zipEntries(await readFile(await (await partial).path()));
  expect([...partialZip.keys()].sort()).toEqual(names.filter((name) => name !== refused));
  // The photo after the refused one is the same file as before: nothing of the failure reached it.
  for (const [name, bytes] of partialZip) expect(bytes.equals(entries.get(name) ?? Buffer.alloc(0)), `${name} beside the refused one`).toBe(true);
  await expect(page.getByTestId('export-result')).toHaveText(
    'Exported 49 photos to Photonamous › Exports › Marked forty-nine in Google Drive, and downloaded as Marked forty-nine.zip. 1 failed.',
    { timeout: 120_000 },
  );
  await expect(page.getByRole('dialog').getByRole('alert').getByRole('listitem')).toHaveText([new RegExp(`^${refused.replace('.', '\\.')}: .+`)]);
  expect(errors).toEqual([]);
});
