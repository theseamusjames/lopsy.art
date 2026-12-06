import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from './test';
import { harnessSteps, imageStats, openHarness, previewCount, settledPreview, waitForPreview, waitForReady } from './harness';
import { showGroup } from './edit-panel';

/**
 * The black & white mix (FEATURES.md, "Black & white mix"): on a drawn
 * chart of the eight hue bands' colours, choosing Monochrome puts the mix
 * where Color by hue was, each band's slider moves its own colour's grey
 * and leaves the others', the photo stays grey, Auto sets a mix from the
 * photo's colours, and a colour grade still tones the greys. (Its eye is
 * `withoutSections`', unit tested: previews wait while a section is hidden.)
 */

/** The chart's colours, in band order (red … magenta), four across and two down. */
const CHART = ['#c83c3c', '#d2822d', '#c8b432', '#3ca03c', '#32aab4', '#3c5ac8', '#8c46c8', '#c83ca0'] as const;
const COLS = 4;
const ROWS = 2;
const RED = 0;
const GREEN = 3;
const AQUA = 4;
const BLUE = 5;

async function openChart(page: Page): Promise<void> {
  await openHarness(page);
  await page.evaluate(
    async ({ colours, cols, rows }) => {
      const cell = 120;
      const canvas = new OffscreenCanvas(cols * cell, rows * cell);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      colours.forEach((colour, i) => {
        ctx.fillStyle = colour;
        ctx.fillRect((i % cols) * cell, Math.floor(i / cols) * cell, cell, cell);
      });
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'chart.png', { type: 'image/png' }));
      const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
      if (!input) throw new Error('no file input');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { colours: [...CHART], cols: COLS, rows: ROWS },
  );
  await waitForReady(page);
  await waitForPreview(page, 0);
  // The profile, Color by hue, the mix and Color Grading are Color's.
  await showGroup(page, 'Color');
}

interface Cell {
  /** Rec. 709 luminance of the cell's middle, 0..255. */
  readonly luma: number;
  /** The largest difference between two of its channels: 0 for a grey. */
  readonly chroma: number;
  readonly red: number;
  readonly blue: number;
}

/** Each chart cell of preview `index`, measured over its middle half (away from the edges' resampling). */
async function cells(page: Page, index: number): Promise<Cell[]> {
  return page.evaluate(
    async ({ index, cols, rows }) => {
      const blob = window.__photosHarness?.previews[index]?.screen;
      if (!blob) throw new Error(`no preview ${index}`);
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const cw = bitmap.width / cols;
      const ch = bitmap.height / rows;
      const out = [];
      for (let i = 0; i < cols * rows; i++) {
        const x0 = Math.round((i % cols) * cw + cw / 4);
        const y0 = Math.round(Math.floor(i / cols) * ch + ch / 4);
        const data = ctx.getImageData(x0, y0, Math.max(1, Math.round(cw / 2)), Math.max(1, Math.round(ch / 2))).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let chroma = 0;
        const n = data.length / 4;
        for (let k = 0; k < data.length; k += 4) {
          const pr = data[k] ?? 0;
          const pg = data[k + 1] ?? 0;
          const pb = data[k + 2] ?? 0;
          r += pr;
          g += pg;
          b += pb;
          chroma = Math.max(chroma, Math.abs(pr - pg), Math.abs(pg - pb), Math.abs(pr - pb));
        }
        out.push({ luma: (0.2126 * r + 0.7152 * g + 0.0722 * b) / n, chroma, red: r / n, blue: b / n });
      }
      return out;
    },
    { index, cols: COLS, rows: ROWS },
  );
}

const BANDS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'] as const;

const mixSection = (page: Page) => page.getByRole('region', { name: 'Black & white mix', exact: true });

async function setBand(page: Page, band: string, value: string): Promise<void> {
  const readout = mixSection(page).getByLabel(`${band} value`, { exact: true });
  await readout.fill(value);
  await readout.press('Enter');
}

/** Chooses Monochrome and answers the settled preview's cells. */
async function chooseMonochrome(page: Page): Promise<Cell[]> {
  const count = await previewCount(page);
  await page.getByRole('combobox', { name: 'Profile' }).selectOption({ label: 'Monochrome' });
  return cells(page, await settledPreview(page, count));
}

test.describe('Black & white mix', () => {
  test('takes Color by hue’s place while the photo is monochrome', async ({ page }) => {
    await openChart(page);
    const panel = page.getByTestId('edit-panel');
    await expect(panel.getByRole('region', { name: 'Color by hue', exact: true })).toBeVisible();
    await expect(mixSection(page)).toHaveCount(0);
    await chooseMonochrome(page);
    await expect(mixSection(page)).toBeVisible();
    await expect(panel.getByRole('region', { name: 'Color by hue', exact: true })).toHaveCount(0);
    await expect(mixSection(page).getByRole('slider')).toHaveCount(8);
    await page.getByRole('combobox', { name: 'Profile' }).selectOption({ label: 'Standard' });
    await expect(mixSection(page)).toHaveCount(0);
  });

  test('each band moves its own colour’s grey, and the photo stays grey', async ({ page }) => {
    await openChart(page);
    const grey = await chooseMonochrome(page);
    for (const cell of grey) expect(cell.chroma).toBeLessThanOrEqual(3);

    let count = await previewCount(page);
    await setBand(page, 'Red', '80');
    const redUp = await cells(page, await settledPreview(page, count));
    expect(redUp[RED]!.luma).toBeGreaterThan(grey[RED]!.luma + 15);
    for (const i of [GREEN, AQUA, BLUE]) expect(Math.abs(redUp[i]!.luma - grey[i]!.luma), `cell ${i}`).toBeLessThanOrEqual(2);

    count = await previewCount(page);
    await setBand(page, 'Blue', '-80');
    const blueDown = await cells(page, await settledPreview(page, count));
    expect(blueDown[BLUE]!.luma).toBeLessThan(grey[BLUE]!.luma - 10);
    expect(Math.abs(blueDown[RED]!.luma - redUp[RED]!.luma)).toBeLessThanOrEqual(2);
    expect(Math.abs(blueDown[GREEN]!.luma - grey[GREEN]!.luma)).toBeLessThanOrEqual(2);
    for (const cell of blueDown) expect(cell.chroma).toBeLessThanOrEqual(3);

    expect(await harnessSteps(page)).toEqual(['Profile: Monochrome', 'Black & white red +80', 'Black & white blue −80']);

  });

  test('a mix of almost nothing renders as the profile’s own grey', async ({ page }) => {
    await openChart(page);
    const grey = await chooseMonochrome(page);
    const count = await previewCount(page);
    for (const band of BANDS) await setBand(page, band, '1');
    await expect.poll(() => harnessSteps(page)).toHaveLength(1 + BANDS.length);
    const barely = await cells(page, await settledPreview(page, count));
    // A mix of 1 moves a vivid colour 0.02 of a stop, about one level: no jump from the profile's grey.
    grey.forEach((cell, i) => expect(Math.abs(barely[i]!.luma - cell.luma), `cell ${i}`).toBeLessThanOrEqual(1.5));
  });

  test('Auto sets a mix from the photo’s colours, in one step', async ({ page }) => {
    await openChart(page);
    await chooseMonochrome(page);
    await mixSection(page).getByRole('button', { name: 'Auto Black & white mix' }).click();
    await expect.poll(() => harnessSteps(page)).toEqual(['Profile: Monochrome', 'Auto black & white mix']);
    // The readouts write a minus sign, not a hyphen.
    const values = () => Promise.all(BANDS.map(async (band) => Number((await mixSection(page).getByLabel(`${band} value`, { exact: true }).inputValue()).replace('\u2212', '-'))));
    await expect.poll(async () => (await values()).some((v) => v !== 0)).toBe(true);
    for (const v of await values()) expect(Math.abs(v)).toBeLessThanOrEqual(60);
  });

  test('a colour grade tones the black and white', async ({ page }) => {
    await openChart(page);
    await chooseMonochrome(page);
    await setBand(page, 'Red', '60');
    await expect.poll(() => harnessSteps(page)).toHaveLength(2);
    const count = await previewCount(page);
    const grading = page.getByRole('region', { name: 'Color Grading' });
    await grading.getByRole('tab', { name: 'Global' }).click();
    for (const [label, value] of [['Hue value', '40'], ['Saturation value', '60']] as const) {
      const box = grading.getByLabel(label);
      await box.fill(value);
      await box.press('Enter');
    }
    await expect.poll(() => harnessSteps(page)).toHaveLength(4);
    const toned = await cells(page, await settledPreview(page, count));
    for (const cell of toned) {
      expect(cell.red).toBeGreaterThan(cell.blue + 4);
    }
  });

  /**
   * A RAW photo keeps its colour in the RAW step while a mix is set, and
   * the look pass takes it away from the same luminance: a mix of almost
   * nothing is the Monochrome profile's own grey, and a real one moves it
   * and stays grey. Needs LOPSY_RAF_SAMPLES.
   */
  test('on a RAF, a mix moves the greys from the profile’s own', async ({ page }) => {
    const dir = process.env.LOPSY_RAF_SAMPLES;
    const name = dir && existsSync(dir) ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.raf')).sort()[0] : undefined;
    test.skip(!dir || !name, 'Set LOPSY_RAF_SAMPLES to a directory of RAF files to run this test');
    test.setTimeout(10 * 60_000);
    await openHarness(page, { fullSize: 'held' });
    await page.getByTestId('harness-file').setInputFiles(join(dir ?? '', name ?? ''));
    await waitForReady(page, 120_000);
    await showGroup(page, 'Color');
    await waitForPreview(page, 0, 5 * 60_000);
    let count = await previewCount(page);
    await page.getByRole('combobox', { name: 'Profile' }).selectOption({ label: 'Monochrome' });
    const grey = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    expect(Math.abs(grey.red - grey.blue)).toBeLessThan(1);

    count = await previewCount(page);
    for (const band of BANDS) await setBand(page, band, '1');
    await expect.poll(() => harnessSteps(page)).toHaveLength(1 + BANDS.length);
    const barely = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    expect(Math.abs(barely.mean - grey.mean)).toBeLessThan(0.5);
    expect(Math.abs(barely.spread - grey.spread)).toBeLessThan(0.5);

    count = await previewCount(page);
    await mixSection(page).getByRole('button', { name: 'Auto Black & white mix' }).click();
    await expect.poll(() => harnessSteps(page)).toHaveLength(2 + BANDS.length);
    const mixed = await imageStats(page, { kind: 'preview', index: await settledPreview(page, count), which: 'screen' });
    expect(Math.abs(mixed.red - mixed.blue)).toBeLessThan(1);
    expect(Math.abs(mixed.mean - grey.mean) + Math.abs(mixed.spread - grey.spread)).toBeGreaterThan(0.5);
  });
});
