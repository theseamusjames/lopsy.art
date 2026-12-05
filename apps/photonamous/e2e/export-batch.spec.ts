import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from './test';
import { generatedJpeg, importStrip } from './library';
import { addWatermark, chooseExportDestination, chooseSharpening, exportButton, exportTab, removeWatermark, startExport } from './export-dialog';
import { changedBox, decodeInPage, regionDifference, type Decoded, type Rect } from './export-photo';
import { isChromium } from './gpu-args';
import { jpegSize, zipEntries } from './zip-read';
import { DEFAULT_BORDER, frameLayout } from '../../../packages/photos-core/src/export/frame';

/**
 * A large export: fifty photos of four shapes, in a library in this
 * browser. The dialog shows them all (export-batch.drive.spec.ts counts
 * the thumbnails it reads); they leave as one zip, as fifty files, and into the library and a zip at
 * once in a frame, every file there and the size it should be; an export
 * can be stopped part way, and can go on with the dialog closed. With
 * output sharpening and a watermark on, every file carries a mark of its
 * own photo's size in its own place, and nothing of either is left on the
 * engine for the next photo or the next export. With the dialog closed,
 * the status bar says how far an export has got and how it ended, and
 * opens the dialog on it.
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

/** The status bar's note of the export (src/components/ExportStatus): the button that opens the dialog on it, and its words. */
function exportNote(page: Page) {
  return page.getByTestId('status-bar').getByTestId('status-export-open');
}
function noteWords(page: Page) {
  return page.getByTestId('status-bar').getByTestId('status-export-words');
}

/** The photo the status bar says a running export is on; 0 when it says something else. */
async function noteAt(page: Page): Promise<number> {
  return Number(/^Exporting (\d+) of 50…$/.exec((await noteWords(page).textContent()) ?? '')?.[1] ?? 0);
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
  // Nothing is said to have failed, and the same photos can be exported again. The dialog showed the stop: the bar has nothing to add.
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('status-export')).toBeHidden();
  await page.getByRole('button', { name: 'New export' }).click();
  await expect(exportButton(page)).toBeEnabled();

  // With the dialog closed the export goes on, and the status bar says which photo it is on (while the dialog is open it says nothing).
  await chooseExportDestination(page, 'download');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Zip name' }).fill('Behind');
  const behind = page.waitForEvent('download', { timeout: 600_000 });
  const began = Date.now();
  await startExport(page);
  await expect(page.getByTestId('status-export')).toBeHidden();
  await page.getByRole('button', { name: 'Keep going in the background' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(exportNote(page)).toHaveAccessibleName(/^Exporting \d+ of 50 photos\. Open the export$/);
  // How often the bar changes while it runs: once or twice a photo, never every frame.
  await page.getByTestId('status-bar').evaluate((bar) => {
    const counted = { changes: 0 };
    new MutationObserver((records) => (counted.changes += records.length)).observe(bar, { subtree: true, childList: true, characterData: true, attributes: true });
    (window as unknown as { exportNoteChanges: typeof counted }).exportNoteChanges = counted;
  });
  // It goes up, one photo at a time, and keeps its width while it does.
  const first = await noteAt(page);
  expect(first).toBeGreaterThanOrEqual(1);
  const width = (await exportNote(page).boundingBox())?.width ?? 0;
  await expect.poll(() => noteAt(page), { timeout: 120_000 }).toBeGreaterThan(first);
  expect((await exportNote(page).boundingBox())?.width).toBe(width);
  // Pressed, it opens the dialog on the running export, with Stop; closed again, focus comes back to it.
  await exportNote(page).click();
  await expect(page.getByRole('dialog', { name: new RegExp(`^Export ${COUNT} photo`) })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Stop export' })).toBeVisible();
  await expect(page.getByTestId('export-result')).toHaveText(/^Exporting \d+ of 50…$/);
  await expect(page.getByTestId('status-export')).toBeHidden();
  await page.getByRole('button', { name: 'Keep going in the background' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(exportNote(page)).toBeFocused();

  // Its zip still arrives, and the bar says how it ended, once to a screen reader, until the dialog has shown it.
  const late = await behind;
  console.log(`fifty photos in a frame as one zip, the dialog closed: ${((Date.now() - began) / 1000).toFixed(1)} s`);
  await expect(noteWords(page)).toHaveText('Exported 50 photos');
  await expect(exportNote(page)).toHaveAccessibleName('Exported 50 photos. Open the export');
  await expect(page.getByTestId('status-export-spoken')).toHaveText('Export finished: 50 photos exported.');
  const changes = await page.evaluate(() => (window as unknown as { exportNoteChanges: { changes: number } }).exportNoteChanges.changes);
  console.log(`the status bar changed ${changes} times during the export`);
  expect(changes).toBeLessThan(COUNT * 12);
  expect(late.suggestedFilename()).toBe('Behind.zip');
  expectAllFifty(zipEntries(await readFile(await late.path())), () => ({ width: 300, height: 300 }));
  await late.delete();
  // From the keyboard, it opens the dialog on the end, which says it in full; after that the bar has nothing to say.
  await exportNote(page).press('Enter');
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos: downloaded as Behind.zip.');
  await expect(page.getByTestId('status-export-spoken')).toHaveText('');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('status-export')).toHaveCount(0);

  // Stopped with the dialog closed: Stop and Keep going pressed in the one moment, before the photo being made is done.
  // The bar keeps how it ended until it is seen; the cross puts it away.
  await openDialog(page);
  await expect(exportButton(page)).toHaveText('Download only');
  await startExport(page);
  await expect.poll(async () => Number(await progressBar(page).getAttribute('aria-valuenow')), { timeout: 120_000 }).toBeGreaterThanOrEqual(2);
  await page.getByRole('dialog').evaluate((dialog) => {
    const button = (name: string) => [...dialog.querySelectorAll('button')].find((b) => b.textContent === name);
    button('Stop export')?.click();
    button('Keep going in the background')?.click();
  });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(noteWords(page)).toHaveText('Export stopped, nothing downloaded', { timeout: 60_000 });
  await expect(page.getByTestId('status-export-spoken')).toHaveText('Export stopped, nothing downloaded.');
  await page.waitForTimeout(11_000);
  await expect(noteWords(page), 'a stop stays until it is seen').toHaveText('Export stopped, nothing downloaded');
  await page.getByRole('button', { name: 'Dismiss the export’s note' }).click();
  await expect(page.getByTestId('status-export')).toHaveCount(0);
  // Seen, it is not this export's to show: the dialog opens on its choices.
  await openDialog(page);
  await expect(exportButton(page)).toBeEnabled();
  await expect(page.getByTestId('export-result')).toHaveCount(0);
});

// ---- sharpening and a watermark, over fifty --------------------------------

/** The mark the batch is made with: 6 % of the short edge, white at 70 %, bottom right, 3 % in (the tab's defaults but its size). */
const MARK = { text: '© Photonamous 2026', size: 6 } as const;
const MARK_SIZE = 0.06;
const MARK_MARGIN = 0.03;
/** A pixel is the mark's where the marked file and the unmarked one differ by more than this (white at 70 % over these photos differs by 60 and more). */
const INK_THRESHOLD = 40;
/** Outside the mark and a JPEG's blocks round it, the largest difference let between a marked file and an unmarked one. */
const OUTSIDE_MAX = 4;
/** How far a photo's mark may stray from the batch's own proportion of mark to short edge. */
const PROPORTION_TOLERANCE = 0.06;
/** The export renderer releases its engine this long after its last job (export-renderer.ts DEFAULT_IDLE_MS), and a little more. */
const PAST_EXPORT_IDLE_MS = 23_000;

/** The page's JavaScript heap in use after a collection (Chromium's CDP); null elsewhere. */
async function heapAfterGc(page: Page): Promise<number | null> {
  if (!isChromium) return null;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return usedSize;
  } finally {
    await cdp.detach();
  }
}

const mb = (bytes: number | null) => (bytes === null ? 'n/a' : `${(bytes / 1_048_576).toFixed(1)} MB`);

/** Exports what the dialog shows as one zip called `name` and gives its entries; the dialog is left showing its result. */
async function zipOf(page: Page, name: string, field: 'Zip name' | 'Folder and zip name' = 'Zip name'): Promise<Map<string, Buffer>> {
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: field }).fill(name);
  const coming = page.waitForEvent('download', { timeout: 600_000 });
  await startExport(page);
  const zip = await coming;
  expect(zip.suggestedFilename()).toBe(`${name}.zip`);
  const entries = zipEntries(await readFile(await zip.path()));
  await zip.delete();
  return entries;
}

/** The engine's drawing in the preview, once it has come and no other is on its way. */
async function settled(page: Page): Promise<Locator> {
  const image = page.getByTestId('export-preview-image');
  await expect(page.locator('[data-pending="false"][aria-busy="false"]').filter({ has: image })).toBeVisible({ timeout: 120_000 });
  return image;
}

/** The bytes of the preview's drawing as shown. */
function previewBytes(image: Locator): Promise<number[]> {
  return image.evaluate(async (img: HTMLImageElement) => Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())));
}

/** Each of the fifty in `entries`, decoded by the browser. */
async function decodeAll(page: Page, entries: Map<string, Buffer>): Promise<Map<string, Decoded>> {
  const out = new Map<string, Decoded>();
  for (const photo of PHOTOS) out.set(photo.name, await decodeInPage(page, entries.get(photo.name) ?? Buffer.alloc(0)));
  return out;
}

interface FoundMark {
  readonly name: string;
  readonly short: number;
  readonly box: Rect;
  /** The largest difference outside the mark and the blocks round it. */
  readonly outside: number;
}

/**
 * The mark in `marked`, found where it differs from `unmarked` (the same
 * photo with the same choices but the mark): on the photo's rectangle
 * `photo`, at its bottom right, the margin for that photo's short edge in
 * from its edges, and nothing else in the file changed but a JPEG's blocks
 * round it. A photo that lost its mark, or took another photo's place for
 * it, fails here; one that took another's size fails in `expectInProportion`.
 */
function expectMark(name: string, marked: Decoded, unmarked: Decoded, photo: Rect): FoundMark {
  const box = changedBox(marked, unmarked, INK_THRESHOLD);
  expect(box, `${name} carries a mark`).not.toBeNull();
  if (!box) throw new Error(`${name} carries no mark`);
  expect(box.count, `${name}: the mark's ink`).toBeGreaterThan(150);
  const short = Math.min(photo.width, photo.height);
  const margin = Math.round(MARK_MARGIN * short);
  const fontPx = MARK_SIZE * short;
  const right = photo.x + photo.width - (box.x + box.width);
  const bottom = photo.y + photo.height - (box.y + box.height);
  const where = `${name}: the mark's ink ${JSON.stringify(box)} on the photo ${JSON.stringify(photo)}, margin ${margin}`;
  expect(box.x, where).toBeGreaterThanOrEqual(photo.x + margin - 2);
  expect(box.y, where).toBeGreaterThanOrEqual(photo.y + photo.height / 2);
  expect(right, where).toBeGreaterThanOrEqual(margin - 2);
  expect(right, where).toBeLessThanOrEqual(margin + 0.25 * fontPx + 2);
  expect(bottom, where).toBeGreaterThanOrEqual(margin - 2);
  expect(bottom, where).toBeLessThanOrEqual(margin + 0.3 * fontPx + 2);
  const rest = regionDifference(marked, unmarked, box, 16);
  expect(rest.outside.max, `${name}: outside the mark nothing changes`).toBeLessThanOrEqual(OUTSIDE_MAX);
  return { name, short, box, outside: rest.outside.max };
}

/**
 * Every mark's width is the same share of its photo's short edge: the ink
 * is wider on the larger shapes, in proportion. A photo that took the
 * previous photo's mark (another short edge) is off by a quarter or more.
 */
function expectInProportion(found: readonly FoundMark[]): void {
  const shares = found.map((f) => f.box.width / f.short).sort((a, b) => a - b);
  const median = shares[Math.floor(shares.length / 2)] ?? 0;
  console.log(`the mark's width over the short edge: ${shares[0]?.toFixed(4)} to ${shares.at(-1)?.toFixed(4)}, median ${median.toFixed(4)}; outside the marks, the largest difference ${Math.max(...found.map((f) => f.outside))}`);
  for (const f of found) {
    expect(Math.abs(f.box.width / f.short / median - 1), `${f.name}: a ${f.box.width} px mark for a ${f.short} px short edge`).toBeLessThan(PROPORTION_TOLERANCE);
  }
  const widest = (short: number) => Math.max(...found.filter((f) => f.short === short).map((f) => f.box.width));
  const shorts = [...new Set(found.map((f) => f.short))].sort((a, b) => a - b);
  // The shortest short edge has the narrowest mark, the longest the widest.
  for (let i = 1; i < shorts.length; i++) expect(widest(shorts[i] ?? 0)).toBeGreaterThan(widest(shorts[i - 1] ?? 0));
}

test('fifty photos with sharpening and a watermark, as one zip: each is sharpened and marked for its own size, again after the engine is released, and the rest after one fails', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openBatch(page);
  const heapAtStart = await heapAfterGc(page);

  // The same fifty three ways: plain, sharpened for the screen, and sharpened with the mark.
  await chooseExportDestination(page, 'download');
  let began = Date.now();
  const plain = await zipOf(page, 'Plain');
  console.log(`fifty photos plain as one zip: ${((Date.now() - began) / 1000).toFixed(1)} s`);
  expectAllFifty(plain, (photo) => ({ width: photo.width, height: photo.height }));
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos: downloaded as Plain.zip.');
  await page.getByRole('button', { name: 'Done' }).click();

  await openDialog(page);
  await chooseSharpening(page, 'Screen');
  await expect(page.getByRole('dialog').getByRole('radiogroup', { name: 'Amount' }).getByRole('radio', { name: 'Standard' })).toBeChecked();
  began = Date.now();
  const sharpened = await zipOf(page, 'Sharpened');
  console.log(`fifty photos sharpened as one zip: ${((Date.now() - began) / 1000).toFixed(1)} s`);
  expectAllFifty(sharpened, (photo) => ({ width: photo.width, height: photo.height }));
  await page.getByRole('button', { name: 'Done' }).click();
  const heapBeforeMarks = await heapAfterGc(page);

  // The strip still chooses the photo shown, and the preview is drawn again with the mark.
  await openDialog(page);
  await exportTab(page, 'Size');
  await expect(page.getByRole('dialog').getByRole('radiogroup', { name: 'Sharpen for' }).getByRole('radio', { name: 'Screen' })).toBeChecked();
  const strip = page.getByRole('radiogroup', { name: /^Photo to preview/ });
  await strip.getByRole('radio', { name: 'photo-03.jpg', exact: true }).click();
  let image = await settled(page);
  await expect(image).toHaveAttribute('alt', 'Preview of photo-03.jpg');
  const unmarkedPreview = await previewBytes(image);
  const unmarkedSrc = (await image.getAttribute('src')) ?? '';
  await addWatermark(page, MARK);
  await expect(image).not.toHaveAttribute('src', unmarkedSrc, { timeout: 60_000 });
  image = await settled(page);
  await expect(image).toHaveAttribute('alt', 'Preview of photo-03.jpg');
  expect(await previewBytes(image), 'the preview is drawn with the mark').not.toEqual(unmarkedPreview);
  await strip.getByRole('radio', { name: 'photo-04.jpg', exact: true }).click();
  await expect(strip.getByRole('radio', { name: 'photo-04.jpg', exact: true })).toBeChecked();
  image = await settled(page);
  await expect(image).toHaveAttribute('alt', 'Preview of photo-04.jpg');
  await expect(image).toHaveAttribute('data-file-size', '640x360');

  began = Date.now();
  const marked = await zipOf(page, 'Marked');
  console.log(`fifty photos sharpened and marked as one zip: ${((Date.now() - began) / 1000).toFixed(1)} s`);
  expectAllFifty(marked, (photo) => ({ width: photo.width, height: photo.height }));
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos: downloaded as Marked.zip.');
  await page.getByRole('button', { name: 'Done' }).click();
  const heapAfterMarks = await heapAfterGc(page);

  // Every one of the fifty: sharpened, and its mark for its own size in its own place, the rest of it untouched.
  const plainPixels = await decodeAll(page, plain);
  const sharpPixels = await decodeAll(page, sharpened);
  const markedPixels = await decodeAll(page, marked);
  const found: FoundMark[] = [];
  for (const photo of PHOTOS) {
    const sharp = sharpPixels.get(photo.name);
    const none = plainPixels.get(photo.name);
    const withMark = markedPixels.get(photo.name);
    if (!sharp || !none || !withMark) throw new Error(`${photo.name} was not decoded`);
    const sharpening = changedBox(sharp, none, 3);
    expect(sharpening?.count ?? 0, `${photo.name} is sharpened`).toBeGreaterThan(50);
    found.push(expectMark(photo.name, withMark, sharp, { x: 0, y: 0, width: photo.width, height: photo.height }));
  }
  expectInProportion(found);
  console.log(`first and last marks: ${JSON.stringify(found[0])} ${JSON.stringify(found.at(-1))}`);

  // Memory: the marks' canvases and textures are made per photo and let go, so fifty marks keep nothing.
  console.log(`JavaScript heap after a collection: ${mb(heapAtStart)} at the start, ${mb(heapBeforeMarks)} before the marks, ${mb(heapAfterMarks)} after`);
  if (heapBeforeMarks !== null && heapAfterMarks !== null) expect(heapAfterMarks - heapBeforeMarks, 'heap kept by fifty marks').toBeLessThan(8 * 1_048_576);

  // The engine released after its idle and made again: the same files, mark and sharpening alike.
  await page.waitForTimeout(PAST_EXPORT_IDLE_MS);
  await openDialog(page);
  const again = await zipOf(page, 'Again');
  expect([...again.keys()].sort()).toEqual(NAMES);
  for (const name of NAMES) expect(again.get(name)?.equals(marked.get(name) ?? Buffer.alloc(0)), `${name} again, on a new engine`).toBe(true);
  await page.getByRole('button', { name: 'Done' }).click();

  // One photo in the middle cannot be read: it fails, and every photo after it is still its own, as before.
  const missing = 'photo-25.jpg';
  const removed = await page.evaluate(async (name) => {
    const gone: string[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, path: string): Promise<void> => {
      // @ts-expect-error the directory's entries() iterator is newer than this TypeScript's DOM types
      for await (const [entry, handle] of dir.entries()) {
        if (handle.kind === 'directory') {
          if (entry !== 'Exports') await walk(handle as FileSystemDirectoryHandle, `${path}${entry}/`);
        } else if (entry === name) {
          await dir.removeEntry(entry);
          gone.push(`${path}${entry}`);
        }
      }
    };
    await walk(await navigator.storage.getDirectory(), '');
    return gone;
  }, missing);
  console.log(`removed to make one photo fail: ${removed.join(', ')}`);
  expect(removed.length).toBeGreaterThan(0);
  await openDialog(page);
  const rest = await zipOf(page, 'Missing one');
  await expect(page.getByTestId('export-result')).toHaveText('Exported 49 photos: downloaded as Missing one.zip. 1 failed.', { timeout: 120_000 });
  await expect(page.getByRole('dialog').getByRole('alert').getByRole('listitem')).toHaveText([new RegExp(`^${missing.replace('.', '\\.')}: .+`)]);
  expect([...rest.keys()].sort()).toEqual(NAMES.filter((name) => name !== missing));
  for (const [name, bytes] of rest) expect(bytes.equals(marked.get(name) ?? Buffer.alloc(0)), `${name} after the one that failed`).toBe(true);
  await page.getByRole('button', { name: 'Done' }).click();
  expect(errors).toEqual([]);
});

test('fifty photos in a frame with sharpening and a watermark, to the library and a zip: each marked on its own photo; a stop leaves nothing set', async ({ page }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openBatch(page);
  const SIDE = 300;
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('spinbutton', { name: 'Width (px)', exact: true }).fill(String(SIDE));
  await page.getByRole('spinbutton', { name: 'Height (px)', exact: true }).fill(String(SIDE));
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await expect(page.getByTestId('export-file-size')).toHaveText(`${SIDE} × ${SIDE}`);
  // Where each shape's photo lies in the frame (photos-core frameLayout, as the export works it out).
  const frame = { canvas: { width: SIDE, height: SIDE }, background: '#ffffff', border: DEFAULT_BORDER };
  const photoRect = (photo: BatchPhoto): Rect => {
    const layout = frameLayout(photo, { frame, size: { mode: 'original' }, allowEnlarge: false });
    if (!layout) throw new Error(`no frame for ${photo.name}`);
    return layout.photo;
  };
  const image = await settled(page);
  const shownName = ((await image.getAttribute('alt')) ?? '').replace(/^Preview of /, '');
  const plainPreview = await previewBytes(image);

  await chooseExportDestination(page, 'download');
  const plain = await zipOf(page, 'Framed plain');
  expectAllFifty(plain, () => ({ width: SIDE, height: SIDE }));
  await page.getByRole('button', { name: 'Done' }).click();
  await openDialog(page);
  await chooseSharpening(page, 'Screen', 'Standard');
  const sharpened = await zipOf(page, 'Framed sharpened');
  await page.getByRole('button', { name: 'Done' }).click();

  // With the mark, to the library and a zip at once.
  await openDialog(page);
  await addWatermark(page, MARK);
  await chooseExportDestination(page, 'both');
  const marked = await zipOf(page, 'Framed marked', 'Folder and zip name');
  expectAllFifty(marked, () => ({ width: SIDE, height: SIDE }));
  await expect(page.getByTestId('export-result')).toHaveText('Exported 50 photos to Exports › Framed marked in your library, and downloaded as Framed marked.zip.');
  const stored = (await storedPaths(page)).filter((path) => /Framed marked\/photo-\d\d\.jpg$/.test(path));
  expect(stored).toHaveLength(COUNT);
  // What went to the library is what was downloaded: the first and the last read back.
  for (const name of [NAMES[0] ?? '', NAMES[COUNT - 1] ?? '']) {
    const path = stored.find((p) => p.endsWith(`/${name}`)) ?? '';
    const bytes = await page.evaluate(async (path) => {
      let dir = await navigator.storage.getDirectory();
      const parts = path.split('/');
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
      const file = await (await dir.getFileHandle(parts.at(-1) ?? '')).getFile();
      return Array.from(new Uint8Array(await file.arrayBuffer()));
    }, path);
    expect(Buffer.from(bytes).equals(marked.get(name) ?? Buffer.alloc(0)), `${name} in the library is the zip's`).toBe(true);
  }
  await page.getByRole('button', { name: 'Done' }).click();

  // Every one: the mark on its photo's rectangle, sized for that rectangle, the frame round it untouched.
  const sharpPixels = await decodeAll(page, sharpened);
  const markedPixels = await decodeAll(page, marked);
  const found: FoundMark[] = [];
  for (const photo of PHOTOS) {
    const sharp = sharpPixels.get(photo.name);
    const withMark = markedPixels.get(photo.name);
    if (!sharp || !withMark) throw new Error(`${photo.name} was not decoded`);
    found.push(expectMark(photo.name, withMark, sharp, photoRect(photo)));
  }
  expectInProportion(found);

  // Stopped part way, with both on: what was saved stays, nothing is downloaded.
  await openDialog(page);
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Stopped');
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await image.evaluate((img: HTMLImageElement) => {
    const counted = window as unknown as { drawings: number };
    counted.drawings = 0;
    new MutationObserver(() => counted.drawings++).observe(img, { attributes: true, attributeFilter: ['src'] });
  });
  await startExport(page);
  await expect.poll(async () => Number(await progressBar(page).getAttribute('aria-valuenow')), { timeout: 120_000 }).toBeGreaterThanOrEqual(3);
  await page.getByRole('dialog').getByRole('button', { name: 'Stop export' }).click();
  const result = page.getByTestId('export-result');
  await expect(result).toHaveText(/^Export stopped: \d+ of 50 photos were saved to Exports › Stopped in your library\. Nothing was downloaded\.$/, { timeout: 60_000 });
  const saved = Number(/stopped: (\d+) of/.exec((await result.textContent()) ?? '')?.[1]);
  expect(saved).toBeGreaterThanOrEqual(3);
  expect(saved).toBeLessThan(COUNT);
  // Every file the stop left in the folder is a whole one, and the dialog counted each.
  const left = await page.evaluate(async () => {
    const out: { path: string; size: number }[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, path: string): Promise<void> => {
      // @ts-expect-error the directory's entries() iterator is newer than this TypeScript's DOM types
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle, `${path}${name}/`);
        else if (/Stopped\/photo-\d\d\.jpg$/.test(`${path}${name}`)) out.push({ path: `${path}${name}`, size: (await (handle as FileSystemFileHandle).getFile()).size });
      }
    };
    await walk(await navigator.storage.getDirectory(), '');
    return out;
  });
  console.log(`after the stop: ${saved} said saved; in the folder ${left.map((f) => `${f.path.split('/').at(-1)} ${f.size} B`).join(', ')}`);
  expect(left.filter((f) => f.size === 0).map((f) => f.path), 'empty files left by the stop').toEqual([]);
  expect(left).toHaveLength(saved);
  await page.waitForTimeout(1500);
  expect(downloads).toBe(0);
  page.removeAllListeners('download');

  // Then neither: the preview and the files are the plain ones again, so the stop left nothing of the mark or sharpening on the engine.
  await page.getByRole('button', { name: 'New export' }).click();
  await removeWatermark(page);
  await chooseSharpening(page, 'Off');
  const strip = page.getByRole('radiogroup', { name: /^Photo to preview/ });
  await expect(strip.getByRole('radio', { name: shownName, exact: true })).toBeChecked();
  const after = await settled(page);
  await expect.poll(async () => previewBytes(after), { timeout: 60_000, message: 'the preview without the mark is the plain one' }).toEqual(plainPreview);
  console.log(`preview drawings from the stop to the plain one: ${await page.evaluate(() => (window as unknown as { drawings: number }).drawings)}`);
  await chooseExportDestination(page, 'download');
  const plainAgain = await zipOf(page, 'Framed plain again');
  expect([...plainAgain.keys()].sort()).toEqual(NAMES);
  for (const name of NAMES) expect(plainAgain.get(name)?.equals(plain.get(name) ?? Buffer.alloc(0)), `${name} plain after the stop`).toBe(true);
  expect(errors).toEqual([]);
});
