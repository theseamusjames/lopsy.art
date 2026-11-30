import { expect, type Page } from './test';

/**
 * The screen's pictures, as the specs of one picture at a time read them
 * (apps/photonamous/CLAUDE.md, "One picture at a time"): the render
 * counts (src/engine/render-counts.ts) and the development handle's
 * `holdPictures` and `isScreenCurrent`. A development build is needed.
 */

interface ScreenHandle {
  holdPictures: (isOn: boolean) => void;
  isScreenCurrent: () => boolean;
  readHistogram: () => Promise<number[] | null>;
}

type Counts = Record<string, number | undefined>;

/** A count of `src/engine/render-counts.ts` so far; null on a build that does not count it. */
export async function renderCount(page: Page, name: string): Promise<number | null> {
  return page.evaluate((name) => (window as unknown as { __lopsyRenderCounts?: Counts }).__lopsyRenderCounts?.[name] ?? null, name);
}

/** The screen's renders so far. */
export async function screenRenders(page: Page): Promise<number> {
  return (await renderCount(page, 'screen')) ?? 0;
}

/** While on, every picture counts as slow and the GPU as never done with one (src/engine/gpu-work.ts). */
export async function holdPictures(page: Page, isOn: boolean): Promise<void> {
  await page.evaluate((isOn) => {
    const engine = (window as unknown as { __photonamousScreenEngine?: ScreenHandle }).__photonamousScreenEngine;
    if (!engine) throw new Error('no screen engine (a development build is needed)');
    engine.holdPictures(isOn);
  }, isOn);
}

/** Whether the screen shows the engine's state, with nothing left to draw. */
export const isScreenCurrent = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHandle }).__photonamousScreenEngine?.isScreenCurrent() === true);

/** A read of the held document (the histogram), which draws the frame it needs first. */
export async function readHistogram(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const engine = (window as unknown as { __photonamousScreenEngine?: ScreenHandle }).__photonamousScreenEngine;
    if (!engine) throw new Error('no screen engine (a development build is needed)');
    await engine.readHistogram();
  });
}

/** A few animation frames pass in the page: whatever a frame would draw has had its chance. */
export async function framesPass(page: Page, count = 4): Promise<void> {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  }, count);
}

/**
 * The photo as the screen shows it: the canvas's place on the page, once
 * the straighten grid (drawn over it for a moment after Angle changes) has
 * gone, so the picture alone is compared.
 */
export async function shown(page: Page): Promise<Buffer> {
  await expect(page.getByTestId('straighten-grid')).toHaveCount(0);
  return page.getByTestId('edit-canvas').screenshot({ animations: 'disabled' });
}
