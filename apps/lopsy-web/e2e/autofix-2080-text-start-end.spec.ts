import { test, expect } from './fixtures';
import { createDocument, waitForStore } from './helpers';
import { clickAtDoc, getTextEditing, selectTextTool } from './text-edit-helpers';

// #2080: Ctrl+Home / ⌘↑ only reached the start of the current line (or moved
// up one line), so there was no key to the start or end of the whole text.

test.describe('Text caret: start and end of the whole text', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    await createDocument(page, 800, 400);
    await selectTextTool(page);
    await clickAtDoc(page, 200, 200);
    await page.keyboard.type('LABEL');
    await page.keyboard.press('Enter');
    await page.keyboard.type('VALUE');
    await page.waitForTimeout(120);
  });

  for (const key of ['Control+Home', 'Meta+ArrowUp']) {
    test(`${key} goes to the start of the text`, async ({ page }) => {
      await page.keyboard.press(key);
      await page.keyboard.type('X');
      expect((await getTextEditing(page))!.text).toBe('XLABEL\nVALUE');
    });
  }

  for (const key of ['Control+End', 'Meta+ArrowDown']) {
    test(`${key} goes to the end of the text`, async ({ page }) => {
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('Home');
      await page.keyboard.press(key);
      await page.keyboard.type('X');
      expect((await getTextEditing(page))!.text).toBe('LABEL\nVALUEX');
    });
  }

  test('Control+Shift+Home selects back to the start of the text', async ({ page }) => {
    await page.keyboard.press('Control+Shift+Home');
    const editing = (await getTextEditing(page))!;
    expect([editing.cursorPos, editing.selectionAnchor]).toEqual([0, 11]);
  });
});
