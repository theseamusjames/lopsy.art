import { expect, test, type Page } from './test';
import { imageStats, openHarness, waitForPreview, waitForReady } from './harness';
import { maskPanel, newMask, setMaskValue } from './masks';

/**
 * The test picture, drawn in the page and opened as a PNG, so every region
 * is one exact colour: a bright band over the top 40 %, a dark band under
 * it, then an orange patch on the left and a blue one on the right.
 */
const BRIGHT = '#d8d8d8';
const DARK = '#484848';
const ORANGE = '#d06020';
const BLUE = '#2f5fd0';

/** A point on the photo as fractions of its width and height, as it is shown. */
interface PhotoPoint {
  readonly x: number;
  readonly y: number;
}

const AT_BRIGHT = { x: 0.5, y: 0.2 };
const AT_DARK = { x: 0.5, y: 0.5 };
const AT_ORANGE = { x: 0.25, y: 0.8 };
const AT_BLUE = { x: 0.75, y: 0.8 };
const REGIONS = [AT_BRIGHT, AT_DARK, AT_ORANGE, AT_BLUE];

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Where the photo is in the canvas, in CSS pixels from the canvas's top-left. */
interface PhotoBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

async function openPicture(page: Page): Promise<void> {
  await openHarness(page);
  await page.evaluate(
    async ({ bright, dark, orange, blue }) => {
      const canvas = new OffscreenCanvas(480, 360);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.fillStyle = bright;
      ctx.fillRect(0, 0, 480, 144);
      ctx.fillStyle = dark;
      ctx.fillRect(0, 144, 480, 72);
      ctx.fillStyle = orange;
      ctx.fillRect(0, 216, 240, 144);
      ctx.fillStyle = blue;
      ctx.fillRect(240, 216, 240, 144);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], 'ranges.png', { type: 'image/png' }));
      const input = document.querySelector<HTMLInputElement>('[data-testid="harness-file"]');
      if (!input) throw new Error('no file input');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { bright: BRIGHT, dark: DARK, orange: ORANGE, blue: BLUE },
  );
  await waitForReady(page);
  await waitForPreview(page, 0);
}

/** The canvas as shown, decoded by the browser: each point's colour (the mean of a 5 × 5 patch), and the photo's box when none is given. */
async function probe(page: Page, points: readonly PhotoPoint[], known?: PhotoBox): Promise<{ box: PhotoBox; colours: Rgb[] }> {
  const canvas = page.getByTestId('edit-canvas');
  const png = await canvas.screenshot();
  const cssWidth = (await canvas.boundingBox())?.width ?? 1;
  return page.evaluate(
    async ({ base64, points, cssWidth, known }) => {
      const blob = new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const { width, height } = bitmap;
      const data = ctx.getImageData(0, 0, width, height).data;
      const at = (x: number, y: number) => 4 * (y * width + x);
      const scale = width / cssWidth;
      let box = known;
      if (!box) {
        // The stage, inside the focus ring at its edge.
        const corner = at(8, 8);
        const bg = [data[corner] ?? 0, data[corner + 1] ?? 0, data[corner + 2] ?? 0];
        const isPhoto = (x: number, y: number) => {
          const i = at(x, y);
          return [0, 1, 2].some((k) => Math.abs((data[i + k] ?? 0) - (bg[k] ?? 0)) > 16);
        };
        const rows: number[] = [];
        for (let y = 4; y < height - 4; y++) {
          let n = 0;
          for (let x = 4; x < width - 4; x += 2) if (isPhoto(x, y)) n++;
          if (n > width / 8) rows.push(y);
        }
        const cols: number[] = [];
        for (let x = 4; x < width - 4; x++) {
          let n = 0;
          for (let y = 4; y < height - 4; y += 2) if (isPhoto(x, y)) n++;
          if (n > height / 8) cols.push(x);
        }
        if (rows.length === 0 || cols.length === 0) throw new Error('no photo on the canvas');
        const left = cols[0] ?? 0;
        const top = rows[0] ?? 0;
        box = { left: left / scale, top: top / scale, width: ((cols.at(-1) ?? 0) - left + 1) / scale, height: ((rows.at(-1) ?? 0) - top + 1) / scale };
      }
      const b = box;
      const colours = points.map((p) => {
        const cx = Math.round((b.left + p.x * b.width) * scale);
        const cy = Math.round((b.top + p.y * b.height) * scale);
        const sum = [0, 0, 0];
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const i = at(Math.min(width - 1, Math.max(0, cx + dx)), Math.min(height - 1, Math.max(0, cy + dy)));
            for (let k = 0; k < 3; k++) sum[k] = (sum[k] ?? 0) + (data[i + k] ?? 0);
          }
        }
        return { r: (sum[0] ?? 0) / 25, g: (sum[1] ?? 0) / 25, b: (sum[2] ?? 0) / 25 };
      });
      return { box: b, colours };
    },
    { base64: png.toString('base64'), points, cssWidth, known },
  );
}

const NONE: Rgb = { r: 0, g: 0, b: 0 };
const luma = (c: Rgb) => (c.r + c.g + c.b) / 3;
/** The mask's red over the photo: the red channel well above green and blue (the orange patch's own red is not this far above its blue). */
const isRed = (c: Rgb) => c.r - c.g > 60 && c.r - c.b > 60 && c.g < 150;

/**
 * Where the photo is, found while nothing is drawn over it: the picker's
 * hint over the canvas would be taken for photo. The pointer leaves the
 * photo first, so the pixel readout is not over it either.
 */
async function photoBox(page: Page): Promise<PhotoBox> {
  await page.mouse.move(2, 2);
  return (await probe(page, [])).box;
}

async function coloursAt(page: Page, box: PhotoBox, points: readonly PhotoPoint[] = REGIONS): Promise<Rgb[]> {
  await page.mouse.move(2, 2);
  return (await probe(page, points, box)).colours;
}

/**
 * How strongly the mask's red lies over each region, 0..1, against the
 * photo's own colours there (`plain`, read with no red over it): the
 * overlay takes the photo halfway to (255, 25, 25) where the mask is 1, so
 * the fall of green and blue under it, over their distance from 25, is
 * half the mask. For a photo the edit has not changed since `plain`.
 * The pointer leaves the photo first, unless it is dragging something.
 */
async function strengths(page: Page, box: PhotoBox, plain: readonly Rgb[], options: { readonly isPointerKept?: boolean } = {}): Promise<number[]> {
  const now = options.isPointerKept ? (await probe(page, REGIONS, box)).colours : await coloursAt(page, box);
  return now.map((c, i) => {
    const p = plain[i] ?? NONE;
    const strength = (p.g + p.b - (c.g + c.b)) / (p.g + p.b - 51) / 0.5;
    return Math.round(Math.min(1.2, Math.max(-0.2, strength)) * 100) / 100;
  });
}

/** Which of the four regions the mask covers (more than half). */
async function coveredRegions(page: Page, box: PhotoBox, plain: readonly Rgb[]): Promise<boolean[]> {
  return (await strengths(page, box, plain)).map((m) => m > 0.5);
}

async function clickPhoto(page: Page, box: PhotoBox, p: PhotoPoint): Promise<void> {
  const canvas = await page.getByTestId('edit-canvas').boundingBox();
  if (!canvas) throw new Error('no canvas');
  await page.mouse.click(canvas.x + box.left + p.x * box.width, canvas.y + box.top + p.y * box.height);
}

async function steps(page: Page): Promise<string[]> {
  return page.evaluate(() => [...(window.__photosHarness?.steps ?? [])]);
}

/** Each live mask's first component's range, as the recipe the harness holds has it. */
async function rangesOf(page: Page): Promise<Record<string, number>[]> {
  return page.evaluate(() => {
    const recipe = window.__photosHarness?.recipe as { areas?: Record<string, { components: { range?: Record<string, number> }[] }> } | null | undefined;
    return Object.values(recipe?.areas ?? {}).map((area) => area.components[0]?.range ?? {});
  });
}

function rangeGroup(page: Page, kind: 'brightness' | 'color', mask = 'Mask 1') {
  return page.getByRole('group', { name: `${mask} ${kind} range` });
}

async function setRangeValue(page: Page, kind: 'brightness' | 'color', label: string, value: string): Promise<void> {
  const box = rangeGroup(page, kind).getByLabel(`${label} value`, { exact: true });
  await box.fill(value);
  await box.press('Enter');
}

/** Show mask (O), from the photo. */
async function toggleShowMask(page: Page): Promise<void> {
  await page.getByRole('group', { name: 'Photo' }).focus();
  await page.keyboard.press('o');
}

/** Waits until the red that shows for a moment after a change of shape has gone. */
async function expectNoRedAt(page: Page, box: PhotoBox, at: PhotoPoint): Promise<void> {
  await expect.poll(async () => isRed((await coloursAt(page, box, [at]))[0] ?? NONE), { timeout: 15_000 }).toBe(false);
}

/** The picture open, its box and plain colours known, the Mask panel open and a range mask of `kind` added. */
async function openWithRange(page: Page, kind: 'Brightness range' | 'Color range'): Promise<{ box: PhotoBox; plain: Rgb[] }> {
  await openPicture(page);
  const box = await photoBox(page);
  const plain = await coloursAt(page, box);
  await page.getByRole('button', { name: 'Mask', exact: true }).click();
  await newMask(page, kind);
  await expect(page.getByTestId('range-picker')).toBeVisible();
  return { box, plain };
}

/**
 * How strongly the mask's red lies over each point: the overlay mixes the
 * photo halfway to (255, 25, 25) where the mask is 1, so the fall of green
 * and blue under it, over their distance from 25, is half the mask. Read
 * with Show mask on and then off, the flash after it gone.
 */
async function overlayStrength(page: Page, box: PhotoBox, points: readonly PhotoPoint[]): Promise<number[]> {
  await toggleShowMask(page);
  await expect.poll(async () => isRed((await coloursAt(page, box, [AT_BRIGHT]))[0] ?? NONE)).toBe(true);
  await page.waitForTimeout(300);
  const on = await coloursAt(page, box, points);
  await toggleShowMask(page);
  await expectNoRedAt(page, box, AT_BRIGHT);
  await page.waitForTimeout(300);
  const off = await coloursAt(page, box, points);
  return off.map((o, i) => {
    const n = on[i] ?? NONE;
    return (o.g - n.g + (o.b - n.b)) / (o.g - 25.5 + (o.b - 25.5)) / 0.5;
  });
}

test.describe('Range masks', () => {
  test('a brightness range turns its picker on when added; Escape turns it off; a click on the bright band covers it and nothing else', async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Brightness range');
    await expect(page.getByTestId('range-picker-hint')).toHaveText('Click what the mask should cover · Esc to cancel');
    const pick = rangeGroup(page, 'brightness').getByRole('button', { name: 'Pick from photo' });
    await expect(pick).toHaveAttribute('aria-pressed', 'true');

    // Escape ends the picker, and only the picker: the Edit view stays.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('range-picker')).toHaveCount(0);
    await expect(pick).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('edit-view')).toBeVisible();
    expect(await steps(page)).toEqual(['Add brightness mask']);

    await pick.click();
    await expect(page.getByTestId('range-picker')).toBeVisible();
    await clickPhoto(page, box, AT_BRIGHT);
    await expect.poll(() => steps(page)).toEqual(['Add brightness mask', 'Mask 1: pick brightness']);
    await expect(page.getByTestId('range-picker')).toHaveCount(0);
    // The red shows for a moment after the pick, over the bright band.
    await expect.poll(async () => isRed((await coloursAt(page, box, [AT_BRIGHT]))[0] ?? NONE), { timeout: 5_000 }).toBe(true);
    // The band's lightness (OkLab L of #d8d8d8 is about 88) ± 8.
    await expect.poll(async () => (await rangesOf(page))[0]?.lo).toBeGreaterThanOrEqual(78);
    const [range] = await rangesOf(page);
    expect(range?.lo).toBeLessThanOrEqual(82);
    expect((range?.hi ?? 0) - (range?.lo ?? 0)).toBe(16);
    expect(range?.soft).toBe(10);

    await toggleShowMask(page);
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([true, false, false, false]);
  });

  test('with Exposure lowered only the bright band darkens, on screen and in the export', async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Brightness range');
    const count = await page.evaluate(() => window.__photosHarness?.exports.length ?? 0);
    await page.getByRole('button', { name: 'Export' }).click();
    await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count);
    const plainTop = await imageStats(page, { kind: 'export', index: count, half: 'top' });
    const plainBottom = await imageStats(page, { kind: 'export', index: count, half: 'bottom' });

    await clickPhoto(page, box, AT_BRIGHT);
    await expect.poll(() => steps(page)).toEqual(['Add brightness mask', 'Mask 1: pick brightness']);
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await expectNoRedAt(page, box, AT_BRIGHT);
    await expect.poll(async () => luma((await coloursAt(page, box))[0] ?? NONE), { timeout: 15_000 }).toBeLessThan(luma(plain[0] ?? NONE) - 60);
    const shown = await coloursAt(page, box);
    for (const i of [1, 2, 3]) expect(Math.abs(luma(shown[i] ?? NONE) - luma(plain[i] ?? NONE))).toBeLessThan(3);

    // The export shows what the screen shows: the top half, mostly the band, darker; the bottom half, none of it, as it was.
    await page.getByRole('button', { name: 'Export' }).click();
    await page.waitForFunction((n) => (window.__photosHarness?.exports.length ?? 0) > n, count + 1);
    const top = await imageStats(page, { kind: 'export', index: count + 1, half: 'top' });
    const bottom = await imageStats(page, { kind: 'export', index: count + 1, half: 'bottom' });
    expect(top.mean).toBeLessThan(plainTop.mean - 40);
    expect(Math.abs(bottom.mean - plainBottom.mean)).toBeLessThan(2);
  });

  test('From, To and Softness change what is covered, and a slider drag is one history step', async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Brightness range');
    await clickPhoto(page, box, AT_BRIGHT);
    await expect.poll(() => steps(page)).toEqual(['Add brightness mask', 'Mask 1: pick brightness']);
    await toggleShowMask(page);
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([true, false, false, false]);

    // From down to 20 takes in everything as bright as the dark band (OkLab L about 40) and the patches.
    await setRangeValue(page, 'brightness', 'From', '20');
    expect((await steps(page)).at(-1)).toBe('Mask 1 brightness: from 20');
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([true, true, true, true]);

    // From 80 again with no softness: the bright band alone. All the softness reaches down past the
    // orange (L about 62), the blue (52) and the dark band (40), fading as it goes.
    await setRangeValue(page, 'brightness', 'From', '80');
    await setRangeValue(page, 'brightness', 'Softness', '0');
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([true, false, false, false]);
    expect((await strengths(page, box, plain)).slice(1).every((m) => m < 0.05)).toBe(true);
    await setRangeValue(page, 'brightness', 'Softness', '100');
    await expect.poll(async () => (await strengths(page, box, plain))[1] ?? 0).toBeGreaterThan(0.3);
    const [bright, dark, orange, blue] = await strengths(page, box, plain);
    expect(bright).toBeGreaterThan(0.9);
    expect(orange).toBeGreaterThan(0.6);
    expect(blue).toBeGreaterThan(dark ?? 1);
    await setRangeValue(page, 'brightness', 'Softness', '10');

    // To dragged to the far left pushes From along: nothing is that dark, so nothing is covered. One step.
    const before = (await steps(page)).length;
    const slider = rangeGroup(page, 'brightness').getByRole('slider', { name: 'To' });
    const track = await slider.boundingBox();
    if (!track) throw new Error('no To slider');
    const thumbX = track.x + (((await rangesOf(page))[0]?.hi ?? 0) / 100) * track.width;
    await page.mouse.move(thumbX, track.y + track.height / 2);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * 0.6, track.y + track.height / 2, { steps: 5 });
    // While it is dragged the mask shows in red as it changes: at To 60, From pushed to it, the orange; nothing is a step yet.
    await expect.poll(async () => (await strengths(page, box, plain, { isPointerKept: true }))[2] ?? 0).toBeGreaterThan(0.5);
    expect((await steps(page)).length).toBe(before);
    await page.mouse.move(track.x - 20, track.y + track.height / 2, { steps: 5 });
    await page.mouse.up();
    expect((await steps(page)).length).toBe(before + 1);
    expect((await steps(page)).at(-1)).toBe('Mask 1 brightness: to 0');
    await expect.poll(async () => (await rangesOf(page))[0]).toEqual({ lo: 0, hi: 0, soft: 10 });
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([false, false, false, false]);
  });

  test('a color range picked on one patch covers that patch and not the other colour or the greys', async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Color range');
    await expect(rangeGroup(page, 'color').getByRole('button', { name: 'Pick from photo' })).toHaveAttribute('aria-pressed', 'true');
    await clickPhoto(page, box, AT_ORANGE);
    await expect.poll(() => steps(page)).toEqual(['Add color mask', 'Mask 1: pick color']);
    await expect.poll(async () => (await rangesOf(page))[0]?.chroma).toBeGreaterThan(25);
    const [orange] = await rangesOf(page);
    // An orange: its hue between red and yellow, strongly coloured; Range and Softness as they were.
    expect(orange?.hue).toBeGreaterThan(30);
    expect(orange?.hue).toBeLessThan(80);
    expect(orange?.chroma).toBeGreaterThan(25);
    expect([orange?.range, orange?.soft]).toEqual([30, 20]);
    await expect(rangeGroup(page, 'color').getByLabel('Hue value', { exact: true })).toHaveValue(`${orange?.hue ?? 0}°`);
    // The swatch says the colour in OkLab, for the eye only.
    const swatch = rangeGroup(page, 'color').getByTestId('range-swatch');
    await expect(swatch).toHaveAttribute('aria-hidden', 'true');
    expect(await swatch.evaluate((el) => getComputedStyle(el).getPropertyValue('--swatch'))).toMatch(/^oklab\(0\.7 /);

    await toggleShowMask(page);
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([false, false, true, false]);

    // Picked again on the blue: the blue patch, not the orange.
    await rangeGroup(page, 'color').getByRole('button', { name: 'Pick from photo' }).click();
    await clickPhoto(page, box, AT_BLUE);
    await expect.poll(() => steps(page)).toEqual(['Add color mask', 'Mask 1: pick color', 'Mask 1: pick color']);
    await expect.poll(async () => (await rangesOf(page))[0]?.hue).toBeGreaterThan(240);
    expect((await rangesOf(page))[0]?.hue).toBeLessThan(290);
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([false, false, false, true]);
  });

  test('undo and redo take a pick back and bring it again', async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Color range');
    const [initial] = await rangesOf(page);
    await clickPhoto(page, box, AT_ORANGE);
    await expect.poll(() => steps(page)).toEqual(['Add color mask', 'Mask 1: pick color']);
    await expect.poll(async () => (await rangesOf(page))[0]).not.toEqual(initial);
    const [picked] = await rangesOf(page);
    expect(picked).not.toEqual(initial);
    await toggleShowMask(page);
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([false, false, true, false]);

    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await rangesOf(page))[0]).toEqual(initial);
    // The new range, a sky's blue, covers none of the picture.
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([false, false, false, false]);

    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect.poll(async () => (await rangesOf(page))[0]).toEqual(picked);
    await expect.poll(() => coveredRegions(page, box, plain)).toEqual([false, false, true, false]);
  });

  test("the mask does not move when the photo's Exposure, Temperature and Contrast change", async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Brightness range');
    await clickPhoto(page, box, AT_BRIGHT);
    await expect.poll(() => steps(page)).toEqual(['Add brightness mask', 'Mask 1: pick brightness']);
    await expectNoRedAt(page, box, AT_BRIGHT);
    // A point inside each region and on each edge between them, where a moved range would show first.
    const points = [...REGIONS, { x: 0.5, y: 0.39 }, { x: 0.5, y: 0.41 }, { x: 0.2, y: 0.05 }, { x: 0.9, y: 0.35 }];
    const before = await overlayStrength(page, box, points);
    expect(before[0]).toBeGreaterThan(0.9);
    expect(before.slice(1, 4).every((m) => Math.abs(m) < 0.05)).toBe(true);

    await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Edit', exact: true }).click();
    for (const [label, value] of [['Exposure', '-1.5'], ['Temperature', '40'], ['Contrast', '50']] as const) {
      const field = page.getByLabel(`${label} value`, { exact: true });
      await field.fill(value);
      await field.press('Enter');
    }
    await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Mask', exact: true }).click();
    const heading = maskPanel(page).getByRole('button', { name: 'Mask 1', exact: true });
    if ((await heading.getAttribute('aria-expanded')) !== 'true') await heading.click();
    await expectNoRedAt(page, box, AT_BRIGHT);
    // The photo did change: darker and warmer.
    const edited = await coloursAt(page, box);
    expect(luma(edited[0] ?? NONE)).toBeLessThan(luma(plain[0] ?? NONE) - 40);

    const after = await overlayStrength(page, box, points);
    // Within what reading it off the screen allows (8-bit values, the screen's dither): the same mask.
    after.forEach((m, i) => expect(Math.abs(m - (before[i] ?? 0)), `point ${i}`).toBeLessThan(0.04));
  });

  test('Invert, Amount, the eye and Duplicate work for a range mask', async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Brightness range');
    await clickPhoto(page, box, AT_BRIGHT);
    await expect.poll(() => steps(page)).toEqual(['Add brightness mask', 'Mask 1: pick brightness']);
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await expectNoRedAt(page, box, AT_BRIGHT);
    const isDarkened = async () => (await coloursAt(page, box)).map((c, i) => luma(c) < luma(plain[i] ?? NONE) - 12);
    await expect.poll(isDarkened).toEqual([true, false, false, false]);

    const panel = maskPanel(page);
    await panel.getByRole('button', { name: 'Invert Mask 1', exact: true }).click();
    await expectNoRedAt(page, box, AT_DARK);
    await expect.poll(isDarkened).toEqual([false, true, true, true]);
    await panel.getByRole('button', { name: 'Invert Mask 1', exact: true }).click();
    await expectNoRedAt(page, box, AT_BRIGHT);
    await expect.poll(isDarkened).toEqual([true, false, false, false]);

    await setMaskValue(page, 'Mask 1', 'Amount', '0');
    await expect.poll(isDarkened).toEqual([false, false, false, false]);
    await setMaskValue(page, 'Mask 1', 'Amount', '100');
    await expect.poll(isDarkened).toEqual([true, false, false, false]);

    await panel.getByRole('button', { name: 'Hide Mask 1', exact: true }).click();
    await expect.poll(isDarkened).toEqual([false, false, false, false]);
    await panel.getByRole('button', { name: 'Hide Mask 1', exact: true }).click();
    await expectNoRedAt(page, box, AT_BRIGHT);
    await expect.poll(isDarkened).toEqual([true, false, false, false]);

    await panel.getByRole('button', { name: 'Duplicate mask', exact: true }).click();
    expect((await steps(page)).at(-1)).toBe('Duplicate Mask 1');
    await expect.poll(async () => (await rangesOf(page)).length).toBe(2);
    const [first, copy] = await rangesOf(page);
    expect(copy).toEqual(first);
    await expect(rangeGroup(page, 'brightness', 'Mask 2')).toBeVisible();
    // The copy darkens the band again, and nothing else.
    await expectNoRedAt(page, box, AT_BRIGHT);
    await expect.poll(isDarkened).toEqual([true, false, false, false]);
  });

  test('after Rotate the covered part is the same part of the photo', async ({ page }) => {
    const { box, plain } = await openWithRange(page, 'Brightness range');
    await clickPhoto(page, box, AT_BRIGHT);
    await expect.poll(() => steps(page)).toEqual(['Add brightness mask', 'Mask 1: pick brightness']);
    await setMaskValue(page, 'Mask 1', 'Exposure', '-2');
    await expectNoRedAt(page, box, AT_BRIGHT);

    const darkened = await coloursAt(page, box);

    // A quarter turn right takes the photo's top, the bright band, to the right, and the patches to the left; the
    // picker is off, so the box can be found again.
    await page.getByRole('button', { name: 'Rotate right', exact: true }).click();
    await expect
      .poll(async () => {
        const turned = await photoBox(page);
        return turned.height > turned.width;
      })
      .toBe(true);
    const turned = await photoBox(page);
    const turnedRegions = [{ x: 0.8, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.2, y: 0.25 }, { x: 0.2, y: 0.75 }];
    const offBy = async () => (await coloursAt(page, turned, turnedRegions)).map((c, i) => Math.abs(luma(c) - luma(darkened[i] ?? NONE)) < 4);
    await expect.poll(offBy, { timeout: 15_000 }).toEqual([true, true, true, true]);
    expect(luma((await coloursAt(page, turned, turnedRegions))[0] ?? NONE)).toBeLessThan(luma(plain[0] ?? NONE) - 60);
  });
});
