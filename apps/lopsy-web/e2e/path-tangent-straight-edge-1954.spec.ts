import { test, expect, type Page } from './fixtures';
import { createDocument, docToScreen, selectTool, waitForStore } from './helpers';

// #1954: where a straight edge meets a curve tangentially (a round-topped
// arch), Select → Selection → Path put the junction anchor ~14px above the
// tangent point with a bisected tangent, so the long straight side's handle
// tilted off the line and the whole 400px side bowed out by ~5px.

interface Pt {
  x: number;
  y: number;
}

interface AnchorState {
  point: Pt;
  handleIn: Pt | null;
  handleOut: Pt | null;
}

async function drag(page: Page, from: Pt, to: Pt, withShift = false): Promise<void> {
  const start = await docToScreen(page, from.x, from.y);
  const end = await docToScreen(page, to.x, to.y);
  if (withShift) await page.keyboard.down('Shift');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  if (withShift) await page.keyboard.up('Shift');
  await page.waitForTimeout(200);
}

async function clickSelectMenuItem(page: Page, label: string): Promise<void> {
  await page.locator('nav[aria-label="Application menu"] button', { hasText: 'Select' }).click();
  await page.waitForTimeout(100);
  await page.locator('[role="menu"] [role="menuitem"]', { hasText: label }).click();
  await page.waitForTimeout(200);
}

async function readPaths(page: Page): Promise<AnchorState[][]> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { paths: Array<{ anchors: AnchorState[] }> };
    };
    return store.getState().paths.map((p) => p.anchors);
  });
}

function sampleClosedPath(anchors: AnchorState[], steps = 64): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i]!;
    const b = anchors[(i + 1) % anchors.length]!;
    const p0 = a.point;
    const p1 = a.handleOut ?? a.point;
    const p2 = b.handleIn ?? b.point;
    const p3 = b.point;
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const u = 1 - t;
      out.push({
        x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
        y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
      });
    }
  }
  return out;
}

test.describe('Selection → Path keeps a tangent straight edge straight (#1954)', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'the menu bar and marquee drags need the desktop layout');
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 800, 800, true);
    await page.waitForSelector('[data-testid="canvas-container"]');
  });

  test('the arch sides stay on x=200 and x=600 below the tangent point', async ({ page }) => {
    await selectTool(page, 'marquee-ellipse');
    await drag(page, { x: 200, y: 100 }, { x: 600, y: 500 });
    await selectTool(page, 'marquee-rect');
    await drag(page, { x: 200, y: 300 }, { x: 600, y: 700 }, true);

    await clickSelectMenuItem(page, 'Selection → Path');

    const paths = await readPaths(page);
    expect(paths).toHaveLength(1);
    const samples = sampleClosedPath(paths[0]!);

    for (const side of [200, 600]) {
      const onSide = samples.filter((p) => Math.abs(p.x - side) < 30 && p.y >= 320 && p.y <= 680);
      expect(onSide.length).toBeGreaterThan(20);
      const worst = Math.max(...onSide.map((p) => Math.abs(p.x - side)));
      expect(worst, `side x=${side} strays ${worst.toFixed(2)}px`).toBeLessThan(1.5);
    }
  });
});
