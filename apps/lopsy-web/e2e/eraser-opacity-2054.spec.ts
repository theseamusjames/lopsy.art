/**
 * #2054: the Eraser's Opacity is a ceiling for one stroke, as the Brush's
 * is. Each dab used to erase the layer as the previous dab left it, so at
 * Opacity 30 the four or so dabs that cover a pixel in one drag took ~76 %
 * of its alpha, with a rib at every dab.
 */
import { test, expect, type Page } from './fixtures';
import {
  waitForStore,
  createDocument,
  addLayer,
  drawRect,
  docToScreen,
  getPixelAt,
  setToolOption,
  settled,
  waitForReleaseHandled,
  undo,
} from './helpers';

async function eraseAcross(page: Page, y: number, fromX: number, toX: number): Promise<void> {
  const from = await docToScreen(page, fromX, y);
  const to = await docToScreen(page, toX, y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 24 });
  await page.mouse.up();
  await waitForReleaseHandled(page, 'the eraser drag');
  await settled(page);
}

async function alphaAlong(page: Page, y: number, xs: number[], layerId: string): Promise<number[]> {
  const out: number[] = [];
  for (const x of xs) out.push((await getPixelAt(page, x, y, layerId)).a);
  return out;
}

test.describe('#2054: eraser opacity', () => {
  test.use({ viewport: { width: 1400, height: 900 } });

  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'the options bar needs the desktop layout');
    await page.goto('/');
    await waitForStore(page);
  });

  test('one stroke at Opacity 30 erases 30 %, evenly; a second stroke erases 30 % more', async ({ page }) => {
    await createDocument(page, 300, 200, false);
    const layerId = await addLayer(page);
    await drawRect(page, 0, 0, 300, 200, { r: 0, g: 0, b: 0 });
    expect((await getPixelAt(page, 150, 100, layerId)).a).toBe(255);

    await page.keyboard.press('e');
    await setToolOption(page, 'Size', 60);
    await setToolOption(page, 'Opacity', 30);
    await eraseAcross(page, 100, 60, 240);
    await page.screenshot({ path: 'e2e/screenshots/eraser-opacity-2054.png' });

    // 70 % of 255 is 178.5. The compounding eraser left ~60–90 here.
    const xs = Array.from({ length: 41 }, (_, i) => 130 + i);
    const centre = await alphaAlong(page, 100, xs, layerId);
    for (const a of centre) expect(a).toBeGreaterThanOrEqual(172);
    for (const a of centre) expect(a).toBeLessThanOrEqual(185);
    // No ribs: off the stroke's axis, where one to four dabs overlap, the
    // stroke is as even along its length as on it.
    for (const y of [88, 112]) {
      const offAxis = await alphaAlong(page, y, xs, layerId);
      expect(Math.max(...offAxis) - Math.min(...offAxis), `row ${y}`).toBeLessThanOrEqual(4);
      for (const a of offAxis) expect(a).toBeGreaterThanOrEqual(172);
    }
    expect(Math.max(...centre) - Math.min(...centre)).toBeLessThanOrEqual(4);
    // Outside the dab the layer is untouched.
    expect((await getPixelAt(page, 150, 20, layerId)).a).toBe(255);

    // A second stroke starts from what the first left: 0.7 × 0.7 of 255.
    await eraseAcross(page, 100, 60, 240);
    const twice = (await getPixelAt(page, 150, 100, layerId)).a;
    expect(twice).toBeGreaterThanOrEqual(118);
    expect(twice).toBeLessThanOrEqual(132);

    // Undo takes one stroke off at a time.
    await undo(page);
    await settled(page);
    const once = (await getPixelAt(page, 150, 100, layerId)).a;
    expect(once).toBeGreaterThanOrEqual(172);
    expect(once).toBeLessThanOrEqual(185);
  });

  test('Opacity 100 still erases the centre of a stroke completely', async ({ page }) => {
    await createDocument(page, 300, 200, false);
    const layerId = await addLayer(page);
    await drawRect(page, 0, 0, 300, 200, { r: 0, g: 0, b: 0 });

    await page.keyboard.press('e');
    await setToolOption(page, 'Size', 40);
    await setToolOption(page, 'Opacity', 100);
    await eraseAcross(page, 100, 60, 240);
    for (const x of [100, 150, 200]) {
      expect((await getPixelAt(page, x, 100, layerId)).a, `x ${x}`).toBe(0);
    }
    expect((await getPixelAt(page, 150, 150, layerId)).a).toBe(255);
  });
});
