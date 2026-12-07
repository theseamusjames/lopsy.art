/**
 * #1998 — a small round shape with a high-Spread Outer Glow got a hard-edged,
 * rounded-square halo. Spread is a gamma curve on the blurred alpha, and the
 * curve's slope is unbounded at 0: it lifted the blur's faintest tail, out to
 * where the truncated kernel's square support ends, to about half opacity.
 * The halo now fades out where the Gaussian does: round, with no hard edge.
 */
import { test, expect, type Page } from './fixtures';
import {
  waitForStore,
  createDocument,
  addLayer,
  setForegroundColor,
  docToScreen,
  configureEffect,
  setEffectColor,
  closeEffectsPanel,
  settled,
} from './helpers';

const CX = 300;
const CY = 200;
// The glow colour's blue channel; over the white page, a pixel's blue
// falls from 255 toward this as the glow's alpha rises to 1.
const GLOW_BLUE = 0x47;

async function dragEllipticalMarquee(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<void> {
  await page.locator('[data-tool-id="marquee-ellipse"]').click();
  const start = await docToScreen(page, x0, y0);
  const end = await docToScreen(page, x1, y1);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  await settled(page);
}

/** The glow's alpha at doc points, from the composited canvas over the white page. */
async function glowAlphaAt(page: Page, points: Array<[number, number]>): Promise<number[]> {
  const blues = await page.evaluate(async (pts) => {
    const w = window as unknown as Record<string, unknown>;
    const readFn = w.__readCompositedPixels as () => Promise<{ width: number; height: number; pixels: number[] } | null>;
    const snap = await readFn();
    if (!snap) return [];
    const state = (w.__editorStore as {
      getState: () => { document: { width: number; height: number }; viewport: { zoom: number; panX: number; panY: number } };
    }).getState();
    const container = document.querySelector('[data-testid="canvas-container"]') as HTMLElement;
    const ratio = snap.width / container.clientWidth;
    const cssW = snap.width / ratio;
    const cssH = snap.height / ratio;
    return pts.map(([x, y]) => {
      const sx = Math.floor(((x + 0.5 - state.document.width / 2) * state.viewport.zoom + state.viewport.panX + cssW / 2) * ratio);
      const sy = Math.floor(((y + 0.5 - state.document.height / 2) * state.viewport.zoom + state.viewport.panY + cssH / 2) * ratio);
      return snap.pixels[((snap.height - 1 - sy) * snap.width + sx) * 4 + 2] ?? 0;
    });
  }, points);
  return blues.map((b) => (255 - b) / (255 - GLOW_BLUE));
}

test.describe('Outer Glow at high Spread on a small shape (#1998)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'menus and the effects drawer need the desktop layout');
    await page.goto('/');
    await waitForStore(page);
  });

  test('the halo is round and fades out, with no hard square edge', async ({ page }) => {
    await createDocument(page, 600, 400, false);
    await addLayer(page);
    await setForegroundColor(page, 0xff, 0xe7, 0xb0);
    // A 28 × 20 ellipse, as in the report.
    await dragEllipticalMarquee(page, CX - 14, CY - 10, CX + 14, CY + 10);
    await page.click('button:has-text("Edit")');
    await page.getByRole('menuitem', { name: 'Fill', exact: true }).click();
    await page.keyboard.press('Control+d');
    await settled(page);

    await configureEffect(page, 'Outer Glow', { Size: 40, Spread: 90, Opacity: 100 });
    await setEffectColor(page, 'Glow color', 0xff, 0xb3, 0x47);
    await closeEffectsPanel(page);
    await settled(page);
    await page.screenshot({ path: 'e2e/screenshots/outer-glow-spread-round-1998.png' });

    const ray: Array<[number, number]> = [];
    for (let d = 24; d <= 64; d++) ray.push([CX + d, CY]);
    const alongX = await glowAlphaAt(page, ray);

    // The glow is still there, strong, close to the shape.
    expect(alongX[30 - 24], `alpha 30 px out: ${alongX.map((a) => a.toFixed(2)).join(',')}`).toBeGreaterThan(0.5);
    // It fades out: the old curve held about half opacity out to the
    // kernel's edge and then dropped to nothing in one pixel.
    for (let i = 1; i < alongX.length; i++) {
      const step = Math.abs(alongX[i]! - alongX[i - 1]!);
      expect(step, `step at ${24 + i} px out: ${alongX.map((a) => a.toFixed(2)).join(',')}`).toBeLessThan(0.2);
    }
    expect(alongX[48 - 24]).toBeLessThan(0.1);

    // Round, not square: 45 px out on the diagonal (inside the square
    // support, outside the round halo) there is next to no glow, and the
    // diagonal and the axis fade alike.
    const [diagonal45, diagonal34, axis34] = await glowAlphaAt(page, [
      [CX + 32, CY + 32],
      [CX + 24, CY + 24],
      [CX + 34, CY],
    ]);
    expect(diagonal45).toBeLessThan(0.1);
    expect(Math.abs(diagonal34! - axis34!), `diagonal ${diagonal34} vs axis ${axis34}`).toBeLessThan(0.25);
  });
});
