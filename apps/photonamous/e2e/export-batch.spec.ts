import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from './test';
import { generatedJpeg, importStrip } from './library';
import { chooseExportDestination, exportButton, exportTab, startExport } from './export-dialog';
import { jpegSize, zipEntries } from './zip-read';

/**
 * A large export: fifty photos of four shapes, in a library in this
 * browser. The dialog shows them all (export-batch.drive.spec.ts counts
 * the thumbnails it reads); they leave as one zip, as fifty files, and into the library and a zip at
 * once in a frame, every file there and the size it should be; an export
 * can be stopped part way, and can go on with the dialog closed.
 */

const COUNT = 50;
const SHAPES = [
  { width: 600, height: 400 },
  { width: 400, height: 600 },
  { width: 500, height: 500 },
  { width: 640, height: 360 },
] as const;

interface BatchPhoto {
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

const PHOTOS: readonly BatchPhoto[] = Array.from({ length: COUNT }, (_, i) => ({
  name: `photo-${String(i + 1).padStart(2, '0')}.jpg`,
  ...(SHAPES[i % SHAPES.length] ?? SHAPES[0]),
}));
const NAMES = PHOTOS.map((photo) => photo.name).sort();

/** Imports the fifty, selects them all and opens the Export dialog on the defaults. */
async function openBatch(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  const files = [];
  for (const [i, photo] of PHOTOS.entries()) {
    files.push({ name: photo.name, mimeType: 'image/jpeg', buffer: await generatedJpeg(page, i * 7, photo.width, photo.height) });
  }
  await page.getByRole('button', { name: /Import photos/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles(files);
  await page.getByRole('button', { name: new RegExp(`^Import ${COUNT} photo`) }).click();
  await expect(importStrip(page)).toHaveCount(0, { timeout: 300_000 });
  await page.getByRole('button', { name: /^All photos/ }).click();
  await page.getByRole('gridcell').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  await openDialog(page);
}

async function openDialog(page: Page): Promise<void> {
  await page.getByRole('button', { name: new RegExp(`^Export ${COUNT}`) }).click();
  await expect(page.getByRole('dialog', { name: new RegExp(`^Export ${COUNT} photo`) })).toBeVisible();
}

/** The thumbnails in the dialog's strip that show their picture. */
function shownThumbs(page: Page): Promise<number> {
  return page
    .getByRole('radiogroup', { name: /^Photo to preview/ })
    .evaluate((strip) => [...strip.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth > 0).length);
}

function progressBar(page: Page) {
  return page.getByRole('progressbar', { name: 'Export progress' });
}

/** Every file of a zip is one of the fifty, a JPEG that opens at the size `sizeOf` gives for it. */
function expectAllFifty(entries: Map<string, Buffer>, sizeOf: (photo: BatchPhoto) => { width: number; height: number }): void {
  expect([...entries.keys()].sort()).toEqual(NAMES);
  for (const photo of PHOTOS) {
    const bytes = entries.get(photo.name) ?? Buffer.alloc(0);
    expect(bytes.length, `${photo.name} has bytes`).toBeGreaterThan(500);
    expect(jpegSize(bytes), photo.name).toEqual(sizeOf(photo));
  }
}

/** The paths of the files in the page's private file system, where a library in this browser lives. */
function storedPaths(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const names: string[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, path: string): Promise<void> => {
      // @ts-expect-error the directory's entries() iterator is newer than this TypeScript's DOM types
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, `${path}${name}/`);
        else names.push(`${path}${name}`);
      }
    };
    await walk(await navigator.storage.getDirectory(), '');
    return names;
  });
}

test('fifty photos: the dialog shows them all, and they leave as one zip and as fifty files', async ({ page }) => {
  test.setTimeout(900_000);
  await openBatch(page);

  // The bar says how many files and each different size; the strip holds every photo.
  await expect(page.getByTestId('export-count')).toHaveText('50 exports');
  const sizes = (await page.getByTestId('export-file-size').textContent()) ?? '';
  expect(sizes.split(' | ')).toHaveLength(4);
  expect(sizes).toMatch(/\| 1 more$/);
  const strip = page.getByRole('radiogroup', { name: 'Photo to preview. All 50 are exported.' });
  await expect(strip.getByRole('radio')).toHaveCount(COUNT);
  await expect.poll(() => shownThumbs(page)).toBeGreaterThan(3);

  // End goes to the last photo: its thumbnail comes into view and is read, and the preview is that photo's.
  const names = await strip.getByRole('radio').evaluateAll((radios) => radios.map((r) => r.getAttribute('aria-label') ?? ''));
  expect([...names].sort()).toEqual(NAMES);
  await strip.getByRole('radio').first().focus();
  await page.keyboard.press('End');
  const last = strip.getByRole('radio').last();
  await expect(last).toBeChecked();
  await expect(last).toBeInViewport();
  await expect.poll(() => last.evaluate((radio) => (radio.querySelector('img')?.naturalWidth ?? 0) > 0)).toBe(true);
  await expect(page.getByTestId('export-preview-image')).toHaveAttribute('alt', `Preview of ${names[COUNT - 1]}`);
  await page.screenshot({ path: 'test-results/export-dialog/fifty-photos.png' });

  // One zip: every photo once, at its own size.
  await chooseExportDestination(page, 'download');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Zip name' }).fill('Fifty');
  const began = Date.now();
  const coming = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  const zip = await coming;
  expect(zip.suggestedFilename()).toBe('Fifty.zip');
  expectAllFifty(zipEntries(await readFile(await zip.path())), (photo) => ({ width: photo.width, height: photo.height }));
  await zip.delete();
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos: downloaded as Fifty.zip.');
  await expect(progressBar(page)).toHaveAttribute('aria-valuenow', '50');
  console.log(`fifty photos as one zip: ${((Date.now() - began) / 1000).toFixed(1)} s`);
  await page.getByRole('button', { name: 'Done' }).click();

  // As separate files: fifty downloads, a moment apart so the browser takes them all.
  await openDialog(page);
  await expect(exportButton(page)).toHaveText('Download only');
  await exportTab(page, 'Save to');
  await page.getByRole('checkbox', { name: /^Download as one zip/ }).uncheck();
  const got: string[] = [];
  page.on('download', (file) => got.push(file.suggestedFilename()));
  await startExport(page);
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos: downloaded as separate files.', { timeout: 600_000 });
  await expect.poll(() => got.length, { timeout: 120_000 }).toBe(COUNT);
  expect([...got].sort()).toEqual(NAMES);
  page.removeAllListeners('download');
  await page.getByRole('button', { name: 'Done' }).click();
});

test('fifty photos in a frame go to the library and a zip; an export can be stopped, or go on with the dialog closed', async ({ page }) => {
  test.setTimeout(900_000);
  await openBatch(page);

  // A fixed size, a border and the film edge, to the library and a zip at once.
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('spinbutton', { name: 'Width (px)', exact: true }).fill('300');
  await page.getByRole('spinbutton', { name: 'Height (px)', exact: true }).fill('300');
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('checkbox', { name: /^Film edge/ }).check();
  await expect(page.getByTestId('export-file-size')).toHaveText('300 × 300');
  await chooseExportDestination(page, 'both');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Framed fifty');
  const coming = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  const zip = await coming;
  expect(zip.suggestedFilename()).toBe('Framed fifty.zip');
  expectAllFifty(zipEntries(await readFile(await zip.path())), () => ({ width: 300, height: 300 }));
  await zip.delete();
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos to Exports › Framed fifty in your library, and downloaded as Framed fifty.zip.');
  expect((await storedPaths(page)).filter((path) => /Framed fifty\/photo-\d\d\.jpg$/.test(path))).toHaveLength(COUNT);
  await page.getByRole('button', { name: 'Done' }).click();

  // Stopped part way: what was saved stays, nothing is downloaded, and the dialog says both.
  await openDialog(page);
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Stopped');
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await startExport(page);
  await expect.poll(async () => Number(await progressBar(page).getAttribute('aria-valuenow')), { timeout: 120_000 }).toBeGreaterThanOrEqual(3);
  await page.getByRole('dialog').getByRole('button', { name: 'Stop export' }).click();
  const result = page.getByTestId('export-result');
  await expect(result).toHaveText(/^Export stopped: \d+ of 50 photos were saved to Exports › Stopped in your library\. Nothing was downloaded\.$/, { timeout: 60_000 });
  const saved = Number(/stopped: (\d+) of/.exec((await result.textContent()) ?? '')?.[1]);
  expect(saved).toBeGreaterThanOrEqual(3);
  expect(saved).toBeLessThan(COUNT);
  expect((await storedPaths(page)).filter((path) => /Stopped\/photo-\d\d\.jpg$/.test(path))).toHaveLength(saved);
  await page.waitForTimeout(1500);
  expect(downloads).toBe(0);
  page.removeAllListeners('download');
  // Nothing is said to have failed, and the same photos can be exported again.
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'New export' }).click();
  await expect(exportButton(page)).toBeEnabled();

  // With the dialog closed the export goes on, and its zip still arrives.
  await chooseExportDestination(page, 'download');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Zip name' }).fill('Behind');
  const behind = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  await page.getByRole('button', { name: 'Keep going in the background' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const late = await behind;
  expect(late.suggestedFilename()).toBe('Behind.zip');
  expectAllFifty(zipEntries(await readFile(await late.path())), () => ({ width: 300, height: 300 }));
  await late.delete();
});
