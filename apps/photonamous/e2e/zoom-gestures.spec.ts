import { expect, test, type Locator, type Page } from './test';
import { isChromium } from './gpu-args';
import { generatedJpeg, importFiles } from './library';

/**
 * Zooming a photo outside the editor by degrees, as the editor's photo
 * zooms: the wheel and a trackpad's pinch about the pointer, + and − from
 * the keyboard, two fingers on a touch screen, and one finger to drag a
 * zoomed photo. A click (or a tap) still looks closer and fits again. And
 * the editor's own photo under two fingers.
 */

test.use({ actionTimeout: 15_000 });

const NAME = 'wide.jpg';
/** Preview.tsx's wheel: a notch is exp(deltaY × this), and eight times that with Ctrl. */
const WHEEL_ZOOM_SPEED = 0.0015;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function rect(locator: Locator): Promise<Rect> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('not on screen');
  return b;
}

async function openLibraryWithPhoto(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: /This browser/ }).click();
  await expect(page.getByText('Your library is empty')).toBeVisible();
  await importFiles(page, [{ name: NAME, buffer: await generatedJpeg(page, 200, 1600, 1000) }]);
  await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
}

/** The photo in Single view, its full-size preview loaded: the zoomable button, its image, and the picture's own size. */
async function openSingleView(page: Page): Promise<{ photo: Locator; image: Locator; natural: { width: number; height: number } }> {
  await page.locator(`[role="gridcell"][title="${NAME}"]`).click();
  await page.getByRole('button', { name: /^One photo/ }).click();
  const photo = page.getByRole('button', { name: `Look closer at ${NAME}` });
  const image = photo.locator('img');
  await expect(image).toHaveAttribute('data-loading', 'false', { timeout: 30_000 });
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  const natural = await image.evaluate((el: HTMLImageElement) => ({ width: el.naturalWidth, height: el.naturalHeight }));
  return { photo, image, natural };
}

test('in Single view the wheel and a trackpad pinch zoom by degrees about the pointer; + and − do from the keyboard', async ({ page }) => {
  test.setTimeout(180_000);
  await openLibraryWithPhoto(page);
  const { photo, image, natural } = await openSingleView(page);
  const frame = await rect(photo);
  const fit = Math.min(frame.width / natural.width, frame.height / natural.height);
  await expect(photo).toHaveAttribute('aria-pressed', 'false');

  // The wheel, with the pointer off centre: closer by the wheel's measure, not all the way to full size.
  const at = { x: frame.x + frame.width * 0.7, y: frame.y + frame.height * 0.45 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -300);
  await expect(photo).toHaveAttribute('aria-pressed', 'true');
  const once = await rect(image);
  expect(once.width / natural.width).toBeCloseTo(fit * Math.exp(300 * WHEEL_ZOOM_SPEED), 2);
  expect(once.width / once.height).toBeCloseTo(natural.width / natural.height, 2);

  // Again: closer still, and the part of the photo under the pointer has not moved.
  const partUnder = (r: Rect) => ({ u: (at.x - r.x) / r.width, v: (at.y - r.y) / r.height });
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await rect(image)).width).toBeGreaterThan(once.width * 1.4);
  const twice = await rect(image);
  expect(partUnder(twice).u).toBeCloseTo(partUnder(once).u, 2);
  expect(partUnder(twice).v).toBeCloseTo(partUnder(once).v, 2);

  // A pinch on a trackpad is the wheel with Ctrl: eight times as quick, and the page itself does not zoom.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -20);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await rect(image)).width / twice.width).toBeCloseTo(Math.exp(20 * WHEEL_ZOOM_SPEED * 8), 1);
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);

  // It stops at twice the preview's own pixels, and all the way out it is the fitted photo again.
  await page.mouse.wheel(0, -20000);
  await expect.poll(async () => (await rect(image)).width / natural.width).toBeCloseTo(Math.max(2, fit * 4), 2);
  await page.mouse.wheel(0, 20000);
  await expect(photo).toHaveAttribute('aria-pressed', 'false');
  expect(Math.round((await rect(image)).width)).toBe(Math.round(frame.width));

  // A click still looks closer, at the preview's own size, and fits again.
  await photo.click({ position: { x: frame.width / 2, y: frame.height / 2 } });
  await expect(photo).toHaveAttribute('aria-pressed', 'true');
  expect(Math.round((await rect(image)).width)).toBe(natural.width);
  await photo.click({ position: { x: frame.width / 2, y: frame.height / 2 } });
  await expect(photo).toHaveAttribute('aria-pressed', 'false');

  // From the keyboard: + a step closer, − back.
  await photo.focus();
  await page.keyboard.press('+');
  await expect(photo).toHaveAttribute('aria-pressed', 'true');
  expect((await rect(image)).width / natural.width).toBeCloseTo(fit * 1.25, 2);
  await page.keyboard.press('-');
  await expect(photo).toHaveAttribute('aria-pressed', 'false');
});

test.describe('with fingers, on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test.skip(!isChromium, 'Fingers are sent through Chromium’s DevTools protocol');

  /** Touches as the DevTools protocol sends them: every finger that is down, each time. */
  async function fingers(page: Page): Promise<(type: 'touchStart' | 'touchMove' | 'touchEnd', points: readonly { x: number; y: number }[]) => Promise<void>> {
    const client = await page.context().newCDPSession(page);
    return async (type, points) => {
      await client.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: Math.round(p.x), y: Math.round(p.y), id })) });
    };
  }

  /** Two fingers `from` px apart about a point, spread (or closed) to `to` px apart. */
  async function pinch(page: Page, middle: { x: number; y: number }, from: number, to: number): Promise<void> {
    const touch = await fingers(page);
    const pair = (gap: number) => [
      { x: middle.x - gap / 2, y: middle.y },
      { x: middle.x + gap / 2, y: middle.y },
    ];
    await touch('touchStart', pair(from));
    for (let step = 1; step <= 8; step++) await touch('touchMove', pair(from + ((to - from) * step) / 8));
    await touch('touchEnd', []);
  }

  test('Single view: two fingers pinch the photo, one drags it once it is zoomed, and a tap fits it again', async ({ page }) => {
    test.setTimeout(180_000);
    await openLibraryWithPhoto(page);
    const { photo, image, natural } = await openSingleView(page);
    const frame = await rect(photo);
    const fit = Math.min(frame.width / natural.width, frame.height / natural.height);
    const middle = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };

    // Fingers spread to three times as far apart: the photo is three times the size, and the page has not zoomed.
    await pinch(page, middle, 60, 180);
    await expect(photo).toHaveAttribute('aria-pressed', 'true');
    const pinched = await rect(image);
    expect(pinched.width / natural.width).toBeCloseTo(fit * 3, 1);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
    // About the place between the fingers: the middle of the photo is still in the middle.
    expect(pinched.x + pinched.width / 2).toBeCloseTo(middle.x, 0);

    // One finger drags it: the photo follows the finger, and the end of the drag is not a tap.
    const touch = await fingers(page);
    await touch('touchStart', [middle]);
    for (let step = 1; step <= 6; step++) await touch('touchMove', [{ x: middle.x - step * 20, y: middle.y }]);
    await touch('touchEnd', []);
    await expect.poll(async () => Math.round(pinched.x - (await rect(image)).x)).toBe(120);
    await expect(photo).toHaveAttribute('aria-pressed', 'true');
    expect((await rect(image)).width).toBeCloseTo(pinched.width, 0);

    // It stops at the photo's edge, however far the finger goes.
    await touch('touchStart', [middle]);
    for (let step = 1; step <= 6; step++) await touch('touchMove', [{ x: middle.x - step * 200, y: middle.y }]);
    await touch('touchEnd', []);
    await expect.poll(async () => {
      const r = await rect(image);
      return Math.round(r.x + r.width);
    }).toBe(Math.round(frame.x + frame.width));

    // Pinched back together it is the fitted photo; a tap looks closer and a second fits again.
    await pinch(page, middle, 240, 40);
    await expect(photo).toHaveAttribute('aria-pressed', 'false');
    await photo.tap();
    await expect(photo).toHaveAttribute('aria-pressed', 'true');
    // The next tap is another photo's worth of time later, so it is not a double tap.
    await page.waitForTimeout(600);
    await photo.tap();
    await expect(photo).toHaveAttribute('aria-pressed', 'false');
  });

  test('Edit view: two fingers pinch the photo closer, and back', async ({ page }) => {
    test.setTimeout(180_000);
    await openLibraryWithPhoto(page);
    await page.locator(`[role="gridcell"][title="${NAME}"]`).click();
    await page.keyboard.press('Enter');
    const edit = page.getByTestId('edit-view');
    await expect(edit).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
    const fitButton = edit.getByRole('button', { name: 'Fit', exact: true });
    await expect(fitButton).toHaveAttribute('aria-pressed', 'true');
    const zoomLevel = async () => Number((await edit.getByTestId('zoom-readout').inputValue()).replace(/[^\d.]/g, ''));
    const fitted = await zoomLevel();

    const stage = await rect(edit.getByRole('group', { name: 'Photo' }));
    const middle = { x: stage.x + stage.width / 2, y: stage.y + stage.height / 2 };
    await pinch(page, middle, 60, 150);
    await expect(fitButton).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(zoomLevel).toBeGreaterThan(fitted * 2.3);
    expect(await zoomLevel()).toBeLessThan(fitted * 2.7);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);

    // Pinched back, it is smaller again.
    const closer = await zoomLevel();
    await pinch(page, middle, 150, 100);
    await expect.poll(zoomLevel).toBeLessThan(closer * 0.75);
  });
});
