import { test, expect, type Page } from './fixtures';
import { waitForStore, createDocument, docToScreen, setToolOption, setForegroundColor, getPixelAt, skipOnWgpu } from './helpers';

skipOnWgpu(test, 'counts state queries on the WebGL context');

/**
 * #2009 — the WebGL texture pool makes a reused texture's clear later, and
 * when something other than a pass took the texture first it queried the
 * GL state it would restore (`getParameter(VIEWPORT)`,
 * `isEnabled(SCISSOR_TEST)`…). Each query waits for every queued GPU
 * command, so the pointer-up snapshot after a large stroke blocked for
 * over a second. The existence check on the snapshot's texture also made
 * that clear when the copy into it would have skipped it.
 *
 * The pool now restores the state the backend recorded, and existence
 * checks never clear. The test counts those queries over strokes, their
 * snapshots and an undo and redo (a count, so hardware-independent), and
 * checks the pixels the reused textures carry.
 */

const DOC_W = 800;
const DOC_H = 600;

// DRAW_FRAMEBUFFER_BINDING, READ_FRAMEBUFFER_BINDING, VIEWPORT, COLOR_WRITEMASK, COLOR_CLEAR_VALUE.
const STATE_PARAMS = [0x8ca6, 0x8caa, 0x0ba2, 0x0c23, 0x0c22];
const SCISSOR_TEST = 0x0c11;

async function installQueryLog(page: Page): Promise<void> {
  await page.evaluate(({ params, scissor }) => {
    const win = window as unknown as { __stateQueries: string[] };
    win.__stateQueries = [];
    const proto = WebGL2RenderingContext.prototype;
    const getParameter = proto.getParameter;
    proto.getParameter = function patched(this: WebGL2RenderingContext, pname: number) {
      if (params.includes(pname)) win.__stateQueries.push(`getParameter(0x${pname.toString(16)})`);
      return getParameter.call(this, pname);
    } as typeof proto.getParameter;
    const isEnabled = proto.isEnabled;
    proto.isEnabled = function patched(this: WebGL2RenderingContext, cap: number) {
      if (cap === scissor) win.__stateQueries.push('isEnabled(SCISSOR_TEST)');
      return isEnabled.call(this, cap);
    } as typeof proto.isEnabled;
  }, { params: STATE_PARAMS, scissor: SCISSOR_TEST });
}

async function stateQueries(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __stateQueries: string[] }).__stateQueries);
}

async function stroke(page: Page, y: number): Promise<void> {
  const a = await docToScreen(page, 100, y);
  const b = await docToScreen(page, 700, y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

test.describe('#2009 — the texture pool asks the driver nothing', () => {
  test('strokes, snapshots, undo and redo make no GL state queries', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the brush options bar requires the desktop layout');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, DOC_W, DOC_H, false);
    await page.waitForSelector('[data-testid="canvas-container"]');
    await page.keyboard.press('b');
    await setToolOption(page, 'Size', 30);
    await setForegroundColor(page, 255, 0, 0);

    // A first stroke, so the strokes after it take textures the pool has had back.
    await stroke(page, 100);
    await expect.poll(async () => (await getPixelAt(page, 400, 100)).r, { timeout: 20_000 }).toBeGreaterThan(200);
    await page.waitForTimeout(500);
    await installQueryLog(page);

    for (const y of [250, 400]) await stroke(page, y);
    await expect.poll(async () => (await getPixelAt(page, 400, 400)).a, { timeout: 20_000 }).toBeGreaterThan(200);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await getPixelAt(page, 400, 400)).a, { timeout: 20_000 }).toBe(0);
    // What the undo restored: the strokes before it, and nothing a reused texture held.
    expect((await getPixelAt(page, 400, 250)).r).toBeGreaterThan(200);
    expect((await getPixelAt(page, 400, 500)).a).toBe(0);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(async () => (await getPixelAt(page, 400, 400)).r, { timeout: 20_000 }).toBeGreaterThan(200);
    await page.waitForTimeout(500);

    expect(await stateQueries(page)).toEqual([]);
  });
});
