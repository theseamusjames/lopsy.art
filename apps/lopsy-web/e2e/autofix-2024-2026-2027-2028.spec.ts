import { test, expect, type Page, type ReadLayerInDocument } from './fixtures';
import {
  waitForStore,
  createDocument,
  docToScreen,
  getEditorState,
  setForegroundColor,
  selectTool,
  setToolOption,
  configureEffect,
  setEffectColor,
  closeEffectsPanel,
  drawRect,
  addLayer,
  setActiveLayer,
  waitForCondition,
  waitForTextInput,
  waitForTextCommitted,
  gestureSettled,
  settled,
} from './helpers';

/**
 * #2024 — a ⌘-corner (uniform) scale didn't pin the opposite corner.
 * #2026 — a text layer's Stroke had a stepped, aliased outline.
 * #2027 — the guide-color swatch and picker vanished with Show Guides off.
 * #2028 — a layer's thumbnail shrank to a speck when the layer was selected.
 */

async function clickMenu(page: Page, menu: string, item: string): Promise<void> {
  await page.click(`button:has-text("${menu}")`);
  await page.getByRole('menuitem', { name: item, exact: true }).click();
  await settled(page);
}

async function dragDoc(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, modifier?: string): Promise<void> {
  const a = await docToScreen(page, from.x, from.y);
  const b = await docToScreen(page, to.x, to.y);
  await page.mouse.move(a.x, a.y);
  if (modifier) await page.keyboard.down(modifier);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  if (modifier) await page.keyboard.up(modifier);
  await gestureSettled(page);
}

/** The opaque bounds of a layer in document space, inclusive. */
async function inkBounds(page: Page, layerId?: string): Promise<{ x0: number; y0: number; x1: number; y1: number } | null> {
  return page.evaluate(async (id) => {
    const read = (window as unknown as { __readLayerInDocument: ReadLayerInDocument }).__readLayerInDocument;
    const img = await read(id);
    let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (img.data[(y * img.width + x) * 4 + 3]! > 128) {
          x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        }
      }
    }
    return x1 < 0 ? null : { x0, y0, x1, y1 };
  }, layerId);
}

async function activeLayerId(page: Page): Promise<string> {
  return (await getEditorState(page)).document.activeLayerId!;
}

test.describe('autofix #2024 #2026 #2027 #2028', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'needs the desktop layout');
    await page.goto('/');
    await waitForStore(page);
  });

  test('#2024 a Cmd corner scale of a selection keeps the opposite corner pinned', async ({ page }) => {
    await createDocument(page, 800, 600, false);
    await settled(page);
    const layerId = await activeLayerId(page);
    await setForegroundColor(page, 255, 0, 0);
    await page.keyboard.press('m');
    await dragDoc(page, { x: 100, y: 100 }, { x: 500, y: 300 });
    await clickMenu(page, 'Edit', 'Fill');
    expect(await inkBounds(page, layerId)).toEqual({ x0: 100, y0: 100, x1: 499, y1: 299 });

    await page.keyboard.press('v');
    await settled(page);
    // The issue's drag: the bottom-right handle to (300, 260) with Cmd held.
    // The average of the two axes' scales (0.5 and 0.8) is 0.65, so the box
    // is 260 x 130 with its top-left still at (100, 100). Before the fix it
    // landed at x 70-329, y 115-244.
    await dragDoc(page, { x: 500, y: 300 }, { x: 300, y: 260 }, 'ControlOrMeta');
    await page.keyboard.press('Enter');
    await settled(page);
    await page.keyboard.press('ControlOrMeta+d');
    await settled(page);

    const b = await inkBounds(page, layerId);
    expect(b).not.toBeNull();
    expect(Math.abs(b!.x0 - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(b!.y0 - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(b!.x1 - 359)).toBeLessThanOrEqual(2);
    expect(Math.abs(b!.y1 - 229)).toBeLessThanOrEqual(2);
  });

  test('#2024 a Cmd corner scale of a group keeps its top-left pinned', async ({ page }) => {
    await createDocument(page, 800, 600, true);
    await settled(page);
    const first = await activeLayerId(page);
    await drawRect(page, 100, 100, 200, 120, { r: 255, g: 0, b: 0 });
    const second = await addLayer(page);
    await setActiveLayer(page, second);
    await drawRect(page, 320, 240, 160, 120, { r: 0, g: 0, b: 255 });
    await setActiveLayer(page, first);
    await page.locator(`[data-layer-id="${second}"]`).click({ modifiers: ['Shift'] });
    await page.keyboard.press('ControlOrMeta+g');
    await settled(page);
    expect((await getEditorState(page)).document.layers.some((l) => l.type === 'group')).toBe(true);

    await page.keyboard.press('v');
    await settled(page);
    // The group's box is (100, 100)-(480, 360). Drag its bottom-right
    // corner to (300, 260): scales 0.474 and 0.615, averaged to 0.545.
    await dragDoc(page, { x: 480, y: 360 }, { x: 300, y: 260 }, 'ControlOrMeta');
    await page.keyboard.press('Enter');
    await settled(page);

    const a = await inkBounds(page, first);
    expect(a).not.toBeNull();
    // Before the fix the content's top-left landed at about (91, 106).
    expect(Math.abs(a!.x0 - 100)).toBeLessThanOrEqual(1);
    expect(Math.abs(a!.y0 - 100)).toBeLessThanOrEqual(1);
    // And it did shrink: 200 px wide at 0.545 is about 109.
    expect(a!.x1 - a!.x0).toBeGreaterThan(95);
    expect(a!.x1 - a!.x0).toBeLessThan(125);
  });

  test('#2026 a text stroke has an anti-aliased outline', async ({ page }) => {
    await createDocument(page, 500, 240, false);
    await settled(page);
    // Black text with a black stroke on white: inside, stroke and glyph are
    // the same black, so every grey pixel is the stroke's own outer edge.
    await setForegroundColor(page, 0, 0, 0);
    await selectTool(page, 'text');
    await setToolOption(page, 'Size', 110);
    const pos = await docToScreen(page, 40, 50);
    await page.mouse.click(pos.x, pos.y);
    await waitForTextInput(page);
    await page.keyboard.type('Way');
    await page.locator('[data-tool-id="move"]').click();
    await waitForTextCommitted(page);
    await settled(page);
    await configureEffect(page, 'Stroke', { 'Width': 8 });
    await setEffectColor(page, 'Stroke color', 0, 0, 0);
    await closeEffectsPanel(page);
    await settled(page);
    await page.locator('[data-testid="canvas-container"]').screenshot({ path: 'e2e/screenshots/text-stroke-antialiased.png' });

    const counts = await page.evaluate(async () => {
      const w = window as unknown as {
        __readCompositedPixels: () => Promise<{ width: number; height: number; pixels: number[] }>;
        __editorStore: { getState: () => { document: { width: number; height: number }; viewport: { zoom: number; panX: number; panY: number } } };
      };
      const { width, height, pixels } = await w.__readCompositedPixels();
      const { document: doc, viewport: vp } = w.__editorStore.getState();
      const at = (x: number, y: number) => {
        const px = Math.floor((x + 0.5 - doc.width / 2) * vp.zoom + vp.panX + width / 2);
        const py = height - 1 - Math.floor((y + 0.5 - doc.height / 2) * vp.zoom + vp.panY + height / 2);
        return pixels[(py * width + px) * 4]!;
      };
      let black = 0;
      let grey = 0;
      let pinholes = 0;
      for (let y = 1; y < doc.height - 1; y++) {
        for (let x = 1; x < doc.width - 1; x++) {
          const v = at(x, y);
          if (v < 20) black++;
          else if (v < 235) grey++;
          // A light pixel with black all round: the background showing
          // through where two strokes of a glyph meet.
          if (v >= 40) {
            let ring = true;
            for (let dy = -1; dy <= 1 && ring; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if ((dx || dy) && at(x + dx, y + dy) >= 20) { ring = false; break; }
              }
            }
            if (ring) pinholes++;
          }
        }
      }
      return { black, grey, pinholes };
    });
    // The stroked word is drawn: thousands of black pixels.
    expect(counts.black).toBeGreaterThan(5000);
    // Its outline is a ramp. A hard-edged band has no grey at all here; an
    // anti-aliased one has about one grey pixel per pixel of outline, which
    // runs well over 600 px around these three letters.
    expect(counts.grey).toBeGreaterThan(500);
    expect(counts.pinholes).toBe(0);
  });

  test('#2027 the guide-color swatch and picker stay with guides hidden', async ({ page }) => {
    await createDocument(page, 400, 300, false);
    await settled(page);
    const ui = () => page.evaluate(() => {
      const s = (window as unknown as { __uiStore: { getState: () => { showGuides: boolean; showRulers: boolean } } }).__uiStore.getState();
      return { showGuides: s.showGuides, showRulers: s.showRulers };
    });
    expect(await ui()).toEqual({ showGuides: true, showRulers: true });
    /** The overlay's pixel in the middle of the ruler corner square. */
    const corner = () => page.evaluate(() => {
      const overlay = Array.from(document.querySelectorAll('canvas')).find((c) => /overlayCanvas/.test(c.className))!;
      const ratio = overlay.width / overlay.getBoundingClientRect().width;
      const d = overlay.getContext('2d')!.getImageData(Math.round(10 * ratio), Math.round(10 * ratio), 1, 1).data;
      return [d[0]!, d[1]!, d[2]!];
    });
    const withGuides = await corner();
    // The swatch, in the default guide color: a light blue, not the ruler's grey.
    expect(withGuides[2]! - withGuides[0]!).toBeGreaterThan(100);

    await clickMenu(page, 'View', 'Show Guides');
    expect((await ui()).showGuides).toBe(false);
    // The swatch is still drawn: the corner keeps the guide color.
    expect(await corner()).toEqual(withGuides);

    // And a click on it opens the picker.
    const box = (await page.locator('[data-testid="canvas-container"]').boundingBox())!;
    await page.mouse.click(box.x + 10, box.y + 10);
    await settled(page);
    await expect(page.locator('[class*="guideColorPicker"]')).toBeVisible();
    // A second click closes it.
    await page.mouse.click(box.x + 10, box.y + 10);
    await settled(page);
    await expect(page.locator('[class*="guideColorPicker"]')).toHaveCount(0);
  });

  test('#2028 a layer thumbnail keeps showing its content when the layer is selected', async ({ page }) => {
    await createDocument(page, 400, 300, false);
    await settled(page);
    const red = await addLayer(page);
    await setActiveLayer(page, red);
    await drawRect(page, 50, 50, 100, 80, { r: 255, g: 0, b: 0 });
    const blue = await addLayer(page);
    await setActiveLayer(page, blue);
    await drawRect(page, 200, 100, 100, 80, { r: 0, g: 0, b: 255 });
    await settled(page);

    /** Pixels of the row's thumbnail canvas that are the layer's colour. */
    const coloured = (id: string, channel: 0 | 2) => page.evaluate(({ id, channel }) => {
      const canvas = document.querySelector(`[data-layer-id="${id}"] canvas`) as HTMLCanvasElement | null;
      if (!canvas) return 0;
      const d = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3]! > 200 && d[i + channel]! > 200 && d[i + 1]! < 60) n++;
      }
      return n;
    }, { id, channel });

    // The 24 x 24 thumbnail is filled by the 100 x 80 rectangle: 24 x 19.
    // Shown in the whole 400 x 300 document it was 6 x 5, a speck.
    const filled = 300;
    await expect.poll(() => coloured(red, 0), { timeout: 15000 }).toBeGreaterThan(filled);

    // Select the red layer: its texture is expanded to the document for
    // editing, which is what shrank its thumbnail.
    await setActiveLayer(page, red);
    await waitForCondition(page, 'the red layer expanded for editing', (id) => {
      const s = (window as unknown as { __editorStore: { getState: () => { document: { layers: Array<{ id: string; width?: number }> } } } }).__editorStore.getState();
      return s.document.layers.find((l) => l.id === id)?.width === 400;
    }, red);
    await settled(page);
    // The thumbnail reads run from an idle-time queue that gives no signal
    // when it has flushed.
    await page.waitForTimeout(1500);
    await settled(page);
    expect(await coloured(red, 0)).toBeGreaterThan(filled);
    // The blue layer, left, still shows its content.
    expect(await coloured(blue, 2)).toBeGreaterThan(filled);
  });
});
