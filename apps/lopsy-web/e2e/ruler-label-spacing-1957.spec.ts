// #1957 — At about 105–115 % the ruler picked a 20 px label step: about
// 22 screen px between ticks, too narrow for a four-digit label, so labels
// past 1000 ran together ("10001020…"). The step now grows until the widest
// visible label fits between its ticks.

import { test, expect, type Page } from './fixtures';
import { createDocument, waitForStore } from './helpers';

interface LabelDraw { text: string; x: number; width: number }

/** Records the top ruler's labels (drawn with an identity transform at y = 2) from the next frames. */
async function topRulerLabels(page: Page): Promise<LabelDraw[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __rulerLabels: LabelDraw[] };
    w.__rulerLabels = [];
  });
  // Moving the pointer redraws the overlay.
  const box = (await page.locator('[data-testid="canvas-container"]').boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.move(box.x + 320, box.y + 310);
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const seen = new Map<string, LabelDraw>();
    for (const d of (window as unknown as { __rulerLabels: LabelDraw[] }).__rulerLabels) seen.set(d.text, d);
    return [...seen.values()].sort((a, b) => a.x - b.x);
  });
}

async function zoom(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as {
    __editorStore: { getState: () => { viewport: { zoom: number } } };
  }).__editorStore.getState().viewport.zoom);
}

test.describe('#1957 ruler labels never overlap', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'rulers are desktop-only');
    await page.addInitScript(() => {
      const original = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text: string, x: number, y: number, maxWidth?: number) {
        const w = window as unknown as { __rulerLabels?: LabelDraw[] };
        const t = this.getTransform();
        if (w.__rulerLabels && y === 2 && t.a === 1 && t.b === 0 && t.e === 0 && this.font.startsWith('9px')) {
          w.__rulerLabels.push({ text, x, width: this.measureText(text).width });
        }
        return maxWidth === undefined ? original.call(this, text, x, y) : original.call(this, text, x, y, maxWidth);
      };
    });
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 2400, 2400, false);
  });

  test('four-digit labels keep a gap at 106–113 % zoom', async ({ page }) => {
    // Cmd+1 for 100 %, then small Ctrl+wheel steps into the range from the report.
    await page.locator('[data-testid="canvas-container"]').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.keyboard.press('ControlOrMeta+1');
    await expect.poll(() => zoom(page)).toBeCloseTo(1, 2);
    const container = page.locator('[data-testid="canvas-container"]');
    // Zoom in about the left edge so the visible range reaches past x = 1000.
    for (let i = 0; i < 40 && (await zoom(page)) < 1.1; i++) {
      await container.dispatchEvent('wheel', { deltaY: -4, ctrlKey: true, clientX: 30, clientY: 300 });
      await page.waitForTimeout(30);
    }
    const z = await zoom(page);
    expect(z).toBeGreaterThan(1.05);
    expect(z).toBeLessThan(1.16);

    // Pan right so the visible part of the ruler shows four-digit values.
    for (let i = 0; i < 10; i++) {
      await container.dispatchEvent('wheel', { deltaX: 120, clientX: 300, clientY: 300 });
    }
    await page.waitForTimeout(200);

    const labels = await topRulerLabels(page);
    await page.screenshot({ path: 'e2e/screenshots/ruler-label-spacing-1957.png' });
    const fourDigit = labels.filter((l) => /^\d{4}$/.test(l.text));
    expect(fourDigit.length, JSON.stringify(labels.map((l) => l.text))).toBeGreaterThan(2);

    for (let i = 1; i < labels.length; i++) {
      const prev = labels[i - 1]!;
      const gap = labels[i]!.x - (prev.x + prev.width);
      expect(gap, `${prev.text} → ${labels[i]!.text}`).toBeGreaterThanOrEqual(2);
    }
  });
});
