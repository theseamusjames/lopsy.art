import { test, expect } from './fixtures';
import type { Page } from './fixtures';
import { applyFilter, createDocument, drawRect, getEditorState, getPixelAt, waitForStore } from './helpers';

/**
 * Gaussian Blur, Box Blur and Unsharp Mask at radii over 63, the most
 * texels a blur shader samples each side. The engine's own render tests
 * (`engine/tests/blur.rs`) compare the pixels with a reference on WebGPU;
 * this runs both renderers.
 */

const WIDTH = 600;
const HEIGHT = 80;
const EDGE = 300;

/** The active layer's pixel at `x` in the middle row. */
async function middle(page: Page, x: number): Promise<{ r: number; a: number }> {
  return getPixelAt(page, x, HEIGHT / 2, (await getEditorState(page)).document.activeLayerId);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await waitForStore(page);
  await createDocument(page, WIDTH, HEIGHT, false);
});

test('Gaussian Blur at 150 spreads an edge by a third of its radius', async ({ page }) => {
  await drawRect(page, 0, 0, EDGE, HEIGHT, { r: 255, g: 0, b: 0 });
  await applyFilter(page, 'Gaussian Blur...', { Radius: 150 });
  await page.screenshot({ path: 'e2e/screenshots/wide-gaussian-blur-150.png' });

  // Sigma is 50: alpha is half at the edge and 16 % a sigma past it.
  const expected: [number, number][] = [[100, 1], [200, 0.977], [250, 0.839], [299, 0.504], [350, 0.156], [400, 0.022], [500, 0]];
  for (const [x, share] of expected) {
    const { a } = await middle(page, x);
    expect(Math.abs(a - share * 255), `alpha ${a} at x = ${x}`).toBeLessThanOrEqual(3);
  }
});

test('Box Blur widens an edge by its whole radius at 100', async ({ page }) => {
  await drawRect(page, 0, 0, EDGE, HEIGHT, { r: 255, g: 0, b: 0 });
  await applyFilter(page, 'Box Blur...', { Radius: 100 });
  await page.screenshot({ path: 'e2e/screenshots/wide-box-blur-100.png' });

  // The average of 201 pixels falls in a straight line from 200 to 400.
  for (let x = 100; x <= 500; x += 20) {
    const share = Math.min(1, Math.max(0, (400 - x) / 201));
    const { a } = await middle(page, x);
    expect(Math.abs(a - share * 255), `alpha ${a} at x = ${x}`).toBeLessThanOrEqual(3);
  }
});

test('Unsharp Mask at 120 pushes the two sides of an edge apart and leaves flat colour alone', async ({ page }) => {
  await drawRect(page, 0, 0, WIDTH, HEIGHT, { r: 100, g: 100, b: 100 });
  await drawRect(page, EDGE, 0, WIDTH - EDGE, HEIGHT, { r: 160, g: 160, b: 160 });
  await applyFilter(page, 'Unsharp Mask...', { Radius: 120, Amount: 1 });
  await page.screenshot({ path: 'e2e/screenshots/wide-unsharp-mask-120.png' });

  // Sigma is 40: half the step of 60 at the edge, 16 % of it a sigma away.
  const expected: [number, number][] = [[20, 100], [260, 90.5], [299, 70], [300, 190], [340, 169.5], [580, 160]];
  for (const [x, value] of expected) {
    const { r } = await middle(page, x);
    expect(Math.abs(r - value), `${r} at x = ${x}, not ${value}`).toBeLessThanOrEqual(2);
  }
});
