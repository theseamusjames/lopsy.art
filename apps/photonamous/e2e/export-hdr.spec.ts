import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { expect, test, type Page } from './test';
import { generatedJpeg, importFiles, toast } from './library';
import { chooseExportDestination, exportTab, startExport } from './export-dialog';
import { decodeInPage, decodePng, editHarnessRecipe, harnessExport, openInHarness } from './export-photo';
import { suiteBrowser } from './gpu-args';

/**
 * The two HDR exports (src/engine/photo-exports.ts `encodeHdr`): a 16-bit
 * BT.2100 PQ PNG and a JPEG with a gain map. Whatever the display, on both
 * renderers. What a person sees on an HDR display cannot be checked here;
 * the files' structure and numbers can.
 *
 * The RAW tests read real camera files from LOPSY_RAF_SAMPLES
 * (github.com/theseamusjames/sample-raf-images) and are skipped without it.
 * The full-size one exports a 40 MP photo, so it is slow.
 */

interface PngChunk {
  readonly type: string;
  readonly data: Buffer;
}

function pngChunks(bytes: Buffer): PngChunk[] {
  const out: PngChunk[] = [];
  let at = 8;
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    out.push({ type: bytes.subarray(at + 4, at + 8).toString('latin1'), data: bytes.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return out;
}

/** The PNG's header: size, bit depth and colour type. */
function pngHeader(bytes: Buffer): { width: number; height: number; depth: number; colorType: number } {
  const ihdr = pngChunks(bytes).find((c) => c.type === 'IHDR')?.data;
  if (!ihdr) throw new Error('no IHDR');
  return { width: ihdr.readUInt32BE(0), height: ihdr.readUInt32BE(4), depth: ihdr[8] ?? 0, colorType: ihdr[9] ?? 0 };
}

/**
 * The largest R, G or B code of a 16-bit RGB or RGBA PNG, 0..65535, with
 * the rows unfiltered. A test reads a file the app wrote; the app itself
 * never decodes pixels in TypeScript.
 */
function maxCode16(bytes: Buffer): number {
  const { width, height, depth, colorType } = pngHeader(bytes);
  expect(depth).toBe(16);
  const channels = colorType === 6 ? 4 : 3;
  const bpp = channels * 2;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(pngChunks(bytes).filter((c) => c.type === 'IDAT').map((c) => c.data)));
  let prev = Buffer.alloc(stride);
  let row = Buffer.alloc(stride);
  let max = 0;
  for (let y = 0; y < height; y++) {
    const at = y * (stride + 1);
    const filter = raw[at] ?? 0;
    for (let x = 0; x < stride; x++) {
      const v = raw[at + 1 + x] ?? 0;
      const a = x >= bpp ? (row[x - bpp] ?? 0) : 0;
      const b = prev[x] ?? 0;
      const c = x >= bpp ? (prev[x - bpp] ?? 0) : 0;
      let out = v;
      if (filter === 1) out = v + a;
      else if (filter === 2) out = v + b;
      else if (filter === 3) out = v + ((a + b) >> 1);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        out = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      row[x] = out & 0xff;
    }
    for (let x = 0; x < width; x++) {
      for (let ch = 0; ch < 3; ch++) {
        const i = x * bpp + ch * 2;
        max = Math.max(max, ((row[i] ?? 0) << 8) | (row[i + 1] ?? 0));
      }
    }
    [prev, row] = [row, prev];
  }
  return max;
}

/** Checks the PQ PNG's structure: signature, 16 bits, the size, and cICP 9/16/0/1 before the first IDAT. */
function expectPqPng(bytes: Buffer, width: number, height: number): void {
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const header = pngHeader(bytes);
  expect(header).toMatchObject({ width, height, depth: 16 });
  const types = pngChunks(bytes).map((c) => c.type);
  const cicp = pngChunks(bytes).find((c) => c.type === 'cICP');
  expect(cicp).toBeDefined();
  expect([...(cicp?.data ?? [])]).toEqual([9, 16, 0, 1]);
  expect(types.indexOf('cICP')).toBeLessThan(types.indexOf('IDAT'));
}

/** Where the first JPEG in `bytes` ends (just past its EOI), walking its segments and its entropy-coded data. */
function firstJpegEnd(bytes: Buffer): number {
  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) throw new Error(`no marker at ${at}`);
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xd9) return at + 2;
    const length = bytes.readUInt16BE(at + 2);
    at += 2 + length;
    if (marker !== 0xda) continue;
    // Entropy-coded data: 0xFF is followed by 0x00 (stuffing) or a restart marker until the next real marker.
    while (at + 1 < bytes.length) {
      if (bytes[at] === 0xff) {
        const next = bytes[at + 1] ?? 0;
        if (next !== 0x00 && !(next >= 0xd0 && next <= 0xd7)) break;
      }
      at++;
    }
  }
  throw new Error('no EOI');
}

/** The MPF index's two entries: each image's size and offset (from the MP header; 0 for the first). */
function mpEntries(bytes: Buffer): { size: number; offset: number }[] {
  const at = bytes.indexOf(Buffer.from('MPF\0', 'latin1'));
  if (at < 0) throw new Error('no MPF');
  const header = at + 4;
  const le = bytes.subarray(header, header + 2).toString('latin1') === 'II';
  const u16 = (i: number) => (le ? bytes.readUInt16LE(i) : bytes.readUInt16BE(i));
  const u32 = (i: number) => (le ? bytes.readUInt32LE(i) : bytes.readUInt32BE(i));
  const ifd = header + u32(header + 4);
  for (let i = 0; i < u16(ifd); i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) !== 0xb002) continue;
    const list = header + u32(entry + 8);
    return [0, 1].map((n) => ({ size: u32(list + n * 16 + 4), offset: u32(list + n * 16 + 8) }));
  }
  throw new Error('no MP entries');
}

/** The ISO 21496-1 segment's flags byte in a gain map image (after its identifier and two version numbers). */
function isoFlags(map: Buffer): number {
  const id = Buffer.from('urn:iso:std:iso:ts:21496:-1\0', 'latin1');
  const at = map.indexOf(id);
  if (at < 0) throw new Error('no ISO 21496-1 segment');
  return map[at + id.length + 4] ?? -1;
}

/** Each component's sampling factors in a JPEG's frame header (SOF0). */
function mapSampling(jpeg: Buffer): number[] {
  const at = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
  if (at < 0) throw new Error('no SOF0');
  const count = jpeg[at + 9] ?? 0;
  return Array.from({ length: count }, (_, c) => jpeg[at + 10 + c * 3 + 1] ?? 0);
}

/** A per-channel `hdrgm` value of a gain map image's XMP: its three items. */
function hdrgmChannels(map: Buffer, name: string): [number, number, number] {
  const text = map.toString('latin1');
  const at = text.indexOf(`<hdrgm:${name}><rdf:Seq>`);
  if (at < 0) throw new Error(`no hdrgm:${name}`);
  const items = [...text.slice(at, text.indexOf('</rdf:Seq>', at)).matchAll(/<rdf:li>([^<]+)<\/rdf:li>/g)].map((m) => Number(m[1]));
  expect(items).toHaveLength(3);
  return [items[0] ?? 0, items[1] ?? 0, items[2] ?? 0];
}

/** Checks the gain-map JPEG's structure: MPF, the hdrgm XMP, and a second JPEG straight after the first one's end. */
function expectGainMapJpeg(bytes: Buffer): void {
  expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xd8]);
  const text = bytes.toString('latin1');
  expect(text).toContain('MPF\0');
  expect(text).toContain('hdrgm');
  const end = firstJpegEnd(bytes);
  expect(end).toBeLessThan(bytes.length);
  expect([...bytes.subarray(end, end + 3)]).toEqual([0xff, 0xd8, 0xff]);
  expect(bytes.subarray(end).toString('latin1')).toContain('hdrgm:GainMapMax');
  // A three-channel map: ISO 21496-1 multichannel in the base's colour space, and an RGB JPEG at full colour resolution.
  expect(isoFlags(bytes.subarray(end))).toBe(0xc0);
  expect(mapSampling(bytes.subarray(end))).toEqual([0x11, 0x11, 0x11]);
  // The index agrees with the bytes, the camera details (EXIF) included: the first image's length, and where the second starts.
  const [primary, map] = mpEntries(bytes);
  const header = bytes.indexOf(Buffer.from('MPF\0', 'latin1')) + 4;
  expect(primary?.size).toBe(end);
  expect((map?.offset ?? 0) + header).toBe(end);
  expect(map?.size).toBe(bytes.length - end);
}

/** The file's size and mean and largest difference from `other`, as the browser decodes both (in the test page). */
async function compareInBrowser(page: Page, a: Buffer, b: Buffer): Promise<{ width: number; height: number; mean: number; max: number }> {
  return page.evaluate(
    async ([one, two]) => {
      const decode = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(bitmap, 0, 0);
        return { width: bitmap.width, height: bitmap.height, data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
      };
      const x = await decode(one);
      const y = await decode(two);
      if (x.width !== y.width || x.height !== y.height) return { width: x.width, height: x.height, mean: 255, max: 255 };
      let sum = 0;
      let max = 0;
      let n = 0;
      for (let i = 0; i < x.data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const d = Math.abs((x.data[i + c] ?? 0) - (y.data[i + c] ?? 0));
          sum += d;
          max = Math.max(max, d);
          n++;
        }
      }
      return { width: x.width, height: x.height, mean: sum / n, max };
    },
    [a.toString('base64'), b.toString('base64')] as const,
  );
}

async function openLibrary(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
}

/** Opens the Export dialog for the selection, picks `format` (and a long edge of `longEdge` px) and downloads the file. */
async function exportAs(page: Page, format: RegExp, timeout = 120_000, longEdge?: number): Promise<{ name: string; bytes: Buffer }> {
  await page.getByRole('button', { name: /^Export \d/ }).click();
  await page.getByRole('radio', { name: format }).check();
  await exportTab(page, 'Size');
  if (longEdge !== undefined) {
    await page.getByRole('combobox', { name: 'Size' }).selectOption('long');
    await page.getByRole('spinbutton', { name: 'Pixels' }).fill(String(longEdge));
  } else {
    await page.getByRole('combobox', { name: 'Size' }).selectOption('original');
  }
  await chooseExportDestination(page, 'download');
  const download = page.waitForEvent('download', { timeout });
  await startExport(page);
  const file = await download;
  const bytes = await readFile(await file.path());
  const name = file.suggestedFilename();
  await file.delete();
  await expect(page.getByText(/^Exported \d+ photos?\b/)).toBeVisible({ timeout });
  await page.getByRole('button', { name: 'Done' }).click();
  return { name, bytes };
}

test('the HDR formats are offered with what each is, with no colour choice, and sizes that never enlarge', async ({ page }) => {
  await openLibrary(page);
  await importFiles(page, [{ name: 'harbour.jpg', buffer: await generatedJpeg(page, 30, 480, 320) }]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await page.locator('[role="gridcell"][title="harbour.jpg"]').click();
  await page.getByRole('button', { name: /^Export 1/ }).click();

  const hdrJpeg = page.getByRole('radio', { name: 'HDR JPEG (gain map)' });
  const hdrPng = page.getByRole('radio', { name: 'HDR PNG (16-bit, PQ)' });
  await expect(hdrJpeg).toHaveAccessibleDescription(/ordinary JPEG in every program/);
  await expect(hdrPng).toHaveAccessibleDescription(/PQ/);

  await hdrPng.check();
  await expect(page.getByRole('combobox', { name: 'Colours' })).toHaveCount(0);
  await expect(page.getByText('Rec. 2020, HDR (PQ)')).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Quality' })).toHaveCount(0);
  await exportTab(page, 'Size');
  const size = page.getByRole('combobox', { name: 'Size' });
  await expect(size).toBeEnabled();
  await size.selectOption('long');
  // Smaller only: no Don't enlarge, and a line saying so.
  await expect(page.getByRole('checkbox', { name: /Don.t enlarge/ })).toHaveCount(0);
  await expect(page.getByText('HDR files are never enlarged: a photo smaller than this stays as it is.')).toBeVisible();
  await size.selectOption('original');
  await expect(page.getByText(/HDR files are never enlarged/)).toHaveCount(0);

  await exportTab(page, 'File');
  await hdrJpeg.check();
  await expect(page.getByText('sRGB, with the HDR gain map')).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Quality' })).toBeVisible();

  // Back to an ordinary format, the choices return.
  await page.getByRole('radio', { name: /^PNG/ }).check();
  await expect(page.getByRole('combobox', { name: 'Colours' })).toBeVisible();
  await exportTab(page, 'Size');
  await size.selectOption('long');
  await expect(page.getByRole('checkbox', { name: /Don.t enlarge/ })).toBeVisible();
});

/** The decoded size of a JPEG, as the browser reads it. */
async function jpegSize(page: Page, bytes: Buffer): Promise<{ width: number; height: number }> {
  return page.evaluate(async (base64) => {
    const data = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
    return { width: bitmap.width, height: bitmap.height };
  }, bytes.toString('base64'));
}

test('a JPEG photo exports as HDR files at a smaller size, the gain-map JPEG the ordinary JPEG at that size', async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page);
  await importFiles(page, [{ name: 'harbour.jpg', buffer: await generatedJpeg(page, 200, 3000, 2000) }]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await page.locator('[role="gridcell"][title="harbour.jpg"]').click();

  const png = await exportAs(page, /^HDR PNG/, 120_000, 2000);
  expectPqPng(png.bytes, 2000, 1333);
  expect(maxCode16(png.bytes)).toBeLessThanOrEqual(Math.ceil(0.581 * 65535));

  const gainMap = await exportAs(page, /^HDR JPEG/, 120_000, 2000);
  expectGainMapJpeg(gainMap.bytes);
  expect(await jpegSize(page, gainMap.bytes)).toEqual({ width: 2000, height: 1333 });

  const ordinary = await exportAs(page, /^JPEG/, 120_000, 2000);
  const diff = await compareInBrowser(page, gainMap.bytes, ordinary.bytes);
  expect({ width: diff.width, height: diff.height }).toEqual({ width: 2000, height: 1333 });
  expect(diff.mean).toBeLessThan(1);
  expect(diff.max).toBeLessThanOrEqual(8);

  // Larger than the photo: made at the photo's own size, never enlarged.
  const larger = await exportAs(page, /^HDR PNG/, 120_000, 4000);
  expectPqPng(larger.bytes, 3000, 2000);
});

test('several photos export as HDR files at a smaller size together', async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page);
  await importFiles(page, [
    { name: 'alpha.jpg', buffer: await generatedJpeg(page, 40, 640, 480) },
    { name: 'beta.jpg', buffer: await generatedJpeg(page, 220, 480, 640) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(page.getByRole('gridcell')).toHaveCount(2);
  await page.getByRole('gridcell').first().click();
  await page.keyboard.press('Control+a');
  const zip = await exportAs(page, /^HDR PNG/, 120_000, 320);
  expect(zip.name).toMatch(/\.zip$/);
  // The zip is stored, not compressed: each PNG's header can be read in place.
  const sizes: string[] = [];
  for (let at = zip.bytes.indexOf('IHDR'); at >= 0; at = zip.bytes.indexOf('IHDR', at + 4)) {
    sizes.push(`${zip.bytes.readUInt32BE(at + 4)}x${zip.bytes.readUInt32BE(at + 8)}`);
  }
  expect(sizes.sort()).toEqual(['240x320', '320x240']);
  const jpegs = await exportAs(page, /^HDR JPEG/, 120_000, 320);
  expect(jpegs.bytes.toString('latin1').split('<hdrgm:GainMapMax>').length - 1).toBe(2);
});

test('a JPEG photo exports as an HDR PNG and as a gain-map JPEG that is the ordinary JPEG', async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page);
  await importFiles(page, [{ name: 'harbour.jpg', buffer: await generatedJpeg(page, 200, 480, 320) }]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await page.locator('[role="gridcell"][title="harbour.jpg"]').click();

  const png = await exportAs(page, /^HDR PNG/);
  expect(png.name).toBe('harbour.png');
  expectPqPng(png.bytes, 480, 320);
  // Nothing in an ordinary JPEG is brighter than white: no code above SDR white's (203 cd/m², about 0.58 of full scale).
  expect(maxCode16(png.bytes)).toBeLessThanOrEqual(Math.ceil(0.581 * 65535));

  const gainMap = await exportAs(page, /^HDR JPEG/);
  expect(gainMap.name).toBe('harbour.jpg');
  expectGainMapJpeg(gainMap.bytes);

  const ordinary = await exportAs(page, /^JPEG/);
  const diff = await compareInBrowser(page, gainMap.bytes, ordinary.bytes);
  expect({ width: diff.width, height: diff.height }).toEqual({ width: 480, height: 320 });
  // The same picture through the same encoder at the same quality.
  expect(diff.mean).toBeLessThan(1);
  expect(diff.max).toBeLessThanOrEqual(8);
});

test('several photos export as HDR files together', async ({ page }) => {
  test.setTimeout(240_000);
  await openLibrary(page);
  await importFiles(page, [
    { name: 'alpha.jpg', buffer: await generatedJpeg(page, 40, 320, 240) },
    { name: 'beta.jpg', buffer: await generatedJpeg(page, 220, 320, 240) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(page.getByRole('gridcell')).toHaveCount(2);
  await page.getByRole('gridcell').first().click();
  await page.keyboard.press('Control+a');
  const zip = await exportAs(page, /^HDR JPEG/);
  expect(zip.name).toMatch(/\.zip$/);
  const text = zip.bytes.toString('latin1');
  expect(text).toContain('alpha.jpg');
  expect(text).toContain('beta.jpg');
  // Two gain-map JPEGs inside the stored zip.
  expect(text.split('<hdrgm:GainMapMax>').length - 1).toBe(2);
});

const samples = process.env.LOPSY_RAF_SAMPLES;
/** A sample with a bright sky: highlights the RAW holds above white. */
const BRIGHT = 'DSCF8005.RAF';

test.describe('HDR exports of a RAF', () => {
  const sample = samples && existsSync(join(samples, BRIGHT)) ? join(samples, BRIGHT) : null;
  test.skip(!sample, `Set LOPSY_RAF_SAMPLES to a directory holding ${BRIGHT} to run these tests`);
  test.setTimeout(20 * 60_000);

  test('a bright RAW gives a PQ PNG with highlights above white, and a gain-map JPEG of the same size', async ({ page }) => {
    if (!sample) return;
    await openLibrary(page);
    await page.getByRole('button', { name: /Import photos/ }).first().click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: /Choose photos/ }).click();
    await (await chooser).setFiles([sample]);
    await page.getByRole('button', { name: /^Import 1 photo/ }).click();
    await expect(toast(page, /^Imported 1 photo/)).toBeVisible({ timeout: 300_000 });
    await page.getByRole('button', { name: /^All photos/ }).click();
    await page.getByRole('gridcell').first().click();

    const png = await exportAs(page, /^HDR PNG/, 900_000);
    expect(png.name).toBe('DSCF8005.png');
    const { width, height } = pngHeader(png.bytes);
    expect(Math.max(width, height)).toBeGreaterThan(6000);
    expectPqPng(png.bytes, width, height);
    // SDR white (203 cd/m²) is PQ code 0.58; the sky's highlights run above it.
    expect(maxCode16(png.bytes) / 65535).toBeGreaterThan(0.62);

    const gainMap = await exportAs(page, /^HDR JPEG/, 900_000);
    expect(gainMap.name).toBe('DSCF8005.jpg');
    expectGainMapJpeg(gainMap.bytes);
    const size = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
      return { width: bitmap.width, height: bitmap.height };
    }, gainMap.bytes.toString('base64'));
    expect(size).toEqual({ width, height });
  });

  test('a bright RAW exports as HDR files at a long edge of 2000 px', async ({ page }) => {
    if (!sample) return;
    await openLibrary(page);
    await page.getByRole('button', { name: /Import photos/ }).first().click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('menuitem', { name: /Choose photos/ }).click();
    await (await chooser).setFiles([sample]);
    await page.getByRole('button', { name: /^Import 1 photo/ }).click();
    await expect(toast(page, /^Imported 1 photo/)).toBeVisible({ timeout: 300_000 });
    await page.getByRole('button', { name: /^All photos/ }).click();
    await page.getByRole('gridcell').first().click();

    const png = await exportAs(page, /^HDR PNG/, 900_000, 2000);
    const { width, height } = pngHeader(png.bytes);
    expect(Math.max(width, height)).toBe(2000);
    expect(Math.min(width, height)).toBe(1333);
    expectPqPng(png.bytes, width, height);
    // The reduction keeps the sky's highlights above SDR white (PQ code 0.58).
    expect(maxCode16(png.bytes) / 65535).toBeGreaterThan(0.62);

    const gainMap = await exportAs(page, /^HDR JPEG/, 900_000, 2000);
    expectGainMapJpeg(gainMap.bytes);
    expect(await jpegSize(page, gainMap.bytes)).toEqual({ width, height });
    // The base is the ordinary sRGB JPEG export at the same size.
    const ordinary = await exportAs(page, /^JPEG/, 900_000, 2000);
    const diff = await compareInBrowser(page, gainMap.bytes, ordinary.bytes);
    expect({ width: diff.width, height: diff.height }).toEqual({ width, height });
    expect(diff.mean).toBeLessThan(1);
    expect(diff.max).toBeLessThanOrEqual(12);
  });
});

/**
 * The three-channel gain map, read back. A photo pushed brighter (exposure
 * +1.5) has saturated colours above white, which the ordinary picture pales
 * and the HDR one keeps; the gain-map JPEG must carry the HDR colour, not
 * only its brightness. Chromium is the reader: with the Blink feature
 * CanvasGlobalHDRHeadroom a float16 canvas applies a drawn image's gain map
 * for the headroom it is given (in stops), through the same Skia shader as
 * an <img> on an HDR display (Skia's SkGainmapShader). Its picture is held
 * to the HDR PNG of the same export.
 */
test.describe('the gain-map JPEG as a reader rebuilds it', () => {
  test.skip(suiteBrowser !== 'chromium', 'The reader is a Chromium launched with a Blink feature');
  test.setTimeout(240_000);

  /** Saturated blue to orange, a green square: colours whose channels part above white. */
  async function brightColours(page: Page): Promise<Buffer> {
    const bytes = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(480, 320);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      const g = ctx.createLinearGradient(0, 0, 480, 0);
      g.addColorStop(0, '#2050e0');
      g.addColorStop(1, '#e07020');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 480, 320);
      ctx.fillStyle = '#30b040';
      ctx.fillRect(160, 100, 160, 120);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    return Buffer.from(bytes);
  }

  /** The HDR PNG (16-bit BT.2100 PQ, Rec. 2020) as linear sRGB, 1 = SDR white. */
  function pqToLinearSrgb(png: Buffer): { width: number; height: number; rgb: Float32Array } {
    const d = decodePng(png);
    const m1 = 2610 / 16384;
    const m2 = (2523 / 4096) * 128;
    const c1 = 3424 / 4096;
    const c2 = (2413 / 4096) * 32;
    const c3 = (2392 / 4096) * 32;
    const pq = (e: number) => {
      const p = Math.pow(e, 1 / m2);
      return Math.pow(Math.max(p - c1, 0) / (c2 - c3 * p), 1 / m1) * (10000 / 203);
    };
    // Rec. 2020 to sRGB primaries, D65.
    const m = [1.660491, -0.587641, -0.07285, -0.124551, 1.1329, -0.008349, -0.018151, -0.100579, 1.11873];
    const rgb = new Float32Array(d.width * d.height * 3);
    for (let i = 0; i < d.width * d.height; i++) {
      const v = [0, 1, 2].map((c) => pq((d.data[i * d.channels + c] ?? 0) / 65535));
      for (let r = 0; r < 3; r++) rgb[i * 3 + r] = (m[r * 3] ?? 0) * (v[0] ?? 0) + (m[r * 3 + 1] ?? 0) * (v[1] ?? 0) + (m[r * 3 + 2] ?? 0) * (v[2] ?? 0);
    }
    return { width: d.width, height: d.height, rgb };
  }

  /** The JPEG as Chromium draws it on a float16 canvas at `headrooms` (stops), linear sRGB; null where the feature is missing. */
  async function chromiumReads(jpeg: Buffer, headrooms: readonly number[]): Promise<Float32Array[] | null> {
    const browser = await chromium.launch({ args: ['--enable-blink-features=CanvasGlobalHDRHeadroom'] });
    try {
      const reader = await browser.newPage();
      await reader.setContent('<!doctype html><title>reader</title>');
      const out = await reader.evaluate(
        async ({ base64, headrooms }) => {
          const img = new Image();
          img.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }));
          await img.decode();
          const reads: number[][] = [];
          for (const headroom of headrooms) {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', { colorSpace: 'srgb', colorType: 'float16', toneMapping: { mode: 'extended' } } as CanvasRenderingContext2DSettings);
            if (!ctx || !('globalHDRHeadroom' in ctx)) return null;
            Reflect.set(ctx, 'globalHDRHeadroom', headroom);
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, canvas.width, canvas.height, { pixelFormat: 'rgba-float16' } as ImageDataSettings).data as unknown as ArrayLike<number>;
            const lin = (e: number) => Math.sign(e) * (Math.abs(e) <= 0.04045 ? Math.abs(e) / 12.92 : Math.pow((Math.abs(e) + 0.055) / 1.055, 2.4));
            const rgb: number[] = [];
            for (let i = 0; i < data.length; i += 4) rgb.push(lin(data[i] ?? 0), lin(data[i + 1] ?? 0), lin(data[i + 2] ?? 0));
            reads.push(rgb);
          }
          return reads;
        },
        { base64: jpeg.toString('base64'), headrooms },
      );
      return out ? out.map((r) => Float32Array.from(r)) : null;
    } finally {
      await browser.close();
    }
  }

  test('each channel comes back: the HDR colour, not the ordinary picture made brighter', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, { name: 'bright.jpg', mimeType: 'image/jpeg', buffer: await brightColours(page) });
    await editHarnessRecipe(page, { tone: { exposure: 1.5 } });
    const target = pqToLinearSrgb(await harnessExport(page, { format: 'hdr-png', metadata: 'none' }));
    const jpeg = await harnessExport(page, { format: 'hdr-jpeg', quality: 0.9, metadata: 'none' });
    expectGainMapJpeg(jpeg);
    const capacity = Number(/hdrgm:HDRCapacityMax="([^"]+)"/.exec(jpeg.subarray(firstJpegEnd(jpeg)).toString('latin1'))?.[1]);
    expect(capacity).toBeGreaterThan(0.5);
    const reads = await chromiumReads(jpeg, [0, capacity / 2, capacity + 1]);
    test.skip(!reads, 'This Chromium does not apply gain maps on a canvas (no CanvasGlobalHDRHeadroom)');
    if (!reads) return;
    const [base, half, full] = reads;
    if (!base || !half || !full) throw new Error('no reads');
    expect(full.length).toBe(target.rgb.length);

    // Where the HDR picture has a channel above white, away from the square's edges.
    let n = 0;
    let errFull = 0;
    let errBase = 0;
    let errOneGain = 0;
    let outside = 0;
    for (let i = 0; i < target.width * target.height; i++) {
      const x = i % target.width;
      const y = Math.floor(i / target.width);
      if (Math.abs(x - 160) < 6 || Math.abs(x - 320) < 6 || Math.abs(y - 100) < 6 || Math.abs(y - 220) < 6) continue;
      const t = [0, 1, 2].map((c) => target.rgb[i * 3 + c] ?? 0);
      if (Math.max(...t) <= 1.05) continue;
      const f = [0, 1, 2].map((c) => full[i * 3 + c] ?? 0);
      const b = [0, 1, 2].map((c) => base[i * 3 + c] ?? 0);
      const h = [0, 1, 2].map((c) => half[i * 3 + c] ?? 0);
      // What one gain on luminance would give: the base scaled to the HDR picture's luminance.
      const lum = (v: number[]) => 0.2126 * (v[0] ?? 0) + 0.7152 * (v[1] ?? 0) + 0.0722 * (v[2] ?? 0);
      const oneGain = b.map((v) => (v * lum(t)) / Math.max(lum(b), 1e-4));
      n++;
      for (let c = 0; c < 3; c++) {
        const scale = Math.max(...t) + 0.05;
        errFull += Math.abs((f[c] ?? 0) - (t[c] ?? 0)) / scale;
        errBase += Math.abs((b[c] ?? 0) - (t[c] ?? 0)) / scale;
        errOneGain += Math.abs((oneGain[c] ?? 0) - (t[c] ?? 0)) / scale;
        // At half the headroom each channel lies between the base and the full rendition, and is not negative where both are not.
        const lo = Math.min(b[c] ?? 0, f[c] ?? 0) - 0.02;
        const hi = Math.max(b[c] ?? 0, f[c] ?? 0) + 0.02;
        if ((h[c] ?? 0) < lo || (h[c] ?? 0) > hi || ((h[c] ?? 0) < -0.005 && lo >= -0.02)) outside++;
      }
    }
    errFull /= 3 * n;
    errBase /= 3 * n;
    errOneGain /= 3 * n;
    console.log(`${n} px above white: mean error of a channel, of the pixel's brightest, read ${errFull.toFixed(4)}, the base ${errBase.toFixed(4)}, one gain ${errOneGain.toFixed(4)}; half headroom out of range ${outside}`);
    expect(n).toBeGreaterThan(20_000);
    expect(errFull).toBeLessThan(0.03);
    expect(errFull).toBeLessThan(errOneGain / 3);
    expect(errFull).toBeLessThan(errBase / 3);
    expect(outside).toBe(0);
  });

  test('a film-edge frame adds no ring of large gains along its edge', async ({ page }) => {
    await page.goto('/edit-harness.html');
    await openInHarness(page, { name: 'bright.jpg', mimeType: 'image/jpeg', buffer: await brightColours(page) });
    await editHarnessRecipe(page, { tone: { exposure: 1.5 } });
    const frame = { canvas: null, background: '#ffffff', border: { size: 5, unit: 'percent', color: '#0b0b0c', outerRadius: 0, innerRadius: 0, filmEdge: true } };
    const largestGains = async (settings: Record<string, unknown>) => {
      const file = await harnessExport(page, { format: 'hdr-jpeg', quality: 0.95, metadata: 'none', ...settings });
      const map = file.subarray(firstJpegEnd(file));
      const lo = hdrgmChannels(map, 'GainMapMin');
      const hi = hdrgmChannels(map, 'GainMapMax');
      const decoded = await decodeInPage(page, Buffer.from(map));
      const most = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < decoded.width * decoded.height; i++) {
        for (let c = 0; c < 3; c++) {
          const g = (lo[c] ?? 0) + ((hi[c] ?? 0) - (lo[c] ?? 0)) * ((decoded.data[i * 4 + c] ?? 0) / 255);
          most[c] = Math.max(most[c] ?? -Infinity, g);
        }
      }
      return most;
    };
    const plain = await largestGains({});
    const framed = await largestGains({ frame });
    console.log(`largest gain per channel: unframed ${JSON.stringify(plain)}, in a film-edge frame ${JSON.stringify(framed)}`);
    // The frame's soft edge mixes the photo with black: its gains lie between the photo's and none. Mixed in linear
    // light in the HDR picture alone, they reached up to two stops more than the photo's beside it.
    for (let c = 0; c < 3; c++) expect(framed[c] ?? 0).toBeLessThanOrEqual((plain[c] ?? 0) + 0.15);
  });
});
