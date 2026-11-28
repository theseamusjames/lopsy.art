import { expect, test, type Locator, type Page } from './test';
import { waitForReady } from './harness';
import { generatedJpeg, importFiles, tiles } from './library';

/**
 * Stepping along the filmstrip in the Edit view: from the moment the next
 * photo is the one open, nothing of the last one shows, while the next
 * one's original is read and decoded (seconds from Google Drive) and once
 * it is ready. The originals here come from This browser, at once; a
 * development build's `?original-delay=N` (src/app/original-delay.ts)
 * holds each read back as Drive would.
 */

/** Long enough to look at the stage while the next photo's original is held back. */
const ORIGINAL_DELAY_MS = 8000;

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/**
 * Mean colours of the stage as shown on screen (a screenshot, decoded by the
 * browser): strips at its left and right edges, and low in its middle, where
 * a portrait photo is below generatedJpeg's white circle.
 */
async function stageColours(page: Page, stage: Locator): Promise<{ left: Rgb; right: Rgb; lowMiddle: Rgb; background: Rgb }> {
  const box = await stage.boundingBox();
  if (!box) throw new Error('no stage');
  const png = await page.screenshot({ clip: box, animations: 'disabled' });
  const background = await stage.evaluate((el) => getComputedStyle(el).backgroundColor);
  return page.evaluate(
    async ({ base64, background }) => {
      const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const mean = (x: number, y: number, w: number, h: number) => {
        const data = ctx.getImageData(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let i = 0; i < data.length; i += 4) {
          r += data[i] ?? 0;
          g += data[i + 1] ?? 0;
          b += data[i + 2] ?? 0;
        }
        const n = data.length / 4;
        return { r: r / n, g: g / n, b: b / n };
      };
      const w = bitmap.width;
      const h = bitmap.height;
      // Clear of the corners' badges, and of the middle where a portrait photo sits.
      const strip = { y: h * 0.35, h: h * 0.3, w: w * 0.08 };
      const [r = 0, g = 0, b = 0] = (background.match(/\d+/g) ?? []).map(Number);
      return {
        left: mean(w * 0.04, strip.y, strip.w, strip.h),
        right: mean(w * 0.88, strip.y, strip.w, strip.h),
        lowMiddle: mean(w * 0.46, h * 0.7, w * 0.08, h * 0.08),
        background: { r, g, b },
      };
    },
    { base64: png.toString('base64'), background },
  );
}

/**
 * Starts watching the canvas: once it has been hidden (the next photo loading) and is shown again, what it holds at
 * that moment (before the browser paints it), read in the page as the stage's colours are.
 */
async function watchCanvasShown(page: Page): Promise<void> {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="edit-canvas"]');
    if (!canvas) throw new Error('no canvas');
    const win = window as unknown as { __shownCanvas?: Promise<{ left: number[]; right: number[]; lowMiddle: number[] }> };
    win.__shownCanvas = new Promise((resolve) => {
      let wasHidden = false;
      const observer = new MutationObserver(() => {
        if (canvas.dataset.shown !== 'true') {
          wasHidden = true;
          return;
        }
        if (!wasHidden) return;
        observer.disconnect();
        const copy = new OffscreenCanvas(100, 100);
        const ctx = copy.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(canvas, 0, 0, 100, 100);
        const mean = (x: number, y: number, w: number, h: number) => {
          const data = ctx.getImageData(x, y, w, h).data;
          const sum = [0, 0, 0];
          for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] = (sum[c] ?? 0) + (data[i + c] ?? 0);
          return sum.map((v) => v / (data.length / 4));
        };
        resolve({ left: mean(4, 35, 8, 30), right: mean(88, 35, 8, 30), lowMiddle: mean(46, 70, 8, 8) });
      });
      observer.observe(canvas, { attributes: true, attributeFilter: ['data-shown'] });
    });
  });
}

function distance(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
}

test('the next photo shows nothing of the last one while it loads, nor once it is ready', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(`/?original-delay=${ORIGINAL_DELAY_MS}`);
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  // A green landscape and a purple portrait: the landscape is wider than the portrait's preview on the stage.
  await importFiles(page, [
    { name: 'wide.jpg', buffer: await generatedJpeg(page, 120, 1800, 1000) },
    { name: 'tall.jpg', buffer: await generatedJpeg(page, 280, 800, 1200) },
  ]);
  await page.getByRole('button', { name: /^All photos/ }).click();
  await expect(tiles(page)).toHaveCount(2);
  for (const tile of await tiles(page).all()) await expect(tile).toHaveAttribute('data-preview-hash', /.+/, { timeout: 60_000 });

  const wideTile = page.locator('[data-asset-id]', { has: page.getByRole('button', { name: 'Edit wide.jpg' }) });
  await wideTile.hover();
  await wideTile.getByRole('button', { name: 'Edit wide.jpg' }).click();
  await waitForReady(page, 120_000);
  const edit = page.getByTestId('edit-view');
  await expect(edit.getByRole('heading', { name: 'wide.jpg' })).toBeVisible();
  const stage = edit.getByRole('group', { name: 'Photo', exact: true });

  // The landscape fills the stage from side to side: its green is at both edges.
  const wide = await stageColours(page, stage);
  expect(distance(wide.left, wide.background)).toBeGreaterThan(30);
  expect(distance(wide.right, wide.background)).toBeGreaterThan(30);

  // The pointer over the photo shows its colour.
  const box = await stage.boundingBox();
  if (!box) throw new Error('no stage');
  await page.mouse.move(box.x + box.width * 0.08, box.y + box.height * 0.5);
  await page.mouse.move(box.x + box.width * 0.08 + 4, box.y + box.height * 0.5);
  await expect(edit.getByTestId('pixel-readout')).toBeVisible();
  await expect(edit.getByTestId('histogram')).toHaveAttribute('data-ready', 'true');

  // To the portrait, with the arrow key, from outside the stage (where the arrows pan): as after clicking a panel.
  await watchCanvasShown(page);
  const strip = edit.getByRole('navigation', { name: 'Filmstrip' });
  const isWideFirst = (await strip.getByRole('button').first().getAttribute('aria-current')) === 'true';
  await page.locator('body').press(isWideFirst ? 'ArrowRight' : 'ArrowLeft');
  await expect(edit.getByRole('heading', { name: 'tall.jpg' })).toBeVisible();
  await expect(edit).toHaveAttribute('data-status', 'loading');

  // Its stored preview, decoded, over a stage that shows nothing else: no green at the sides, no readout, no histogram.
  const preview = edit.getByTestId('stored-preview');
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const loading = await stageColours(page, stage);
  expect(distance(loading.left, loading.background)).toBeLessThan(8);
  expect(distance(loading.right, loading.background)).toBeLessThan(8);
  expect(loading.lowMiddle.b).toBeGreaterThan(loading.lowMiddle.g + 30);
  await expect(edit.getByTestId('pixel-readout')).toHaveCount(0);
  await expect(edit.getByTestId('histogram')).not.toHaveAttribute('data-ready', 'true');
  await expect(edit.getByTestId('zoom-readout')).toHaveValue('100%');
  // All of that was seen while the original was still held back.
  await expect(edit).toHaveAttribute('data-status', 'loading');
  await expect(edit.getByTestId('edit-canvas')).toHaveAccessibleName('tall.jpg, loading');

  // Ready: the portrait alone, from the engine, from the moment the canvas is shown again.
  await waitForReady(page, 120_000);
  const shown = await page.evaluate(() => (window as unknown as { __shownCanvas: Promise<{ left: number[]; right: number[]; lowMiddle: number[] }> }).__shownCanvas);
  const [, shownG = 0, shownB = 0] = shown.lowMiddle;
  expect(shownB).toBeGreaterThan(shownG + 30);
  for (const side of [shown.left, shown.right]) {
    const [r = 0, g = 0] = side;
    expect(g).toBeLessThan(r + 10);
  }
  await expect(preview).toHaveCount(0);
  const tall = await stageColours(page, stage);
  expect(tall.lowMiddle.b).toBeGreaterThan(tall.lowMiddle.g + 30);
  expect(tall.left.g).toBeLessThan(tall.left.r + 10);
  expect(tall.right.g).toBeLessThan(tall.right.r + 10);
  await expect(edit.getByTestId('histogram')).toHaveAttribute('data-ready', 'true');
});
