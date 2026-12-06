import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from './test';
import { isChromium, suiteBrowser } from './gpu-args';
import { chooseExportDestination, startExport } from './export-dialog';
import { decodePng, harnessExport, openInHarness, type Decoded } from './export-photo';
import { jpegSize, waitForReady } from './harness';
import { generatedJpeg, importStrip, tiles, toast } from './library';
import { buildHeif, buildTiff, heifExifItem, heifProperty } from '@lopsy/photos-core/import/test-support/builders';

/**
 * The formats phones save today: AVIF, HEIC/HEIF and JPEG XL. An AVIF
 * goes the whole way: import (its EXIF, its rotation, its preview in the
 * grid), the Edit view, an edit, an export, and its Display P3 colour
 * reaching the engine unclipped. A HEIC outside Safari imports with the
 * JPEG it holds as its preview, or none, and the Edit view says why it
 * cannot be opened here; a JPEG XL opens where the browser decodes it.
 *
 * phone-p3.avif: 480 × 320 stored, turned a quarter clockwise by its irot
 * (EXIF orientation 6), so 320 × 480 shown; tagged Display P3 (nclx 12),
 * with pure red (P3's red, outside sRGB) in the stored top-left, which is
 * the shown top-right. EXIF: Google Pixel 9 Pro, 28 Nov 2026 14:05:09
 * -08:00. phone.jxl: the same picture as a JPEG XL codestream, unturned
 * and untagged. Both made with test-only tools (Pillow 13 and ffmpeg's
 * libjxl), not in the repository.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const AVIF = join(FIXTURES, 'phone-p3.avif');
const JXL = join(FIXTURES, 'phone.jxl');

/** Where the wide canvas's colours have been measured to reach the engine unclipped (MEMORY.md). */
const WIDE_CANVAS_SKIP = "the wide decode is measured in Chromium; Firefox's and WebKit's half-float and Display P3 canvases are not yet";

async function emptyLibrary(page: Page): Promise<void> {
  // Wide enough that the filters are buttons in their row, not one menu.
  await page.setViewportSize({ width: 1700, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
}

async function importChosen(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[], headline: string | RegExp): Promise<void> {
  await page.getByRole('button', { name: /Import photos/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles(files);
  await expect(page.getByText(/None of these files are photos/)).toHaveCount(0);
  await page.getByRole('button', { name: new RegExp(`^Import ${files.length} photo`) }).click();
  await expect(toast(page, headline)).toBeVisible({ timeout: 60_000 });
  await expect(importStrip(page)).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(files.length);
}

/** A tile's preview once decoded: its natural size. */
async function previewSize(page: Page, name: string): Promise<{ width: number; height: number }> {
  const image = page.locator(`[data-asset-id][title="${name}"]`).getByRole('img', { name });
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)), { timeout: 60_000 }).toBeGreaterThan(0);
  return image.evaluate((img: HTMLImageElement) => ({ width: img.naturalWidth, height: img.naturalHeight }));
}

function mean(image: Decoded, x0: number, y0: number, w: number, h: number): number[] {
  const sums = [0, 0, 0];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      for (let c = 0; c < 3; c++) sums[c] = (sums[c] ?? 0) + (image.data[(y * image.width + x) * image.channels + c] ?? 0);
    }
  }
  return sums.map((s) => s / (w * h));
}

test.describe('AVIF', () => {
  test('imports with its EXIF and rotation, shows its preview, opens, takes an edit and exports', async ({ page }) => {
    test.setTimeout(240_000);
    await emptyLibrary(page);
    await importChosen(page, [{ name: 'PXL_20261128_220509.avif', mimeType: 'image/avif', buffer: await readFile(AVIF) }], /^Imported 1 photo$/);
    const name = 'PXL_20261128_220509.avif';
    const tile = page.locator(`[data-asset-id][title="${name}"]`);

    // The preview is the browser's decode of the file, turned by its irot: portrait.
    const preview = await previewSize(page, name);
    expect(preview.width / preview.height).toBeCloseTo(320 / 480, 2);

    // The details: the camera, the shown size and the date from its EXIF, and the file type.
    await tile.click();
    const details = page.getByRole('complementary', { name: 'Details' });
    await expect(details.getByRole('heading', { name })).toBeVisible();
    const fact = (term: string) => details.locator('div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${term}$`) }) }).locator('dd');
    await expect(fact('Camera')).toHaveText('Google Pixel 9 Pro');
    await expect(fact('Size')).toHaveText('320 × 480 (0.2 MP)');
    await expect(fact('Taken')).toHaveText('28 Nov 2026, 14:05');
    await expect(fact('File')).toHaveText(/^AVIF, /);

    // The Find photos file-type filter names it.
    await page.keyboard.press('Escape');
    const filters = page.getByRole('group', { name: 'Filters' });
    const fileType = filters.getByRole('button', { name: /^File type/ });
    if ((await fileType.count()) > 0) await fileType.click();
    else await filters.getByRole('button', { name: 'Filters', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: /^AVIF/ })).toBeVisible();
    await page.keyboard.press('Escape');

    // The Edit view opens it, and an edit takes.
    await tile.hover();
    await tile.getByRole('button', { name: /^Edit / }).click();
    const edit = page.getByTestId('edit-view');
    await waitForReady(page, 120_000);
    const exposure = edit.getByLabel('Exposure value', { exact: true });
    await exposure.fill('1');
    await exposure.press('Enter');
    await expect(exposure).toHaveValue('+1.00');
    await page.screenshot({ path: test.info().outputPath('avif-edit.png') });
    await edit.getByRole('button', { name: 'Back to the library' }).click();

    // Exported as a JPEG at its shown size.
    await page.locator(`[role="gridcell"][title="${name}"]`).click();
    await page.getByRole('button', { name: /^Export 1/ }).click();
    await page.getByRole('radio', { name: /^JPEG/ }).check();
    await chooseExportDestination(page, 'download');
    const download = page.waitForEvent('download', { timeout: 120_000 });
    await startExport(page);
    const file = await download;
    const bytes = await readFile(await file.path());
    await file.delete();
    expect(jpegSize(bytes)).toEqual({ width: 320, height: 480 });
  });

  test('its Display P3 red reaches the engine unclipped', async ({ page }) => {
    test.skip(!isChromium, WIDE_CANVAS_SKIP);
    test.setTimeout(180_000);
    await openInHarness(page, { name: 'phone-p3.avif', mimeType: 'image/avif', buffer: await readFile(AVIF) });
    const png = decodePng(await harnessExport(page, { format: 'png', pngDepth: 16, colorSpace: 'display-p3', metadata: 'none' }));
    expect([png.width, png.height]).toEqual([320, 480]);
    // The red is the shown top-right (the stored top-left, turned): sampled inside it, away from its edges.
    const [r = 0, g = 0, b = 0] = mean(png, 240, 30, 40, 60).map((v) => v / 65535);
    // P3's own red is (1, 0, 0) in P3. Clipped to sRGB on the way in, it would come out as (0.92, 0.20, 0.14).
    expect(r).toBeGreaterThan(0.95);
    expect(g).toBeLessThan(0.08);
    expect(b).toBeLessThan(0.08);

    // Made in tiles, as for a photo larger than the GPU (each window drawn on the same wide canvas): the same picture.
    await openInHarness(page, { name: 'phone-p3.avif', mimeType: 'image/avif', buffer: await readFile(AVIF) }, '?texture-limit=256');
    const tiled = decodePng(await harnessExport(page, { format: 'png', pngDepth: 16, colorSpace: 'display-p3', metadata: 'none' }));
    expect(await page.evaluate(() => (Reflect.get(window, '__photonamousTiles') as { finished?: boolean } | undefined)?.finished)).toBe(true);
    expect([tiled.width, tiled.height]).toEqual([320, 480]);
    const inTiles = mean(tiled, 240, 30, 40, 60).map((v) => v / 65535);
    for (const [i, v] of inTiles.entries()) expect(Math.abs(v - ([r, g, b][i] ?? 0))).toBeLessThan(0.01);
  });
});

/** The fixture AVIF with its nclx primaries changed from 12 (Display P3) to `primaries`: the same numbers, read in another gamut. */
async function retaggedAvif(primaries: number): Promise<Buffer> {
  const bytes = Buffer.from(await readFile(AVIF));
  const at = bytes.indexOf('colrnclx', 0, 'latin1');
  expect(bytes.readUInt16BE(at + 8)).toBe(12);
  bytes.writeUInt16BE(primaries, at + 8);
  return bytes;
}

/**
 * Whether the browser's half-float sRGB canvas keeps a decoded picture's
 * colours outside sRGB: Display P3's red, drawn on it as a bitmap, reads
 * back above 1 (browser-decode.ts `wideCanvasSettings`, which decides the
 * same way). Chromium 145 clips it to sRGB: the photo is then decoded on a
 * Display P3 canvas, which keeps P3's colours but not BT.2020's beyond them.
 */
async function halfFloatCanvasKeepsWideColours(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const ctx = document.createElement('canvas').getContext('2d', { colorSpace: 'srgb', colorType: 'float16' } as CanvasRenderingContext2DSettings);
    if ((ctx?.getContextAttributes() as { colorType?: string } | undefined)?.colorType !== 'float16') return false;
    const red = await createImageBitmap(new ImageData(new Uint8ClampedArray([255, 0, 0, 255]), 1, 1, { colorSpace: 'display-p3' }));
    ctx?.drawImage(red, 0, 0);
    const data = ctx?.getImageData(0, 0, 1, 1, { pixelFormat: 'rgba-float16' } as ImageDataSettings).data as unknown as ArrayLike<number>;
    return (data[0] ?? 0) > 1.01;
  });
}

test('a BT.2020 AVIF keeps its colours outside Display P3 too', async ({ page }) => {
  test.skip(!isChromium, WIDE_CANVAS_SKIP);
  test.skip(!(await halfFloatCanvasKeepsWideColours(page)), "this browser's half-float sRGB canvas clips a decoded picture to sRGB, so the decode keeps Display P3 only");
  test.setTimeout(180_000);
  await openInHarness(page, { name: 'bt2020.avif', mimeType: 'image/avif', buffer: await retaggedAvif(9) });
  const png = decodePng(await harnessExport(page, { format: 'png', pngDepth: 16, colorSpace: 'rec2020', metadata: 'none' }));
  // BT.2020's own red, which lies outside Display P3 as well as sRGB, is (1, 0, 0) in a Rec. 2020 file.
  const [r = 0, g = 0, b = 0] = mean(png, 240, 30, 40, 60).map((v) => v / 65535);
  expect(r).toBeGreaterThan(0.95);
  expect(g).toBeLessThan(0.08);
  expect(b).toBeLessThan(0.08);
});

/** An iPhone-like HEIC's structure, its pictures' data dummy bytes: only Safari would try to decode them. */
function heic(jpegThumbnail: Buffer | null): Buffer {
  const exif = buildTiff(
    {
      entries: [
        { tag: 0x010f, ascii: 'Apple' },
        { tag: 0x0110, ascii: 'iPhone 17 Pro' },
        { tag: 0x0112, type: 3, values: [6] },
        { tag: 0x8769, ifds: [{ entries: [{ tag: 0x9003, ascii: '2026:10:03 09:41:00' }] }] },
      ],
    },
    false,
  );
  const items = [
    { id: 1, type: 'hvc1', data: new Uint8Array(64), properties: [heifProperty.ispe(4032, 3024), heifProperty.nclx(12, 13, 6), heifProperty.irot(3)] },
    { id: 2, type: 'Exif', data: heifExifItem(exif) },
  ];
  const refs: Record<string, number[][]> = { cdsc: [[2, 1]] };
  if (jpegThumbnail) {
    items.push({ id: 3, type: 'jpeg', data: new Uint8Array(jpegThumbnail), properties: [heifProperty.ispe(400, 300)] });
    refs.thmb = [[3, 1]];
  }
  return Buffer.from(buildHeif({ major: 'heic', compatible: ['mif1', 'heic'], primary: 1, items, refs }));
}

test.describe('HEIC outside Safari', () => {
  test.skip(suiteBrowser === 'webkit', 'Safari decodes HEIC: these files hold no real HEVC picture, so there they would fail for another reason');

  test('imports with the JPEG it holds as its preview, or without one and says so; the Edit view says why it cannot open', async ({ page }) => {
    test.setTimeout(180_000);
    // The analytics stand-in (as in file-error-tracking.spec.ts): each refusal is reported, by format and count only.
    await page.addInitScript(() => {
      const tracked: { name: string; properties: unknown }[] = [];
      Reflect.set(window, '__tracked', tracked);
      Reflect.set(window, 'zaraz', { track: (name: string, properties?: unknown) => tracked.push({ name, properties }) });
    });
    const fileErrors = () =>
      page.evaluate(() => (Reflect.get(window, '__tracked') as { name: string; properties: unknown }[]).filter((t) => t.name === 'file_error').map((t) => t.properties));
    await emptyLibrary(page);
    const thumbnail = await generatedJpeg(page, 200, 400, 300);
    await importChosen(
      page,
      [
        { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: heic(thumbnail) },
        { name: 'IMG_0002.HEIC', mimeType: 'image/heic', buffer: heic(null) },
      ],
      'Imported 2 photos. 1 has no preview: this browser cannot open HEIC photos',
    );

    // The first's preview is its JPEG thumbnail, turned as the photo is: portrait.
    const preview = await previewSize(page, 'IMG_0001.HEIC');
    expect(preview.width / preview.height).toBeCloseTo(300 / 400, 2);

    // Its details are read all the same.
    const tile = page.locator('[data-asset-id][title="IMG_0002.HEIC"]');
    await tile.click();
    const details = page.getByRole('complementary', { name: 'Details' });
    const fact = (term: string) => details.locator('div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${term}$`) }) }).locator('dd');
    await expect(fact('Camera')).toHaveText('Apple iPhone 17 Pro');
    await expect(fact('Size')).toHaveText('3024 × 4032 (12 MP)');
    await expect(fact('File')).toHaveText(/^HEIC, /);
    await page.keyboard.press('Escape');

    // The Edit view says why, and where it opens.
    await tile.hover();
    await tile.getByRole('button', { name: /^Edit / }).click();
    const alert = page.getByTestId('edit-view').getByRole('alert');
    await expect(alert).toContainText('This photo could not be opened', { timeout: 60_000 });
    await expect(alert).toContainText('This browser cannot open HEIC photos. The original is kept in your library as it is. Safari can open HEIC photos');
    await expect.poll(fileErrors).toEqual([
      { app: 'photonamous', kind: 'decode-failed', reason: 'Imported without a preview: this browser cannot open HEIC photos', format: 'heic', count: 1 },
      { app: 'photonamous', kind: 'decode-failed', reason: 'This browser cannot open HEIC photos', format: 'heic', count: 1 },
    ]);
    await page.screenshot({ path: test.info().outputPath('heic-refused.png') });
  });
});

test("a camera's RAW+HEIF pair is one tile, the RAW in front, with its badge", async ({ page }) => {
  test.setTimeout(120_000);
  await emptyLibrary(page);
  // A DNG's structure with the camera's JPEG inside (import reads no raw data), and the HEIF shot with it: same name, same time.
  const preview = await generatedJpeg(page, 40, 600, 400);
  const when = { tag: 0x8769, ifds: [{ entries: [{ tag: 0x9003, ascii: '2026:11:14 16:02:11' }] }] };
  const dng = buildTiff({
    entries: [
      { tag: 0x00fe, type: 4, values: [1] },
      { tag: 0x010f, ascii: 'FUJIFILM' },
      { tag: 0x0110, ascii: 'X-H2' },
      { tag: 0x0201, blob: new Uint8Array(preview) },
      { tag: 0x0202, type: 4, values: [preview.length] },
      { tag: 0xc612, type: 1, values: [1, 4, 0, 0] },
      when,
    ],
  });
  const heif = buildHeif({
    major: 'heix',
    compatible: ['mif1', 'heic'],
    primary: 1,
    items: [
      { id: 1, type: 'hvc1', data: new Uint8Array(64), properties: [heifProperty.ispe(600, 400)] },
      { id: 2, type: 'Exif', data: heifExifItem(buildTiff({ entries: [when] })) },
    ],
    refs: { cdsc: [[2, 1]] },
  });
  await page.getByRole('button', { name: /Import photos/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles([
    { name: 'DSCF0001.DNG', mimeType: 'image/x-adobe-dng', buffer: Buffer.from(dng) },
    { name: 'DSCF0001.HIF', mimeType: 'image/heic', buffer: Buffer.from(heif) },
  ]);
  await expect(page.getByText('1 photo was saved as both RAW and HEIF')).toBeVisible();
  await page.getByRole('button', { name: /^Import 2 photos/ }).click();
  await expect(toast(page, /^Imported 1 photo \(2 files/)).toBeVisible({ timeout: 60_000 });
  await page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: /^All photos/ }).click();
  await expect(page.getByRole('gridcell')).toHaveCount(1);
  const tile = page.getByRole('gridcell').first();
  await expect(tile).toHaveAttribute('title', 'DSCF0001.DNG');
  await expect(tile.getByText('RAW+HEIF')).toBeVisible();
});

test.describe('JPEG XL', () => {
  test('imports and opens where the browser decodes it, and says why where it does not', async ({ page }) => {
    test.setTimeout(180_000);
    await emptyLibrary(page);
    const decodes = await page.evaluate(async (bytes) => {
      try {
        (await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jxl' }))).close();
        return true;
      } catch {
        return false;
      }
    }, [...(await readFile(JXL))]);
    await importChosen(
      page,
      [{ name: 'photo.jxl', mimeType: 'image/jxl', buffer: await readFile(JXL) }],
      decodes ? /^Imported 1 photo$/ : 'Imported 1 photo. 1 has no preview: this browser cannot open JPEG XL photos',
    );
    const tile = page.locator('[data-asset-id][title="photo.jxl"]');
    if (decodes) expect(await previewSize(page, 'photo.jxl')).toMatchObject({ width: expect.any(Number) as number });
    await tile.hover();
    await tile.getByRole('button', { name: /^Edit / }).click();
    if (decodes) {
      await waitForReady(page, 120_000);
    } else {
      await expect(page.getByTestId('edit-view').getByRole('alert')).toContainText('This browser cannot open JPEG XL photos', { timeout: 60_000 });
    }
  });
});
