/**
 * Nightly autofix of 14 December 2026:
 * - #2033: a hex pasted into the Color panel with its '#' switched back to
 *   the old colour on Enter; six typed digits now apply at once.
 * - #2034: the Pencil and Eraser painted round the pixel corner nearest the
 *   pointer: a 1 px pencil hit the next pixel half the time, a 1 px eraser
 *   took part of four pixels.
 * - #2035: holding Option with the Brush or Pencil picks colours with the
 *   Eyedropper until it is released.
 * - #2036: the Eyedropper's cursor is a loupe: a dot, the picked colour on
 *   the left half, the pixels round it zoomed on the right.
 * - #2037: the brush cursor takes a line that stands out against the
 *   pixels under it; it vanished on #8fa37e.
 * - #2038: an Inner Glow of Size 1 filled the whole shape.
 */
import { test, expect, type Page } from './fixtures';
import {
  waitForStore,
  createDocument,
  addLayer,
  drawRect,
  docToScreen,
  getPixelAt,
  openColorPanel,
  setForegroundColor,
  setToolOption,
  configureEffect,
  setEffectColor,
  closeEffectsPanel,
  settled,
  waitForCondition,
  waitForReleaseHandled,
} from './helpers';

type Rgba = [number, number, number, number];

async function foreground(page: Page): Promise<{ r: number; g: number; b: number }> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__toolSettingsStore as {
      getState: () => { foregroundColor: { r: number; g: number; b: number } };
    };
    const { r, g, b } = store.getState().foregroundColor;
    return { r, g, b };
  });
}

async function zoomTo(page: Page, zoom: number): Promise<void> {
  // View > zoom keys step the zoom; press until it is at least `zoom`.
  for (let i = 0; i < 20; i++) {
    const current = await page.evaluate(() => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as {
        getState: () => { viewport: { zoom: number } };
      };
      return store.getState().viewport.zoom;
    });
    if (current >= zoom) return;
    await page.keyboard.press('ControlOrMeta+=');
  }
}

/** Composited document pixels, read from the WebGL canvas (no overlay). */
async function compositedAt(page: Page, points: Array<[number, number]>): Promise<Rgba[]> {
  return page.evaluate(async (pts) => {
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
      const i = ((snap.height - 1 - sy) * snap.width + sx) * 4;
      return [snap.pixels[i] ?? 0, snap.pixels[i + 1] ?? 0, snap.pixels[i + 2] ?? 0, snap.pixels[i + 3] ?? 0] as [number, number, number, number];
    });
  }, points);
}

/** Overlay canvas pixels (cursors, loupe) at page CSS points. */
async function overlayAt(page: Page, points: Array<[number, number]>): Promise<Rgba[]> {
  return page.evaluate((pts) => {
    const canvas = document.querySelector('[data-testid="canvas-container"] canvas[aria-hidden="true"]') as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const ratio = canvas.width / rect.width;
    const ctx = canvas.getContext('2d')!;
    return pts.map(([x, y]) => {
      const d = ctx.getImageData(Math.floor((x - rect.left) * ratio), Math.floor((y - rect.top) * ratio), 1, 1).data;
      return [d[0]!, d[1]!, d[2]!, d[3]!] as [number, number, number, number];
    });
  }, points);
}

async function isToolActive(page: Page, tool: string): Promise<boolean> {
  return (await page.locator(`[data-tool-id="${tool}"]`).getAttribute('aria-pressed')) === 'true';
}

test.describe('autofix 2033–2038', () => {
  test.use({ viewport: { width: 1400, height: 900 } });

  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'the Color panel, the options bar and hovering need the desktop layout');
    await page.goto('/');
    await waitForStore(page);
  });

  test('#2033: a pasted #hex applies, and stays applied after Enter', async ({ page }) => {
    await createDocument(page, 200, 150, false);
    await openColorPanel(page, true);
    const field = page.locator('[aria-label="Hex color value"]');
    await field.click();
    await field.press('ControlOrMeta+a');
    // What a paste delivers: the whole text in one input event.
    await page.keyboard.insertText('#8fa37e');
    // Six digits apply before Enter.
    expect(await foreground(page)).toEqual({ r: 0x8f, g: 0xa3, b: 0x7e });
    await field.press('Enter');
    await expect(field).toHaveValue('8fa37e');
    expect(await foreground(page)).toEqual({ r: 0x8f, g: 0xa3, b: 0x7e });
    await page.screenshot({ path: 'e2e/screenshots/color-panel-hex-paste-2033.png' });
  });

  test('#2034: a 1 px pencil and eraser take the pixel under the pointer, and only it', async ({ page }) => {
    await createDocument(page, 24, 24, false);
    await zoomTo(page, 16);
    const layerId = await addLayer(page);
    await setForegroundColor(page, 0, 0, 0);

    // The pointer in the bottom-right quarter of pixel (5, 7): its nearest
    // corner is (6, 8), which the pencil used to fill pixel (6, 8) from.
    await page.keyboard.press('n');
    await setToolOption(page, 'Size', 1);
    const pencilAt = await docToScreen(page, 5.8, 7.8);
    await page.mouse.move(pencilAt.x, pencilAt.y);
    await page.mouse.move(pencilAt.x, pencilAt.y + 0.1);
    // The cursor outlines pixel (5, 7), not the square round corner (6, 8).
    const newEdge = await docToScreen(page, 5, 7.5);
    const oldEdge = await docToScreen(page, 5.5, 8.25);
    await expect.poll(async () => {
      const [onNew, onOld] = await overlayAt(page, [[newEdge.x, newEdge.y], [oldEdge.x, oldEdge.y]]);
      return onNew![3] > 150 && onOld![3] < 30;
    }, { message: 'the pencil cursor outlines the pixel under the pointer' }).toBe(true);
    await page.mouse.click(pencilAt.x, pencilAt.y);
    await waitForReleaseHandled(page, 'the pencil click');
    await settled(page);
    expect((await getPixelAt(page, 5, 7, layerId)).a).toBe(255);
    for (const [x, y] of [[6, 8], [6, 7], [5, 8], [4, 6]] as const) {
      expect((await getPixelAt(page, x, y, layerId)).a, `pencil pixel (${x}, ${y})`).toBe(0);
    }

    // Fill the layer, then erase one pixel near a corner of it.
    await drawRect(page, 8, 8, 10, 10, { r: 255, g: 0, b: 0 });
    await page.keyboard.press('e');
    await setToolOption(page, 'Size', 1);
    const eraseAt = await docToScreen(page, 12.9, 12.9);
    await page.mouse.click(eraseAt.x, eraseAt.y);
    await waitForReleaseHandled(page, 'the eraser click');
    await settled(page);
    await page.screenshot({ path: 'e2e/screenshots/pixel-grid-pencil-eraser-2034.png' });
    expect((await getPixelAt(page, 12, 12, layerId)).a).toBeLessThan(10);
    for (const [x, y] of [[13, 13], [13, 12], [12, 13], [11, 11], [11, 12], [12, 11]] as const) {
      expect((await getPixelAt(page, x, y, layerId)).a, `eraser neighbour (${x}, ${y})`).toBeGreaterThan(245);
    }
  });

  test('#2035: holding Option with the Brush picks a colour with the Eyedropper', async ({ page }) => {
    await createDocument(page, 200, 150, false);
    await drawRect(page, 40, 40, 60, 60, { r: 200, g: 30, b: 40 });
    await setForegroundColor(page, 0, 0, 0);
    await page.keyboard.press('b');
    expect(await isToolActive(page, 'brush')).toBe(true);

    await page.keyboard.down('Alt');
    await expect.poll(() => isToolActive(page, 'eyedropper')).toBe(true);
    const at = await docToScreen(page, 70, 70);
    await page.mouse.click(at.x, at.y);
    await waitForReleaseHandled(page, 'the Option-click');
    await expect.poll(() => foreground(page)).toEqual({ r: 200, g: 30, b: 40 });
    await page.keyboard.up('Alt');
    await expect.poll(() => isToolActive(page, 'brush')).toBe(true);

    // The Pencil does the same; other tools keep Option to themselves.
    await page.keyboard.press('n');
    await page.keyboard.down('Alt');
    await expect.poll(() => isToolActive(page, 'eyedropper')).toBe(true);
    await page.keyboard.up('Alt');
    await expect.poll(() => isToolActive(page, 'pencil')).toBe(true);
    await page.keyboard.press('m');
    await page.keyboard.down('Alt');
    expect(await isToolActive(page, 'marquee-rect')).toBe(true);
    await page.keyboard.up('Alt');
  });

  test('#2036: the Eyedropper cursor is a loupe with the picked colour and the zoomed pixels', async ({ page }) => {
    await createDocument(page, 200, 150, false);
    await drawRect(page, 40, 40, 60, 60, { r: 200, g: 30, b: 40 });
    await page.keyboard.press('i');
    const container = page.getByTestId('canvas-container');
    await expect(container).toHaveCSS('cursor', 'none');

    // Over the rectangle's last red column (x = 99): the picked colour on
    // the left half, the red cell under the dot and white past it on the right.
    const at = await docToScreen(page, 99.5, 70.5);
    await page.mouse.move(at.x, at.y);
    await page.mouse.move(at.x, at.y + 0.1);
    const isRed = ([r, g, b, a]: Rgba) => r > 150 && g < 90 && b < 90 && a > 200;
    const isWhite = ([r, g, b, a]: Rgba) => r > 220 && g > 220 && b > 220 && a > 200;
    await expect.poll(async () => {
      const [left, underDot, pastEdge] = await overlayAt(page, [[at.x - 20, at.y], [at.x + 3, at.y - 3], [at.x + 14, at.y - 3]]);
      return isRed(left!) && isRed(underDot!) && isWhite(pastEdge!);
    }, { message: 'the loupe shows red on the left, red under the dot and white one pixel right' }).toBe(true);
    // The dot itself is black.
    const [dot] = await overlayAt(page, [[at.x, at.y]]);
    expect(dot![0] + dot![1] + dot![2]).toBeLessThan(120);
    await page.screenshot({ path: 'e2e/screenshots/eyedropper-loupe-2036.png' });
  });

  test('#2037: the brush cursor stands out on a mid-tone and on a dark tone', async ({ page }) => {
    await createDocument(page, 300, 200, false);
    await drawRect(page, 0, 0, 150, 200, { r: 0x8f, g: 0xa3, b: 0x7e });
    await drawRect(page, 150, 0, 150, 200, { r: 0x20, g: 0x20, b: 0x20 });
    await page.keyboard.press('b');
    await setToolOption(page, 'Size', 40);
    const zoom = await page.evaluate(() => (window as unknown as {
      __editorStore: { getState: () => { viewport: { zoom: number } } };
    }).__editorStore.getState().viewport.zoom);

    /** The most opaque overlay pixel across the ring's right side, as luminance. */
    async function ringLuminance(docX: number, docY: number): Promise<number> {
      const at = await docToScreen(page, docX, docY);
      await page.mouse.move(at.x, at.y);
      await page.mouse.move(at.x, at.y + 0.1);
      await settled(page);
      // Let the read under the cursor answer and the overlay redraw.
      await waitForCondition(page, 'the cursor sample to arrive', () => (window as unknown as {
        __uiStore: { getState: () => { cursorSample: unknown } };
      }).__uiStore.getState().cursorSample !== null);
      await page.waitForTimeout(100);
      const r = 20 * zoom;
      const xs: Array<[number, number]> = [];
      for (let dx = -3; dx <= 3; dx += 0.5) xs.push([at.x + r + dx, at.y]);
      const px = await overlayAt(page, xs);
      const strongest = px.reduce((best, p) => (p[3] > best[3] ? p : best));
      return (0.2126 * strongest[0] + 0.7152 * strongest[1] + 0.0722 * strongest[2]) / 255;
    }

    expect(await ringLuminance(60, 100), 'a dark line over #8fa37e').toBeLessThan(0.3);
    await page.screenshot({ path: 'e2e/screenshots/brush-cursor-tone-2037-mid.png' });
    expect(await ringLuminance(225, 100), 'a light line over #202020').toBeGreaterThan(0.7);
    await page.screenshot({ path: 'e2e/screenshots/brush-cursor-tone-2037-dark.png' });
  });

  test('#2038: an Inner Glow of Size 1 rims the shape instead of filling it', async ({ page }) => {
    await createDocument(page, 200, 200, false);
    await addLayer(page);
    await drawRect(page, 50, 50, 100, 100, { r: 0, g: 0, b: 255 });
    await settled(page);
    const [outsideBefore] = await compositedAt(page, [[49, 100]]);
    await configureEffect(page, 'Inner Glow', { Size: 1, Spread: 0, Opacity: 100 });
    await setEffectColor(page, 'Glow color', 255, 255, 0);
    await closeEffectsPanel(page);
    await settled(page);
    await page.screenshot({ path: 'e2e/screenshots/inner-glow-size-1-2038.png' });

    const [centre, inside, nextToEdge, edge, outside] = await compositedAt(page, [[100, 100], [60, 100], [51, 100], [50, 100], [49, 100]]);
    // The shape keeps its blue everywhere but its outermost pixels.
    for (const [name, p] of [['centre', centre], ['10 px in', inside], ['1 px in', nextToEdge]] as const) {
      expect(p![2], `${name}: ${p}`).toBeGreaterThan(230);
      expect(p![0], `${name}: ${p}`).toBeLessThan(20);
    }
    // The edge pixel is the one-pixel yellow rim; outside is as it was before
    // the glow (white, or 254 in Firefox, whose truncated pointer leaves the
    // drawn square a faint fringe there).
    expect(edge![0], `edge: ${edge}`).toBeGreaterThan(200);
    expect(edge![2], `edge: ${edge}`).toBeLessThan(60);
    expect(outsideBefore![0], `outside before: ${outsideBefore}`).toBeGreaterThanOrEqual(254);
    expect(outside, `outside: ${outside}`).toEqual(outsideBefore);
  });
});
