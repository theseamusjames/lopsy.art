import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from './test';
import { importFiles } from './library';
import { chooseExportDestination, startExport } from './export-dialog';
import { writesWebp } from './webp';

/**
 * On a GPU without float targets (the 8-bit fallback, reached here with a
 * development build's `?develop=no-float`, develop-override.ts) the working
 * space is off and no output step renders a file's space: the engine's
 * picture holds sRGB numbers. A Display P3 or Rec. 2020 file made there
 * must still hold that space's numbers, not the sRGB ones under the other
 * space's tag. Each file's colour is checked against the sRGB file's,
 * converted here with the spaces' published primaries and curves. The
 * Edit view's own colour on the fallback is not this spec's business.
 *
 * The conversion is the encoder's: in its worker (`encodeTiff16To`,
 * `encodePng16To`), and on a page that cannot start one by the engine's
 * joined converting exports. The last test holds the two to the same
 * bytes.
 */

const FALLBACK = '/?develop=no-float';
/** The status bar on the fallback, on either build of the engine. */
const FALLBACK_STATUS = /Web(GL|GPU) 8-bit/;

declare global {
  interface Window {
    __photonamousEncodes?: { worker: number; page: number };
  }
}

/** The development build's count of files each way the export encoders made them (src/engine/encode/export-encoder.ts). */
async function encodes(page: Page): Promise<{ worker: number; page: number }> {
  return page.evaluate(() => ({ worker: window.__photonamousEncodes?.worker ?? -1, page: window.__photonamousEncodes?.page ?? -1 }));
}

type Rgb = readonly [number, number, number];

/** Linear sRGB to linear Display P3 and to linear Rec. 2020 (both D65, so no adaptation). */
const SRGB_TO: Readonly<Record<'display-p3' | 'rec2020', readonly Rgb[]>> = {
  'display-p3': [
    [0.822462, 0.177538, 0],
    [0.033194, 0.966806, 0],
    [0.017083, 0.072397, 0.91052],
  ],
  rec2020: [
    [0.627404, 0.329283, 0.043313],
    [0.069097, 0.919541, 0.011362],
    [0.016391, 0.088013, 0.895595],
  ],
};

const srgbToLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** BT.709's curve, which a Rec. 2020 file's cICP and profile name. */
const linearToBt709 = (v: number) => (v < 0.018 ? v * 4.5 : 1.099 * v ** 0.45 - 0.099);

/** `rgb` (sRGB numbers, 0..`max`) as `space`'s numbers, 0..`max`, clipped to the space. */
function fromSrgb(rgb: Rgb, space: 'display-p3' | 'rec2020', max: number): Rgb {
  const linear = rgb.map((v) => srgbToLinear(v / max));
  const encode = space === 'rec2020' ? linearToBt709 : linearToSrgb;
  const [r = 0, g = 0, b = 0] = SRGB_TO[space].map((row) => encode(Math.min(1, Math.max(0, row[0] * (linear[0] ?? 0) + row[1] * (linear[1] ?? 0) + row[2] * (linear[2] ?? 0)))) * max);
  return [r, g, b];
}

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

/** The first pixel of a 16-bit RGBA PNG. A test reads a file the app wrote: the app itself never decodes pixels in TypeScript. */
function png16FirstPixel(bytes: Buffer): Rgb {
  const chunks = pngChunks(bytes);
  const ihdr = chunks.find((c) => c.type === 'IHDR')?.data;
  expect(ihdr?.[8]).toBe(16);
  expect(ihdr?.[9]).toBe(6);
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)));
  // Every filter leaves row 0's first pixel as it is (against zeros).
  return [raw.readUInt16BE(1), raw.readUInt16BE(3), raw.readUInt16BE(5)];
}

/** The PNG's colour chunks: cICP's four numbers and iCCP's profile name. */
function pngColour(bytes: Buffer): { cicp: number[] | null; profile: string | null; srgb: boolean } {
  const chunks = pngChunks(bytes);
  const cicp = chunks.find((c) => c.type === 'cICP')?.data;
  const iccp = chunks.find((c) => c.type === 'iCCP')?.data;
  return {
    cicp: cicp ? Array.from(cicp) : null,
    profile: iccp ? iccp.subarray(0, iccp.indexOf(0)).toString('latin1') : null,
    srgb: chunks.some((c) => c.type === 'sRGB'),
  };
}

/** The text of a PNG's ICC profile (iCCP: a name, NUL, the method, then the zlib'd profile); empty without one. */
function pngProfileText(bytes: Buffer): string {
  const iccp = pngChunks(bytes).find((c) => c.type === 'iCCP')?.data;
  return iccp ? inflateSync(iccp.subarray(iccp.indexOf(0) + 2)).toString('latin1') : '';
}

/** The first IFD of a little-endian TIFF: tag to (type, count, value or offset). */
function tiffIfd(bytes: Buffer): Map<number, { type: number; count: number; value: number }> {
  expect(bytes.subarray(0, 2).toString('latin1')).toBe('II');
  const offset = bytes.readUInt32LE(4);
  const out = new Map<number, { type: number; count: number; value: number }>();
  for (let i = 0; i < bytes.readUInt16LE(offset); i++) {
    const at = offset + 2 + i * 12;
    const type = bytes.readUInt16LE(at + 2);
    const count = bytes.readUInt32LE(at + 4);
    out.set(bytes.readUInt16LE(at), { type, count, value: type === 3 && count === 1 ? bytes.readUInt16LE(at + 8) : bytes.readUInt32LE(at + 8) });
  }
  return out;
}

/** A 16-bit TIFF's first pixel and the text of its ICC profile. Deflate with the horizontal predictor leaves a row's first pixel as it is. */
function tiff16(bytes: Buffer): { pixel: Rgb; profile: string } {
  const ifd = tiffIfd(bytes);
  expect(ifd.get(259)?.value).toBe(8);
  const offsets = ifd.get(273);
  const counts = ifd.get(279);
  const icc = ifd.get(34675);
  if (!offsets || !counts || !icc) throw new Error('the TIFF has no strips or no profile');
  const first = offsets.count === 1 ? offsets.value : bytes.readUInt32LE(offsets.value);
  const length = counts.count === 1 ? counts.value : bytes.readUInt32LE(counts.value);
  const raw = inflateSync(bytes.subarray(first, first + length));
  return {
    pixel: [raw.readUInt16LE(0), raw.readUInt16LE(2), raw.readUInt16LE(4)],
    profile: bytes.subarray(icc.value, icc.value + icc.count).toString('latin1'),
  };
}

/** The profile a JPEG carries, as text. */
function jpegProfile(bytes: Buffer): string {
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xda) break;
    const length = bytes.readUInt16BE(at + 2);
    const body = bytes.subarray(at + 4, at + 2 + length);
    if (marker === 0xe2 && body.subarray(0, 12).toString('latin1') === 'ICC_PROFILE\0') return body.subarray(14).toString('latin1');
    at += 2 + length;
  }
  return '';
}

/** The numbers an 8-bit file holds at its centre, decoded by the browser with no colour conversion. */
async function centreNumbers(page: Page, bytes: Buffer, type: string): Promise<Rgb> {
  const rgb = await page.evaluate(
    async ({ data, mime }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: mime }), { colorSpaceConversion: 'none' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const d = ctx.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0];
    },
    { data: Array.from(bytes), mime: type },
  );
  return [rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0];
}

function expectNear(actual: Rgb, expected: Rgb, within: number): void {
  const off = actual.map((v, i) => Math.abs(v - (expected[i] ?? 0)));
  expect(Math.max(...off), `${actual.map(Math.round).join(',')} against ${expected.map(Math.round).join(',')}`).toBeLessThanOrEqual(within);
}

/** A JPEG of one saturated colour, made in the page. */
async function flatJpeg(page: Page, color: string): Promise<Buffer> {
  const bytes = await page.evaluate(async (fill) => {
    const canvas = new OffscreenCanvas(64, 48);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 64, 48);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 1 });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, color);
  return Buffer.from(bytes);
}

/** The selected photo exported at its own size as `format` (a radio's name) in `space`, to a download. */
async function exportAs(page: Page, format: RegExp, space: string, pngDepth?: '8-bit' | '16-bit'): Promise<Buffer> {
  await page.getByRole('button', { name: /^Export 1/ }).click();
  await page.getByRole('radio', { name: format }).check();
  if (pngDepth) await page.getByRole('radio', { name: pngDepth === '16-bit' ? '16-bit' : /^8-bit/, exact: pngDepth === '16-bit' }).check();
  await page.getByRole('combobox', { name: 'Colours' }).selectOption(space);
  await chooseExportDestination(page, 'download');
  const download = page.waitForEvent('download', { timeout: 120_000 });
  await startExport(page);
  const file = await download;
  const bytes = await readFile(await file.path());
  await file.delete();
  await page.getByRole('button', { name: 'Done' }).click();
  return bytes;
}

/** Opens the library on `url` with the red photo selected. The first time, the library is made in this browser and the photo imported; after that the page opens on it. */
async function openWithRed(page: Page, url: string, isImported = false): Promise<void> {
  await page.goto(url);
  if (!isImported) {
    await page.getByRole('button', { name: /This browser/ }).click();
    await expect(page.getByText('Your library is empty')).toBeVisible();
    await importFiles(page, [{ name: 'red.jpg', buffer: await flatJpeg(page, '#ff0000') }]);
  }
  await page.getByRole('button', { name: /^All photos/ }).click();
  await page.locator('[role="gridcell"][title="red.jpg"]').click();
}

test.beforeEach(async ({ page }) => {
  await openWithRed(page, FALLBACK);
});

test('on the 8-bit fallback, a 16-bit Display P3 or Rec. 2020 file holds its own space’s numbers', async ({ page }) => {
  test.setTimeout(300_000);
  const srgb = png16FirstPixel(await exportAs(page, /^PNG/, 'srgb', '16-bit'));
  // The fallback is what made these: its status says so.
  await expect(page.getByText(FALLBACK_STATUS)).toBeVisible();
  // Red, and a red that sits outside neither wider space.
  expect(srgb[0]).toBeGreaterThan(60000);
  expect(srgb[1]).toBeLessThan(3000);

  for (const space of ['display-p3', 'rec2020'] as const) {
    const expected = fromSrgb(srgb, space, 65535);
    const png = await exportAs(page, /^PNG/, space, '16-bit');
    expect(pngColour(png)).toEqual(
      space === 'display-p3' ? { cicp: [12, 13, 0, 1], profile: 'Display P3', srgb: false } : { cicp: [9, 1, 0, 1], profile: 'Rec. 2020', srgb: false },
    );
    // Within a hundredth: the engine converts with tables, and the photo's red is the JPEG's, not quite pure.
    expectNear(png16FirstPixel(png), expected, 655);

    const tiff = tiff16(await exportAs(page, /^TIFF, 16-bit/, space));
    expect(tiff.profile).toMatch(space === 'display-p3' ? /P\0?3/ : /2\0?0\0?2\0?0/);
    expectNear(tiff.pixel, expected, 655);
  }
});

test('on the 8-bit fallback, a Display P3 JPEG, 8-bit PNG and WebP hold Display P3 numbers', async ({ page }) => {
  test.setTimeout(300_000);
  const canWebp = await writesWebp(page);
  const srgb = await centreNumbers(page, await exportAs(page, /^JPEG/, 'srgb'), 'image/jpeg');
  await expect(page.getByText(FALLBACK_STATUS)).toBeVisible();
  expect(srgb[0]).toBeGreaterThan(240);
  const expected = fromSrgb(srgb, 'display-p3', 255);

  const jpeg = await exportAs(page, /^JPEG/, 'display-p3');
  expect(jpegProfile(jpeg)).toMatch(/P\0?3/);
  // Two JPEG encodes of a flat colour, one of them converted: a few steps apart at most.
  expectNear(await centreNumbers(page, jpeg, 'image/jpeg'), expected, 6);

  const png = await exportAs(page, /^PNG/, 'display-p3', '8-bit');
  // The browser tags a Display P3 canvas's PNG itself, under a name of its own.
  expect(pngProfileText(png)).toMatch(/P\0?3/);
  expectNear(await centreNumbers(page, png, 'image/png'), expected, 6);

  if (canWebp) {
    const webp = await exportAs(page, /^WebP/, 'display-p3');
    expectNear(await centreNumbers(page, webp, 'image/webp'), expected, 8);
  }
});

test('on the 8-bit fallback, the wide-gamut 16-bit files are converted in the encoder’s worker, the same files as on a page without one', async ({ page }) => {
  test.setTimeout(300_000);
  const formats = [
    { format: /^PNG/, depth: '16-bit' as const },
    { format: /^TIFF, 16-bit/, depth: undefined },
  ];
  const spaces = ['display-p3', 'rec2020'] as const;
  const inWorker: Buffer[] = [];
  let made = 0;
  for (const space of spaces) {
    for (const { format, depth } of formats) {
      inWorker.push(await exportAs(page, format, space, depth));
      made += 1;
      expect(await encodes(page), `${space} ${format}`).toEqual({ worker: made, page: 0 });
    }
  }
  await expect(page.getByText(FALLBACK_STATUS)).toBeVisible();

  // A page that never starts the worker: the engine's joined converting exports (`exportPng16To`, `exportTiff16To`).
  await openWithRed(page, `${FALLBACK}&encode-worker=off`, true);
  let at = 0;
  for (const space of spaces) {
    for (const { format, depth } of formats) {
      const onPage = await exportAs(page, format, space, depth);
      expect(onPage.equals(inWorker[at] ?? Buffer.alloc(0)), `${space} ${format}: the worker’s file is the page’s, byte for byte`).toBe(true);
      at += 1;
    }
  }
  await expect(page.getByText(FALLBACK_STATUS)).toBeVisible();
  expect((await encodes(page)).worker).toBe(0);
});
