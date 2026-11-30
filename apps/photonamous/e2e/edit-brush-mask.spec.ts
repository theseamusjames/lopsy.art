import { expect, test, type Page } from './test';
import { isChromium } from './gpu-args';
import { imageStats, openFlatImage, openHarness, waitForPreview, waitForReady } from './harness';
import { maskPanel, newMask, setMaskValue } from './masks';

/** A point on the photo as fractions of its width and height, as it is shown. */
interface PhotoPoint {
  readonly x: number;
  readonly y: number;
}

interface Probe {
  /** Where the photo is in the canvas, in CSS pixels from the canvas's top-left. */
  readonly box: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  /** Each point's colour, the mean of a 5 × 5 patch. */
  readonly colours: { readonly r: number; readonly g: number; readonly b: number }[];
}

/** The photo's light grey: a brush stroke with Exposure −2 stays well clear of the stage around it. */
const PHOTO_GREY = '#b4b4b4';

/**
 * The canvas as shown (a screenshot, decoded by the browser): where the
 * photo is, found as what differs from the stage's corner, and the colour
 * at each of `points` on it.
 */
async function probe(page: Page, points: readonly PhotoPoint[]): Promise<Probe> {
  const canvas = page.getByTestId('edit-canvas');
  const png = await canvas.screenshot();
  const cssWidth = (await canvas.boundingBox())?.width ?? 1;
  return page.evaluate(
    async ({ base64, points, cssWidth }) => {
      const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const { width, height } = bitmap;
      const data = ctx.getImageData(0, 0, width, height).data;
      const at = (x: number, y: number) => 4 * (y * width + x);
      const bg = [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0];
      const isPhoto = (x: number, y: number) => {
        const i = at(x, y);
        return [0, 1, 2].some((k) => Math.abs((data[i + k] ?? 0) - (bg[k] ?? 0)) > 24);
      };
      // Rows and columns mostly of photo: the readout, the brush's ring and the like over the canvas are small.
      const rows: number[] = [];
      for (let y = 0; y < height; y++) {
        let n = 0;
        for (let x = 0; x < width; x += 2) if (isPhoto(x, y)) n++;
        if (n > width / 8) rows.push(y);
      }
      const cols: number[] = [];
      for (let x = 0; x < width; x++) {
        let n = 0;
        for (let y = 0; y < height; y += 2) if (isPhoto(x, y)) n++;
        if (n > height / 8) cols.push(x);
      }
      if (rows.length === 0 || cols.length === 0) throw new Error('no photo on the canvas');
      const left = cols[0] ?? 0;
      const right = cols[cols.length - 1] ?? 0;
      const top = rows[0] ?? 0;
      const bottom = rows[rows.length - 1] ?? 0;
      // Screenshot pixels to CSS pixels (the device pixel ratio).
      const scale = width / cssWidth;
      const box = { left: left / scale, top: top / scale, width: (right - left + 1) / scale, height: (bottom - top + 1) / scale };
      const colours = points.map((p) => {
        const cx = Math.round((box.left + p.x * box.width) * scale);
        const cy = Math.round((box.top + p.y * box.height) * scale);
        const sum = [0, 0, 0];
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const i = at(Math.min(width - 1, Math.max(0, cx + dx)), Math.min(height - 1, Math.max(0, cy + dy)));
            for (let k = 0; k < 3; k++) sum[k] = (sum[k] ?? 0) + (data[i + k] ?? 0);
          }
        }
        return { r: (sum[0] ?? 0) / 25, g: (sum[1] ?? 0) / 25, b: (sum[2] ?? 0) / 25 };
      });
      return { box, colours };
    },
    { base64: png.toString('base64'), points, cssWidth },
  );
}

/** The client position of a point on the photo. */
async function clientAt(page: Page, p: PhotoPoint): Promise<{ x: number; y: number }> {
  const canvas = await page.getByTestId('edit-canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  const { box } = await probe(page, []);
  return { x: canvas.x + box.left + p.x * box.width, y: canvas.y + box.top + p.y * box.height };
}

/**
 * Presses on the photo at `from`, moves to `to` and, unless `isHeld`, lets
 * go: one stroke. Then the pointer leaves the photo, so neither the brush's
 * ring nor the pixel readout is over what is measured.
 */
async function paint(page: Page, from: PhotoPoint, to: PhotoPoint, options: { readonly isHeld?: boolean } = {}): Promise<void> {
  const a = await clientAt(page, from);
  const b = await clientAt(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 20 });
  if (options.isHeld) return;
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

const luma = (c: { r: number; g: number; b: number }) => (c.r + c.g + c.b) / 3;
const isRed = (c: { r: number; g: number; b: number }) => c.r - c.g > 40;

/** The harness's photo, a brush mask open on it, and its Size set (percent of the long edge) from the keyboard's route, the value box. */
async function openWithBrush(page: Page, size?: number): Promise<void> {
  await openHarness(page);
  await openFlatImage(page, PHOTO_GREY);
  await waitForReady(page);
  await waitForPreview(page, 0);
  await page.getByRole('button', { name: 'Mask', exact: true }).click();
  await newMask(page, 'Brush');
  await expect(page.getByRole('group', { name: 'Mask 1 brush' })).toBeVisible();
  if (size !== undefined) await setBrushValue(page, 'Size', String(size));
}

async function setBrushValue(page: Page, label: string, value: string): Promise<void> {
  const box = page.getByRole('group', { name: 'Mask 1 brush' }).getByLabel(`${label} value`, { exact: true });
  await box.fill(value);
  await box.press('Enter');
}

async function steps(page: Page): Promise<string[]> {
  return page.evaluate(() => [...(window.__photosHarness?.steps ?? [])]);
}

interface StoredStroke {
  readonly p: readonly number[];
  readonly e: boolean;
}

/** Each live mask's first component's strokes, as the recipe the harness holds has them. */
async function strokesOf(page: Page): Promise<StoredStroke[][]> {
  return page.evaluate(() => {
    const recipe = window.__photosHarness?.recipe as { areas?: Record<string, { components: { strokes?: StoredStroke[] }[] }> } | null | undefined;
    return Object.values(recipe?.areas ?? {}).map((area) => area.components[0]?.strokes ?? []);
  });
}

/** Waits until the red that shows for a moment after a stroke has gone. */
async function expectNoRed(page: Page, at: PhotoPoint): Promise<void> {
  await expect.poll(async () => isRed((await probe(page, [at])).colours[0] ?? { r: 0, g: 0, b: 0 }), { timeout: 15_000 }).toBe(false);
}

const ON = { x: 0.5, y: 0.25 };
const OFF = { x: 0.5, y: 0.75 };

test.describe('Brush masks', () => {
  test('a mouse stroke shows the mask in red along it while it is painted, and nowhere else', async ({ page }) => {
    await openWithBrush(page, 20);
    await paint(page, { x: 0.15, y: 0.25 }, { x: 0.85, y: 0.25 }, { isHeld: true });
    await expect.poll(async () => isRed((await probe(page, [ON])).colours[0] ?? { r: 0, g: 0, b: 0 }), { timeout: 15_000 }).toBe(true);
    const held = await probe(page, [ON, { x: 0.2, y: 0.25 }, OFF, { x: 0.98, y: 0.25 }, { x: 0.5, y: 0.5 }]);
    expect(held.colours.map(isRed)).toEqual([true, true, false, false, false]);
    await page.mouse.up();
    expect(await steps(page)).toEqual(['Add brush mask', 'Mask 1: brush stroke']);
    // It shows for a moment after, then the photo is plain again.
    await expectNoRed(page, ON);
  });

  test('with Exposure lowered the painted part is darker, on screen and in the export; an erase stroke takes it away', async ({ page }) => {
    await openWithBrush(page, 20);
    const [plain] = (await probe(page, [ON])).colours;
    await paint(page, { x: 0.1, y: 0.25 }, { x: 0.9, y: 0.25 });
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await expectNoRed(page, ON);
    await expect.poll(async () => luma((await probe(page, [ON])).colours[0] ?? plain ?? { r: 0, g: 0, b: 0 }), { timeout: 15_000 }).toBeLessThan(luma(plain ?? { r: 0, g: 0, b: 0 }) - 40);
    const shown = await probe(page, [ON, OFF, { x: 0.5, y: 0.5 }]);
    expect(Math.abs(luma(shown.colours[1] ?? { r: 0, g: 0, b: 0 }) - luma(plain ?? { r: 0, g: 0, b: 0 }))).toBeLessThan(3);
    expect(Math.abs(luma(shown.colours[2] ?? { r: 0, g: 0, b: 0 }) - luma(plain ?? { r: 0, g: 0, b: 0 }))).toBeLessThan(3);

    // The export shows what the screen shows: the top half, where the stroke is, darker than the bottom.
    const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count);
    const top = await imageStats(page, { kind: 'export', index: count, half: 'top' });
    const bottom = await imageStats(page, { kind: 'export', index: count, half: 'bottom' });
    expect(top.mean).toBeLessThan(bottom.mean - 12);
    expect(Math.abs(bottom.mean - luma(plain ?? { r: 0, g: 0, b: 0 }))).toBeLessThan(4);

    // Alt held at the press erases, along the middle of the stroke only.
    await page.keyboard.down('Alt');
    await paint(page, { x: 0.4, y: 0.25 }, { x: 0.6, y: 0.25 });
    await page.keyboard.up('Alt');
    expect(await steps(page)).toEqual(['Add brush mask', 'Mask 1: brush stroke', 'Mask 1 exposure −2.00', 'Mask 1: erase stroke']);
    await expectNoRed(page, ON);
    await expect.poll(async () => luma((await probe(page, [ON])).colours[0] ?? { r: 0, g: 0, b: 0 }), { timeout: 15_000 }).toBeGreaterThan(luma(plain ?? { r: 0, g: 0, b: 0 }) - 3);
    const erased = await probe(page, [{ x: 0.15, y: 0.25 }]);
    expect(luma(erased.colours[0] ?? { r: 0, g: 0, b: 0 })).toBeLessThan(luma(plain ?? { r: 0, g: 0, b: 0 }) - 40);
    expect((await strokesOf(page))[0]?.map((s) => s.e)).toEqual([false, true]);
  });

  test('each stroke is one step: undo takes the last away and redo brings it back', async ({ page }) => {
    await openWithBrush(page, 20);
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await paint(page, { x: 0.1, y: 0.25 }, { x: 0.9, y: 0.25 });
    await paint(page, { x: 0.1, y: 0.75 }, { x: 0.9, y: 0.75 });
    expect(await steps(page)).toEqual(['Add brush mask', 'Mask 1 exposure −2.00', 'Mask 1: brush stroke', 'Mask 1: brush stroke']);
    await expectNoRed(page, OFF);
    await expect.poll(async () => luma((await probe(page, [OFF])).colours[0] ?? { r: 0, g: 0, b: 0 })).toBeLessThan(140);

    await page.keyboard.press('ControlOrMeta+z');
    expect((await strokesOf(page))[0]).toHaveLength(1);
    await expect.poll(async () => luma((await probe(page, [OFF])).colours[0] ?? { r: 0, g: 0, b: 0 })).toBeGreaterThan(170);
    expect(luma((await probe(page, [ON])).colours[0] ?? { r: 255, g: 255, b: 255 })).toBeLessThan(140);

    await page.keyboard.press('ControlOrMeta+Shift+z');
    expect((await strokesOf(page))[0]).toHaveLength(2);
    await expect.poll(async () => luma((await probe(page, [OFF])).colours[0] ?? { r: 0, g: 0, b: 0 })).toBeLessThan(140);
  });

  test('a stroke is kept in the recipe as one leaf of numbers and text, with no pixels', async ({ page }) => {
    await openWithBrush(page);
    await paint(page, { x: 0.1, y: 0.3 }, { x: 0.9, y: 0.6 });
    const edit = await page.evaluate(() => window.__photosHarness?.edits.at(-1));
    expect(edit?.label).toBe('Mask 1: brush stroke');
    const entries = Object.entries(edit?.changes ?? {});
    expect(entries).toHaveLength(1);
    const [path, leaf] = entries[0] ?? ['', null];
    expect(path).toMatch(/^areas\.[A-Za-z0-9_-]+\.strokes\.[0-9a-z]{12}$/);
    const stored = leaf as Record<string, unknown>;
    expect(Object.keys(stored).sort()).toEqual(['f', 'p', 's', 'w']);
    expect(typeof stored.p).toBe('string');
    expect([stored.s, stored.f, stored.w]).toEqual([0.04, 50, 100]);
    // A drag across the photo is a handful of points: a short text.
    expect(JSON.stringify(stored).length).toBeLessThan(400);
    // And the recipe reads it back as the stroke painted: from left to right, down the photo.
    const [stroke] = (await strokesOf(page))[0] ?? [];
    const p = stroke?.p ?? [];
    expect(p.length).toBeGreaterThanOrEqual(4);
    expect(p[0]).toBeLessThan(p[p.length - 2] ?? 0);
    expect(p[1]).toBeLessThan(p[p.length - 1] ?? 0);
  });

  test('after Rotate and Flip the painted part is on the same part of the photo', async ({ page }) => {
    await openWithBrush(page, 20);
    await paint(page, { x: 0.1, y: 0.25 }, { x: 0.9, y: 0.25 });
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await expectNoRed(page, ON);
    const darkAt = async (p: PhotoPoint) => luma((await probe(page, [p])).colours[0] ?? { r: 0, g: 0, b: 0 }) < 140;
    // The red goes at once when Exposure moves; the darker picture comes a frame or two later.
    await expect.poll(async () => [await darkAt(ON), await darkAt(OFF)]).toEqual([true, false]);

    // A quarter turn right takes the photo's top edge to the right.
    await page.getByRole('button', { name: 'Rotate right', exact: true }).click();
    await expect.poll(async () => (await probe(page, [])).box.height > (await probe(page, [])).box.width).toBe(true);
    await expect.poll(() => darkAt({ x: 0.75, y: 0.5 }), { timeout: 15_000 }).toBe(true);
    expect(await darkAt({ x: 0.25, y: 0.5 })).toBe(false);

    // Flip mirrors it: now on the left.
    await page.getByRole('button', { name: 'Flip', exact: true }).click();
    await expect.poll(() => darkAt({ x: 0.25, y: 0.5 }), { timeout: 15_000 }).toBe(true);
    expect(await darkAt({ x: 0.75, y: 0.5 })).toBe(false);
  });

  test('Duplicate copies the strokes', async ({ page }) => {
    await openWithBrush(page);
    await paint(page, { x: 0.1, y: 0.25 }, { x: 0.9, y: 0.25 });
    await paint(page, { x: 0.5, y: 0.1 }, { x: 0.5, y: 0.9 });
    await maskPanel(page).getByRole('button', { name: 'Duplicate mask', exact: true }).click();
    expect((await steps(page)).at(-1)).toBe('Duplicate Mask 1');
    const [first, copy] = await strokesOf(page);
    expect(first).toHaveLength(2);
    expect(copy).toEqual(first);
    // The copy is open, with its brush.
    await expect(page.getByRole('group', { name: 'Mask 2 brush' })).toBeVisible();
  });

  test('a touch drag paints', async ({ page }) => {
    test.skip(!isChromium, 'sends touches through the Chrome DevTools Protocol');
    await openWithBrush(page);
    const a = await clientAt(page, { x: 0.2, y: 0.4 });
    const b = await clientAt(page, { x: 0.8, y: 0.4 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a.x, y: a.y }] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 12, y: a.y }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => steps(page)).toEqual(['Add brush mask', 'Mask 1: brush stroke']);
    const [stroke] = (await strokesOf(page))[0] ?? [];
    const p = stroke?.p ?? [];
    // From a fifth of the way across to four fifths (STROKE_UNIT is 20000 across).
    expect(p[0]).toBeGreaterThan(3000);
    expect(p[0]).toBeLessThan(5000);
    expect(p[p.length - 2]).toBeGreaterThan(15000);
  });

  test('the brush ring shows at the size it paints, and [ and ] change the size', async ({ page }) => {
    await openWithBrush(page, 20);
    await setBrushValue(page, 'Feather', '0');
    const centre = await clientAt(page, { x: 0.5, y: 0.5 });
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.move(centre.x + 2, centre.y + 1);
    const cursor = page.getByTestId('brush-cursor');
    await expect(cursor).toHaveAttribute('data-shown', '');
    const { box } = await probe(page, []);
    // 20 % of the long edge across: the ring's radius is a tenth of the photo's width as shown.
    const radius = Number(await cursor.getAttribute('data-radius'));
    expect(radius).toBeCloseTo(box.width / 10, 0);
    const ring = await cursor.locator('circle').first().boundingBox();
    expect(Math.abs((ring?.width ?? 0) - 2 * radius)).toBeLessThan(4);

    // A dot painted there is dark just inside the ring and plain just outside it.
    await page.mouse.down();
    await page.mouse.up();
    await page.mouse.move(2, 2);
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await expectNoRed(page, { x: 0.5, y: 0.5 });
    const r = radius / box.width;
    // The red goes at once when Exposure moves; the darker picture comes a frame or two later.
    await expect.poll(async () => luma((await probe(page, [{ x: 0.5 + r * 0.85, y: 0.5 }])).colours[0] ?? { r: 255, g: 255, b: 255 })).toBeLessThan(140);
    const inside = await probe(page, [{ x: 0.5 + r * 0.85, y: 0.5 }, { x: 0.5 + r * 1.15, y: 0.5 }]);
    expect(luma(inside.colours[1] ?? { r: 0, g: 0, b: 0 })).toBeGreaterThan(170);

    // ] makes it a quarter larger, [ smaller again; both from the keyboard, and B adds another brush mask.
    const size = page.getByRole('group', { name: 'Mask 1 brush' }).getByLabel('Size value', { exact: true });
    await page.getByRole('group', { name: 'Photo' }).focus();
    await page.keyboard.press(']');
    await expect(size).toHaveValue('25 %');
    await expect.poll(async () => Number(await cursor.getAttribute('data-radius'))).toBeCloseTo(radius * 1.25, 0);
    await page.keyboard.press('[');
    await page.keyboard.press('[');
    await expect(size).toHaveValue('16 %');

    // While Size is being changed the ring shows at the photo's middle, wherever the pointer is.
    await page.mouse.move(2, 2);
    await page.getByRole('group', { name: 'Mask 1 brush' }).getByRole('slider', { name: 'Size' }).focus();
    await page.keyboard.down('ArrowRight');
    await expect(cursor).toHaveAttribute('data-preview', '');
    await expect(cursor).toBeVisible();
    await page.keyboard.up('ArrowRight');
    await expect(cursor).not.toHaveAttribute('data-preview');

    await page.getByRole('group', { name: 'Photo' }).focus();
    await page.keyboard.press('b');
    expect((await steps(page)).at(-1)).toBe('Add brush mask');
    await expect(page.getByRole('group', { name: 'Mask 2 brush' })).toBeVisible();
  });
});
