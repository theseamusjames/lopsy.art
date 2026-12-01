import { expect, test, type Page } from './test';
import { harnessSteps as steps, openHarness, waitForPreview, waitForReady } from './harness';
import { newMask, setMaskValue } from './masks';
import { NONE, clientAt, coloursAt, isRed, luma, openPictures, photoBox, type PhotoBox, type PhotoPoint } from './mask-probe';

/**
 * Masks that follow the picture: a brush stroke that follows edges stops
 * where the photo changes under it, and a range's Smoothness evens out the
 * speckle noise leaves in it while its edge stays where it is.
 */

/** A rectangle of the photo, in fractions of its width and height. */
interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * The luma of every screen pixel of the canvas inside `rect` of the photo,
 * row by row, from a screenshot the browser decodes. Two reads of the same
 * view line up pixel for pixel.
 */
async function lumaIn(page: Page, box: PhotoBox, rect: Rect): Promise<number[]> {
  await page.mouse.move(2, 2);
  const canvas = page.getByTestId('edit-canvas');
  const png = await canvas.screenshot();
  const cssWidth = (await canvas.boundingBox())?.width ?? 1;
  return page.evaluate(
    async ({ base64, box, rect, cssWidth }) => {
      const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const scale = bitmap.width / cssWidth;
      const x0 = Math.round((box.left + rect.x0 * box.width) * scale);
      const x1 = Math.round((box.left + rect.x1 * box.width) * scale);
      const y0 = Math.round((box.top + rect.y0 * box.height) * scale);
      const y1 = Math.round((box.top + rect.y1 * box.height) * scale);
      const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
      const out: number[] = [];
      for (let i = 0; i < data.length; i += 4) out.push(((data[i] ?? 0) + (data[i + 1] ?? 0) + (data[i + 2] ?? 0)) / 3);
      return out;
    },
    { base64: png.toString('base64'), box, rect, cssWidth },
  );
}

function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
}

function deviation(values: readonly number[]): number {
  const m = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
}

/** Each pixel's luma now over its luma in `plain`, read the same way: how much the edit darkened it. */
function ratios(now: readonly number[], plain: readonly number[]): number[] {
  return now.map((v, i) => v / Math.max(1, plain[i] ?? 1));
}

/**
 * Opens a test picture drawn in the page: a mid grey left half (light
 * enough to tell from the stage round the photo) and, on
 * the right, a light grey of noise (2 × 2 pixel cells, each its own level
 * from 150 to 210, the same every run), opened as a PNG.
 */
async function openNoisyPicture(page: Page): Promise<void> {
  await openHarness(page);
  await page.evaluate(async () => {
    const [width, height] = [720, 480];
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.fillStyle = '#5a5a5a';
    ctx.fillRect(0, 0, width / 2, height);
    let seed = 12345;
    for (let y = 0; y < height; y += 2) {
      for (let x = width / 2; x < width; x += 2) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        const v = 150 + Math.floor((seed / 2147483648) * 61);
        ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'noise.png', { type: 'image/png' }));
    const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
    if (!input) throw new Error('no file input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await waitForReady(page);
  await waitForPreview(page, 0);
}

function brushGroup(page: Page) {
  return page.getByRole('group', { name: 'Mask 1 brush', exact: true });
}

async function setBrushValue(page: Page, label: string, value: string): Promise<void> {
  const field = brushGroup(page).getByLabel(`${label} value`, { exact: true });
  await field.fill(value);
  await field.press('Enter');
}

async function setRangeValue(page: Page, label: string, value: string): Promise<void> {
  const field = page.getByRole('group', { name: 'Mask 1 brightness range' }).getByLabel(`${label} value`, { exact: true });
  await field.fill(value);
  await field.press('Enter');
}

/** Presses on the photo at `from`, moves to `to` and lets go: one stroke. */
async function paint(page: Page, box: PhotoBox, from: PhotoPoint, to: PhotoPoint): Promise<void> {
  const a = await clientAt(page, box, from);
  const b = await clientAt(page, box, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 20 });
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

/** Each live mask's first component's strokes' Follow edges, as the recipe the harness holds has them. */
async function followsOf(page: Page): Promise<(boolean | null)[]> {
  return page.evaluate(() => {
    const recipe = window.__photosHarness?.recipe as { areas?: Record<string, { components: { strokes?: { g?: boolean }[] }[] }> } | null | undefined;
    return Object.values(recipe?.areas ?? {}).flatMap((area) => (area.components[0]?.strokes ?? []).map((s) => s.g ?? null));
  });
}

const SKY = '#6a90d8';
const ROOF = '#8a6448';
/** On the sky, under the brush's centre line; on the roof, under its edge. */
const AT_SKY = { x: 0.3, y: 0.5 };
const AT_ROOF = { x: 0.53, y: 0.5 };

test.describe('Masks that follow the picture', () => {
  test('a brush stroke that follows edges darkens the sky it is painted on and stops at the roof; without, it crosses', async ({ page }) => {
    await openPictures(page, [
      { color: SKY, x: 0, y: 0, width: 0.5, height: 1 },
      { color: ROOF, x: 0.5, y: 0, width: 0.5, height: 1 },
    ]);
    await waitForReady(page);
    await waitForPreview(page, 0);
    const box = await photoBox(page);
    const plain = await coloursAt(page, box, [AT_SKY, AT_ROOF]);
    await page.getByRole('button', { name: 'Mask', exact: true }).click();
    await newMask(page, 'Brush');
    // 30 % of the long edge across, hard: the stroke along x = 0.4 reaches to 0.55.
    await setBrushValue(page, 'Size', '30');
    await setBrushValue(page, 'Feather', '0');
    const follow = brushGroup(page).getByRole('button', { name: 'Follow edges', exact: true });
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await paint(page, box, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.9 });
    expect(await followsOf(page)).toEqual([true]);
    await expect.poll(async () => isRed((await coloursAt(page, box, [AT_SKY]))[0] ?? NONE), { timeout: 15_000 }).toBe(false);
    const sky = luma(plain[0] ?? NONE);
    const roof = luma(plain[1] ?? NONE);
    await expect.poll(async () => luma((await coloursAt(page, box, [AT_SKY]))[0] ?? NONE), { timeout: 15_000 }).toBeLessThan(sky - 40);
    const followed = await coloursAt(page, box, [AT_SKY, AT_ROOF]);
    expect(Math.abs(luma(followed[1] ?? NONE) - roof), 'the roof under the brush is left alone').toBeLessThan(3);

    // The same stroke with Follow edges off, in place of the first: it darkens the roof too.
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => luma((await coloursAt(page, box, [AT_SKY]))[0] ?? NONE), { timeout: 15_000 }).toBeGreaterThan(sky - 3);
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    await paint(page, box, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.9 });
    expect(await followsOf(page)).toEqual([null]);
    await expect.poll(async () => luma((await coloursAt(page, box, [AT_ROOF]))[0] ?? NONE), { timeout: 15_000 }).toBeLessThan(roof - 30);
    expect(await steps(page)).toEqual(['Add brush mask', 'Mask 1 exposure −2.00', 'Mask 1: brush stroke', 'Mask 1: brush stroke']);
  });

  test("a brightness range's Smoothness evens out the speckle of noise and keeps its edge, as one step; 0 is the range pixel by pixel", async ({ page }) => {
    await openNoisyPicture(page);
    const box = await photoBox(page);
    const light: Rect = { x0: 0.62, y0: 0.2, x1: 0.92, y1: 0.8 };
    const darkEdge: Rect = { x0: 0.44, y0: 0.2, x1: 0.48, y1: 0.8 };
    const lightEdge: Rect = { x0: 0.52, y0: 0.2, x1: 0.56, y1: 0.8 };
    expect(box.width / box.height, 'the whole photo, both halves, is found').toBeCloseTo(1.5, 1);
    const plain = [await lumaIn(page, box, light), await lumaIn(page, box, darkEdge), await lumaIn(page, box, lightEdge)];
    await page.getByRole('button', { name: 'Mask', exact: true }).click();
    await newMask(page, 'Brightness range');
    await expect(page.getByTestId('range-picker')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('range-picker')).toHaveCount(0);
    // From the middle of the noise's lightness up, with no softness: about half its cells are in.
    await setRangeValue(page, 'From', '76');
    await setRangeValue(page, 'To', '100');
    await setRangeValue(page, 'Softness', '0');
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    const smoothness = page.getByRole('group', { name: 'Mask 1 brightness range' }).getByRole('slider', { name: 'Smoothness' });
    await expect(smoothness).toHaveValue('0');
    await page.waitForTimeout(500);
    await expect.poll(async () => mean(ratios(await lumaIn(page, box, light), plain[0] ?? [])), { timeout: 15_000 }).toBeLessThan(0.9);
    const speckled = ratios(await lumaIn(page, box, light), plain[0] ?? []);
    // Pixel by pixel, some cells are darkened two stops and others not at all.
    expect(deviation(speckled), 'unsmoothed, the range is speckled').toBeGreaterThan(0.2);
    expect(mean(ratios(await lumaIn(page, box, darkEdge), plain[1] ?? []))).toBeGreaterThan(0.97);

    await setRangeValue(page, 'Smoothness', '100');
    await expect(smoothness).toHaveValue('100');
    await expect
      .poll(async () => deviation(ratios(await lumaIn(page, box, light), plain[0] ?? [])), { timeout: 20_000 })
      .toBeLessThan(deviation(speckled) / 2.5);
    const smoothed = ratios(await lumaIn(page, box, light), plain[0] ?? []);
    expect(mean(smoothed), 'the light side is still in the mask').toBeLessThan(0.9);
    // The edge stays: the dark side next to it untouched, the light side next to it darkened.
    expect(mean(ratios(await lumaIn(page, box, darkEdge), plain[1] ?? []))).toBeGreaterThan(0.97);
    expect(mean(ratios(await lumaIn(page, box, lightEdge), plain[2] ?? []))).toBeLessThan(0.9);
    expect((await steps(page)).slice(-2)).toEqual(['Mask 1 exposure −2.00', 'Mask 1 brightness: smoothness 100']);
    const range = await page.evaluate(() => {
      const recipe = window.__photosHarness?.recipe as { areas?: Record<string, { components: { range?: Record<string, number> }[] }> } | null | undefined;
      return Object.values(recipe?.areas ?? {})[0]?.components[0]?.range;
    });
    expect(range).toEqual({ lo: 76, hi: 100, soft: 0, smooth: 100 });

    // Back to 0: the range pixel by pixel again, and stored as it was before Smoothness.
    await setRangeValue(page, 'Smoothness', '0');
    await expect
      .poll(async () => deviation(ratios(await lumaIn(page, box, light), plain[0] ?? [])), { timeout: 20_000 })
      .toBeGreaterThan(0.2);
    const again = await page.evaluate(() => {
      const recipe = window.__photosHarness?.recipe as { areas?: Record<string, { components: { range?: Record<string, number> }[] }> } | null | undefined;
      return Object.values(recipe?.areas ?? {})[0]?.components[0]?.range;
    });
    expect(again).toEqual({ lo: 76, hi: 100, soft: 0 });
  });
});
