/**
 * #1971 — committing a new text layer recorded two rows, "Add Text Layer"
 * and "Text", so the first undo emptied the layer and left an invisible
 * "Text 1" behind. A new text layer is now one undo step, and one redo
 * brings it back with its text.
 */
import { test, expect, type Page } from './fixtures';
import { createDocument, docToScreen, waitForStore } from './helpers';

interface Stacks {
  undo: string[];
  redo: number;
  texts: Array<{ name: string; text: string }>;
}

async function stacks(page: Page): Promise<Stacks> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => {
        undoStack: Array<{ label: string }>;
        redoStack: unknown[];
        document: { layers: Array<{ type: string; name: string; text?: string }> };
      };
    };
    const s = store.getState();
    return {
      undo: s.undoStack.map((h) => h.label),
      redo: s.redoStack.length,
      texts: s.document.layers
        .filter((l) => l.type === 'text')
        .map((l) => ({ name: l.name, text: l.text ?? '' })),
    };
  });
}

/** Dark composited pixels in a document-space rect (the text is black on white). */
async function darkPixels(page: Page, rect: { x: number; y: number; w: number; h: number }): Promise<number> {
  return page.evaluate(async (r) => {
    const w = window as unknown as Record<string, unknown>;
    const readComposite = w.__readCompositedPixels as () => Promise<{
      width: number; height: number; pixels: number[];
    }>;
    const store = w.__editorStore as {
      getState: () => {
        document: { width: number; height: number };
        viewport: { zoom: number; panX: number; panY: number };
      };
    };
    const { document: doc, viewport } = store.getState();
    const snap = await readComposite();
    const container = document.querySelector('[data-testid="canvas-container"]') as HTMLElement;
    const dpr = snap.width / container.getBoundingClientRect().width;
    let dark = 0;
    for (let dy = r.y; dy < r.y + r.h; dy += 2) {
      for (let dx = r.x; dx < r.x + r.w; dx += 2) {
        const sx = Math.round(((dx - doc.width / 2) * viewport.zoom + viewport.panX) * dpr + snap.width / 2);
        const sy = Math.round(((dy - doc.height / 2) * viewport.zoom + viewport.panY) * dpr + snap.height / 2);
        const i = ((snap.height - 1 - sy) * snap.width + sx) * 4;
        if ((snap.pixels[i]! + snap.pixels[i + 1]! + snap.pixels[i + 2]!) / 3 < 100) dark++;
      }
    }
    return dark;
  }, rect);
}

async function clickDoc(page: Page, x: number, y: number): Promise<void> {
  const p = await docToScreen(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(200);
}

// The text set at the click (200, 200) in the default size runs right and down from it.
const TEXT_RECT = { x: 190, y: 180, w: 200, h: 80 };

test.describe('#1971 — a new text layer is one undo step', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'text editing needs the desktop keyboard');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 800, 600, false);
    await page.waitForTimeout(300);
  });

  test('one undo removes the committed text layer, one redo brings HELLO back', async ({ page }) => {
    const before = await stacks(page);
    expect(await darkPixels(page, TEXT_RECT)).toBe(0);

    await page.keyboard.press('t');
    await clickDoc(page, 200, 200);
    await page.keyboard.type('HELLO');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(300);

    const committed = await stacks(page);
    expect(committed.undo).toEqual([...before.undo, 'Add Text Layer']);
    expect(committed.texts).toEqual([{ name: 'HELLO', text: 'HELLO' }]);
    const inked = await darkPixels(page, TEXT_RECT);
    expect(inked).toBeGreaterThan(20);

    // Click an empty area so no text field has focus, then undo once.
    await page.keyboard.press('v');
    await clickDoc(page, 700, 550);
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'e2e/screenshots/autofix-1971-after-undo.png' });

    const undone = await stacks(page);
    expect(undone.texts).toEqual([]);
    expect(undone.undo).toEqual(before.undo);
    expect(undone.redo).toBe(1);
    expect(await darkPixels(page, TEXT_RECT)).toBe(0);

    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'e2e/screenshots/autofix-1971-after-redo.png' });

    const redone = await stacks(page);
    expect(redone.texts).toEqual([{ name: 'HELLO', text: 'HELLO' }]);
    expect(redone.undo).toEqual(committed.undo);
    expect(redone.redo).toBe(0);
    expect(await darkPixels(page, TEXT_RECT)).toBe(inked);
  });

  test('a re-edit of the new layer is its own Text step on top', async ({ page }) => {
    await page.keyboard.press('t');
    await clickDoc(page, 200, 200);
    await page.keyboard.type('HELLO');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(300);

    await clickDoc(page, 230, 215);
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(300);
    expect((await stacks(page)).undo.slice(-2)).toEqual(['Add Text Layer', 'Text']);

    await page.keyboard.press('v');
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(300);
    expect((await stacks(page)).texts).toEqual([{ name: 'HELLO', text: 'HELLO' }]);

    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(300);
    expect((await stacks(page)).texts).toEqual([]);
  });
});
