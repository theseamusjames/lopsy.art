import { test, expect, type Page } from './fixtures';
import {
  waitForStore, createDocument, addLayer, setToolOption, setForegroundColor,
  docToScreen, getPixelAt,
  gestureSettled,
} from './helpers';

// A Shift+click straight line with the Brush or the Pencil must paint the
// first click's dab and the line between the two clicks, on a fresh layer
// in a fresh document, without the GL feedback-loop warning.

async function clickAt(page: Page, x: number, y: number, shift = false) {
  const p = await docToScreen(page, x, y);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
  await gestureSettled(page);
}

function isRed(px: { r: number; g: number; b: number; a: number }) {
  return px.a > 200 && px.r > 200 && px.g < 60 && px.b < 60;
}

test('Shift+click paints a straight Brush line and a straight Pencil line', async ({ page }) => {
  const feedbackWarnings: string[] = [];
  page.on('console', (msg) => {
    if (/feedback loop/i.test(msg.text())) feedbackWarnings.push(msg.text());
  });

  await page.goto('/');
  await waitForStore(page);
  await createDocument(page, 400, 300);
  await page.waitForSelector('[data-testid="canvas-container"]');
  const layerId = await addLayer(page);

  await setForegroundColor(page, 255, 0, 0);
  await page.keyboard.press('b');
  await setToolOption(page, 'Size', 8);

  await clickAt(page, 60, 60);
  await clickAt(page, 340, 60, true);

  for (const x of [60, 150, 200, 250, 340]) {
    const px = await getPixelAt(page, x, 60, layerId);
    expect(isRed(px), `brush line at (${x}, 60): ${JSON.stringify(px)}`).toBe(true);
  }
  expect(isRed(await getPixelAt(page, 200, 80, layerId))).toBe(false);

  await page.keyboard.press('n');
  await setToolOption(page, 'Size', 8);
  await clickAt(page, 60, 140);
  await clickAt(page, 340, 140, true);

  for (const x of [60, 150, 200, 250, 340]) {
    const px = await getPixelAt(page, x, 140, layerId);
    expect(isRed(px), `pencil line at (${x}, 140): ${JSON.stringify(px)}`).toBe(true);
  }

  const history = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { undoStack: Array<{ label: string }> };
    };
    return store.getState().undoStack.map((e) => e.label);
  });
  expect(history.slice(-4)).toEqual(['Brush', 'Brush', 'Pencil', 'Pencil']);
  expect(feedbackWarnings).toEqual([]);
});
