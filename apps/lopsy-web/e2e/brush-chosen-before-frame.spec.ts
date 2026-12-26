import { test, expect, type Page } from './fixtures';
import { closeBrushModal, createDocument, docToScreen, gestureSettled, openBrushModal, waitForStore } from './helpers';

const DIALOG = '[role="dialog"][aria-label="Brushes"]';

/** What a stretch of the painted layer holds, of alpha from 0 to 1. */
interface Ink {
  /** Pixels with paint on them. */
  readonly area: number;
  /** How far the paint within the stroke's core is from even: 0 for a solid line. */
  readonly grain: number;
}

interface Held {
  __isHeld: boolean;
}

/** While `__isHeld`, no frame is drawn and no timer runs, as on a page that is busy. */
async function makeHoldable(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const held = window as unknown as Held;
    held.__isHeld = false;
    const frame = window.requestAnimationFrame.bind(window);
    const timeout = window.setTimeout.bind(window);
    window.requestAnimationFrame = (callback) => frame(function go(time) {
      if (held.__isHeld) frame(go);
      else callback(time);
    });
    window.setTimeout = ((callback: () => void, ms?: number, ...args: []) => timeout(function go() {
      if (held.__isHeld) timeout(go, 10);
      else callback(...args);
    }, ms)) as typeof window.setTimeout;
  });
}

async function setHeld(page: Page, isHeld: boolean): Promise<void> {
  await page.evaluate((is) => { (window as unknown as Held).__isHeld = is; }, isHeld);
}

async function choosePreset(page: Page, name: string, { isHeld = false } = {}): Promise<void> {
  await openBrushModal(page);
  const preset = page.locator(`${DIALOG} [aria-label="Brush preset: ${name}"]`);
  await preset.waitFor();
  if (isHeld) await setHeld(page, true);
  await preset.click();
  await closeBrushModal(page);
}

async function openTab(page: Page, name: string): Promise<void> {
  await openBrushModal(page);
  await page.locator(`${DIALOG} [role="option"]:has-text("${name}")`).click();
}

/** Drag from `x` 50 to 350 at `y`; the page may draw again once the mouse is at `releaseAt`. */
async function drag(page: Page, y: number, releaseAt = 0): Promise<void> {
  const start = await docToScreen(page, 50, y);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let x = 60; x <= 350; x += 10) {
    if (x === releaseAt) await setHeld(page, false);
    const at = await docToScreen(page, x, y);
    await page.mouse.move(at.x, at.y);
  }
  await page.mouse.up();
  await gestureSettled(page);
}

async function clickAt(page: Page, x: number, y: number): Promise<void> {
  const at = await docToScreen(page, x, y);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  await setHeld(page, false);
  await gestureSettled(page);
}

/** The ink from `left` to `right`, within `reach` of `y`; the core is `core` either side of it. */
async function inkOf(page: Page, left: number, right: number, y: number, reach: number, core = 3): Promise<Ink> {
  return page.evaluate(async ({ left, right, y, reach, core }) => {
    const w = window as unknown as {
      __editorStore: { getState: () => { document: { activeLayerId: string; layers: Array<{ id: string; x: number; y: number }> } } };
      __readLayerPixels: (id: string) => Promise<{ width: number; height: number; pixels: number[] }>;
    };
    const { document: doc } = w.__editorStore.getState();
    const { width, height, pixels } = await w.__readLayerPixels(doc.activeLayerId);
    const layer = doc.layers.find((l) => l.id === doc.activeLayerId)!;
    let area = 0;
    const inner: number[] = [];
    for (let py = y - reach; py <= y + reach; py++) {
      for (let px = left; px < right; px++) {
        const [lx, ly] = [px - layer.x, py - layer.y];
        const alpha = lx < 0 || ly < 0 || lx >= width || ly >= height ? 0 : pixels[(ly * width + lx) * 4 + 3]! / 255;
        if (alpha > 0.1) area++;
        if (Math.abs(py - y) <= core) inner.push(alpha);
      }
    }
    const mean = inner.reduce((sum, a) => sum + a, 0) / inner.length;
    return { area, grain: Math.sqrt(inner.reduce((sum, a) => sum + (a - mean) ** 2, 0) / inner.length) };
  }, { left, right, y, reach, core });
}

test.describe('A stroke begun before the frame that follows the choice of its brush', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'the Brushes dialog is opened from the desktop options bar');
    await makeHoldable(page);
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 400, 300, false);
    await page.keyboard.press('b');
  });

  test('has the brush\'s texture from its first dab', async ({ page }) => {
    await choosePreset(page, 'Hard Round');
    await drag(page, 60);
    const solid = await inkOf(page, 60, 120, 60, 20);
    await openTab(page, 'Texture');
    const texture = page.locator(`${DIALOG} select[title="Brush texture"]`);
    await texture.waitFor();
    await setHeld(page, true);
    await texture.selectOption({ label: 'Canvas' });
    await closeBrushModal(page);
    await drag(page, 180, 200);
    await page.screenshot({ path: 'e2e/screenshots/brush-chosen-before-frame.png' });

    const start = await inkOf(page, 60, 120, 180, 30);
    const rest = await inkOf(page, 240, 340, 180, 30);
    expect(solid.grain).toBeLessThan(0.02);
    expect(rest.grain).toBeGreaterThan(0.05);
    expect(start.grain).toBeGreaterThan(rest.grain * 0.6);
  });

  test('has the brush\'s tip from its first dab', async ({ page }) => {
    await choosePreset(page, 'Calligraphic Split', { isHeld: true });
    await clickAt(page, 100, 150);
    await clickAt(page, 300, 150);
    await page.screenshot({ path: 'e2e/screenshots/brush-chosen-before-frame-tip.png' });

    // The tip is two narrow bars; without it the dab would be a disc.
    const first = await inkOf(page, 40, 160, 150, 60);
    const second = await inkOf(page, 240, 360, 150, 60);
    expect(second.area).toBeGreaterThan(50);
    expect(Math.abs(first.area - second.area)).toBeLessThan(second.area * 0.15);
  });

  test('has the tips of its sub-brushes from its first dab', async ({ page }) => {
    await choosePreset(page, 'Hard Round');
    await openTab(page, 'Sub-Brushes');
    await page.locator(`${DIALOG} button:has-text("Add Sub-Brush")`).click();
    // Twice the brush's size, so that its tip shows around the brush's own.
    const ratio = page.locator(`${DIALOG} [aria-label="Size Ratio value"]`);
    await ratio.fill('200');
    await ratio.press('Enter');
    const tip = page.locator(`${DIALOG} [aria-label="Sub-brush tip: Slash"]`);
    await tip.waitFor();
    await setHeld(page, true);
    await tip.click();
    await closeBrushModal(page);
    await clickAt(page, 100, 150);
    await clickAt(page, 300, 150);
    await page.screenshot({ path: 'e2e/screenshots/brush-chosen-before-frame-sub-brush.png' });

    // The sub-brush is a narrow bar; without its tip it would be a disc.
    const first = await inkOf(page, 40, 160, 150, 60);
    const second = await inkOf(page, 240, 360, 150, 60);
    expect(second.area).toBeGreaterThan(80);
    expect(Math.abs(first.area - second.area)).toBeLessThan(second.area * 0.15);
  });
});
