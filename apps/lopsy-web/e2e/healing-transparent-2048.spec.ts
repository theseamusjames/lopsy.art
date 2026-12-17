import { test, expect } from './fixtures';
import {
  addLayer,
  createDocument,
  docToScreen,
  drawRect,
  gestureSettled,
  getPixelAt,
  setToolOption,
  settled,
  waitForStore,
} from './helpers';

// A healing dab over transparent pixels has no destination tone to match.
// It used to treat that as a mean of black and write `source − sourceMean`,
// an opaque near-black stroke; it now writes the source as the Clone Stamp
// does.

const GREEN = { r: 63, g: 163, b: 77 };

test.describe('Healing Brush over transparency (#2048)', () => {
  test('a stroke over an empty area takes the source colour, not black', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 800, 600, false);
    await page.waitForSelector('[data-testid="canvas-container"]');

    const layerId = await addLayer(page);
    await drawRect(page, 100, 100, 300, 300, GREEN);

    expect(await getPixelAt(page, 600, 250, layerId)).toMatchObject({ a: 0 });

    await page.keyboard.press('h');
    await settled(page);
    await setToolOption(page, 'Size', 60);

    const source = await docToScreen(page, 250, 250);
    await page.mouse.move(source.x, source.y);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await gestureSettled(page);

    // Offset (−250, +50): destination x 500..650 reads source x 250..400,
    // inside the square.
    const start = await docToScreen(page, 500, 200);
    const end = await docToScreen(page, 700, 300);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 20 });
    await page.mouse.up();
    await gestureSettled(page);

    const healed = await getPixelAt(page, 600, 250, layerId);
    expect(healed.a).toBeGreaterThan(200);
    expect(Math.abs(healed.r - GREEN.r)).toBeLessThanOrEqual(6);
    expect(Math.abs(healed.g - GREEN.g)).toBeLessThanOrEqual(6);
    expect(Math.abs(healed.b - GREEN.b)).toBeLessThanOrEqual(6);

    // Near the stroke's edge the soft dab leaves partial coverage. The layer
    // holds straight alpha, so that edge is thinner green, not darker.
    const edge = await getPixelAt(page, 589, 272, layerId);
    expect(edge.a).toBeGreaterThan(0);
    expect(Math.abs(edge.r - GREEN.r)).toBeLessThanOrEqual(10);
    expect(Math.abs(edge.g - GREEN.g)).toBeLessThanOrEqual(10);
    expect(Math.abs(edge.b - GREEN.b)).toBeLessThanOrEqual(10);

    // The square itself, which the stroke never touched, is unchanged.
    expect(await getPixelAt(page, 250, 250, layerId)).toMatchObject({ ...GREEN, a: 255 });
  });
});
