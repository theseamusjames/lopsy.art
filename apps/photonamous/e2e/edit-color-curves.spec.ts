import { expect, test, type Locator, type Page } from './test';
import { harnessSteps, openHarness, settledPreview, waitForPreview, waitForReady } from './harness';

/**
 * Color curves (hue by hue, saturation by hue, lightness by hue,
 * saturation by lightness) on a drawn hue ramp: each curve, bent from the
 * keyboard or by a drag, changes the hues (or lightnesses) it is bent at
 * in the export and leaves the others, and the greys, as they were; each
 * edit is one history step, and Reset puts them back.
 */

// The tests run as a person who has Color curves open.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('photonamous.edit-tools-open', JSON.stringify({ colorCurves: true }));
    localStorage.setItem('photonamous.edit-group', 'color');
  });
});

/** Fractions of the picture's height that each band of the ramp covers. */
const BANDS = {
  /** Every hue left to right (HSL 0° to 360°), saturated, at mid lightness. */
  bright: [0.04, 0.3],
  /** The same hues, dark. */
  dark: [0.38, 0.6],
  /** A mid grey. */
  grey: [0.7, 0.8],
  /** A grey with a faint warm cast: colour a hue curve must not pick out. */
  nearGrey: [0.88, 0.98],
} as const;

/** Draws the ramp in the page and opens it in the harness as a PNG, so no JPEG chroma blur meets the curves. */
async function openHueRamp(page: Page): Promise<void> {
  await openHarness(page);
  await page.evaluate(async (bands) => {
    const width = 720;
    const height = 360;
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, width, height);
    const ramp = (lightness: number, [y0, y1]: readonly [number, number]) => {
      const gradient = ctx.createLinearGradient(0, 0, width, 0);
      for (let h = 0; h <= 360; h += 15) gradient.addColorStop(h / 360, `hsl(${h}, 85%, ${lightness}%)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, y0 * height, width, (y1 - y0) * height);
    };
    ramp(50, bands.bright);
    ramp(15, bands.dark);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, bands.grey[0] * height, width, (bands.grey[1] - bands.grey[0]) * height);
    ctx.fillStyle = 'rgb(133, 128, 125)';
    ctx.fillRect(0, bands.nearGrey[0] * height, width, (bands.nearGrey[1] - bands.nearGrey[0]) * height);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'hue-ramp.png', { type: 'image/png' }));
    const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
    if (!input) throw new Error('no file input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, BANDS);
  await waitForReady(page);
  await waitForPreview(page, 0);
}

interface Region {
  /** Mean R, G, B (0..255). */
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** Mean over the pixels of max(R, G, B) − min(R, G, B): how far from grey. */
  readonly chroma: number;
}

/** Measures a rectangle of export `index` (fractions of its width and height), decoded in the page. */
async function region(page: Page, index: number, x: readonly [number, number], y: readonly [number, number]): Promise<Region> {
  return page.evaluate(
    async ({ index, x, y }) => {
      const blob = window.__photosHarness?.exports[index]?.blob;
      if (!blob) throw new Error(`no export ${index}`);
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const x0 = Math.round(x[0] * bitmap.width);
      const y0 = Math.round(y[0] * bitmap.height);
      const w = Math.max(1, Math.round((x[1] - x[0]) * bitmap.width));
      const h = Math.max(1, Math.round((y[1] - y[0]) * bitmap.height));
      const data = ctx.getImageData(x0, y0, w, h).data;
      let r = 0;
      let g = 0;
      let b = 0;
      let chroma = 0;
      const n = data.length / 4;
      for (let i = 0; i < data.length; i += 4) {
        const pr = data[i] ?? 0;
        const pg = data[i + 1] ?? 0;
        const pb = data[i + 2] ?? 0;
        r += pr;
        g += pg;
        b += pb;
        chroma += Math.max(pr, pg, pb) - Math.min(pr, pg, pb);
      }
      return { r: r / n, g: g / n, b: b / n, chroma: chroma / n };
    },
    { index, x, y },
  );
}

/** A narrow column of the ramp at an HSL hue in degrees. */
function atHue(hue: number): readonly [number, number] {
  return [hue / 360 - 0.008, hue / 360 + 0.008];
}

async function exportOne(page: Page): Promise<number> {
  const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
  await page.getByRole('button', { name: 'Export' }).click();
  await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count, { timeout: 60_000 });
  return count;
}

function colorCurves(page: Page): Locator {
  return page.getByTestId('edit-panel').getByRole('region', { name: 'Color curves', exact: true });
}

/** Opens a curve's tab and presses `keys` on one of its points, as one gesture each. */
async function keysOnPoint(page: Page, tab: string, point: string, keys: readonly string[]): Promise<void> {
  const section = colorCurves(page);
  await section.getByRole('tab', { name: tab }).click();
  const slider = section.getByRole('slider', { name: point, exact: true });
  await slider.focus();
  for (const key of keys) await page.keyboard.press(key);
}

async function settle(page: Page): Promise<void> {
  await settledPreview(page, 0);
}

/**
 * The export to compare with, taken once the look pass draws: with it on,
 * the output step maps the picture from Rec. 2020 rather than the photo's
 * own sRGB, which moves the most saturated colours a little whatever the
 * edit (output::source_gamut). Magenta's lightness by hue up a step (a
 * fiftieth of a stop, on hues no check reads) turns it on.
 */
async function baseline(page: Page): Promise<number> {
  await keysOnPoint(page, 'Lightness by hue', 'Point 6', ['ArrowUp']);
  await settle(page);
  return exportOne(page);
}

test('Saturation by hue takes the greens to grey and leaves the other hues and the greys alone', async ({ page }) => {
  await openHueRamp(page);
  const plain = await exportOne(page);
  const before = await baseline(page);
  // Point 3 of a flat hue curve is green's (OkLCh 142°, HSL 120°).
  await keysOnPoint(page, 'Saturation by hue', 'Point 3', ['Home']);
  await expect(colorCurves(page).getByRole('slider', { name: 'Point 3', exact: true })).toHaveAttribute('aria-valuetext', 'hue 142°, green: saturation −100');
  await settle(page);
  const after = await exportOne(page);

  const green = [await region(page, before, atHue(120), BANDS.bright), await region(page, after, atHue(120), BANDS.bright)] as const;
  console.log(`green chroma ${green[0].chroma.toFixed(1)} → ${green[1].chroma.toFixed(1)}`);
  expect(green[1].chroma).toBeLessThan(green[0].chroma * 0.2);
  for (const hue of [10, 30, 240]) {
    const [a, b] = [await region(page, before, atHue(hue), BANDS.bright), await region(page, after, atHue(hue), BANDS.bright)];
    expect(Math.abs(b.chroma - a.chroma), `hue ${hue}`).toBeLessThan(2);
  }
  for (const band of [BANDS.grey, BANDS.nearGrey]) {
    const [a, b] = [await region(page, before, [0.1, 0.9], band), await region(page, after, [0.1, 0.9], band)];
    expect(Math.abs(b.r - a.r) + Math.abs(b.g - a.g) + Math.abs(b.b - a.b)).toBeLessThan(1.5);
  }
  expect(await harnessSteps(page)).toEqual(['Color curves: Lightness by hue', 'Color curves: Saturation by hue']);
  await expect(colorCurves(page).getByRole('tab', { name: 'Saturation by hue (changed)' })).toBeVisible();

  // Reset flattens both as one step: the export is the photo's own again.
  await colorCurves(page).getByRole('button', { name: 'Reset Color curves' }).click();
  expect(await harnessSteps(page)).toEqual(['Color curves: Lightness by hue', 'Color curves: Saturation by hue', 'Reset Color curves']);
  await expect(colorCurves(page).getByRole('tab', { name: 'Saturation by hue', exact: true })).toBeVisible();
  await settle(page);
  const reset = await exportOne(page);
  for (const hue of [10, 120, 240]) {
    const [a, b] = [await region(page, plain, atHue(hue), BANDS.bright), await region(page, reset, atHue(hue), BANDS.bright)];
    expect(Math.abs(b.r - a.r) + Math.abs(b.g - a.g) + Math.abs(b.b - a.b), `hue ${hue} after Reset`).toBeLessThan(1);
  }
});

test('Hue by hue turns the greens toward blue, and Lightness by hue brightens the blues', async ({ page }) => {
  await openHueRamp(page);
  const before = await baseline(page);
  // Green's point to the top: +90°, from OkLCh 142° to about 232°, a cyan blue.
  await keysOnPoint(page, 'Hue by hue', 'Point 3', ['End']);
  // Blue's (OkLCh 264°, HSL 240°) up by half: one stop brighter.
  await keysOnPoint(page, 'Lightness by hue', 'Point 5', ['PageUp', 'PageUp', 'PageUp', 'PageUp', 'PageUp']);
  await settle(page);
  const after = await exportOne(page);
  expect(await harnessSteps(page)).toEqual(['Color curves: Lightness by hue', 'Color curves: Hue by hue', ...Array<string>(5).fill('Color curves: Lightness by hue')]);

  const [g0, g1] = [await region(page, before, atHue(120), BANDS.bright), await region(page, after, atHue(120), BANDS.bright)];
  console.log(`green ${JSON.stringify(g0)} → ${JSON.stringify(g1)}`);
  expect(g1.b).toBeGreaterThan(g0.b + 60);
  expect(g1.g).toBeLessThan(g0.g);
  // Measured on the dark blues, which a stop does not take past white.
  const [b0, b1] = [await region(page, before, atHue(240), BANDS.dark), await region(page, after, atHue(240), BANDS.dark)];
  console.log(`blue ${JSON.stringify(b0)} → ${JSON.stringify(b1)}`);
  expect(b1.b).toBeGreaterThan(b0.b + 20);
  // Red is under neither change.
  const [r0, r1] = [await region(page, before, atHue(10), BANDS.bright), await region(page, after, atHue(10), BANDS.bright)];
  expect(Math.abs(r1.r - r0.r) + Math.abs(r1.g - r0.g) + Math.abs(r1.b - r0.b)).toBeLessThan(3);
  const [n0, n1] = [await region(page, before, [0.1, 0.9], BANDS.nearGrey), await region(page, after, [0.1, 0.9], BANDS.nearGrey)];
  expect(Math.abs(n1.r - n0.r) + Math.abs(n1.g - n0.g) + Math.abs(n1.b - n0.b)).toBeLessThan(1.5);
});

test('Saturation by lightness drawn down at the dark end mutes the dark colours far more than the bright ones', async ({ page }) => {
  await openHueRamp(page);
  const before = await exportOne(page);
  const section = colorCurves(page);
  await section.getByRole('tab', { name: 'Saturation by lightness' }).click();
  // A drag: a press on the line at 0.4 adds a point there, dragged down to the bottom.
  const editor = section.getByRole('group', { name: 'Saturation by lightness', exact: true });
  const box = await editor.boundingBox();
  if (!box) throw new Error('no curve editor');
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 1.02, { steps: 6 });
  await page.mouse.up();
  await expect(editor.getByRole('slider')).toHaveCount(3);
  // And the black point down too, from the keyboard.
  await keysOnPoint(page, 'Saturation by lightness', 'Black point', ['Home']);
  await settle(page);
  const after = await exportOne(page);
  expect(await harnessSteps(page)).toEqual(['Color curves: Saturation by lightness', 'Color curves: Saturation by lightness']);

  const ramp: readonly [number, number] = [0.05, 0.95];
  const [d0, d1] = [await region(page, before, ramp, BANDS.dark), await region(page, after, ramp, BANDS.dark)];
  const [l0, l1] = [await region(page, before, ramp, BANDS.bright), await region(page, after, ramp, BANDS.bright)];
  console.log(`dark chroma ${d0.chroma.toFixed(1)} → ${d1.chroma.toFixed(1)}, bright ${l0.chroma.toFixed(1)} → ${l1.chroma.toFixed(1)}`);
  const dark = d1.chroma / d0.chroma;
  expect(dark).toBeLessThan(0.35);
  expect(l1.chroma / l0.chroma).toBeGreaterThan(2 * dark);
});
