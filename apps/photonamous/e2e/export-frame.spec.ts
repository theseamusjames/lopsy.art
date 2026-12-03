import { mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from './test';
import { axeViolations } from './axe';
import { isChromium } from './gpu-args';
import { generatedJpeg, importFiles } from './library';
import { chooseExportDestination, exportButton, exportTab, startExport } from './export-dialog';
import { zipEntries, zipNames } from './zip-read';
import {
  cropped,
  decodeInPage,
  decodePng,
  decodeTiff,
  editHarnessRecipe,
  harnessExport,
  harnessPreview,
  markedByBrowser,
  openInHarness,
  regionDifference,
  regionStats,
  changedBox,
  type Decoded as Pixels,
} from './export-photo';

/**
 * The Export dialog's preview, fixed size, border and film edge, and the
 * ways an export leaves: a download, a zip, a zip written to a chosen
 * file, and to the library as well. Each framed export is checked against
 * the arithmetic (its size, where the photo lies, the colours round it),
 * against its preview, and the canvas-drawn file against the engine's own
 * 16-bit read of the same frame (`engine/tests/frame.rs` holds that read to
 * the CPU reference; here the frame drawn over the canvas is held to it).
 * Pictures of the dialog and the exports go to test-results/export-dialog/.
 */

const SHOTS = 'test-results/export-dialog';
test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }));

interface Decoded {
  readonly width: number;
  readonly height: number;
  /** RGBA, row by row. */
  readonly pixels: number[];
}

/** A test reads the files the app wrote: the app itself never decodes pixels in TypeScript. */
async function decode(page: Page, bytes: Buffer, type: string): Promise<Decoded> {
  return page.evaluate(
    async ({ data, type }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type }), { colorSpaceConversion: 'none' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      return { width: image.width, height: image.height, pixels: Array.from(image.data) };
    },
    { data: Array.from(bytes), type },
  );
}

function at(image: Decoded, x: number, y: number): [number, number, number] {
  const i = (y * image.width + x) * 4;
  return [image.pixels[i] ?? -1, image.pixels[i + 1] ?? -1, image.pixels[i + 2] ?? -1];
}

/** The largest and the mean difference between two pictures of one size, a channel at a time, and where the largest is. */
function difference(a: Decoded, b: Decoded): { max: number; mean: number; x: number; y: number } {
  expect({ width: a.width, height: a.height }).toEqual({ width: b.width, height: b.height });
  let max = 0;
  let sum = 0;
  let where = 0;
  for (let i = 0; i < a.pixels.length; i++) {
    if (i % 4 === 3) continue;
    const d = Math.abs((a.pixels[i] ?? 0) - (b.pixels[i] ?? 0));
    sum += d;
    if (d > max) {
      max = d;
      where = i;
    }
  }
  return { max, mean: sum / ((a.pixels.length / 4) * 3), x: (where / 4) % a.width, y: Math.floor(where / 4 / a.width) };
}

async function openLibrary(page: Page, photos: readonly { name: string; hue: number; width?: number; height?: number }[], query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  const files = [];
  for (const photo of photos) files.push({ name: photo.name, buffer: await generatedJpeg(page, photo.hue, photo.width ?? 480, photo.height ?? 320) });
  await importFiles(page, files);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(page.getByRole('gridcell')).toHaveCount(photos.length);
}

async function openExport(page: Page, count: number): Promise<void> {
  await page.getByRole('gridcell').first().click();
  if (count > 1) await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: new RegExp(`^Export ${count}`) }).click();
  await expect(page.getByRole('dialog', { name: new RegExp(`^Export ${count} photo`) })).toBeVisible();
}

/** Waits for the engine's drawing of the shown photo's file at `width × height`, and gives its bytes. */
async function previewAt(page: Page, width: number, height: number): Promise<Buffer> {
  const image = page.getByTestId('export-preview-image');
  await expect(image).toHaveAttribute('data-file-size', `${width}x${height}`, { timeout: 60_000 });
  await expect(page.locator('[data-pending="false"][aria-busy="false"]').filter({ has: image })).toBeVisible({ timeout: 60_000 });
  const bytes = await image.evaluate(async (img: HTMLImageElement) => Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())));
  return Buffer.from(bytes);
}

/** Starts a download export and gives the file's name and bytes. */
async function download(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const coming = page.waitForEvent('download', { timeout: 120_000 });
  await startExport(page);
  const file = await coming;
  const bytes = await readFile(await file.path());
  const name = file.suggestedFilename();
  await file.delete();
  return { name, bytes };
}

/** Fills a number by its name, which says its unit: "Width (px)", "Border width (%)". */
async function fill(page: Page, name: string, value: string): Promise<void> {
  await page.getByRole('spinbutton', { name, exact: true }).fill(value);
}

test('a fixed size: the photo fitted inside, on its background, as the preview shows it', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 40 }]);
  await openExport(page, 1);

  // Without a frame the preview is the photo and the file its size; the bar under the stage says so.
  await previewAt(page, 480, 320);
  await expect(page.getByTestId('export-count')).toHaveText('1 export');
  await expect(page.getByTestId('export-file-size')).toHaveText('480 × 320');
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  // The first shape, named by its shape and size.
  await expect(page.getByRole('combobox', { name: 'Shape' })).toHaveValue('portrait');
  await expect(page.getByRole('combobox', { name: 'Shape' }).locator('option')).toHaveText([
    'Square, 1080 × 1080',
    'Portrait 4:5, 1080 × 1350',
    'Story 9:16, 1080 × 1920',
    'Landscape 16:9, 1920 × 1080',
    'Your own size',
  ]);
  // A photo smaller than the size keeps its size: 480 × 320 in the middle of 1080 × 1350.
  await previewAt(page, 1080, 1350);
  await page.screenshot({ path: `${SHOTS}/fixed-size-portrait.png` });

  await fill(page, 'Width (px)', '300');
  await fill(page, 'Height (px)', '400');
  await expect(page.getByRole('combobox', { name: 'Shape' })).toHaveValue('custom');
  await page.getByRole('textbox', { name: 'Background: hex value' }).fill('#f4e8d0');
  const preview = await decode(page, await previewAt(page, 300, 400), 'image/jpeg');
  await page.screenshot({ path: `${SHOTS}/fixed-size-own.png` });

  await chooseExportDestination(page, 'download');
  const file = await download(page);
  await writeFile(`${SHOTS}/fixed-size-300x400.jpg`, file.bytes);
  expect(file.name).toBe('alpha.jpg');
  const exported = await decode(page, file.bytes, 'image/jpeg');
  expect({ width: exported.width, height: exported.height }).toEqual({ width: 300, height: 400 });
  // 480 × 320 fits 300 across at 300 × 200, from row 100: background above and below it, the photo between.
  const near = (pixel: number[], colour: number[], tolerance: number) => pixel.every((v, i) => Math.abs(v - (colour[i] ?? 0)) <= tolerance);
  // A JPEG rings within a block of an edge: the background is read a block away from the photo.
  for (const [x, y] of [[4, 4], [150, 50], [295, 84], [150, 316], [295, 395]] as const) {
    expect(near(at(exported, x, y), [0xf4, 0xe8, 0xd0], 3), `background at ${x}, ${y}: ${at(exported, x, y)}`).toBe(true);
  }
  for (const [x, y] of [[8, 112], [150, 200], [290, 288]] as const) {
    expect(near(at(exported, x, y), [0xf4, 0xe8, 0xd0], 24), `the photo at ${x}, ${y}: ${at(exported, x, y)}`).toBe(false);
  }
  // The preview is the same drawing at the same size: the two JPEGs differ only by their compression.
  const off = difference(preview, exported);
  expect(off.mean, `preview against export: ${JSON.stringify(off)}`).toBeLessThan(1);
  expect(off.max, `preview against export: ${JSON.stringify(off)}`).toBeLessThanOrEqual(12);
  await expect(page.getByTestId('export-result')).toHaveText('Exported 1 photo: downloaded.');
});

test('a border: its size, colour and corners, drawn over the canvas as the engine’s own read has it', async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 200 }]);
  await openExport(page, 1);
  await page.getByRole('radio', { name: /^PNG/ }).check();
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  // It starts as a share of the short edge: 4 % of 320 is 13 px a side.
  await previewAt(page, 506, 346);
  await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
  await fill(page, 'Border width (px)', '20');
  await page.getByRole('textbox', { name: 'Border colour: hex value' }).fill('#204060');
  await fill(page, 'Outer corner radius (px)', '14');
  await fill(page, 'Inner corner radius (px)', '9');
  await page.getByRole('textbox', { name: 'Behind the rounded corners: hex value' }).fill('#ff0000');
  const preview = await decode(page, await previewAt(page, 520, 360), 'image/jpeg');
  await page.screenshot({ path: `${SHOTS}/border.png` });
  await chooseExportDestination(page, 'download');

  // 16 bits at the original size is the engine's own picture, the frame drawn round its read.
  await exportTab(page, 'File');
  await page.getByRole('radio', { name: '16-bit', exact: true }).check();
  const deep = await download(page);
  await writeFile(`${SHOTS}/border-16bit.png`, deep.bytes);
  expect(deep.bytes.readUInt32BE(16)).toBe(520);
  expect(deep.bytes.readUInt32BE(20)).toBe(360);
  expect(deep.bytes[24]).toBe(16);
  await page.getByRole('button', { name: 'Done' }).click();

  // 8 bits is copied out of the canvas, the frame drawn over it.
  await page.getByRole('button', { name: /^Export 1/ }).click();
  await page.getByRole('radio', { name: /^PNG/ }).check();
  await page.getByRole('radio', { name: /^8-bit/ }).check();
  // The dialog opens as it was left? No: its choices are a preset's or the defaults, so they are made again.
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
  await fill(page, 'Border width (px)', '20');
  await page.getByRole('textbox', { name: 'Border colour: hex value' }).fill('#204060');
  await fill(page, 'Outer corner radius (px)', '14');
  await fill(page, 'Inner corner radius (px)', '9');
  await page.getByRole('textbox', { name: 'Behind the rounded corners: hex value' }).fill('#ff0000');
  await previewAt(page, 520, 360);
  await chooseExportDestination(page, 'download');
  const flat = await download(page);
  await writeFile(`${SHOTS}/border-8bit.png`, flat.bytes);
  expect(flat.bytes[24]).toBe(8);

  const eight = await decode(page, flat.bytes, 'image/png');
  const sixteen = await decode(page, deep.bytes, 'image/png');
  expect({ width: eight.width, height: eight.height }).toEqual({ width: 520, height: 360 });
  // The border's colour, exactly: nothing dithers or compresses it.
  for (const [x, y] of [[260, 4], [4, 180], [515, 180], [260, 355], [260, 19], [19, 180]] as const) {
    expect(at(eight, x, y), `the border at ${x}, ${y}`).toEqual([0x20, 0x40, 0x60]);
  }
  // Outside the border's rounded corners, the colour behind them; inside the photo's rounded corners, the border.
  for (const [x, y] of [[0, 0], [519, 0], [0, 359], [519, 359], [2, 2]] as const) expect(at(eight, x, y), `behind the corner at ${x}, ${y}`).toEqual([255, 0, 0]);
  for (const [x, y] of [[20, 20], [499, 20], [20, 339], [499, 339], [21, 21]] as const) expect(at(eight, x, y), `the photo’s corner at ${x}, ${y}`).toEqual([0x20, 0x40, 0x60]);
  // The photo's own pixels begin at the border's inner edge.
  expect(at(eight, 20, 180)).not.toEqual([0x20, 0x40, 0x60]);
  expect(at(eight, 260, 20)).not.toEqual([0x20, 0x40, 0x60]);

  // The canvas's drawing and the engine's read are one picture: a step of rounding and of the screen's dither apart.
  const off = difference(eight, sixteen);
  expect(off.max, `canvas against read: ${JSON.stringify(off)}`).toBeLessThanOrEqual(2);
  expect(off.mean).toBeLessThan(0.6);
  // And the preview was that picture.
  const shown = difference(preview, eight);
  expect(shown.mean, `preview against export: ${JSON.stringify(shown)}`).toBeLessThan(1.5);
});

test('a film edge is the same over the canvas, in the engine’s read and in the preview', async ({ page }) => {
  test.setTimeout(240_000);
  // Larger, so the edge's softness and wander are more than a pixel.
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 30, width: 1200, height: 800 }]);
  await page.getByRole('gridcell').first().click();
  const exportWith = async (depth: RegExp | string): Promise<{ file: Buffer; preview: Buffer }> => {
    await page.getByRole('button', { name: /^Export 1/ }).click();
    await page.getByRole('radio', { name: /^PNG/ }).check();
    await page.getByRole('radio', { name: depth, exact: typeof depth === 'string' }).check();
    await exportTab(page, 'Border');
    await page.getByRole('checkbox', { name: 'Add a border' }).check();
    await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
    await fill(page, 'Border width (px)', '50');
    await page.getByRole('checkbox', { name: /^Film edge/ }).check();
    // The border becomes the film: dark, unless a colour had been chosen.
    await expect(page.getByRole('textbox', { name: 'Border colour: hex value' })).toHaveValue('#0b0b0c');
    const preview = await previewAt(page, 1300, 900);
    await chooseExportDestination(page, 'download');
    const { bytes } = await download(page);
    await page.screenshot({ path: `${SHOTS}/film-edge.png` });
    await page.getByRole('button', { name: 'Done' }).click();
    return { file: bytes, preview };
  };
  const deep = await exportWith('16-bit');
  const flat = await exportWith(/^8-bit/);
  await writeFile(`${SHOTS}/film-edge-8bit.png`, flat.file);
  const eight = await decode(page, flat.file, 'image/png');
  const sixteen = await decode(page, deep.file, 'image/png');
  // An edge mirrored or moved by a pixel would differ by tens of steps along it.
  const off = difference(eight, sixteen);
  expect(off.max, `canvas against read: ${JSON.stringify(off)}`).toBeLessThanOrEqual(4);
  expect(off.mean).toBeLessThan(0.6);
  // Unticked again, the colour goes back.
  await page.getByRole('button', { name: /^Export 1/ }).click();
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('checkbox', { name: /^Film edge/ }).check();
  await page.getByRole('checkbox', { name: /^Film edge/ }).uncheck();
  await expect(page.getByRole('textbox', { name: 'Border colour: hex value' })).toHaveValue('#ffffff');
  // The preview (smaller, a JPEG) shows the same edge: the file reduced to its size is close to it everywhere.
  const preview = await decode(page, flat.preview, 'image/jpeg');
  expect(preview.width).toBe(1200);
  const reduced = await page.evaluate(
    async ({ data, width, height }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: 'image/png' }), { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const image = ctx.getImageData(0, 0, width, height);
      return { width, height, pixels: Array.from(image.data) };
    },
    { data: Array.from(flat.file), width: preview.width, height: preview.height },
  );
  const shown = difference(preview, reduced);
  expect(shown.mean, `preview against the export reduced: ${JSON.stringify(shown)}`).toBeLessThan(2);
});

test('several photos: thumbnails choose the one shown, and all leave as a zip, as files, or to the library too', async ({ page }) => {
  test.setTimeout(300_000);
  await openLibrary(page, [
    { name: 'alpha.jpg', hue: 40 },
    { name: 'beta.jpg', hue: 200, width: 320, height: 480 },
    { name: 'gamma.jpg', hue: 300 },
  ]);
  await openExport(page, 3);
  // The thumbnails lie along the foot of the stage; the bar under it says how many files, and the sizes they will be.
  const strip = page.getByRole('radiogroup', { name: 'Photo to preview. All 3 are exported.' });
  await expect(strip.getByRole('radio')).toHaveCount(3);
  await expect(page.getByTestId('export-count')).toHaveText('3 exports');
  const names = await strip.getByRole('radio').evaluateAll((radios) => radios.map((r) => r.getAttribute('aria-label') ?? ''));
  expect([...names].sort()).toEqual(['alpha.jpg', 'beta.jpg', 'gamma.jpg']);
  // The sizes follow the photos' order, which is the strip's: each size once.
  const sizeOf = (name: string) => (name === 'beta.jpg' ? '320 × 480' : '480 × 320');
  await expect(page.getByTestId('export-file-size')).toHaveText([...new Set(names.map(sizeOf))].join(' | '));
  await expect(strip.getByRole('radio').first()).toBeChecked();

  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('combobox', { name: 'Shape' }).selectOption('square');
  await fill(page, 'Width (px)', '200');
  await fill(page, 'Height (px)', '200');
  await previewAt(page, 200, 200);
  await expect(page.getByTestId('export-preview-image')).toHaveAttribute('alt', `Preview of ${names[0]}`);
  // The arrows move through the strip, and the preview follows.
  await strip.getByRole('radio').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(strip.getByRole('radio').nth(1)).toBeChecked();
  await expect(page.getByTestId('export-preview-image')).toHaveAttribute('alt', `Preview of ${names[1]}`);
  await previewAt(page, 200, 200);
  await strip.getByRole('radio').nth(2).click();
  await expect(strip.getByRole('radio').nth(2)).toBeChecked();
  await expect(page.getByTestId('export-file-size')).toHaveText('200 × 200');
  await previewAt(page, 200, 200);
  await page.screenshot({ path: `${SHOTS}/several-photos.png` });

  // The dialog says where the export goes, and the button's menu changes it.
  await expect(exportButton(page)).toHaveText('Save to your library');
  await exportTab(page, 'Save to');
  await expect(page.getByTestId('export-destination')).toContainText('The Exports folder in your library.');
  await chooseExportDestination(page, 'download');
  await expect(exportButton(page)).toHaveText('Download only');
  await expect(page.getByRole('checkbox', { name: /^Download as one zip/ })).toBeChecked();
  await page.getByRole('textbox', { name: 'Zip name' }).fill('Squares');
  const zip = await download(page);
  expect(zip.name).toBe('Squares.zip');
  expect(zipNames(zip.bytes).sort()).toEqual(['alpha.jpg', 'beta.jpg', 'gamma.jpg']);
  // Every photo is in its frame, the upright one too.
  for (const [name, bytes] of zipEntries(zip.bytes)) {
    const image = await decode(page, bytes, 'image/jpeg');
    expect({ name, width: image.width, height: image.height }).toEqual({ name, width: 200, height: 200 });
    const white = name === 'beta.jpg' ? at(image, 10, 100) : at(image, 100, 10);
    expect(white.every((v) => v >= 250), `${name}: background ${white}`).toBe(true);
  }
  await expect(page.getByTestId('export-result')).toHaveText('Exported 3 photos: downloaded as Squares.zip.');
  await page.getByRole('button', { name: 'Done' }).click();

  // Next time the dialog opens on what was chosen last. As separate files: three downloads.
  await page.getByRole('button', { name: /^Export 3/ }).click();
  await expect(exportButton(page)).toHaveText('Download only');
  await exportTab(page, 'Save to');
  await page.getByRole('checkbox', { name: /^Download as one zip/ }).uncheck();
  const got: string[] = [];
  page.on('download', (file) => got.push(file.suggestedFilename()));
  await startExport(page);
  await expect(page.getByTestId('export-result')).toHaveText('Exported 3 photos: downloaded as separate files.', { timeout: 120_000 });
  await expect.poll(() => [...got].sort()).toEqual(['alpha.jpg', 'beta.jpg', 'gamma.jpg']);
  page.removeAllListeners('download');
  await page.getByRole('button', { name: 'Done' }).click();

  // Both: into the library's Exports folder, and a zip.
  await page.getByRole('button', { name: /^Export 3/ }).click();
  await chooseExportDestination(page, 'both');
  await expect(exportButton(page)).toHaveText('Save and download');
  // The dialog opened on the last export's choices, separate files among them.
  await exportTab(page, 'Save to');
  await expect(page.getByRole('checkbox', { name: /^Download as one zip/ })).not.toBeChecked();
  await page.getByRole('checkbox', { name: /^Download as one zip/ }).check();
  await page.getByRole('textbox', { name: 'Folder and zip name' }).fill('Both ways');
  const both = await download(page);
  expect(both.name).toBe('Both ways.zip');
  expect(zipNames(both.bytes)).toHaveLength(3);
  await expect(page.getByTestId('export-result')).toHaveText('Exported 3 photos to Exports › Both ways in your library, and downloaded as Both ways.zip.');
  // The files are in the library's storage too.
  const stored = await page.evaluate(async () => {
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
  expect(stored.filter((path) => /Both ways\/(alpha|beta|gamma)\.jpg$/.test(path))).toHaveLength(3);
});

test('a large zip is written to a file the person chooses, photo by photo; closing the browser’s dialog starts nothing', async ({ page }) => {
  test.skip(!isChromium, 'only Chromium lets a page write to a file the person chooses (showSaveFilePicker)');
  test.setTimeout(180_000);
  // The browser's own dialog cannot be driven: it is stood in for by one that opens a file in the page's private file system.
  await page.addInitScript(() => {
    Reflect.set(window, 'showSaveFilePicker', async (options: { suggestedName: string }) => {
      if (Reflect.get(window, '__closeThePicker') === true) throw new DOMException('The user aborted a request.', 'AbortError');
      const root = await navigator.storage.getDirectory();
      Reflect.set(window, '__pickedName', options.suggestedName);
      return root.getFileHandle('picked.zip', { create: true });
    });
  });
  // A development build's threshold: every zip counts as large.
  await openLibrary(page, [
    { name: 'alpha.jpg', hue: 40 },
    { name: 'beta.jpg', hue: 200 },
  ], '?zip-to-file-at=0');
  await openExport(page, 2);
  await chooseExportDestination(page, 'download');
  await exportTab(page, 'Save to');
  await page.getByRole('textbox', { name: 'Zip name' }).fill('Chosen');
  await expect(page.getByTestId('export-zip-to-file')).toHaveText(/the browser will ask where to save the zip/);

  await page.evaluate(() => Reflect.set(window, '__closeThePicker', true));
  await startExport(page);
  await expect(exportButton(page)).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Export progress' })).toHaveCount(0);

  await page.evaluate(() => Reflect.set(window, '__closeThePicker', false));
  let downloads = 0;
  page.on('download', () => downloads++);
  await startExport(page);
  await expect(page.getByTestId('export-result')).toHaveText('Exported 2 photos: downloaded as picked.zip.', { timeout: 120_000 });
  expect(await page.evaluate(() => Reflect.get(window, '__pickedName'))).toBe('Chosen.zip');
  const bytes = Buffer.from(
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const file = await (await root.getFileHandle('picked.zip')).getFile();
      return Array.from(new Uint8Array(await file.arrayBuffer()));
    }),
  );
  expect(zipNames(bytes).sort()).toEqual(['alpha.jpg', 'beta.jpg']);
  // Nothing was handed to the browser's downloads as well.
  expect(downloads).toBe(0);
});

test('a preset keeps the fixed size and border; a TIFF keeps the border and its own size', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 120 }]);
  await openExport(page, 1);
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await page.getByRole('combobox', { name: 'Shape' }).selectOption('square');
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await fill(page, 'Border width (%)', '6');
  await page.getByRole('textbox', { name: 'Border colour: hex value' }).fill('#112233');
  await page.getByRole('button', { name: 'Save these settings as a preset' }).click();
  await page.getByRole('textbox', { name: 'Preset name' }).fill('Square, bordered');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: /^Export 1/ }).click();
  await exportTab(page, 'Size');
  await expect(page.getByRole('combobox', { name: 'Size' })).toHaveValue('original');
  await exportTab(page, 'Border');
  await expect(page.getByRole('checkbox', { name: 'Add a border' })).not.toBeChecked();
  await page.getByRole('combobox', { name: 'Export preset' }).selectOption({ label: 'Square, bordered' });
  await exportTab(page, 'Size');
  await expect(page.getByRole('combobox', { name: 'Size' })).toHaveValue('fixed');
  await expect(page.getByRole('combobox', { name: 'Shape' })).toHaveValue('square');
  await exportTab(page, 'Border');
  await expect(page.getByRole('checkbox', { name: 'Add a border' })).toBeChecked();
  await expect(page.getByRole('spinbutton', { name: 'Border width (%)' })).toHaveValue('6');
  await expect(page.getByRole('textbox', { name: 'Border colour: hex value' })).toHaveValue('#112233');
  await previewAt(page, 1080, 1080);

  // A TIFF is always the photo's full size: the fixed size goes, the border stays, and the dialog says so.
  await exportTab(page, 'File');
  const tiff = page.getByRole('radio', { name: /^TIFF/ });
  if ((await tiff.count()) > 0) {
    await tiff.check();
    await exportTab(page, 'Size');
    await expect(page.getByRole('combobox', { name: 'Size' })).toBeDisabled();
    await expect(page.getByRole('combobox', { name: 'Size' })).toHaveValue('original');
    await expect(page.getByText('TIFF is always the full size.', { exact: false })).toBeVisible();
    await exportTab(page, 'Border');
    await expect(page.getByText('A TIFF takes a border round the photo at its full size.')).toBeVisible();
    // 6 % of 320 is 19 px a side.
    await previewAt(page, 518, 358);
    await chooseExportDestination(page, 'download');
    const file = await download(page);
    expect(file.name).toBe('alpha.tif');
    // A little-endian TIFF: its first directory's ImageWidth (256) and ImageLength (257).
    const ifd = file.bytes.readUInt32LE(4);
    const entries = file.bytes.readUInt16LE(ifd);
    const tag = (wanted: number): number | null => {
      for (let i = 0; i < entries; i++) {
        const entry = ifd + 2 + i * 12;
        if (file.bytes.readUInt16LE(entry) === wanted) return file.bytes.readUInt16LE(entry + 2) === 3 ? file.bytes.readUInt16LE(entry + 8) : file.bytes.readUInt32LE(entry + 8);
      }
      return null;
    };
    expect([tag(256), tag(257)]).toEqual([518, 358]);
  }
});

test('an HDR file takes a fixed size and a border', async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 60 }]);
  await openExport(page, 1);
  const hdrJpeg = page.getByRole('radio', { name: 'HDR JPEG (gain map)' });
  test.skip((await hdrJpeg.count()) === 0, 'this GPU renders in 8 bits: no HDR files');
  await hdrJpeg.check();
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await fill(page, 'Width (px)', '360');
  await fill(page, 'Height (px)', '360');
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
  await fill(page, 'Border width (px)', '10');
  await page.getByRole('textbox', { name: 'Border colour: hex value' }).fill('#000000');
  // HDR files are never enlarged, and the dialog offers no way to ask.
  await exportTab(page, 'Size');
  await expect(page.getByRole('checkbox', { name: /^Don’t enlarge/ })).toHaveCount(0);
  await previewAt(page, 360, 360);
  await chooseExportDestination(page, 'download');
  const jpeg = await download(page);
  const base = await decode(page, jpeg.bytes, 'image/jpeg');
  // The base picture is the framed file: 340 × 227 of photo, 10 of black round it, white outside.
  expect({ width: base.width, height: base.height }).toEqual({ width: 360, height: 360 });
  expect(at(base, 180, 20).every((v) => v >= 250)).toBe(true);
  expect(at(base, 180, 61).every((v) => v <= 6)).toBe(true);
  expect(at(base, 180, 180).some((v) => v > 20)).toBe(true);
  // A gain map follows the base picture (an MPF index in the first APP2).
  expect(jpeg.bytes.includes(Buffer.from('MPF\0'))).toBe(true);
  await page.getByRole('button', { name: 'Done' }).click();

  // The dialog opens on the last export's choices: the fixed size and the border are still set.
  await page.getByRole('button', { name: /^Export 1/ }).click();
  await expect(page.getByRole('radio', { name: 'HDR JPEG (gain map)' })).toBeChecked();
  await exportTab(page, 'Size');
  await expect(page.getByRole('combobox', { name: 'Size' })).toHaveValue('fixed');
  await exportTab(page, 'Border');
  await expect(page.getByRole('checkbox', { name: 'Add a border' })).toBeChecked();
  await exportTab(page, 'File');
  await page.getByRole('radio', { name: 'HDR PNG (16-bit, PQ)' }).check();
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('original');
  await exportTab(page, 'Border');
  await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
  await fill(page, 'Border width (px)', '10');
  await previewAt(page, 500, 340);
  await chooseExportDestination(page, 'download');
  const png = await download(page);
  expect([png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20), png.bytes[24]]).toEqual([500, 340, 16]);
});

test('what stops an export, or needs a look, is said whichever tab is open; the defaults are a press away', async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page, [{ name: 'alpha.jpg', hue: 40 }]);
  await openExport(page, 1);
  const dialog = page.getByRole('dialog', { name: 'Export 1 photo' });
  await expect(dialog.getByRole('button', { name: 'Start from the defaults' })).toHaveCount(0);

  // A border too wide for a fixed size stops the export: the size is chosen in one tab, the border in another.
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('combobox', { name: 'Measured in' }).selectOption('px');
  await fill(page, 'Border width (px)', '600');
  await exportTab(page, 'Size');
  // Said by the button, marked on the tab that fixes it, told to a screen reader, and the stage shows no picture but says why.
  await expect(dialog.getByRole('tab', { name: /Border.*cannot be exported yet/ })).toBeVisible();
  await expect(dialog.getByRole('status').filter({ hasText: 'Can’t export yet: see Border.' })).toHaveCount(1);
  await expect(page.getByTestId('export-preview-image')).toHaveCount(0);
  await expect(dialog.getByText('The border leaves no room for the photo at this size. There is nothing to show until then: see Border.')).toBeVisible();
  await expect(exportButton(page)).toHaveAttribute('aria-disabled', 'true');
  // A press on the button, off as it is, goes to the tab and puts focus on the sentence that says why.
  await exportButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('tab', { name: /^Border/ })).toHaveAttribute('aria-selected', 'true');
  const why = dialog.getByRole('alert').filter({ hasText: 'The border leaves no room for the photo at this size.' });
  await expect(why).toBeFocused();
  await expect(page.getByRole('progressbar', { name: 'Export progress' })).toHaveCount(0);
  // The link beside the button does the same.
  await exportTab(page, 'File');
  await dialog.getByRole('button', { name: 'Can’t export yet: see Border' }).click();
  await expect(dialog.getByRole('tab', { name: /^Border/ })).toHaveAttribute('aria-selected', 'true');
  await expect(why).toBeFocused();
  await fill(page, 'Border width (px)', '20');
  await expect(dialog.getByRole('button', { name: /^Can’t export yet/ })).toHaveCount(0);
  await previewAt(page, 1080, 1350);

  // A colour space the file cannot hold at this size is not offered at all: a PNG at a fixed size is written in 8 bits,
  // so Rec. 2020 and ProPhoto are not; Adobe RGB (1998) compatible is an 8-bit print space.
  await exportTab(page, 'File');
  await page.getByRole('radio', { name: /^PNG/ }).check();
  await expect(page.getByRole('combobox', { name: 'Colours' }).locator('option')).toHaveText([/^sRGB/, /^Display P3/, /^Adobe RGB/]);
  await page.getByRole('radio', { name: /^JPEG/ }).check();

  // A location that will be kept is said the same way, without stopping anything.
  await exportTab(page, 'Details');
  await page.getByRole('checkbox', { name: 'Remove location' }).uncheck();
  await exportTab(page, 'File');
  await expect(dialog.getByRole('tab', { name: /Details.*location will be kept/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Location will be kept: see Details' })).toBeVisible();
  await expect(exportButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  await chooseExportDestination(page, 'download');
  await download(page);

  // New export goes back to the choices, focus on the button that starts one.
  await dialog.getByRole('button', { name: 'New export' }).click();
  await expect(exportButton(page)).toBeFocused();
  await expect(page.getByRole('progressbar', { name: 'Export progress' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // The dialog opens on the last export's choices, and says so, but never on keeping the location.
  await page.getByRole('button', { name: /^Export 1/ }).click();
  await expect(page.getByTestId('export-from-last')).toHaveText('These are your last export’s choices.');
  await exportTab(page, 'Border');
  await expect(page.getByRole('checkbox', { name: 'Add a border' })).toBeChecked();
  await exportTab(page, 'Size');
  await expect(page.getByRole('combobox', { name: 'Size' })).toHaveValue('fixed');
  await exportTab(page, 'Details');
  await expect(page.getByRole('checkbox', { name: 'Remove location' })).toBeChecked();
  await expect(dialog.getByRole('button', { name: /^Location will be kept/ })).toHaveCount(0);
  // And one press goes back to where a first export starts.
  await dialog.getByRole('button', { name: 'Start from the defaults' }).click();
  await expect(dialog.getByRole('button', { name: 'Start from the defaults' })).toHaveCount(0);
  await exportTab(page, 'File');
  await expect(page.getByRole('radio', { name: /^JPEG/ })).toBeChecked();
  await exportTab(page, 'Size');
  await expect(page.getByRole('combobox', { name: 'Size' })).toHaveValue('original');
  await exportTab(page, 'Border');
  await expect(page.getByRole('checkbox', { name: 'Add a border' })).not.toBeChecked();
  await previewAt(page, 480, 320);
});

test('the dialog passes axe, works from the keyboard, and gives focus back', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibrary(page, [
    { name: 'alpha.jpg', hue: 40 },
    { name: 'beta.jpg', hue: 200 },
  ]);
  await page.getByRole('gridcell').first().click();
  await page.keyboard.press('ControlOrMeta+a');
  const opener = page.getByRole('button', { name: /^Export 2/ });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Export 2 photos' });
  await expect(dialog).toBeVisible();
  // Its choices are tabs, one Tab stop, moved through with the arrows; each tab's choices are under headings.
  const tabs = dialog.getByRole('tablist', { name: 'Export choices' }).getByRole('tab');
  await expect(tabs).toHaveText(['File', 'Size', 'Border', 'Watermark', 'Details', 'Save to']);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('heading', { level: 3 })).toHaveText(['File type']);
  await tabs.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('tabpanel', { name: 'Size' }).getByRole('heading', { level: 3 })).toHaveText(['Size']);
  await page.keyboard.press('End');
  await expect(dialog.getByRole('tabpanel', { name: 'Save to' }).getByRole('heading', { level: 3 })).toHaveText(['Save to', 'File names']);
  await page.keyboard.press('Home');

  const check = async (state: string) => {
    const found = await axeViolations(page);
    expect(found.map((v) => `${state}: ${v.id} ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
  };
  await check('as it opens');
  await exportTab(page, 'Size');
  await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
  await exportTab(page, 'Border');
  await page.getByRole('checkbox', { name: 'Add a border' }).check();
  await page.getByRole('checkbox', { name: /^Film edge/ }).check();
  await previewAt(page, 1080, 1350);
  await check('a fixed size, a border and a film edge');

  // A colour by keyboard: its value is text, taken on Enter; what is not a colour is marked and not taken.
  await exportTab(page, 'Size');
  const hex = page.getByRole('textbox', { name: 'Background: hex value' });
  await hex.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('zzz');
  await expect(hex).toHaveAttribute('aria-invalid', 'true');
  await check('a colour that is not one');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('abc');
  await page.keyboard.press('Enter');
  await expect(hex).toHaveValue('#aabbcc');
  await expect(dialog).toBeVisible();
  // The swatches are buttons that say what they are and which is chosen.
  await dialog.getByRole('button', { name: 'Background: White' }).press('Space');
  await expect(hex).toHaveValue('#ffffff');
  await expect(dialog.getByRole('button', { name: 'Background: White' })).toHaveAttribute('aria-pressed', 'true');

  // A number out of range is said to be, and the last good one stays in force.
  await fill(page, 'Height (px)', '5');
  await expect(page.getByRole('spinbutton', { name: 'Height (px)' })).toHaveAttribute('aria-invalid', 'true');
  await fill(page, 'Height (px)', '1350');

  // The button's menu, by keyboard: it opens upward, the arrows move, Enter chooses, Escape closes it and not the dialog.
  const menuButton = dialog.getByRole('button', { name: 'Where the export goes' });
  await menuButton.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu', { name: 'Where the export goes' })).toBeVisible();
  await check('the menu of where it goes');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(menuButton).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(exportButton(page)).toHaveText('Save and download');

  // Tab stays in the dialog.
  for (let i = 0; i < 60; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null)).toBe(true);

  // The export's end is said in the dialog's status, and Done takes focus when Export leaves.
  await exportButton(page).focus();
  const coming = page.waitForEvent('download', { timeout: 120_000 });
  await page.keyboard.press('Enter');
  await (await coming).delete();
  await expect(dialog.getByRole('status').filter({ hasText: /^Export finished\. Exported 2 photos to/ })).toHaveCount(1, { timeout: 120_000 });
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused();
  await check('finished');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

for (const phone of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test.describe(`on a phone, ${phone.width} × ${phone.height}`, () => {
    test.use({ viewport: phone });

    test('the preview is above the choices and nothing is cut off', async ({ page }) => {
      test.setTimeout(180_000);
      await page.goto('/');
      await page.getByRole('button', { name: /This browser/ }).click();
      await expect(page.getByText('Your library is empty')).toBeVisible();
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('menuitem', { name: /Choose photos/ }).click();
      await (await chooser).setFiles([
        { name: 'alpha.jpg', mimeType: 'image/jpeg', buffer: await generatedJpeg(page, 40, 480, 320) },
        { name: 'beta.jpg', mimeType: 'image/jpeg', buffer: await generatedJpeg(page, 200, 480, 320) },
      ]);
      await page.getByRole('button', { name: /^Import 2 photo/ }).click();
      await expect(page.getByRole('gridcell')).toHaveCount(2, { timeout: 60_000 });
      await page.getByRole('gridcell').first().click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.getByRole('button', { name: 'Menu', exact: true }).click();
      await page.getByRole('menuitem', { name: /^Export/ }).click();
      const dialog = page.getByRole('dialog', { name: 'Export 2 photos' });
      await expect(dialog).toBeVisible();
      await exportTab(page, 'Size');
      await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
      await exportTab(page, 'Border');
      await page.getByRole('checkbox', { name: 'Add a border' }).check();
      await previewAt(page, 1080, 1350);

      // Nothing is wider than the window, and no control sticks out of it.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const cutOff = await dialog.evaluate((root) => {
        const out: string[] = [];
        for (const el of Array.from(root.querySelectorAll('button, input, select, textarea'))) {
          const r = el.getBoundingClientRect();
          if (r.width <= 1 || r.height <= 1) continue;
          if (r.right > window.innerWidth + 1 || r.left < -1) out.push(el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName);
        }
        return out;
      });
      expect(cutOff).toEqual([]);
      // The preview comes first, then the choices under it.
      const preview = await page.getByTestId('export-preview-image').boundingBox();
      await exportTab(page, 'Size');
      const size = await page.getByRole('combobox', { name: 'Size' }).boundingBox();
      expect(preview && size && preview.y + preview.height <= size.y).toBe(true);
      // The button that starts it is in reach without scrolling.
      await expect(exportButton(page)).toBeInViewport();
      await page.getByTestId('export-preview-image').scrollIntoViewIfNeeded();
      await page.getByRole('heading', { name: 'Export 2 photos' }).scrollIntoViewIfNeeded();
      await expect(exportButton(page)).toBeInViewport();
      await page.screenshot({ path: `${SHOTS}/phone-${phone.width}x${phone.height}.png` });
      const found = await axeViolations(page);
      expect(found.map((v) => `${v.id} ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
      await exportButton(page).scrollIntoViewIfNeeded();
      await page.getByRole('combobox', { name: 'Shape' }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/phone-${phone.width}x${phone.height}-choices.png` });
    });
  });
}

// ---- the export's photo: output sharpening and a watermark ------------------

/**
 * Output sharpening and a watermark are drawn by the engine on the photo at
 * its exported size, before the frame, on every way out (engine/CLAUDE.md,
 * "The export's photo"). These tests make exports through the Edit
 * harness's export renderer, the app's export path, and hold them to three
 * things: the canvas's drawing (an 8-bit PNG) is the engine's own read (the
 * 16-bit PNG) within its dither; the mark is the app's mark canvas laid over
 * the unmarked export by the browser at its opacity (so it is where the
 * layout says, upright, unmirrored, with no fringe), and nothing outside it
 * changes; and the preview is the export.
 */
test.describe('the export’s photo', () => {
  test.setTimeout(300_000);

  const MARK = { enabled: true, text: 'Fg 2026 Rq', font: 'inter', size: 8, opacity: 0.7, color: 'white', place: 'bottom-right', margin: 3 };
  const SHARPEN = { for: 'matte', amount: 'high' };
  const PNG8 = { format: 'png', pngDepth: 8, metadata: 'none' };
  const PNG16 = { format: 'png', pngDepth: 16, metadata: 'none' };
  const JPEG = { format: 'jpeg', quality: 0.95, metadata: 'none' };
  const FIXED: Record<string, unknown> = {
    canvas: { width: 800, height: 800 },
    background: '#f4e8d0',
    border: { size: 20, unit: 'px', color: '#204060', outerRadius: 0, innerRadius: 0, filmEdge: false },
  };
  /** 900 × 600 in an 800 × 800 file less a 20 px border: 760 × 507, at (20, 146). */
  const FIXED_PHOTO = { x: 20, y: 146, width: 760, height: 507 };

  /** A picture for the pass: white at the top left, a dark gradient elsewhere, and fine lines for the sharpening to find. */
  async function picture(page: Page, width = 900, height = 600): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
    const bytes = await page.evaluate(
      async ({ width, height }) => {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        const g = ctx.createLinearGradient(0, 0, width, 0);
        g.addColorStop(0, '#202830');
        g.addColorStop(1, '#605040');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width / 2, height / 2);
        ctx.strokeStyle = '#a0a0a0';
        ctx.lineWidth = 1;
        for (let x = width / 2 + 0.5; x < width; x += 6) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, height / 2);
          ctx.stroke();
        }
        for (let y = height / 2 + 0.5; y < height; y += 9) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        }
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      },
      { width, height },
    );
    return { name: 'pass.png', mimeType: 'image/png', buffer: Buffer.from(bytes) };
  }

  test('a watermark, sharpening and both: the canvas’s drawing is the engine’s read, and the mark is the layout’s, upright and clean', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, await picture(page));
    const photo = { width: 900, height: 600 };
    const none = await harnessExport(page, PNG8);
    const decoded = async (bytes: Buffer) => decodeInPage(page, bytes);

    // The canvas's drawing (8 bits) against the engine's read (16 bits) of the same settings.
    const canvasAndRead = async (extra: Record<string, unknown>, label: string) => {
      const eight = await harnessExport(page, { ...PNG8, ...extra });
      const sixteen = await harnessExport(page, { ...PNG16, ...extra });
      const d = regionDifference(await decoded(eight), await decoded(sixteen), null);
      console.log(`${label}, canvas against read: ${JSON.stringify(d.outside)}`);
      expect.soft(d.outside.max, `${label}: canvas against read`).toBeLessThanOrEqual(2);
      expect.soft(d.outside.mean, `${label}: canvas against read`).toBeLessThan(0.6);
      return eight;
    };

    // A watermark alone: the browser's own drawing of the mark over the unmarked file, and nothing else changed.
    const marked = await canvasAndRead({ watermark: MARK }, 'watermark');
    const expected = await markedByBrowser(page, none, photo, MARK);
    // Bottom right, 3 % of 600 (18 px) in from the edges.
    expect(expected.rect.x + expected.rect.width).toBe(900 - 18);
    expect(expected.rect.y + expected.rect.height).toBe(600 - 18);
    const mark = regionDifference(await decoded(marked), expected.image, expected.rect);
    console.log(`watermark against the browser’s: ${JSON.stringify(mark)}`);
    expect(mark.outside.count, 'outside the mark nothing changes').toBe(0);
    expect(mark.inside.max, 'the mark is the browser’s drawing of it').toBeLessThanOrEqual(2);
    const changed = regionDifference(await decoded(marked), await decoded(none), expected.rect);
    expect(changed.inside.count, 'the mark shows').toBeGreaterThan(500);

    // White text on white stays white: no dark fringe round the glyphs.
    const onWhite = { ...MARK, place: 'top-left' };
    const white = await decoded(await harnessExport(page, { ...PNG8, watermark: onWhite }));
    const whiteRect = (await markedByBrowser(page, none, photo, onWhite)).rect;
    expect(whiteRect.x + whiteRect.width).toBeLessThan(450);
    expect(regionStats(white, whiteRect).mean.every((v) => v >= 254.5), 'white on white').toBe(true);
    expect(regionStats(white, whiteRect).spread).toBeLessThanOrEqual(1);

    // Sharpening alone changes the picture, the same on the canvas and in the read.
    const sharp = await canvasAndRead({ sharpen: SHARPEN }, 'sharpening');
    const sharpened = regionDifference(await decoded(sharp), await decoded(none), null);
    console.log(`sharpening against none: ${JSON.stringify(sharpened.outside)}`);
    expect(sharpened.outside.mean).toBeGreaterThan(0.3);

    // Both: the sharpened picture, the mark over it.
    const both = await canvasAndRead({ sharpen: SHARPEN, watermark: MARK }, 'both');
    const overSharp = await markedByBrowser(page, sharp, photo, MARK);
    const d = regionDifference(await decoded(both), overSharp.image, overSharp.rect);
    console.log(`both against the browser’s mark over the sharpened: ${JSON.stringify(d)}`);
    expect(d.outside.count).toBe(0);
    expect(d.inside.max).toBeLessThanOrEqual(2);

    // A JPEG at another size takes the mark laid out for that size.
    const smaller = { ...JPEG, size: { mode: 'long', px: 600 } };
    const plainJpeg = await harnessExport(page, smaller);
    const markedJpeg = await decoded(await harnessExport(page, { ...smaller, watermark: MARK }));
    const overJpeg = await markedByBrowser(page, plainJpeg, { width: 600, height: 400 }, MARK);
    const j = regionDifference(markedJpeg, overJpeg.image, overJpeg.rect, 8);
    console.log(`a JPEG at 600 against the browser’s mark: ${JSON.stringify(j)}`);
    expect(j.inside.mean).toBeLessThan(2);
    expect(j.outside.max).toBeLessThanOrEqual(4);
  });

  test('in a frame: the border and background are the frame’s, and the photo’s rectangle is the unframed export at that size', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, await picture(page));
    const photoOptions = { sharpen: SHARPEN, watermark: MARK };
    const framed = await decodeInPage(page, await harnessExport(page, { ...PNG8, ...photoOptions, frame: FIXED }));
    const alone = await decodeInPage(page, await harnessExport(page, { ...PNG8, ...photoOptions, size: { mode: 'long', px: 760 } }));
    expect([framed.width, framed.height]).toEqual([800, 800]);
    expect([alone.width, alone.height]).toEqual([760, 507]);
    const p = FIXED_PHOTO;
    let wrong = 0;
    for (let y = 0; y < 800; y++) {
      for (let x = 0; x < 800; x++) {
        const inPhoto = x >= p.x && x < p.x + p.width && y >= p.y && y < p.y + p.height;
        if (inPhoto) continue;
        const inBorder = x >= p.x - 20 && x < p.x + p.width + 20 && y >= p.y - 20 && y < p.y + p.height + 20;
        const want = inBorder ? [0x20, 0x40, 0x60] : [0xf4, 0xe8, 0xd0];
        const i = (y * 800 + x) * 4;
        if (want.some((v, ch) => framed.data[i + ch] !== v)) wrong++;
      }
    }
    expect(wrong, 'pixels of the border and background that are not exactly theirs').toBe(0);
    const d = regionDifference(cropped(framed, p), alone, null);
    console.log(`the framed photo against the unframed: ${JSON.stringify(d.outside)}`);
    expect(d.outside.max).toBeLessThanOrEqual(2);
    expect(d.outside.mean).toBeLessThan(0.6);
  });

  test('the preview is the export: the mark in the same place at any scale, and the sharpening at the file’s size', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, await picture(page));
    const settings = { ...JPEG, sharpen: SHARPEN, watermark: MARK };
    const file = await harnessExport(page, settings);
    const half = await harnessPreview(page, settings, 450);
    expect(half.meta).toMatchObject({ width: 900, height: 600, photo: { width: 900, height: 600 }, view: 'fit', crop: null, showsSharpening: false });
    const shown = await decodeInPage(page, half.bytes);
    expect([shown.width, shown.height]).toEqual([450, 300]);
    // The mark's ink in the preview and in the file, each against the same drawing without it: the same place, at half the size.
    const shownPlain = await decodeInPage(page, (await harnessPreview(page, { ...settings, watermark: undefined }, 450)).bytes);
    const filePlain = await decodeInPage(page, await harnessExport(page, { ...settings, watermark: undefined }));
    const inPreview = changedBox(shown, shownPlain, 24);
    const inFile = changedBox(await decodeInPage(page, file), filePlain, 24);
    console.log(`the mark's ink: in the preview ${JSON.stringify(inPreview)}, in the file ${JSON.stringify(inFile)}`);
    expect(inPreview && inFile).toBeTruthy();
    if (inPreview && inFile) {
      // In the bottom right: its right and bottom edges within a pixel and a half of the file's halved. Its size the
      // same share of the photo within 4 %: text set at 24 px is not exactly half as wide as at 48 (measured 2 % wider).
      expect(Math.abs(inPreview.x + inPreview.width - (inFile.x + inFile.width) / 2)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(inPreview.y + inPreview.height - (inFile.y + inFile.height) / 2)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(inPreview.width / (inFile.width / 2) - 1)).toBeLessThan(0.04);
      expect(Math.abs(inPreview.height / (inFile.height / 2) - 1)).toBeLessThan(0.08);
      expect(inPreview.count / inFile.count).toBeGreaterThan(0.2);
      expect(inPreview.count / inFile.count).toBeLessThan(0.33);
    }

    // A file small enough that the preview is at its size: sharpened, and the export itself.
    // At the preview's own JPEG quality, so the two are the same drawing compressed the same way.
    const small = { ...settings, quality: 0.9, size: { mode: 'long', px: 400 } };
    const one = await harnessPreview(page, small, 1200);
    expect(one.meta).toMatchObject({ width: 400, height: 267, showsSharpening: true });
    const same = regionDifference(await decodeInPage(page, one.bytes), await decodeInPage(page, await harnessExport(page, small)), null);
    console.log(`the preview at the file’s size against the export: ${JSON.stringify(same.outside)}`);
    expect(same.outside.mean).toBeLessThan(0.5);
    expect(same.outside.max).toBeLessThanOrEqual(12);
  });

  test('the 100 % preview is the file’s own pixels, unframed and framed', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, await picture(page));
    const centred = { ...MARK, place: 'center', size: 12 };
    for (const [label, extra, photoAt] of [
      ['unframed', {}, { x: 0, y: 0 }],
      ['framed', { frame: FIXED }, { x: FIXED_PHOTO.x, y: FIXED_PHOTO.y }],
    ] as const) {
      const settings = { ...JPEG, sharpen: SHARPEN, watermark: centred, ...extra };
      // The file losslessly, so the only compression between the two is the preview's.
      const file = await decodeInPage(page, await harnessExport(page, { ...settings, ...PNG8 }));
      const { bytes, meta } = await harnessPreview(page, settings, 300, { view: 'actual' });
      const crop = meta.crop;
      expect(meta).toMatchObject({ view: 'actual', showsSharpening: true });
      expect(crop, `${label}: a crop`).not.toBeNull();
      if (!crop) continue;
      expect([crop.width, crop.height]).toEqual([300, 300]);
      expect(crop).toEqual(label === 'unframed' ? { x: 300, y: 150, width: 300, height: 300 } : { x: 230, y: 103, width: 300, height: 300 });
      const shown = await decodeInPage(page, bytes);
      expect([shown.width, shown.height]).toEqual([300, 300]);
      const part = cropped(file, { x: photoAt.x + crop.x, y: photoAt.y + crop.y, width: crop.width, height: crop.height });
      // Away from the crop's edge, where the sharpening's reach ends at the canvas.
      const inner = { x: 3, y: 3, width: 294, height: 294 };
      const d = regionDifference(shown, part, null, 0, inner);
      // The same part a pixel to the right, for scale: what the preview would be off by if it were placed a pixel wrong.
      const moved = regionDifference(shown, cropped(file, { x: photoAt.x + crop.x + 1, y: photoAt.y + crop.y, width: crop.width, height: crop.height }), null, 0, inner);
      console.log(`${label}: the 100 % preview against the file: ${JSON.stringify(d.outside)}; a pixel off: ${JSON.stringify(moved.outside)}`);
      // The preview's JPEG (quality 0.9) of one-pixel lines: measured 1.2 on average, 19 at most.
      expect(d.outside.mean, label).toBeLessThan(2);
      expect(d.outside.max, label).toBeLessThanOrEqual(28);
      expect(moved.outside.mean, `${label}: a pixel off is much further`).toBeGreaterThan(4 * d.outside.mean);
    }
  });

  test('the gamut warning marks what the file’s colours cannot hold, in the preview only', async ({ page }) => {
    await page.goto('/edit-harness.html');
    const bytes = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(600, 400);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.fillStyle = '#e8181c';
      ctx.fillRect(0, 0, 300, 400);
      ctx.fillStyle = '#808080';
      ctx.fillRect(300, 0, 300, 400);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    await openInHarness(page, { name: 'gamut.png', mimeType: 'image/png', buffer: Buffer.from(bytes) });
    const plain = { ...PNG8 };
    const before = await harnessExport(page, plain);
    // A little saturation takes the red past what sRGB holds, not past Display P3 (measured: 240, 37, 40 in P3).
    await editHarnessRecipe(page, { color: { saturation: 10 } });
    const exportedBefore = await harnessExport(page, plain);
    const srgb = await harnessPreview(page, JPEG, 600, { gamutWarning: true });
    test.skip(!srgb.meta.showsGamutWarning, 'this GPU renders in 8 bits: no working space, no gamut warning');
    const shown = await decodeInPage(page, srgb.bytes);
    const red = { x: 40, y: 40, width: 220, height: 320 };
    const grey = { x: 340, y: 40, width: 220, height: 320 };
    const marked = regionStats(shown, red);
    console.log(`sRGB warning: red ${JSON.stringify(marked)}, grey ${JSON.stringify(regionStats(shown, grey))}`);
    expect(marked.mean.every((v) => Math.abs(v - 128) <= 2), 'the red is marked in middle grey').toBe(true);
    const unmarked = await decodeInPage(page, (await harnessPreview(page, JPEG, 600)).bytes);
    expect(regionStats(unmarked, red).mean[0], 'without the warning the red is red').toBeGreaterThan(200);
    const neutral = regionDifference(shown, unmarked, null, 0, grey);
    expect(neutral.outside.max, 'the neutral patch is not marked').toBeLessThanOrEqual(2);
    // Display P3 holds this red.
    const p3 = await harnessPreview(page, { ...JPEG, colorSpace: 'display-p3' }, 600, { gamutWarning: true });
    expect(p3.meta.showsGamutWarning).toBe(true);
    const p3Shown = await decodeInPage(page, p3.bytes);
    console.log(`P3 warning: red ${JSON.stringify(regionStats(p3Shown, red))}`);
    expect(regionStats(p3Shown, red).mean[0], 'a colour Display P3 holds is not marked').toBeGreaterThan(200);
    // Much more saturation is past Display P3 too.
    await editHarnessRecipe(page, { color: { saturation: 60 } });
    const past = await decodeInPage(page, (await harnessPreview(page, { ...JPEG, colorSpace: 'display-p3' }, 600, { gamutWarning: true })).bytes);
    expect(regionStats(past, red).mean.every((v) => Math.abs(v - 128) <= 2), 'past Display P3, marked').toBe(true);
    await editHarnessRecipe(page, { color: { saturation: 10 } });
    // The exports never carry it: the same bytes after the warning as before it was ever on.
    expect((await harnessExport(page, plain)).equals(exportedBefore)).toBe(true);
    expect(before.equals(exportedBefore)).toBe(false);
  });

  test('every kind of file carries the mark: JPEG at another size, 16-bit PNG, TIFF, HDR PNG, HDR JPEG, WebP', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, await picture(page));
    const plainEight = await harnessExport(page, PNG8);
    const atOwn = (await markedByBrowser(page, plainEight, { width: 900, height: 600 }, MARK)).rect;
    const kinds: { label: string; settings: Record<string, unknown>; decode: 'png' | 'tiff' | 'page'; lossless: boolean; hdr?: boolean }[] = [
      { label: 'JPEG at 600', settings: { ...JPEG, size: { mode: 'long', px: 600 } }, decode: 'page', lossless: false },
      { label: '16-bit PNG', settings: PNG16, decode: 'png', lossless: true },
      { label: 'TIFF', settings: { format: 'tiff', metadata: 'none' }, decode: 'tiff', lossless: true },
      { label: 'HDR PNG', settings: { format: 'hdr-png', metadata: 'none' }, decode: 'png', lossless: true, hdr: true },
      { label: 'HDR JPEG', settings: { format: 'hdr-jpeg', quality: 0.95, metadata: 'none' }, decode: 'page', lossless: false, hdr: true },
      { label: 'WebP', settings: { format: 'webp', quality: 0.95, metadata: 'none' }, decode: 'page', lossless: false },
    ];
    const canHdr = await harnessExport(page, { format: 'hdr-png', metadata: 'none' }).then(
      () => true,
      () => false,
    );
    for (const kind of kinds) {
      if (kind.hdr && !canHdr) {
        console.log(`${kind.label}: skipped, this GPU renders in 8 bits`);
        continue;
      }
      const read = async (bytes: Buffer): Promise<Pixels> =>
        kind.decode === 'png' ? decodePng(bytes) : kind.decode === 'tiff' ? decodeTiff(bytes) : decodeInPage(page, bytes);
      const without = await read(await harnessExport(page, kind.settings));
      const withMark = await read(await harnessExport(page, { ...kind.settings, watermark: MARK }));
      const rect =
        without.width === 900
          ? atOwn
          : (await markedByBrowser(page, await harnessExport(page, { ...JPEG, size: { mode: 'long', px: 600 } }), { width: 600, height: 400 }, MARK)).rect;
      const d = regionDifference(withMark, without, rect, kind.lossless ? 0 : 8);
      console.log(`${kind.label}: ${JSON.stringify(d)}`);
      const steps = without.data.some((v) => v > 255) ? 257 : 1;
      expect.soft(d.inside.count, `${kind.label}: the mark is there`).toBeGreaterThan(300);
      // White over the dark gradient: most of the 8-bit range, and in PQ (white at 203 nits) more than a fifth of it.
      expect.soft(d.inside.max / steps, `${kind.label}: the mark is bright`).toBeGreaterThan(kind.label === 'HDR PNG' ? 45 : 100);
      if (kind.lossless) expect.soft(d.outside.count, `${kind.label}: nothing changes outside the mark`).toBe(0);
      // A JPEG's 8 × 8 blocks round the mark, a WebP's prediction further: measured 0.04 and 0.36 on average.
      else expect.soft(d.outside.mean, `${kind.label}: little changes outside the mark`).toBeLessThan(kind.label === 'WebP' ? 0.6 : 0.2);
    }
  });
});
