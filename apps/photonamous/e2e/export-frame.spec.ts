import { mkdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test, type Page } from './test';
import { axeViolations } from './axe';
import { isChromium } from './gpu-args';
import { generatedJpeg, importFiles } from './library';
import { chooseExportDestination, exportButton, exportTab, startExport } from './export-dialog';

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

/** The names in a zip's central directory. */
function zipNames(bytes: Buffer): string[] {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    const nameLength = bytes.readUInt16LE(offset + 28);
    names.push(bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8'));
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return names;
}

/** The bytes of a stored zip's entries, by name. */
function zipEntries(bytes: Buffer): Map<string, Buffer> {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = bytes.readUInt16LE(end + 10);
  let offset = bytes.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    const size = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const local = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const data = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    out.set(name, bytes.subarray(data, data + size));
    offset += 46 + nameLength + bytes.readUInt16LE(offset + 30) + bytes.readUInt16LE(offset + 32);
  }
  return out;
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
  await expect(page.getByTestId('export-file-size')).toHaveText('480 × 320 | 320 × 480');
  const names = await strip.getByRole('radio').evaluateAll((radios) => radios.map((r) => r.getAttribute('aria-label') ?? ''));
  expect([...names].sort()).toEqual(['alpha.jpg', 'beta.jpg', 'gamma.jpg']);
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

  // A colour space the file cannot hold at this size is not offered at all: a PNG at a fixed size is written in 8 bits.
  await exportTab(page, 'File');
  await page.getByRole('radio', { name: /^PNG/ }).check();
  await expect(page.getByRole('combobox', { name: 'Colours' }).locator('option')).toHaveText([/^sRGB/, /^Display P3/]);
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
  await expect(tabs).toHaveText(['File', 'Size', 'Border', 'Details', 'Save to']);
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
