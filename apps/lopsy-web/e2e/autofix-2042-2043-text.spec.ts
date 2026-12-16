import { test, expect, type Page } from './fixtures';
import { createDocument, docToScreen, setToolOption, waitForStore } from './helpers';
import { clickAtDoc, getTextEditing } from './text-edit-helpers';

// #2043: editing path-bound text drew no caret and no selection highlight.
// #2042: a Color panel pick with a text range selected recoloured the whole
// text layer instead of the range.

interface TextInfo { id: string; text: string; x: number; y: number; color: { r: number; g: number; b: number }; colorSpans?: Array<{ start: number; end: number; color: { r: number; g: number; b: number } }>; pathId?: string }

async function textLayer(page: Page): Promise<TextInfo> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<TextInfo & { type: string }> } };
    };
    const l = store.getState().document.layers.find((x) => x.type === 'text')!;
    return { id: l.id, text: l.text, x: l.x, y: l.y, color: l.color, colorSpans: l.colorSpans, pathId: l.pathId };
  });
}

async function dragDoc(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const a = await docToScreen(page, from[0], from[1]);
  const b = await docToScreen(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

async function setHex(page: Page, hex: string): Promise<void> {
  const field = page.locator('[aria-label="Hex color value"]');
  await field.fill(hex);
  await field.press('Enter');
  await page.waitForTimeout(150);
}

/** Document-space centre of the layer's ink in the left or right third of its texture. */
async function inkPoint(page: Page, layerId: string, side: 'left' | 'right'): Promise<{ x: number; y: number }> {
  return page.evaluate(async ({ id, side }) => {
    const w = window as unknown as Record<string, unknown>;
    const read = w.__readLayerPixels as (id: string) => Promise<{ width: number; height: number; pixels: number[] }>;
    const store = w.__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; x: number; y: number }> } };
    };
    const layer = store.getState().document.layers.find((l) => l.id === id)!;
    const { width, height, pixels } = await read(id);
    const [x0, x1] = side === 'left' ? [0, Math.floor(width / 3)] : [Math.floor((2 * width) / 3), width];
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let y = 0; y < height; y++) {
      for (let x = x0; x < x1; x++) {
        if (pixels[(y * width + x) * 4 + 3]! <= 128) continue;
        sx += x;
        sy += y;
        n++;
      }
    }
    return { x: layer.x + sx / n, y: layer.y + sy / n };
  }, { id: layerId, side });
}

interface OverlayBlue { caret: number; highlight: number; highlightCentreDocX: number }

/**
 * The overlay's blue text chrome, counted against `baseline` (a previous
 * call's `keys`) so the path's own blue outline drops out: opaque blue
 * pixels (the caret, which blinks), and translucent blue pixels that were
 * not in the baseline (the selection highlight), with their centre in
 * document x. The overlay is wide-gamut, so blue is matched by hue rather
 * than by the sRGB value the code draws.
 */
async function overlayBlue(page: Page, baseline: readonly number[] = []): Promise<OverlayBlue & { keys: number[] }> {
  return page.evaluate((baseline) => {
    const overlay = Array.from(document.querySelectorAll('canvas')).find((c) => /overlayCanvas/.test(c.className))!;
    const img = overlay.getContext('2d')!.getImageData(0, 0, overlay.width, overlay.height);
    const ed = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { viewport: { panX: number; panY: number; zoom: number }; document: { width: number } };
    };
    const { viewport, document: doc } = ed.getState();
    const ratio = overlay.width / overlay.getBoundingClientRect().width;
    const before = new Set(baseline);
    const keys: number[] = [];
    let caret = 0;
    let highlight = 0;
    let sx = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const [r, g, b, a] = [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
      if (!(b > r + 100 && b > g + 40)) continue;
      if (a > 200) {
        caret++;
      } else if (a >= 50 && a <= 110) {
        keys.push(i);
        if (before.has(i)) continue;
        highlight++;
        const px = ((i / 4) % overlay.width) / ratio;
        sx += (px - overlay.width / ratio / 2 - viewport.panX) / viewport.zoom + doc.width / 2;
      }
    }
    return { caret, highlight, highlightCentreDocX: highlight ? sx / highlight : NaN, keys };
  }, [...baseline]);
}

test.describe('#2043 / #2042 — editing a text range', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'text options bar requires desktop viewport');
    await page.goto('/');
    await waitForStore(page);
  });

  test('#2043: path-bound text draws its caret and a selection highlight that follows the path', async ({ page }) => {
    await createDocument(page, 800, 500, true);
    await page.waitForTimeout(300);

    // An arch: press-drag at (100, 400) → (300, 200), then (700, 400) → (800, 600).
    await page.keyboard.press('p');
    await dragDoc(page, [100, 400], [300, 200]);
    await dragDoc(page, [700, 400], [800, 600]);
    await page.locator('[aria-label="Commit path"]').click();
    await page.waitForTimeout(200);
    const pathId = await page.evaluate(() => {
      const store = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { paths: Array<{ id: string }> } };
      return store.getState().paths[0]!.id;
    });

    await page.keyboard.press('t');
    await setToolOption(page, 'Size', 60);
    await clickAtDoc(page, 100, 200);
    await page.keyboard.type('HELLO WORLD');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
    const before = await textLayer(page);
    await page.locator('[aria-label="Text path"]').selectOption(pathId);
    await expect
      .poll(async () => {
        const l = await textLayer(page);
        return l.pathId === pathId && (l.x !== before.x || l.y !== before.y);
      }, { timeout: 15000 })
      .toBe(true);
    await page.waitForTimeout(400);
    const layer = await textLayer(page);

    // Click on HELLO to edit, then select WORLD with the keys.
    const hello = await inkPoint(page, layer.id, 'left');
    const world = await inkPoint(page, layer.id, 'right');
    await clickAtDoc(page, hello.x, hello.y);
    await expect.poll(async () => (await getTextEditing(page))?.layerId).toBe(layer.id);
    // The entering click places the caret in HELLO, on the path layout.
    expect((await getTextEditing(page))!.cursorPos).toBeLessThanOrEqual(5);
    await page.keyboard.press('End');

    // The caret blinks, so the opaque blue changes between frames; the
    // path's outline, also blue, does not.
    const caretCounts: number[] = [];
    for (let i = 0; i < 16; i++) {
      caretCounts.push((await overlayBlue(page)).caret);
      await page.waitForTimeout(100);
    }
    expect(Math.max(...caretCounts) - Math.min(...caretCounts)).toBeGreaterThan(20);
    const unselected = await overlayBlue(page);

    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
    const editing = (await getTextEditing(page))!;
    expect([editing.cursorPos, editing.selectionAnchor]).toEqual([6, 11]);
    await page.waitForTimeout(150);

    const blue = await overlayBlue(page, unselected.keys);
    await page.screenshot({ path: 'e2e/screenshots/autofix-2043-path-text-selection.png' });
    // The highlight is drawn, and it sits over WORLD (the right of the arch), not HELLO.
    expect(blue.highlight).toBeGreaterThan(500);
    expect(Math.abs(blue.highlightCentreDocX - world.x)).toBeLessThan(Math.abs(blue.highlightCentreDocX - hello.x));
  });

  test('#2042: a Color panel pick with a range selected recolours just that range', async ({ page }) => {
    await createDocument(page, 800, 400, true);
    await page.waitForTimeout(300);

    await page.keyboard.press('t');
    await setToolOption(page, 'Size', 60);
    await setHex(page, 'CC3300');
    await clickAtDoc(page, 100, 150);
    await page.keyboard.type('HELLO WORLD');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(200);
    const layer = await textLayer(page);

    const hello = await inkPoint(page, layer.id, 'left');
    await clickAtDoc(page, hello.x, hello.y);
    await expect.poll(async () => (await getTextEditing(page))?.layerId).toBe(layer.id);
    await page.keyboard.press('End');
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
    expect((await getTextEditing(page))!.selectionAnchor).toBe(11);

    await setHex(page, '0066FF');
    // Still editing, and the field shows the range's colour.
    expect((await getTextEditing(page))?.layerId).toBe(layer.id);
    await expect(page.locator('[aria-label="Hex color value"]')).toHaveValue(/^0066ff$/i);

    // Commit with a click on the canvas away from the text.
    await clickAtDoc(page, 700, 350);
    await expect.poll(async () => getTextEditing(page)).toBeNull();

    const after = await textLayer(page);
    expect(after.color).toMatchObject({ r: 0xcc, g: 0x33, b: 0 });
    expect(after.colorSpans).toEqual([{ start: 6, end: 11, color: expect.objectContaining({ r: 0, g: 0x66, b: 0xff }) }]);
  });
});
