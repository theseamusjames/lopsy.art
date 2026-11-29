import { expect, test, type Page } from './test';
import { harnessSteps, openGeneratedImage, openHarness, waitForReady } from './harness';

/**
 * A drag on a slider while the GPU is busy with a picture
 * (src/engine/gpu-work.ts): the slider and its value follow every step of
 * the pointer, the engine draws one picture at a time, the steps made
 * meanwhile are not drawn one by one but the last of them is, and letting
 * go commits that value as one history step.
 *
 * How long a GPU takes is not something a test can set, so the
 * development build's handle holds it (`holdPictures`): while held, every
 * picture counts as slow and the GPU as never done with one. Nothing here
 * waits on a time; the checks are counts of renders, the values shown and
 * the pixels on the screen. What the remedy does to a real drag at full
 * size is measured, not tested (edit-speed.spec.ts, `drag`).
 */

/** The screen's renders so far (src/engine/render-counts.ts). */
async function screenRenders(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __lopsyRenderCounts: { screen: number } }).__lopsyRenderCounts.screen);
}

async function holdPictures(page: Page, isOn: boolean): Promise<void> {
  await page.evaluate((isOn) => {
    const engine = window.__photonamousScreenEngine;
    if (!engine) throw new Error('no screen engine (a development build is needed)');
    engine.holdPictures(isOn);
  }, isOn);
}

const isScreenCurrent = (page: Page): Promise<boolean> => page.evaluate(() => window.__photonamousScreenEngine?.isScreenCurrent() === true);

/** A few animation frames pass in the page: whatever a frame would draw has had its chance. */
async function framesPass(page: Page, count = 4): Promise<void> {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
  }, count);
}

/** The photo as the screen shows it. */
const shown = (page: Page): Promise<Buffer> => page.getByTestId('edit-canvas').screenshot({ animations: 'disabled' });

interface Drag {
  /** Moves the pointer to the next place along the track and answers the value the slider then shows. */
  readonly step: () => Promise<string>;
}

/** Presses on the Exposure slider's track, right of its thumb, and waits until the screen shows that value. */
async function startDrag(page: Page): Promise<Drag> {
  const slider = page.getByTestId('edit-panel').getByRole('slider', { name: 'Exposure', exact: true });
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  if (!box) throw new Error('no Exposure slider');
  const y = box.y + box.height / 2;
  let at = 0.55;
  await page.mouse.move(box.x + box.width * at, y);
  await page.mouse.down();
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  return {
    step: async () => {
      at += 0.04;
      await page.mouse.move(box.x + box.width * at, y);
      return page.getByLabel('Exposure value').inputValue();
    },
  };
}

test.beforeEach(async ({ page }) => {
  // Held on the working image: nothing but the drag changes what the screen draws.
  await openHarness(page, { fullSize: 'held' });
  await openGeneratedImage(page, 3000, 2000);
  await waitForReady(page);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
});

test('while the GPU is busy the slider follows every step, one picture is drawn, and then the last value once', async ({ page }) => {
  const drag = await startDrag(page);
  const pressed = await shown(page);
  const renders = await screenRenders(page);
  await holdPictures(page, true);

  // The first step's picture is handed to the GPU, which never finishes it.
  const values = [await drag.step()];
  await expect.poll(() => screenRenders(page)).toBe(renders + 1);
  // Five more steps: the control shows each one at once.
  for (let i = 0; i < 5; i++) values.push(await drag.step());
  expect(new Set(values).size, `the slider moved with every step: ${values.join(', ')}`).toBe(values.length);
  await expect(page.getByTestId('edit-panel').getByRole('slider', { name: 'Exposure', exact: true })).toHaveAttribute('aria-valuetext', new RegExp(`^\\${values.at(-1) ?? ''}`));
  // None of them was drawn: no render waits behind the one in flight, and the screen keeps the picture it had.
  await framesPass(page);
  expect(await screenRenders(page)).toBe(renders + 1);
  expect(await isScreenCurrent(page)).toBe(false);
  expect((await shown(page)).equals(pressed), 'the screen kept its picture while the GPU was busy').toBe(true);

  // The GPU is done: the picture it had is shown, and the newest value is drawn, once. The four steps between never are.
  await holdPictures(page, false);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  expect(await screenRenders(page)).toBe(renders + 2);
  const dragged = await shown(page);
  expect(dragged.equals(pressed), 'the last value’s picture is on the screen').toBe(false);

  // Let go: that value, as one history step, and the picture is that value's.
  await page.mouse.up();
  await expect(page.getByLabel('Exposure value')).toHaveValue(values.at(-1) ?? '');
  await expect.poll(() => harnessSteps(page)).toEqual([`Exposure ${values.at(-1) ?? ''}`]);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  await framesPass(page);
  expect(await isScreenCurrent(page), 'nothing is left to draw').toBe(true);
  expect((await shown(page)).equals(dragged), 'the picture kept is the one the drag ended on').toBe(true);
});

test('a slider let go of while the GPU is still busy keeps its value, and that value is drawn', async ({ page }) => {
  const drag = await startDrag(page);
  const pressed = await shown(page);
  const renders = await screenRenders(page);
  await holdPictures(page, true);
  let last = '';
  for (let i = 0; i < 4; i++) last = await drag.step();
  await expect.poll(() => screenRenders(page)).toBe(renders + 1);

  // Let go with the first step's picture still in flight: the commit does not wait for it, and the screen
  // still shows what it did. (No count from here on: a histogram read after a commit draws the frame it needs.)
  await page.mouse.up();
  await expect(page.getByLabel('Exposure value')).toHaveValue(last);
  await expect.poll(() => harnessSteps(page)).toEqual([`Exposure ${last}`]);
  expect((await shown(page)).equals(pressed)).toBe(true);

  // The GPU is done: the value kept is drawn, and nothing is left to draw.
  await holdPictures(page, false);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  const kept = await shown(page);
  expect(kept.equals(pressed)).toBe(false);
  await framesPass(page);
  expect(await isScreenCurrent(page), 'nothing is left to draw').toBe(true);

  // The same value typed, with nothing held, is the same picture: what was drawn was the value let go of.
  const value = page.getByLabel('Exposure value');
  await value.fill('0');
  await value.press('Enter');
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  await value.fill(last);
  await value.press('Enter');
  await expect(value).toHaveValue(last);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  expect((await shown(page)).equals(kept), 'the picture is the kept value’s').toBe(true);
});

test('a key step and a typed value are drawn as they always were, with nothing held', async ({ page }) => {
  const slider = page.getByTestId('edit-panel').getByRole('slider', { name: 'Exposure', exact: true });
  const value = page.getByLabel('Exposure value');
  const before = await shown(page);
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => harnessSteps(page)).toHaveLength(1);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  const stepped = await shown(page);
  expect(stepped.equals(before)).toBe(false);

  await value.fill('1');
  await value.press('Enter');
  await expect(value).toHaveValue('+1.00');
  await expect.poll(() => harnessSteps(page)).toHaveLength(2);
  await expect.poll(() => isScreenCurrent(page)).toBe(true);
  expect((await shown(page)).equals(stepped)).toBe(false);
});
