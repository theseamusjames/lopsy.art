/**
 * A large export of real files, measured: every photo in EXPORT_BATCH_PHOTOS
 * (JPEGs and RAWs, as many as there are; fifty is the size this was written
 * for) imported into a library in this browser and exported three ways: at
 * full size as one zip, in a fixed-size frame with a border and the film
 * edge to the library and a zip at once, and stopped part way. It checks
 * that every file is there and opens at its size, and writes what it
 * measured (times, sizes, memory) to EXPORT_OUT/batch-report.md with
 * pictures of the dialog. Meant for the machine's own GPU:
 *
 *   EXPORT_BATCH_PHOTOS=<folder> PHOTONAMOUS_GPU=hardware VITE_PORT=5306 pnpm exec playwright test -c e2e/export-samples.config.ts export-batch
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addWatermark, chooseExportDestination, chooseSharpening, exportTab, startExport } from './export-dialog';
import { importStrip } from './library';
import { webpChunks, webpFrameSize, writesWebp } from './webp';
import { jpegSize, zipEntries } from './zip-read';

const here = dirname(fileURLToPath(import.meta.url));
const photosDir = process.env.EXPORT_BATCH_PHOTOS ?? '';
const outDir = process.env.EXPORT_OUT ?? join(here, '../test-results/export-samples');

const mb = (bytes: number) => `${(bytes / 1_048_576).toFixed(0)} MB`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The page's JavaScript heap in use (Chromium only; zero elsewhere). Blobs are held outside it. */
function heap(page: Page): Promise<number> {
  return page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
}

test('a large export of real files, measured', async ({ page }) => {
  test.skip(photosDir === '', 'EXPORT_BATCH_PHOTOS is not set: a folder of photos to export');
  test.setTimeout(60 * 60_000);
  mkdirSync(outDir, { recursive: true });
  const names = readdirSync(photosDir).filter((n) => /\.(jpe?g|raf|dng|arw|cr2|nef)$/i.test(n)).sort();
  const count = names.length;
  expect(count, `photos in ${photosDir}`).toBeGreaterThan(1);
  const sourceBytes = names.reduce((sum, name) => sum + statSync(join(photosDir, name)).size, 0);
  const lines: string[] = [`# A large export, measured`, '', `${count} photos, ${mb(sourceBytes)} of originals (${names.filter((n) => !/\.jpe?g$/i.test(n)).length} RAW).`, ''];
  const say = (line: string) => {
    lines.push(`- ${line}`);
    console.log(line);
  };
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  let at = Date.now();
  await page.getByRole('button', { name: /Import photos/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles(names.map((name) => join(photosDir, name)));
  await page.getByRole('button', { name: new RegExp(`^Import ${count} photo`) }).click();
  await expect(importStrip(page)).toHaveCount(0, { timeout: 30 * 60_000 });
  say(`Import: ${seconds(Date.now() - at)}.`);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await page.getByRole('gridcell').first().click();
  await page.keyboard.press('ControlOrMeta+a');

  const open = async () => {
    await page.getByRole('button', { name: new RegExp(`^Export ${count}`) }).click();
    await expect(page.getByRole('dialog', { name: new RegExp(`^Export ${count} photo`) })).toBeVisible();
  };
  const previewDrawn = async () => {
    const image = page.getByTestId('export-preview-image');
    await expect(page.locator('[data-pending="false"][aria-busy="false"]').filter({ has: image })).toBeVisible({ timeout: 300_000 });
  };
  const progress = page.getByRole('progressbar', { name: 'Export progress' });
  const result = page.getByTestId('export-result');

  // The dialog: how long until the first preview, what the bar says, how many thumbnails were read.
  at = Date.now();
  await open();
  await previewDrawn();
  say(`Dialog open to first preview drawn: ${seconds(Date.now() - at)}.`);
  say(`The bar: "${await page.getByTestId('export-count').textContent()}" | "${await page.getByTestId('export-file-size').textContent()}".`);
  const strip = page.getByRole('radiogroup', { name: /^Photo to preview/ });
  const shown = await strip.evaluate((el) => [...el.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth > 0).length);
  say(`Thumbnails showing on opening (the grid had read most already): ${shown} of ${count}.`);
  await page.screenshot({ path: join(outDir, 'batch-1-dialog.png') });
  at = Date.now();
  await strip.getByRole('radio').first().focus();
  await page.keyboard.press('End');
  await expect(strip.getByRole('radio').last()).toBeChecked();
  await previewDrawn();
  say(`Preview of the last photo after End: ${seconds(Date.now() - at)}.`);

  // One: every photo at its full size, as one zip.
  await chooseExportDestination(page, 'download');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Zip name' }).fill('Full size');
  const heapBefore = await heap(page);
  at = Date.now();
  let coming = page.waitForEvent('download', { timeout: 40 * 60_000 });
  await startExport(page);
  await expect.poll(async () => Number(await progress.getAttribute('aria-valuenow')), { timeout: 600_000 }).toBeGreaterThanOrEqual(1);
  await page.screenshot({ path: join(outDir, 'batch-2-exporting.png') });
  let file = await coming;
  const fullTime = Date.now() - at;
  let bytes = await readFile(await file.path());
  let entries = zipEntries(bytes);
  expect(entries.size).toBe(count);
  const sizes = new Map<string, number>();
  for (const [name, entry] of entries) {
    const size = jpegSize(entry);
    expect(size, `${name} opens`).not.toBeNull();
    const key = `${size?.width} × ${size?.height}`;
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  await expect(result).toHaveText(`Exported ${count} photos: downloaded as Full size.zip.`, { timeout: 60_000 });
  say(`Full size, one zip: ${seconds(fullTime)} (${seconds(fullTime / count)} a photo); the zip is ${mb(bytes.length)}, ${entries.size} files, ${sizes.size} different sizes, the largest ${[...sizes.keys()].sort((a, b) => parseInt(b) - parseInt(a))[0]}.`);
  say(`JavaScript heap: ${mb(heapBefore)} before, ${mb(await heap(page))} after.`);
  await file.delete();
  await page.screenshot({ path: join(outDir, 'batch-3-finished.png') });
  await page.getByRole('button', { name: 'Done' }).click();

  // One, again with output sharpening for the screen and a watermark: every file there, at the same size as without them.
  const fullSizes = new Map([...entries].map(([name, entry]) => [name, jpegSize(entry)]));
  /** The first and last files of a zip, decoded by the browser: the size each opens at. */
  const opened = (zip: Map<string, Buffer>) =>
    page.evaluate(async (files) => {
      const out: { width: number; height: number }[] = [];
      for (const base64 of files) {
        const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
        out.push({ width: bitmap.width, height: bitmap.height });
        bitmap.close();
      }
      return out;
    }, [[...zip.values()][0], [...zip.values()][zip.size - 1]].map((entry) => (entry ?? Buffer.alloc(0)).toString('base64')));
  const optionsExport = async (zipName: string): Promise<{ time: number; zip: number; entries: Map<string, Buffer>; heapBefore: number; heapAfter: number }> => {
    await exportTab(page, 'Save to');
    await page.getByRole('textbox', { name: 'Zip name' }).fill(zipName);
    const before = await heap(page);
    const began = Date.now();
    const arriving = page.waitForEvent('download', { timeout: 40 * 60_000 });
    await startExport(page);
    const zipFile = await arriving;
    const time = Date.now() - began;
    const zipBytes = await readFile(await zipFile.path());
    const zipped = zipEntries(zipBytes);
    await expect(result).toHaveText(`Exported ${count} photos: downloaded as ${zipName}.zip.`, { timeout: 60_000 });
    const after = await heap(page);
    await zipFile.delete();
    return { time, zip: zipBytes.length, entries: zipped, heapBefore: before, heapAfter: after };
  };
  const against = (time: number, plain: number) => `${seconds(time)} (${seconds(time / count)} a photo) against ${seconds(plain)} (${seconds(plain / count)}) plain: ${time >= plain ? '+' : ''}${seconds(time - plain)}, ${time >= plain ? '+' : ''}${(((time - plain) / plain) * 100).toFixed(0)} %`;
  await open();
  await chooseSharpening(page, 'Screen', 'Standard');
  await addWatermark(page, { text: '© Photonamous 2026' });
  await previewDrawn();
  await page.screenshot({ path: join(outDir, 'batch-3b-sharpened-and-marked.png') });
  const marked = await optionsExport('Sharpened and marked');
  expect(marked.entries.size).toBe(count);
  for (const [name, entry] of marked.entries) expect(jpegSize(entry), `${name} opens at its size`).toEqual(fullSizes.get(name));
  const markedOpened = await opened(marked.entries);
  expect(markedOpened).toEqual([fullSizes.get([...marked.entries.keys()][0] ?? ''), fullSizes.get([...marked.entries.keys()][count - 1] ?? '')]);
  say(`Full size, sharpened for the screen (Standard) with a watermark, one zip: ${against(marked.time, fullTime)}; the zip is ${mb(marked.zip)} against ${mb(bytes.length)}; every file there, each at its size without them.`);
  say(`JavaScript heap: ${mb(marked.heapBefore)} before, ${mb(marked.heapAfter)} after.`);
  writeFileSync(join(outDir, 'batch-marked-first.jpg'), [...marked.entries.values()][0] ?? Buffer.alloc(0));
  writeFileSync(join(outDir, 'batch-marked-last.jpg'), [...marked.entries.values()][count - 1] ?? Buffer.alloc(0));
  await page.getByRole('button', { name: 'Done' }).click();

  // And the same as WebP, where the browser writes it: its time and zip against the JPEG's.
  if (await writesWebp(page)) {
    await open();
    await exportTab(page, 'File');
    await page.getByRole('dialog').getByRole('radio', { name: /^WebP/ }).check();
    const webp = await optionsExport('Sharpened and marked WebP');
    expect(webp.entries.size).toBe(count);
    for (const [name, entry] of webp.entries) {
      expect(entry.subarray(8, 12).toString('latin1'), `${name} is a WebP`).toBe('WEBP');
      expect(webpFrameSize(webpChunks(entry)), `${name} opens at its size`).toEqual(fullSizes.get(name.replace(/\.webp$/i, '.jpg')));
    }
    const webpOpened = await opened(webp.entries);
    expect(webpOpened).toEqual(markedOpened);
    say(`The same as WebP, one zip: ${seconds(webp.time)} (${seconds(webp.time / count)} a photo) against ${seconds(marked.time)} as JPEG; the zip is ${mb(webp.zip)} against ${mb(marked.zip)} as JPEG; every file there and opens at its size.`);
    say(`JavaScript heap: ${mb(webp.heapBefore)} before, ${mb(webp.heapAfter)} after.`);
    writeFileSync(join(outDir, 'batch-marked-first.webp'), [...webp.entries.values()][0] ?? Buffer.alloc(0));
    await page.getByRole('button', { name: 'Done' }).click();
  } else say('This browser does not write WebP: no WebP export.');
  // The next sections start without the two options and as JPEG, as they did after the first: the dialog forgets the last export's choices.
  await page.evaluate(() => localStorage.removeItem('photonamous.exportSettings'));

  // Two: in a frame (a fixed size, a border, the film edge), to the library and a zip at once.
  await open();
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('checkbox', { name: /^Don’t enlarge/ }).uncheck();
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('checkbox', { name: /^Film edge/ }).check();
  await previewDrawn();
  await page.screenshot({ path: join(outDir, 'batch-4-framed.png') });
  await chooseExportDestination(page, 'both');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Framed');
  at = Date.now();
  coming = page.waitForEvent('download', { timeout: 40 * 60_000 });
  await startExport(page);
  file = await coming;
  const framedTime = Date.now() - at;
  bytes = await readFile(await file.path());
  entries = zipEntries(bytes);
  expect(entries.size).toBe(count);
  for (const [name, entry] of entries) expect(jpegSize(entry), name).toEqual({ width: 1080, height: 1350 });
  await expect(result).toHaveText(`Exported ${count} photos to Exports › Framed in your library, and downloaded as Framed.zip.`, { timeout: 60_000 });
  say(`Framed 1080 × 1350, to the library and one zip: ${seconds(framedTime)} (${seconds(framedTime / count)} a photo); the zip is ${mb(bytes.length)}.`);
  writeFileSync(join(outDir, 'batch-framed-first.jpg'), [...entries.values()][0] ?? Buffer.alloc(0));
  writeFileSync(join(outDir, 'batch-framed-last.jpg'), [...entries.values()][count - 1] ?? Buffer.alloc(0));
  await file.delete();
  await page.getByRole('button', { name: 'Done' }).click();

  // Three: stopped part way.
  await open();
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Stopped');
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await startExport(page);
  await expect.poll(async () => Number(await progress.getAttribute('aria-valuenow')), { timeout: 600_000 }).toBeGreaterThanOrEqual(3);
  at = Date.now();
  await page.getByRole('dialog').getByRole('button', { name: 'Stop export' }).click();
  await expect(result).toHaveText(/^Export stopped: \d+ of \d+ photos were saved/, { timeout: 120_000 });
  say(`Stopped part way: "${await result.textContent()}" ${seconds(Date.now() - at)} after the press; ${downloads} downloads.`);
  await page.screenshot({ path: join(outDir, 'batch-5-stopped.png') });
  expect(downloads).toBe(0);
  say(errors.length === 0 ? 'No page errors.' : `Page errors: ${errors.join(' | ')}`);
  writeFileSync(join(outDir, 'batch-report.md'), `${lines.join('\n')}\n`);
  expect(errors).toEqual([]);
});
