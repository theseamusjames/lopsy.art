/**
 * paint.ascii-fill (src/commands/paint/ascii-fill.ts), the command behind
 * Edit > Fill with ASCII...'s Apply.
 *
 * Documents are 400x300 with a white Background and an empty Layer 1. The
 * fills use Azeret Mono, served from the font fixtures, so the engine lays
 * the characters out on a monospace grid whatever the network does.
 */
import { test, expect, run, runError, compareUiAndApi, type Page } from './harness';
import { historyLabels, settle } from '../surface-helpers';
import { openMenuDialog, setFilterValue } from '../surface-helpers-filters';
import { serveFontsOffline } from '../font-fixtures';

interface FillResult {
  id: string;
  name: string;
  characters: number;
  lines: number;
  seed: number;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface TextLayerState {
  id: string;
  name: string;
  type: string;
  text: string;
  fontFamily: string;
  fontSize: number;
  color: { r: number; g: number; b: number; a: number };
}

const WIDTH = 400;
const HEIGHT = 300;
const SIZE = 20;
const FONT = 'Azeret Mono';

async function freshDocument(page: Page): Promise<void> {
  await serveFontsOffline(page);
  await run(page, { op: 'doc.new', width: WIDTH, height: HEIGHT });
  await page.waitForSelector('[data-testid="canvas-container"]');
  await settle(page, 300);
  await run(page, { op: 'color.set', foreground: '#ff0000' });
}

function fill(page: Page, params: Record<string, unknown> = {}): Promise<FillResult> {
  return run<FillResult>(page, { op: 'paint.ascii-fill', font: FONT, size: SIZE, characters: 'AB', order: 'repeat', ...params });
}

/** The document's layers from the bottom up, without the groups (every document has a root one). */
async function layers(page: Page): Promise<Array<{ id: string; name: string; type: string }>> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; name: string; type: string }>; layerOrder: string[] } };
    };
    const { layers: all, layerOrder } = store.getState().document;
    return layerOrder
      .map((id) => all.find((l) => l.id === id))
      .filter((l) => l !== undefined && l.type !== 'group')
      .map((l) => ({ id: l?.id ?? '', name: l?.name ?? '', type: l?.type ?? '' }));
  });
}

async function activeLayerName(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string | null; layers: Array<{ id: string; name: string }> } };
    };
    const doc = store.getState().document;
    return doc.layers.find((l) => l.id === doc.activeLayerId)?.name ?? null;
  });
}

async function textLayer(page: Page, id: string): Promise<TextLayerState> {
  return page.evaluate((layerId) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: TextLayerState[] } };
    };
    const layer = store.getState().document.layers.find((l) => l.id === layerId);
    if (!layer) throw new Error(`no layer ${layerId}`);
    return { id: layer.id, name: layer.name, type: layer.type, text: layer.text, fontFamily: layer.fontFamily, fontSize: layer.fontSize, color: layer.color };
  }, id);
}

/** The document-space box around the layer's painted pixels, with how many there are; null when it has none. */
async function inkBox(page: Page, id: string): Promise<(Box & { count: number; isAllRed: boolean }) | null> {
  return page.evaluate(async (layerId) => {
    const w = window as unknown as Record<string, unknown>;
    const store = w.__editorStore as { getState: () => { document: { layers: Array<{ id: string; x: number; y: number }> } } };
    const read = await (w.__readLayerPixels as (id: string) => Promise<{ width: number; height: number; pixels: number[] } | null>)(layerId);
    const at = store.getState().document.layers.find((l) => l.id === layerId);
    if (!read || !at) return null;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    let count = 0;
    let isAllRed = true;
    for (let y = 0; y < read.height; y++) {
      for (let x = 0; x < read.width; x++) {
        const i = (y * read.width + x) * 4;
        if ((read.pixels[i + 3] ?? 0) < 128) continue;
        count++;
        if ((read.pixels[i] ?? 0) < 200 || (read.pixels[i + 1] ?? 0) > 60 || (read.pixels[i + 2] ?? 0) > 60) isAllRed = false;
        left = Math.min(left, x + at.x);
        right = Math.max(right, x + at.x);
        top = Math.min(top, y + at.y);
        bottom = Math.max(bottom, y + at.y);
      }
    }
    return count > 0 ? { left, top, right, bottom, count, isAllRed } : null;
  }, id);
}

test.describe('paint.ascii-fill', () => {
  // The font fixtures answer jsDelivr with 404, which sends the loader to the WOFF2 they serve.
  test.use({ allowConsoleErrors: [/Failed to load resource/] });

  test('fills a rectangular selection with a full grid of the characters, as a new active text layer', async ({ page }) => {
    await freshDocument(page);
    await run(page, { op: 'select.rect', x: 40, y: 30, width: 240, height: 120 });
    const result = await fill(page);

    expect(result).toMatchObject({ name: 'ASCII Fill 1', lines: 5 });
    expect((await layers(page)).map((l) => `${l.type}:${l.name}`)).toEqual([
      'raster:Background', 'raster:Layer 1', 'text:ASCII Fill 1',
    ]);
    expect(await activeLayerName(page)).toBe('ASCII Fill 1');
    expect((await historyLabels(page)).at(-1)).toBe('ASCII Fill');

    const layer = await textLayer(page, result.id);
    expect(layer.fontFamily).toContain(FONT);
    expect(layer.fontSize).toBe(SIZE);
    expect(layer.color).toMatchObject({ r: 255, g: 0, b: 0 });
    const lines = layer.text.split('\n');
    expect(lines).toHaveLength(5);
    // A monospace face puts the same number of cells on every row of a rectangle.
    expect(new Set(lines.map((line) => line.length)).size).toBe(1);
    expect(lines[0]?.length).toBeGreaterThanOrEqual(15);
    // Repeat runs the string on across the rows.
    expect(layer.text.replace(/\n/g, '')).toMatch(/^(AB)+A?$/);
    expect(result.characters).toBe(layer.text.replace(/\n/g, '').length);

    const ink = await inkBox(page, result.id);
    expect(ink).not.toBeNull();
    expect(ink?.isAllRed).toBe(true);
    // The glyphs stay inside the selection and reach across most of it.
    expect(ink?.left).toBeGreaterThanOrEqual(40);
    expect(ink?.top).toBeGreaterThanOrEqual(30);
    expect(ink?.right).toBeLessThan(280);
    expect(ink?.bottom).toBeLessThan(150);
    expect((ink?.right ?? 0) - (ink?.left ?? 0)).toBeGreaterThan(200);
    expect((ink?.bottom ?? 0) - (ink?.top ?? 0)).toBeGreaterThan(80);
  });

  test('with no selection it fills the whole document', async ({ page }) => {
    await freshDocument(page);
    const result = await fill(page);
    const lines = (await textLayer(page, result.id)).text.split('\n');
    expect(lines).toHaveLength(Math.floor(HEIGHT / (SIZE * 1.2)));
    expect(new Set(lines.map((line) => line.length)).size).toBe(1);
    const ink = await inkBox(page, result.id);
    expect(ink?.left).toBeLessThan(20);
    expect(ink?.top).toBeLessThan(20);
    expect(ink?.right).toBeGreaterThan(WIDTH - 20);
    expect(ink?.bottom).toBeGreaterThan(HEIGHT - 30);
  });

  test('follows a round selection: rows grow to the middle and shrink again', async ({ page }) => {
    await freshDocument(page);
    await run(page, { op: 'select.ellipse', x: 100, y: 40, width: 220, height: 220 });
    const result = await fill(page, { characters: 'o' });
    const widths = (await textLayer(page, result.id)).text.split('\n').map((line) => line.trim().length);
    expect(widths[0]).toBeLessThan(Math.max(...widths));
    expect(widths.at(-1)).toBeLessThan(Math.max(...widths));
    const ink = await inkBox(page, result.id);
    expect(ink?.left).toBeGreaterThanOrEqual(100);
    expect(ink?.right).toBeLessThan(320);
  });

  test('random with no characters draws from every printable ASCII character, and a seed names the fill', async ({ page }) => {
    await freshDocument(page);
    const first = await fill(page, { characters: '', order: 'random', seed: 11 });
    const text = (await textLayer(page, first.id)).text;
    const drawn = new Set(text.replace(/\n/g, ''));
    expect(first.seed).toBe(11);
    expect(drawn.size).toBeGreaterThan(40);
    for (const ch of drawn) {
      const code = ch.charCodeAt(0);
      expect(code).toBeGreaterThanOrEqual(0x21);
      expect(code).toBeLessThanOrEqual(0x7e);
    }
    // Not only letters and digits.
    expect([...drawn].filter((ch) => /[^A-Za-z0-9]/.test(ch)).length).toBeGreaterThan(10);

    const again = await fill(page, { characters: '', order: 'random', seed: 11 });
    expect((await textLayer(page, again.id)).text).toBe(text);
    const other = await fill(page, { characters: '', order: 'random', seed: 12 });
    expect((await textLayer(page, other.id)).text).not.toBe(text);
    // Without a seed the command picks one and says which.
    const unseeded = await fill(page, { characters: '', order: 'random' });
    expect(Number.isInteger(unseeded.seed)).toBe(true);
  });

  test('random with characters draws only from them, and tile repeats each row', async ({ page }) => {
    await freshDocument(page);
    await run(page, { op: 'select.rect', x: 40, y: 30, width: 240, height: 120 });
    const random = await fill(page, { characters: 'xyz', order: 'random', seed: 5 });
    const randomText = (await textLayer(page, random.id)).text;
    expect(randomText.replace(/\n/g, '')).toMatch(/^[xyz]+$/);
    expect(new Set(randomText.split('\n')).size).toBeGreaterThan(1);

    const tiled = await fill(page, { characters: 'ABC', order: 'tile' });
    const tiledLines = (await textLayer(page, tiled.id)).text.split('\n');
    expect(new Set(tiledLines).size).toBe(1);
    expect(tiledLines[0]).toMatch(/^(ABC)+A?B?$/);
  });

  test('traceEdges draws the edge of a round area with edge glyphs', async ({ page }) => {
    await freshDocument(page);
    await run(page, { op: 'select.ellipse', x: 60, y: 20, width: 260, height: 260 });
    const result = await fill(page, { characters: 'A', traceEdges: true });
    const { text } = await textLayer(page, result.id);
    expect(text).toMatch(/^[A|\-_"/\\ \n]+$/);
    expect(text).toContain('/');
    expect(text).toContain('\\');
    expect(text).toContain('|');
    expect(text).toContain('A');
  });

  test('undo takes the fill\'s layer away and redo brings it back', async ({ page }) => {
    await freshDocument(page);
    await run(page, { op: 'select.rect', x: 40, y: 30, width: 240, height: 120 });
    const result = await fill(page);
    await run(page, { op: 'history.undo' });
    expect((await layers(page)).map((l) => l.name)).toEqual(['Background', 'Layer 1']);
    await run(page, { op: 'history.redo' });
    expect((await layers(page)).map((l) => l.name)).toEqual(['Background', 'Layer 1', 'ASCII Fill 1']);
    expect((await inkBox(page, result.id))?.count).toBeGreaterThan(500);
  });

  test('refuses an area too small for a character and one that needs too many, and adds nothing', async ({ page }) => {
    await freshDocument(page);
    await run(page, { op: 'select.rect', x: 40, y: 30, width: 8, height: 4 });
    expect(await runError(page, { op: 'paint.ascii-fill', font: FONT, size: SIZE })).toEqual({
      code: 'refused',
      message: 'That area is too small for a character at this size: lower Size.',
    });

    await run(page, { op: 'doc.new', width: 1600, height: 1200 });
    await settle(page, 300);
    expect(await runError(page, { op: 'paint.ascii-fill', font: FONT, size: 4 })).toEqual({
      code: 'refused',
      message: 'That area needs more than 20,000 characters at this size: raise Size or fill a smaller area.',
    });
    expect((await layers(page)).some((l) => l.type === 'text')).toBe(false);
    expect((await historyLabels(page)).at(-1)).not.toBe('ASCII Fill');
  });

  test('checks its params', async ({ page }) => {
    await freshDocument(page);
    expect(await runError(page, { op: 'paint.ascii-fill', font: 'No Such Face' })).toEqual({
      code: 'invalid',
      message: 'paint.ascii-fill: font must be a font family text.fonts lists, got "No Such Face"',
    });
    expect((await runError(page, { op: 'paint.ascii-fill', size: 2 })).code).toBe('invalid');
    expect((await runError(page, { op: 'paint.ascii-fill', order: 'sideways' })).code).toBe('invalid');
    expect((await runError(page, { op: 'paint.ascii-fill', seed: -1 })).code).toBe('invalid');
  });

  for (const withPreview of [false, true]) {
    test(`the dialog's Apply with Preview ${withPreview ? 'on' : 'off'} makes the same document as the command`, async ({ page }) => {
      await compareUiAndApi(page, {
        width: WIDTH,
        height: HEIGHT,
        setup: async (p) => {
          await serveFontsOffline(p);
          await run(p, { op: 'color.set', foreground: '#ff0000' });
          await run(p, { op: 'select.ellipse', x: 60, y: 40, width: 280, height: 200 });
        },
        viaUi: async (p) => {
          const dialog = await openMenuDialog(p, 'Edit', 'Fill with ASCII...', 'Fill with ASCII');
          await dialog.locator('button[aria-haspopup="listbox"]').click();
          await p.locator('input[aria-label="Search fonts"]').fill(FONT);
          await p.locator('[role="option"]').filter({ hasText: new RegExp(`^${FONT}$`) }).first().click();
          await setFilterValue(dialog, 'Size', SIZE);
          await dialog.getByLabel('Characters').fill('AB');
          await dialog.getByLabel('Order').selectOption('repeat');
          if (withPreview) {
            await dialog.getByLabel('Preview').check();
            await expect.poll(async () => (await layers(p)).some((l) => l.type === 'text'), { timeout: 15_000 }).toBe(true);
          }
          await dialog.getByRole('button', { name: 'Apply' }).click();
          await expect.poll(async () => (await historyLabels(p)).at(-1), { timeout: 15_000 }).toBe('ASCII Fill');
          await settle(p, 300);
        },
        viaApi: async (p) => {
          await fill(p);
        },
      });
    });
  }
});
