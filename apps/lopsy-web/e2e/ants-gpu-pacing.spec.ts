import { test, expect, type Page } from './fixtures';
import { isWgpu } from './gpu-args';
import { createDocument, docToScreen, gestureSettled, settled, waitForCondition, waitForStore } from './helpers';

/**
 * The marching ants wait for the GPU. Drawn on every animation frame whatever
 * the GPU had left to do, they queued frames faster than a slow one finished
 * them, and a thumbnail read after a Move drag then waited behind the queue
 * for more than 30 s (transform.spec.ts, "move then rotate then move").
 */

interface PacingProbe {
  /** While true, every fence the engine asks about is unsignalled, as on a GPU that is far behind. */
  isGpuBehind: boolean;
  /** Dashed strokes drawn: one for each frame of the ants. */
  antFrames: number;
}

async function antFrames(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __pacing: PacingProbe }).__pacing.antFrames);
}

/** Let the page have `count` more animation frames. */
async function passFrames(page: Page, count: number): Promise<void> {
  await page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  }, count);
}

test('the marching ants draw no new frame until the GPU has finished the last', async ({ page, isMobile }) => {
  test.skip(isMobile, 'drags a marquee with the mouse');
  test.skip(isWgpu, 'holds back WebGL fences; animation-pacing.test.ts covers the pacing itself');
  await page.addInitScript(() => {
    const probe: PacingProbe = { isGpuBehind: false, antFrames: 0 };
    (window as unknown as { __pacing: PacingProbe }).__pacing = probe;
    const gl = WebGL2RenderingContext.prototype;
    const getSyncParameter = gl.getSyncParameter;
    gl.getSyncParameter = function (sync, name) {
      return probe.isGpuBehind ? gl.UNSIGNALED : getSyncParameter.call(this, sync, name);
    };
    const canvas = CanvasRenderingContext2D.prototype;
    const setLineDash = canvas.setLineDash;
    canvas.setLineDash = function (segments) {
      if (Array.from(segments).length > 0) probe.antFrames++;
      setLineDash.call(this, segments);
    };
  });
  await page.goto('/');
  await waitForStore(page);
  await createDocument(page, 400, 300);
  await settled(page);

  await page.keyboard.press('m');
  const from = await docToScreen(page, 100, 100);
  const to = await docToScreen(page, 300, 200);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
  await gestureSettled(page);

  // The GPU keeps up: the ants move.
  const start = await antFrames(page);
  await waitForCondition(page, 'the ants to animate', (n) =>
    (window as unknown as { __pacing: PacingProbe }).__pacing.antFrames > n + 5, start);

  // It falls behind: one frame may already be due, and no more are drawn.
  await page.evaluate(() => { (window as unknown as { __pacing: PacingProbe }).__pacing.isGpuBehind = true; });
  await passFrames(page, 2);
  const held = await antFrames(page);
  await passFrames(page, 20);
  expect(await antFrames(page)).toBe(held);

  // It catches up: they move again.
  await page.evaluate(() => { (window as unknown as { __pacing: PacingProbe }).__pacing.isGpuBehind = false; });
  await waitForCondition(page, 'the ants to animate again', (n) =>
    (window as unknown as { __pacing: PacingProbe }).__pacing.antFrames > n + 5, held);
});
