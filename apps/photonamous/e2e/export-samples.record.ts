/**
 * Pictures of the Export dialog, and sample exports, for looking at: the
 * dialog with one photo and with several, a fixed size on a background, a
 * border with rounded corners, and the film edge whole and close up (its
 * corner and the middle of its left edge at the file's own pixels and
 * twice that). The photos are the JPEGs in EXPORT_PHOTOS, imported into a
 * library in this browser; the first is the one the single exports use.
 * See export-samples.config.ts for how to run it.
 *
 * The second test is the export's photo: the dialog's sharpening and
 * Watermark tabs, the preview with the mark, at 100 % and with the gamut
 * warning, WebP chosen, and the dialog on a phone; then the most detailed
 * of the photos at 2048 px as 8-bit PNGs, unsharpened and at each of the
 * nine sharpenings, each with a 600 × 600 crop of its middle; and the
 * watermark in its colours, faces, places, sizes and opacities on a
 * landscape and a portrait photo, in a frame and as a WebP, each with a
 * crop of the mark at its own pixels.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addWatermark, chooseExportDestination, chooseSharpening, exportTab, startExport, type SharpenAmountChoice, type SharpenChoice, type WatermarkChoice } from './export-dialog';
import { importStrip } from './library';
import { compareDecoded } from './webp';

const here = dirname(fileURLToPath(import.meta.url));
const photosDir = process.env.EXPORT_PHOTOS ?? '';
const outDir = process.env.EXPORT_OUT ?? join(here, '../test-results/export-samples');

async function crop(page: Page, bytes: Buffer, rect: { x: number; y: number; width: number; height: number }, scale: number): Promise<Buffer> {
  // Base64 both ways: an array of numbers for a large PNG runs the test's own process out of memory.
  const out = await page.evaluate(
    async ({ base64, rect, scale }) => {
      const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data]), rect.x, rect.y, rect.width, rect.height);
      const canvas = new OffscreenCanvas(rect.width * scale, rect.height * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const png = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let binary = '';
      for (let i = 0; i < png.length; i += 0x8000) binary += String.fromCharCode(...png.subarray(i, i + 0x8000));
      return btoa(binary);
    },
    { base64: bytes.toString('base64'), rect, scale },
  );
  return Buffer.from(out, 'base64');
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
  await (await chooser).setFiles(names.map((name) => join(photosDir, name)));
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

/** What the test needs to know of a photo to choose it: its size as shown, how much fine detail it has, how saturated it is. */
interface PhotoFacts {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  /** The mean difference between neighbouring pixels' luma, 0..255, at 1024 px on the long edge. */
  readonly detail: number;
  /** The share of pixels whose largest and smallest channels are more than half the range apart. */
  readonly saturated: number;
}

async function photoFacts(page: Page, name: string, bytes: Buffer): Promise<PhotoFacts> {
  const facts = await page.evaluate(async (base64) => {
    const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]);
    const whole = await createImageBitmap(blob);
    const { width, height } = whole;
    whole.close();
    const scale = 1024 / Math.max(width, height);
    const small = await createImageBitmap(blob, { resizeWidth: Math.round(width * scale), resizeHeight: Math.round(height * scale), resizeQuality: 'high' });
    const canvas = new OffscreenCanvas(small.width, small.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(small, 0, 0);
    const d = ctx.getImageData(0, 0, small.width, small.height).data;
    const w = small.width;
    const luma = (i: number) => 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0);
    let detail = 0;
    let n = 0;
    let saturated = 0;
    for (let y = 0; y < small.height - 1; y++) {
      for (let x = 0; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        detail += Math.abs(luma(i) - luma(i + 4)) + Math.abs(luma(i) - luma(i + w * 4));
        const r = d[i] ?? 0;
        const g = d[i + 1] ?? 0;
        const b = d[i + 2] ?? 0;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 128) saturated++;
        n++;
      }
    }
    return { width, height, detail: detail / (2 * n), saturated: saturated / n };
  }, bytes.toString('base64'));
  return { name, ...facts };
}

const SHARPEN_KINDS: readonly { readonly kind: SharpenChoice; readonly file: string }[] = [
  { kind: 'Screen', file: 'screen' },
  { kind: 'Glossy paper', file: 'glossy' },
  { kind: 'Matte paper', file: 'matte' },
];
const SHARPEN_AMOUNTS: readonly SharpenAmountChoice[] = ['Low', 'Standard', 'High'];
const MARK_TEXT = '© Photonamous · Sample 2026';

/** The part of a picture `width` × `height` where a mark at `place` lies, for a crop of it at its own pixels. */
function markRegion(place: string, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const w = Math.min(900, width);
  const h = Math.min(320, height);
  const x = place.endsWith('left') ? 0 : place.endsWith('right') ? width - w : Math.round((width - w) / 2);
  const y = place.startsWith('Top') ? 0 : place.startsWith('Bottom') ? height - h : Math.round((height - h) / 2);
  return { x, y, width: w, height: h };
}

test('pictures of output sharpening, the watermark and the preview’s toggles', async ({ page }) => {
  test.skip(photosDir === '', 'EXPORT_PHOTOS is not set: a folder of JPEGs to export');
  mkdirSync(outDir, { recursive: true });
  const names = readdirSync(photosDir).filter((n) => /\.jpe?g$/i.test(n)).sort();
  expect(names.length, `JPEGs in ${photosDir}`).toBeGreaterThan(0);
  const save = (name: string, bytes: Buffer) => writeFileSync(join(outDir, name), bytes);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  const facts: PhotoFacts[] = [];
  for (const name of names) facts.push(await photoFacts(page, name, readFileSync(join(photosDir, name))));
  const most = (key: 'detail' | 'saturated') => [...facts].sort((a, b) => b[key] - a[key])[0] ?? facts[0];
  const detailed = most('detail');
  const saturated = most('saturated');
  const landscape = facts.find((f) => f.width > f.height) ?? facts[0];
  const portrait = facts.find((f) => f.height > f.width);
  if (!detailed || !saturated || !landscape) throw new Error('no photos');
  for (const f of facts) console.log(`${f.name}: ${f.width} × ${f.height}, detail ${f.detail.toFixed(2)}, saturated ${(f.saturated * 100).toFixed(1)} %`);
  console.log(`most detailed ${detailed.name}; most saturated ${saturated.name}; landscape ${landscape.name}; portrait ${portrait?.name ?? 'none'}`);

  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await page.getByRole('button', { name: /Import photos/ }).first().click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: /Choose photos/ }).click();
  await (await chooser).setFiles(names.map((name) => join(photosDir, name)));
  await page.getByRole('button', { name: new RegExp(`^Import ${names.length} photo`) }).click();
  await expect(importStrip(page)).toHaveCount(0, { timeout: 120_000 });
  await page.getByRole('button', { name: /^All photos/ }).click();
  const dialog = page.getByRole('dialog');
  const open = async (name: string) => {
    // Each picture starts from the defaults, not from the last export's choices.
    await page.evaluate(() => localStorage.removeItem('photonamous.exportSettings'));
    await page.locator(`[role="gridcell"][title="${name}"]`).click();
    await page.getByRole('button', { name: /^Export 1/ }).click();
    await expect(dialog).toBeVisible();
    await previewDrawn(page);
  };
  const image = page.getByTestId('export-preview-image');

  // The Size tab with sharpening for matte paper; the Watermark tab filled in; the preview with the mark, in Fit and at 100 %.
  await open(detailed.name);
  await chooseSharpening(page, 'Matte paper', 'Standard');
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-10-size-sharpen-matte-standard.png') });
  await addWatermark(page, { text: MARK_TEXT });
  await expect(image).toHaveAttribute('data-view', 'fit');
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-11-watermark-tab.png') });
  await image.screenshot({ path: join(outDir, 'dialog-12-preview-fit-watermark.png') });
  await dialog.getByRole('button', { name: 'Show at 100 %' }).click();
  await expect(image).toHaveAttribute('data-view', 'actual', { timeout: 120_000 });
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-13-preview-100.png') });
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // The gamut warning, on the most saturated photo.
  await open(saturated.name);
  const outside = dialog.getByRole('button', { name: 'Show colours outside sRGB' });
  if ((await outside.getAttribute('aria-disabled')) === 'true') console.log(`the gamut warning is not offered: ${await outside.getAttribute('title')}`);
  else {
    const before = await image.getAttribute('src');
    await outside.click();
    await expect(image).not.toHaveAttribute('src', before ?? '', { timeout: 120_000 });
    await previewDrawn(page);
    await expect(image).toHaveAttribute('data-gamut-warning', 'true');
    await page.screenshot({ path: join(outDir, 'dialog-14-gamut-warning.png') });
    await image.screenshot({ path: join(outDir, 'dialog-14b-gamut-warning-preview.png') });
    await outside.click();
    await expect(image).toHaveAttribute('data-gamut-warning', 'false', { timeout: 120_000 });
    await previewDrawn(page);
    await image.screenshot({ path: join(outDir, 'dialog-14c-gamut-warning-off-preview.png') });
  }

  // The File tab with WebP.
  await exportTab(page, 'File');
  await dialog.getByRole('radio', { name: /^WebP/ }).check();
  await page.screenshot({ path: join(outDir, 'dialog-15-file-webp.png') });
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  // On a phone, the Watermark tab: the six tabs wrapped.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.removeItem('photonamous.exportSettings'));
  await page.locator(`[role="gridcell"][title="${landscape.name}"]`).click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Export/ }).click();
  await expect(dialog).toBeVisible();
  await previewDrawn(page);
  await addWatermark(page, { text: MARK_TEXT });
  await previewDrawn(page);
  await page.screenshot({ path: join(outDir, 'dialog-16-phone-watermark-preview.png') });
  await dialog.getByRole('tablist', { name: 'Export choices' }).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: join(outDir, 'dialog-16b-phone-watermark-tabs.png') });
  await dialog.getByRole('slider', { name: 'Margin' }).evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await page.screenshot({ path: join(outDir, 'dialog-16c-phone-watermark-controls.png') });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.setViewportSize({ width: 1440, height: 900 });

  // Sharpening: the most detailed photo at 2048 px, as 8-bit PNGs, off and the nine, each with the middle at its own pixels.
  const sharpenSample = async (kind: SharpenChoice, amount: SharpenAmountChoice | undefined, file: string): Promise<Buffer> => {
    await open(detailed.name);
    await page.getByRole('radio', { name: /^PNG/ }).check();
    await page.getByRole('radio', { name: /^8-bit/ }).check();
    await exportTab(page, 'Size');
    await page.getByRole('combobox', { name: 'Size' }).selectOption('long');
    await page.getByRole('spinbutton', { name: 'Pixels' }).fill('2048');
    await chooseSharpening(page, kind, amount);
    const bytes = await exported(page);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    expect(Math.max(width, height)).toBe(2048);
    save(`sharpen-${file}.png`, bytes);
    save(`crop-sharpen-${file}.png`, await crop(page, bytes, { x: Math.round((width - 600) / 2), y: Math.round((height - 600) / 2), width: 600, height: 600 }, 1));
    return bytes;
  };
  const off = await sharpenSample('Off', undefined, 'off');
  for (const { kind, file } of SHARPEN_KINDS) {
    for (const amount of SHARPEN_AMOUNTS) {
      const bytes = await sharpenSample(kind, amount, `${file}-${amount.toLowerCase()}`);
      const d = await compareDecoded(page, bytes, off);
      console.log(`sharpen ${file} ${amount.toLowerCase()} against off: mean ${d.mean.toFixed(3)}, largest ${d.max}`);
      expect(d.mean, `${kind} ${amount} changes the picture`).toBeGreaterThan(0);
    }
  }

  // The watermark: its colours, faces, places, sizes and opacities, on a landscape and a portrait photo, in a frame and as a WebP.
  const tall = portrait ?? landscape;
  const samples: readonly { file: string; photo: PhotoFacts; mark: WatermarkChoice; framed?: boolean; webp?: boolean }[] = [
    { file: 'watermark-1-landscape-white-inter-bottom-right-3-70.jpg', photo: landscape, mark: { text: MARK_TEXT, colour: 'White', font: 'Inter', place: 'Bottom right', size: 3, opacity: 70 } },
    { file: 'watermark-2-landscape-black-mono-top-left-8-100.jpg', photo: landscape, mark: { text: MARK_TEXT, colour: 'Black', font: 'Monospace', place: 'Top left', size: 8, opacity: 100 } },
    { file: 'watermark-3-landscape-white-inter-centre-8-100.jpg', photo: landscape, mark: { text: MARK_TEXT, colour: 'White', font: 'Inter', place: 'Centre', size: 8, opacity: 100 } },
    { file: 'watermark-4-portrait-white-mono-bottom-right-8-70.jpg', photo: tall, mark: { text: MARK_TEXT, colour: 'White', font: 'Monospace', place: 'Bottom right', size: 8, opacity: 70 } },
    { file: 'watermark-5-portrait-black-inter-centre-3-70.jpg', photo: tall, mark: { text: MARK_TEXT, colour: 'Black', font: 'Inter', place: 'Centre', size: 3, opacity: 70 } },
    { file: 'watermark-6-portrait-white-inter-top-left-3-100.jpg', photo: tall, mark: { text: MARK_TEXT, colour: 'White', font: 'Inter', place: 'Top left', size: 3, opacity: 100 } },
    { file: 'watermark-7-framed-white-inter-bottom-right-3-70.jpg', photo: landscape, mark: { text: MARK_TEXT, colour: 'White', font: 'Inter', place: 'Bottom right', size: 3, opacity: 70 }, framed: true },
    { file: 'watermark-8-webp-black-mono-bottom-right-3-70.webp', photo: tall, mark: { text: MARK_TEXT, colour: 'Black', font: 'Monospace', place: 'Bottom right', size: 3, opacity: 70 }, webp: true },
  ];
  for (const sample of samples) {
    await open(sample.photo.name);
    if (sample.webp) await dialog.getByRole('radio', { name: /^WebP/ }).check();
    await exportTab(page, 'Size');
    if (sample.framed) {
      await page.getByRole('combobox', { name: 'Size' }).selectOption('fixed');
      await border(page, '3', '#ffffff');
    } else {
      await page.getByRole('combobox', { name: 'Size' }).selectOption('long');
      await page.getByRole('spinbutton', { name: 'Pixels' }).fill('2048');
    }
    await addWatermark(page, sample.mark);
    await previewDrawn(page);
    const bytes = await exported(page);
    save(sample.file, bytes);
    const size = await page.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]));
      return { width: bitmap.width, height: bitmap.height };
    }, bytes.toString('base64'));
    console.log(`${sample.file}: ${size.width} × ${size.height}, ${bytes.length} bytes`);
    const region = markRegion(sample.mark.place ?? 'Bottom right', size.width, size.height);
    save(sample.file.replace(/\.(jpg|webp)$/, '-mark-1x.png'), await crop(page, bytes, region, 1));
  }
  if (!portrait) console.log('No photo of the eight is portrait: the portrait samples are of a landscape photo.');
  expect(errors).toEqual([]);
});
