import type { Page } from '@playwright/test';
import { copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, effect, layerOpacity,
  brushSettings, closeBrushSettings, clickDoc, type Pt, dragDoc,
  rectSelect, ellipseSelect, fillPoly, fillRect, selectModify, pressKey,
  vGuide, hGuide, docToScreen, setFont, layerBounds, contentBounds, toolOption, centerContentOn, selectAlpha,
  polyline, rotateSelection, scaleSelection, ellipsePts, nudge, moveBy, activeLayerId,
} from './composition-andean-yarns.steps.ts';

// ---------------------------------------------------------------------------
// Palette: cochineal, saffron, turquoise, emerald, violet, cream and ink —
// the dye-pot colours of a Cusco market blanket.
// ---------------------------------------------------------------------------

export const COCHINEAL = '#A3124A';
export const COCHINEAL_DK = '#6E0B33';
export const PINK = '#F0568C';
export const SAFFRON = '#F5A81C';
export const MARIGOLD = '#FFCF3F';
export const TURQUOISE = '#1BA9A4';
export const TEAL_DK = '#0B5E63';
export const EMERALD = '#1F8A4C';
export const VIOLET = '#4A2C8F';
export const CREAM = '#F7ECD2';
export const INK = '#1E1222';
export const ORANGE = '#EE5A24';

const FIXTURES = 'e2e/fixtures/andean-yarns';

export async function layers(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string; layerOrder: string[]; layers: Array<Record<string, unknown>> }; undoStack: unknown[]; redoStack: unknown[] };
    };
    const s = store.getState();
    return {
      active: s.document.activeLayerId, undo: s.undoStack.length, redo: s.redoStack.length,
      layers: s.document.layerOrder.map((id) => {
        const l = s.document.layers.find((x) => x.id === id)!;
        return `${l.name} [${l.type}] ${l.x},${l.y} ${l.width}x${l.height} op=${l.opacity} ${l.blendMode} parent=${l.parentId ?? ''}`;
      }),
    };
  });
}

/**
 * Run a menu command that downloads a file and save it to `path`. The
 * incremental CDP driver can't read Playwright download artifacts, so with
 * AY_DL_DIR set the browser writes into that folder and the newest file is
 * copied from there.
 */
export async function download(page: Page, top: string, item: string, path: string): Promise<void> {
  const dir = process.env.AY_DL_DIR;
  if (!dir) {
    const dl = page.waitForEvent('download', { timeout: 120000 });
    await menu(page, top, item);
    const d = await dl;
    await d.saveAs(path);
    return;
  }
  // Chrome overwrites a same-named download, so start from an empty folder.
  for (const f of readdirSync(dir)) rmSync(`${dir}/${f}`);
  await menu(page, top, item);
  for (let i = 0; i < 600; i++) {
    const done = readdirSync(dir).filter((f) => !f.endsWith('.crdownload'));
    if (done.length && !readdirSync(dir).some((f) => f.endsWith('.crdownload'))) {
      await pause(page, 500);
      copyFileSync(`${dir}/${done[0]}`, path);
      return;
    }
    await pause(page, 200);
  }
  throw new Error(`no download from ${top} > ${item}`);
}

export async function exportPng(page: Page, path: string): Promise<void> {
  await download(page, 'File', 'Quick Export PNG', path);
}

/** Drop a photo from disk onto the canvas, the way dragging it from a folder does. */
export async function dropPhoto(page: Page, file: string): Promise<void> {
  const b64 = readFileSync(`${FIXTURES}/${file}`).toString('base64');
  const before = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { document: { layers: unknown[] } } };
    return store.getState().document.layers.length;
  });
  await page.evaluate(async ({ b64, file }) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const f = new File([bytes], file, { type: 'image/jpeg' });
    const target = document.querySelector('[data-testid="canvas-container"]')!;
    const dt = new DataTransfer();
    dt.items.add(f);
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt }));
  }, { b64, file });
  await page.waitForFunction((n) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { document: { layers: unknown[] } } };
    return store.getState().document.layers.length > n;
  }, before);
  await pause(page, 1200);
}

// ---------------------------------------------------------------------------
// 1. Document and the dyed, woven ground
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.AY_URL ?? '/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, COCHINEAL);
  await fill(page);
  await shot(page, '01-cochineal-ground');
}

export async function s02(page: Page): Promise<void> {
  // Fibers paints vertical strands: on Soft Light they read as a woven warp.
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Warp Texture');
  await filter(page, 'Fibers...', { Variance: 24, Strength: 40 });
  await shot(page, '02a-fibers');
  await blendMode(page, 'soft-light');
  await closeEffects(page);
  await layerOpacity(page, 55);
  await shot(page, '02-warp-texture');
}

// ---------------------------------------------------------------------------
// 2. Aguayo side bands: warp stripes with a diamond lattice down the middle
// ---------------------------------------------------------------------------

export const BAND_W = 90;
const BAND_STRIPES: Array<[number, number, string]> = [
  [0, 10, INK], [10, 22, SAFFRON], [22, 28, CREAM], [28, 62, EMERALD], [62, 68, CREAM], [68, 80, SAFFRON], [80, 90, VIOLET],
];

export async function s03(page: Page): Promise<void> {
  await newLayer(page, 'Band Left');
  for (const [x0, x1, hex] of BAND_STRIPES) await fillRect(page, x0, 0, x1 - x0, DOC_H, hex);
  await shot(page, '03a-band-stripes');
  // A lattice of two crossing zigzags in the emerald stripe, drawn for the
  // first 400 px and then copied down the band.
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, MARIGOLD);
  const zig = (phase: number): Pt[] => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 24; i++) pts.push({ x: (i + phase) % 2 === 0 ? 31 : 59, y: i * 17 });
    return pts;
  };
  await polyline(page, zig(0));
  await polyline(page, zig(1));
  await setFg(page, PINK);
  for (let i = 0; i < 12; i++) {
    await clickDoc(page, 45, 17 + i * 34);
  }
  await shot(page, '03b-lattice-tile');
}

export async function s04(page: Page): Promise<void> {
  // Copy the 408 px lattice strip and paste it three more times down the band.
  for (let k = 1; k < 4; k++) {
    await rectSelect(page, 28, 0, 34, 408);
    await pressKey(page, 'Control+c');
    await pressKey(page, 'Control+v');
    await pause(page, 500);
    if (k === 1) await shot(page, '04a-lattice-pasted');
    await nudge(page, 0, 408 * k);
    await deselect(page);
    await pressKey(page, 'Control+e');
  }
  await shot(page, '04-band-left');
}

export async function s05(page: Page): Promise<unknown> {
  // Duplicate, mirror and slide the band to the right edge; the snap to the
  // canvas edge lands it flush.
  await page.locator('[aria-label="Duplicate Layer"]').click();
  await pause(page, 300);
  await renameActive(page, 'Band Right');
  await menu(page, 'Image', 'Flip Horizontal');
  await tool(page, 'move');
  const from = await docToScreen(page, 45, 800);
  const to = await docToScreen(page, 45 + DOC_W - BAND_W, 800);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 8 });
  await page.mouse.move(to.x - 2, to.y, { steps: 8 });
  await pause(page, 200);
  await page.mouse.up();
  await pause(page, 300);
  await shot(page, '05a-band-not-snapped');
  // Without Snap to Layers the drop lands a few pixels shy of the edge:
  // undo, switch the snap on and drag again.
  await pressKey(page, 'Control+z');
  await menu(page, 'View', 'Snap to Layers');
  await tool(page, 'move');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, to.y, { steps: 8 });
  await page.mouse.move(to.x - 2, to.y, { steps: 8 });
  await pause(page, 200);
  await shot(page, '05b-band-snap-line');
  await page.mouse.up();
  await pause(page, 300);
  await shot(page, '05-band-right');
  return { right: await contentBounds(page, 'Band Right'), left: await contentBounds(page, 'Band Left') };
}

// ---------------------------------------------------------------------------
// 3. Guides and the masthead
// ---------------------------------------------------------------------------

export const MARGIN_L = 120;
export const MARGIN_R = DOC_W - 120;
export const MAST_TOP = 56;
export const FOOT_Y = 1420;
/** The shared left edge of every cover line, the badge and the footer. */
export const COL_X = 136;

export async function s06(page: Page): Promise<void> {
  for (const x of [COL_X, DOC_W / 2, MARGIN_R]) await vGuide(page, x);
  for (const y of [MAST_TOP, 400, FOOT_Y]) await hGuide(page, y);
  await shot(page, '06-guides');
}

export async function textPanelSetting(page: Page, label: string, value: number): Promise<void> {
  const input = page.locator(`[aria-label="${label} value"]`).first();
  if (!(await input.isVisible().catch(() => false))) {
    await page.locator('[role="toolbar"][aria-label="Panel visibility"] button[aria-label="Text"]').click();
    await pause(page, 300);
  }
  await input.fill(String(value));
  await input.press('Enter');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await pause(page, 600);
}

async function textAlign(page: Page, value: 'left' | 'center' | 'right'): Promise<void> {
  await page.locator('role=toolbar >> [aria-labelledby="text-align-label"]').selectOption(value);
  await pause(page, 100);
}

/** Type a point-text line centred on x, committed with Tab. */
export async function centredText(page: Page, opts: { text: string; font: string; size: number; hex: string; x: number; y: number; weight?: string }): Promise<void> {
  await tool(page, 'text');
  await setFont(page, opts.font);
  if (opts.weight) await page.locator('role=toolbar >> [aria-label="Font weight"]').selectOption(opts.weight);
  await toolOption(page, 'Size', opts.size);
  await textAlign(page, 'center');
  await setFg(page, opts.hex);
  await clickDoc(page, opts.x, opts.y);
  await page.keyboard.type(opts.text, { delay: 40 });
  await pause(page, 600);
}

export const YARNS_COLORS = [SAFFRON, TURQUOISE, CREAM, MARIGOLD, EMERALD];

export async function s07(page: Page): Promise<unknown> {
  await selectLayer(page, 'Band Right');
  await centredText(page, { text: 'YARNS', font: 'Bagel Fat One', size: 290, hex: CREAM, x: DOC_W / 2, y: 86 });
  // Recolour each letter: Home, then Shift+Right over one character at a time.
  await page.keyboard.press('Home');
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Shift+ArrowRight');
    await pause(page, 150);
    if (i === 1) await shot(page, '07a-letter-selected');
    await setFg(page, YARNS_COLORS[i]!);
    await pause(page, 300);
    // Back into the text: collapse the selection to its end.
    await page.keyboard.press('ArrowRight');
  }
  await shot(page, '07b-yarns-coloured');
  await page.keyboard.press('Tab');
  await pause(page, 800);
  return { content: await contentBounds(page, 'YARNS'), layers: await layers(page) };
}

export async function s08(page: Page): Promise<unknown> {
  // A fat ink outline plus a hard, unblurred shadow: the letters sit up like
  // felt appliqué.
  await selectLayer(page, 'YARNS');
  await effect(page, 'Stroke', { Width: 7 }, { label: 'Stroke color', hex: INK.toLowerCase() });
  await effect(page, 'Drop Shadow', { 'Offset X': 9, 'Offset Y': 11, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: INK.toLowerCase() });
  await shot(page, '08a-yarns-effects');
  await closeEffects(page);
  // ANDEAN: wide-tracked grotesque kicker above the title.
  // Start each new line from a raster layer and an empty patch of canvas:
  // a click inside YARNS's box would edit YARNS instead.
  await selectLayer(page, 'Band Right');
  await centredText(page, { text: 'ANDEAN', font: 'Bricolage Grotesque', weight: '800', size: 58, hex: CREAM, x: DOC_W / 2, y: 700 });
  await page.keyboard.press('Tab');
  await pause(page, 600);
  await textPanelSetting(page, 'Letter spacing', 34);
  const andean = await centerContentOn(page, 'ANDEAN', DOC_W / 2, 150);
  // Top strap.
  await selectLayer(page, 'Band Right');
  await centredText(page, { text: 'THE DYE ISSUE  ·  No. 47  ·  WINTER 2026', font: 'Bricolage Grotesque', weight: '600', size: 22, hex: MARIGOLD, x: DOC_W / 2, y: 900 });
  await page.keyboard.press('Tab');
  await pause(page, 600);
  await textPanelSetting(page, 'Letter spacing', 5);
  const strapName = await page.evaluate(() => {
    const s = (window as unknown as { __editorStore: { getState: () => { document: { activeLayerId: string; layers: Array<{ id: string; name: string }> } } } }).__editorStore.getState();
    return s.document.layers.find((l) => l.id === s.document.activeLayerId)!.name;
  });
  await renameActive(page, 'Strap');
  const strap = await centerContentOn(page, 'Strap', DOC_W / 2, 82);
  // Flanking double rules either side of ANDEAN, drawn with Shift-click lines.
  await newLayer(page, 'Kicker Rules');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, SAFFRON);
  for (const dy of [-6, 6]) {
    await polyline(page, [{ x: MARGIN_L + 20, y: 150 + dy }, { x: andean.x0 - 26, y: 150 + dy }]);
    await polyline(page, [{ x: andean.x1 + 26, y: 150 + dy }, { x: MARGIN_R - 20, y: 150 + dy }]);
  }
  await shot(page, '08-masthead');
  return { andean, strap, strapName, yarns: await contentBounds(page, 'YARNS') };
}

// ---------------------------------------------------------------------------
// 4. The arched window and its banded frame
// ---------------------------------------------------------------------------

export const ARCH = { cx: 744, cy: 800, r: 300, bottom: 1364, frame: 36 };

/** Select the arch (semicircle top + rectangle) grown by `grow` px. */
export async function archSelect(page: Page, grow = 0): Promise<void> {
  const a = ARCH;
  const r = a.r + grow;
  await ellipseSelect(page, a.cx, a.cy, r, r);
  await tool(page, 'marquee-rect');
  await dragDoc(page, [{ x: a.cx - r, y: a.cy }, { x: a.cx + r, y: a.bottom + grow }], { steps: 6, modifiers: ['Shift'] });
}

export async function s09(page: Page): Promise<void> {
  await selectLayer(page, 'Kicker Rules');
  await newLayer(page, 'Arch Frame');
  await archSelect(page, ARCH.frame);
  await shot(page, '09a-arch-marquee');
  // Concentric bands: fill, shrink, fill again — then clear the window.
  await setFg(page, INK);
  await fill(page);
  const bands: Array<[number, string]> = [[5, SAFFRON], [14, INK], [3, CREAM], [8, EMERALD]];
  for (const [shrink, hex] of bands) {
    await selectModify(page, 'Shrink', shrink);
    await setFg(page, hex);
    await fill(page);
  }
  await shot(page, '09b-arch-bands');
  await selectModify(page, 'Shrink', 6);
  await shot(page, '09c-window-marquee');
  await pressKey(page, 'Delete');
  await deselect(page);
  await shot(page, '09-arch-frame');
}

export async function s10(page: Page): Promise<void> {
  // The window: a turquoise radial glow, then a halftone dot screen over it.
  await selectLayer(page, 'Kicker Rules');
  await newLayer(page, 'Window');
  await archSelect(page, 0);
  await setGradient(page, 'radial', [{ pos: 0, hex: '#4FD6C8' }, { pos: 0.55, hex: TURQUOISE }, { pos: 1, hex: TEAL_DK }]);
  await gradientDrag(page, { x: ARCH.cx, y: ARCH.cy + 60 }, { x: ARCH.cx + ARCH.r + 120, y: ARCH.cy + 360 });
  await shot(page, '10a-window-gradient');
  await newLayer(page, 'Halftone Dots');
  await setGradient(page, 'radial', [{ pos: 0, hex: '#FFFFFF' }, { pos: 1, hex: '#000000' }]);
  await gradientDrag(page, { x: ARCH.cx, y: ARCH.cy + 60 }, { x: ARCH.cx + ARCH.r + 80, y: ARCH.cy + 360 });
  await filter(page, 'Halftone...', { 'Dot Size': 18, Angle: 45 });
  await shot(page, '10b-halftone');
  await deselect(page);
  await blendMode(page, 'soft-light');
  await closeEffects(page);
  await layerOpacity(page, 60);
  await shot(page, '10-window');
}

// ---------------------------------------------------------------------------
// 5. The alpaca portrait
// ---------------------------------------------------------------------------

export async function s11(page: Page): Promise<unknown> {
  await selectLayer(page, 'Chakana');
  await dropPhoto(page, 'alpaca-face.jpg');
  await renameActive(page, 'Alpaca');
  await shot(page, '11a-photo-dropped');
  const c0 = (await contentBounds(page, 'Alpaca'))!;
  const b0 = { x: c0.x0, y: c0.y0, width: c0.x1 - c0.x0 + 1, height: c0.y1 - c0.y0 + 1 };
  // Scale from the bottom-right corner handle (Cmd keeps the aspect), then
  // drag the photo so the face sits in the window.
  const s = 0.85;
  const corner = { x: b0.x + b0.width, y: b0.y + b0.height };
  await scaleSelection(page, corner, -b0.width * (1 - s), -b0.height * (1 - s), true, '11b-photo-scaled');
  const w = b0.width * s, h = b0.height * s;
  const target = { x: ARCH.cx - w * 0.67, y: 598 };
  await moveBy(page, { x: b0.x + w / 2, y: b0.y + h / 2 }, target.x - b0.x, target.y - b0.y);
  await shot(page, '11c-photo-placed');
  await deselect(page);
  return { b0, after: await contentBounds(page, 'Alpaca') };
}

/** Click with the Magic Wand; Shift adds to the selection. */
async function wandClick(page: Page, p: Pt, isAdd: boolean): Promise<void> {
  const s = await docToScreen(page, p.x, p.y);
  if (isAdd) await page.keyboard.down('Shift');
  await page.mouse.click(s.x, s.y);
  if (isAdd) await page.keyboard.up('Shift');
  await pause(page, 400);
}

// Left and top of the stall take a looser tolerance; the right side sits
// against shadowed fleece, so it gets a tighter one.
export const WAND_SEEDS: Pt[] = [{ x: 500, y: 1212 }, { x: 469, y: 1314 }, { x: 744, y: 603 }];
export const WAND_SEEDS_TIGHT: Pt[] = [{ x: 1050, y: 1008 }, { x: 1061, y: 1273 }];

export async function s12(page: Page): Promise<unknown> {
  // Knock out the dark stall behind the head with the Magic Wand.
  await selectLayer(page, 'Alpaca');
  await deselect(page);
  await tool(page, 'wand');
  await toolOption(page, 'Tolerance', 42);
  for (let i = 0; i < WAND_SEEDS.length; i++) await wandClick(page, WAND_SEEDS[i]!, i > 0);
  await toolOption(page, 'Tolerance', 20);
  for (const p of WAND_SEEDS_TIGHT) await wandClick(page, p, true);
  await shot(page, '12a-wand-selection');
  await selectModify(page, 'Grow', 2);
  await selectModify(page, 'Feather', 2);
  await shot(page, '12b-wand-grown');
  await pressKey(page, 'Delete');
  await deselect(page);
  await shot(page, '12c-background-cleared');
  // Mask the photo to the window: an arch selection becomes the mask.
  await archSelect(page, 0);
  await page.locator('[aria-label="Add Mask"]').first().click();
  await pause(page, 500);
  await shot(page, '12d-alpaca-masked');
  // The photo's top edge crops the crown flat: fade it out on the mask.
  // Intersect the arch with a band across the dome (Shift+Alt), then drag a
  // black-to-white gradient down through it.
  await archSelect(page, 0);
  await tool(page, 'marquee-rect');
  await dragDoc(page, [{ x: ARCH.cx - ARCH.r - 20, y: 470 }, { x: ARCH.cx + ARCH.r + 20, y: 720 }], { steps: 6, modifiers: ['Shift', 'Alt'] });
  await shot(page, '12e-dome-band-marquee');
  await setGradient(page, 'linear', [{ pos: 0, hex: '#000000' }, { pos: 1, hex: '#FFFFFF' }]);
  await gradientDrag(page, { x: ARCH.cx, y: 604 }, { x: ARCH.cx, y: 700 });
  await deselect(page);
  await shot(page, '12f-mask-gradient');
  // A mask gradient ignores the selection, so it also uncovered the photo
  // outside the arch: select the arch, invert, and fill the mask black.
  await archSelect(page, 0);
  await menu(page, 'Select', 'Inverse');
  await setFg(page, '#000000');
  await fill(page);
  await deselect(page);
  await shot(page, '12-alpaca-masked');
  return layers(page);
}

async function addAdjustment(page: Page, menuLabel: string, values: Record<string, number>): Promise<void> {
  await page.locator('[aria-label="Add Adjustment"]').click();
  await page.getByRole('menuitem', { name: menuLabel, exact: true }).click();
  await pause(page, 300);
  const drawer = page.getByTestId('effects-drawer');
  for (const [label, value] of Object.entries(values)) {
    const input = drawer.locator(`[aria-label="${label} value"]`).last();
    await input.fill(String(value));
    await input.press('Enter');
  }
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await pause(page, 300);
}

export async function s13(page: Page): Promise<unknown> {
  // Back to the pixels, then wrap the portrait in a group and grade it there.
  await selectLayer(page, 'Alpaca');
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Portrait');
  const id = await activeLayerId(page);
  await page.locator(`[data-layer-id="${id}"]`).locator('button[aria-label*="effects"]').click();
  await page.locator('[aria-label="Add Adjustment"]').waitFor({ state: 'visible' });
  await addAdjustment(page, 'Saturation & Vibrance', { Vibrance: 35 });
  await addAdjustment(page, 'Contrast', { Contrast: 14 });
  await addAdjustment(page, 'Photo Filter', { Density: 30 });
  await shot(page, '13-portrait-graded');
  await closeEffects(page);
  return layers(page);
}

// ---------------------------------------------------------------------------
// 6. Embroidered rosettes: radial symmetry with the Brush
// ---------------------------------------------------------------------------

interface Rosette { cx: number; cy: number; r: number; petal: string; inner: string; dots: string; eye: string; seg: number }

export const ROSETTES: Rosette[] = [
  { cx: 1046, cy: 526, r: 84, petal: PINK, inner: CREAM, dots: SAFFRON, eye: INK, seg: 10 },
  { cx: 430, cy: 1326, r: 92, petal: SAFFRON, inner: ORANGE, dots: TURQUOISE, eye: VIOLET, seg: 12 },
  { cx: 1072, cy: 1090, r: 58, petal: TURQUOISE, inner: CREAM, dots: PINK, eye: INK, seg: 8 },
];

async function symmetryOn(page: Page, segments: number): Promise<void> {
  const btn = page.locator('role=toolbar >> [aria-label="Radial Symmetry"]');
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click();
  const seg = page.locator('#radial-segments');
  await seg.fill(String(segments));
  await seg.press('Enter');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await pause(page, 100);
}

async function symmetryCentre(page: Page, p: Pt): Promise<void> {
  const s = await docToScreen(page, p.x, p.y);
  await page.keyboard.down('Control');
  await page.mouse.click(s.x, s.y);
  await page.keyboard.up('Control');
  await pause(page, 150);
}

/** One radial stroke from radius r0 to r1 at `angle` (degrees, 0 = up). */
async function spoke(page: Page, f: Rosette, r0: number, r1: number, angle: number): Promise<void> {
  const a = (angle * Math.PI) / 180;
  const p = (r: number): Pt => ({ x: f.cx + Math.sin(a) * r, y: f.cy - Math.cos(a) * r });
  await dragDoc(page, [p(r0), p((r0 + r1) / 2), p(r1)], { steps: 4 });
}

export async function paintRosette(page: Page, f: Rosette, shotName?: string): Promise<void> {
  await tool(page, 'brush');
  await symmetryOn(page, f.seg);
  await symmetryCentre(page, { x: f.cx, y: f.cy });
  const half = 180 / f.seg;
  await toolOption(page, 'Hardness', 90);
  await setFg(page, f.petal);
  await toolOption(page, 'Size', Math.round(f.r * 0.42));
  await spoke(page, f, f.r * 0.3, f.r * 0.78, 0);
  if (shotName) await shot(page, `${shotName}a-petals`);
  await setFg(page, f.inner);
  await toolOption(page, 'Size', Math.round(f.r * 0.16));
  await spoke(page, f, f.r * 0.3, f.r * 0.62, 0);
  await setFg(page, f.dots);
  await toolOption(page, 'Size', Math.round(f.r * 0.17));
  await spoke(page, f, f.r * 0.92, f.r * 0.93, half);
  await toolOption(page, 'Size', Math.round(f.r * 0.12));
  await spoke(page, f, f.r * 0.42, f.r * 0.43, half);
  // The eye: radial copies of a dab on the centre all land on one spot.
  await setFg(page, f.eye);
  await toolOption(page, 'Size', Math.round(f.r * 0.5));
  await clickDoc(page, f.cx, f.cy);
  await setFg(page, MARIGOLD);
  await toolOption(page, 'Size', Math.round(f.r * 0.24));
  await clickDoc(page, f.cx, f.cy);
  if (shotName) await shot(page, shotName);
}

export async function s14(page: Page): Promise<void> {
  await selectLayer(page, 'Arch Frame');
  await newLayer(page, 'Rosettes');
  for (let i = 0; i < ROSETTES.length; i++) await paintRosette(page, ROSETTES[i]!, i === 0 ? '14' : undefined);
  await shot(page, '14b-rosettes');
}

// ---------------------------------------------------------------------------
// 7. Yarn pom-poms tied to the ears
// ---------------------------------------------------------------------------

interface Pom { cx: number; cy: number; r: number; hex: string }
export const POMS_LEFT: Pom[] = [
  { cx: 548, cy: 740, r: 38, hex: PINK },
  { cx: 604, cy: 764, r: 31, hex: SAFFRON },
  { cx: 554, cy: 798, r: 27, hex: TURQUOISE },
];
export const TIE_LEFT: Pt = { x: 594, y: 684 };

/** Deterministic jitter in [0, 1) so every run paints the same fluff. */
function jit(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

async function fluffEdge(page: Page, p: Pom): Promise<void> {
  // Smudge outward from inside the rim at uneven angles and lengths, so the
  // fill drags out into fibres rather than teeth.
  const n = 40;
  for (let i = 0; i < n; i++) {
    const a = ((i + jit(i, 1) * 0.8) / n) * Math.PI * 2;
    const r0 = p.r * (0.55 + jit(i, 2) * 0.2);
    const r1 = p.r * (1.05 + jit(i, 3) * 0.35);
    const bend = (jit(i, 4) - 0.5) * 0.25;
    await dragDoc(page, [
      { x: p.cx + Math.cos(a) * r0, y: p.cy + Math.sin(a) * r0 },
      { x: p.cx + Math.cos(a + bend) * r1, y: p.cy + Math.sin(a + bend) * r1 },
    ], { steps: 4 });
  }
}

export async function paintPom(page: Page, p: Pom, shotName?: string): Promise<void> {
  await setFg(page, p.hex);
  await ellipseSelect(page, p.cx, p.cy, p.r * 0.85, p.r * 0.85);
  await fill(page);
  await deselect(page);
  // A sprayed ring of loose specks around the rim.
  await tool(page, 'spray');
  await toolOption(page, 'Size', Math.round(p.r * 0.9));
  await toolOption(page, 'Density', 45);
  await toolOption(page, 'Opacity', 100);
  await toolOption(page, 'Softness', 20);
  await dragDoc(page, [...ellipsePts(p.cx, p.cy, p.r * 0.88, p.r * 0.88, 28), { x: p.cx + p.r * 0.88, y: p.cy }], { steps: 2 });
  if (shotName) await shot(page, `${shotName}a-sprayed`);
  await tool(page, 'smudge');
  await toolOption(page, 'Size', Math.max(5, Math.round(p.r * 0.16)));
  await toolOption(page, 'Strength', 60);
  await fluffEdge(page, p);
  if (shotName) await shot(page, `${shotName}b-smudged`);
}

async function shadePoms(page: Page, poms: Pom[]): Promise<void> {
  // A soft tip for Dodge / Burn: they share the Brush's hardness.
  await tool(page, 'brush');
  await toolOption(page, 'Hardness', 0);
  await tool(page, 'dodge');
  await page.locator('role=toolbar >> [aria-labelledby="dodge-mode-label"]').selectOption('burn');
  await toolOption(page, 'Exposure', 22);
  for (const p of poms) {
    await toolOption(page, 'Size', Math.round(p.r * 1.1));
    await clickDoc(page, p.cx + p.r * 0.25, p.cy + p.r * 0.45);
  }
  await page.locator('role=toolbar >> [aria-labelledby="dodge-mode-label"]').selectOption('dodge');
  await toolOption(page, 'Exposure', 30);
  for (const p of poms) {
    await toolOption(page, 'Size', Math.round(p.r * 0.6));
    await clickDoc(page, p.cx - p.r * 0.3, p.cy - p.r * 0.32);
  }
}

export async function s15(page: Page): Promise<void> {
  await selectLayer(page, 'Arch Frame');
  await newLayer(page, 'Pom-poms');
  // The symmetry stays on from the rosettes: turn it off before the smudges.
  await tool(page, 'brush');
  const radial = page.locator('role=toolbar >> [aria-label="Radial Symmetry"]');
  if ((await radial.getAttribute('aria-pressed')) === 'true') await radial.click();
  // Yarn ties from the ear down to each ball, drawn first so the balls cover the ends.
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, INK);
  for (const p of POMS_LEFT) await polyline(page, [TIE_LEFT, { x: p.cx, y: p.cy }]);
  await paintPom(page, POMS_LEFT[0]!, '15');
  for (const p of POMS_LEFT.slice(1)) await paintPom(page, p);
  await shadePoms(page, POMS_LEFT);
  await shot(page, '15-pom-poms');
}

export async function s16(page: Page): Promise<unknown> {
  // Copy the cluster, paste it in place, mirror it, size it up a touch, tilt
  // it and hang it on the other ear.
  await selectLayer(page, 'Pom-poms');
  const l = (await contentBounds(page, 'Pom-poms'))!;
  await rectSelect(page, l.x0 - 6, l.y0 - 6, l.x1 - l.x0 + 12, l.y1 - l.y0 + 12);
  await shot(page, '16a-cluster-marquee');
  await pressKey(page, 'Control+c');
  await pressKey(page, 'Control+v');
  await pause(page, 600);
  await renameActive(page, 'Pom-poms Right');
  await menu(page, 'Image', 'Flip Horizontal');
  await shot(page, '16b-cluster-flipped');
  const b = (await contentBounds(page, 'Pom-poms Right'))!;
  await selectAlpha(page, 'Pom-poms Right');
  await scaleSelection(page, { x: b.x1 + 1, y: b.y1 + 1 }, (b.x1 - b.x0) * 0.1, (b.y1 - b.y0) * 0.1, true);
  const b1 = (await contentBounds(page, 'Pom-poms Right'))!;
  await rotateSelection(page, b1, -14, '16c-cluster-rotated');
  await deselect(page);
  const b2 = (await contentBounds(page, 'Pom-poms Right'))!;
  await moveBy(page, { x: (b2.x0 + b2.x1) / 2, y: (b2.y0 + b2.y1) / 2 }, 972 - (b2.x0 + b2.x1) / 2, 762 - (b2.y0 + b2.y1) / 2);
  await shot(page, '16-cluster-right');
  return { l, b, b2, after: await contentBounds(page, 'Pom-poms Right') };
}

// ---------------------------------------------------------------------------
// 8. The seal badge: two 12-sided polygons, a ring and live text, grouped
// ---------------------------------------------------------------------------

async function shapeSwatch(page: Page, kind: 'Fill' | 'Stroke', hex: string | null): Promise<void> {
  const bar = page.locator('role=toolbar');
  const swatch = bar.locator(`[aria-label^="${kind} color:"]`);
  const add = bar.locator(`[aria-label="Add ${kind.toLowerCase()} color"]`);
  if (hex === null) {
    if (await swatch.count()) {
      await swatch.first().click();
      await page.getByRole('button', { name: `Remove ${kind.toLowerCase()}` }).click();
    }
    return;
  }
  if (await swatch.count()) await swatch.first().click();
  else await add.click();
  const input = page.locator('[aria-label="Hex color"]');
  await input.fill(hex.replace('#', ''));
  await input.press('Enter');
  await page.keyboard.press('Escape');
  await pause(page, 100);
}

export async function shapeSetup(page: Page, mode: 'rectangle' | 'ellipse' | 'polygon', fillHex: string | null, strokeHex: string | null, opts: { sides?: number; width?: number; radius?: number } = {}): Promise<void> {
  await tool(page, 'shape');
  await page.locator('role=toolbar >> [aria-labelledby="shape-mode-label"]').selectOption(mode);
  await page.locator('role=toolbar >> [aria-labelledby="shape-output-label"]').selectOption('pixels');
  if (opts.sides) {
    const s = page.locator('#polygon-sides');
    await s.fill(String(opts.sides));
    await s.press('Enter');
  }
  if (opts.radius !== undefined) await toolOption(page, 'Corner Radius', opts.radius);
  await shapeSwatch(page, 'Fill', fillHex);
  await shapeSwatch(page, 'Stroke', strokeHex);
  if (strokeHex && opts.width) await toolOption(page, 'Width', opts.width);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

export const BADGE = { cx: 244, cy: 566, r: 104 };

export async function s17(page: Page): Promise<unknown> {
  const b = BADGE;
  await selectLayer(page, 'Rosettes');
  await newLayer(page, 'Seal');
  await shapeSetup(page, 'polygon', MARIGOLD, null, { sides: 6, radius: 0 });
  // A shape grows from its centre: press on the centre, drag out to a corner.
  await dragDoc(page, [{ x: b.cx, y: b.cy }, { x: b.cx + b.r, y: b.cy + b.r }], { steps: 6 });
  await shot(page, '17a-polygon');
  // A copy turned half a point (30°) and merged gives a 12-point seal.
  await page.locator('[aria-label="Duplicate Layer"]').click();
  await pause(page, 300);
  const sb = (await contentBounds(page, 'Seal'))!;
  await selectAlpha(page, 'Seal copy');
  await rotateSelection(page, sb, 30, '17b-polygon-copy-rotated');
  await deselect(page);
  await pressKey(page, 'Control+e');
  await shot(page, '17c-seal');
  // An ink ring inside the seal.
  await newLayer(page, 'Seal Ring');
  await shapeSetup(page, 'ellipse', null, INK, { width: 3 });
  await dragDoc(page, [{ x: b.cx, y: b.cy }, { x: b.cx + 80, y: b.cy + 80 }], { steps: 6 });
  await shot(page, '17d-seal-ring');
  return layers(page);
}

async function activeName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const s = (window as unknown as { __editorStore: { getState: () => { document: { activeLayerId: string; layers: Array<{ id: string; name: string }> } } } }).__editorStore.getState();
    return s.document.layers.find((l) => l.id === s.document.activeLayerId)!.name;
  });
}

/** Type multi-line point text (Enter between lines) and commit it. */
export async function blockText(page: Page, opts: { lines: string[]; font: string; weight?: string; size: number; hex: string; at: Pt; align: 'left' | 'center' | 'right'; name: string; lineHeight?: number; tracking?: number }): Promise<void> {
  await tool(page, 'text');
  await setFont(page, opts.font);
  if (opts.weight) await page.locator('role=toolbar >> [aria-label="Font weight"]').selectOption(opts.weight);
  await toolOption(page, 'Size', opts.size);
  await textAlign(page, opts.align);
  await setFg(page, opts.hex);
  await clickDoc(page, opts.at.x, opts.at.y);
  for (let i = 0; i < opts.lines.length; i++) {
    if (i > 0) await page.keyboard.press('Enter');
    await page.keyboard.type(opts.lines[i]!, { delay: 25 });
  }
  await pause(page, 400);
  await page.keyboard.press('Tab');
  await pause(page, 600);
  if (opts.lineHeight) await textPanelSetting(page, 'Line height', opts.lineHeight);
  if (opts.tracking !== undefined) await textPanelSetting(page, 'Letter spacing', opts.tracking);
  if ((await activeName(page)) !== opts.name) await renameActive(page, opts.name);
}

export async function s18(page: Page): Promise<unknown> {
  const b = BADGE;
  await selectLayer(page, 'Seal Ring');
  await blockText(page, { lines: ['FREE', 'PULL-OUT', 'PATTERN'], font: 'Bricolage Grotesque', weight: '800', size: 25, hex: INK, at: { x: b.cx, y: b.cy - 40 }, align: 'center', name: 'Badge Text', lineHeight: 1.05 });
  const t = await centerContentOn(page, 'Badge Text', b.cx, b.cy);
  await shot(page, '18a-badge-text');
  // Group the three badge layers and turn the whole group.
  await selectLayer(page, 'Seal');
  await selectLayer(page, 'Badge Text', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Badge');
  await deselect(page);
  await tool(page, 'move');
  const seal = (await contentBounds(page, 'Seal'))!;
  await rotateSelection(page, seal, -20, '18b-badge-group-rotating');
  await pressKey(page, 'Enter');
  // Square the turned seal up with the column edge: arrow keys nudge the group.
  const turned = (await contentBounds(page, 'Seal'))!;
  await nudge(page, COL_X - turned.x0, 0);
  await shot(page, '18-badge');
  return { t, seal, after: await contentBounds(page, 'Seal'), text: await layerBounds(page, 'Badge Text'), layers: await layers(page) };
}

// ---------------------------------------------------------------------------
// 9. Cover lines down the left column
// ---------------------------------------------------------------------------


/** Nudge a layer so its ink's top-left corner lands on (x, y). */
export async function seatTopLeft(page: Page, name: string, x: number, y: number): Promise<{ x0: number; y0: number; x1: number; y1: number }> {
  await tool(page, 'move');
  for (let i = 0; i < 3; i++) {
    const b = (await contentBounds(page, name))!;
    const dx = x - b.x0, dy = y - b.y0;
    if (dx === 0 && dy === 0) return b;
    await nudge(page, dx, dy);
  }
  return (await contentBounds(page, name))!;
}

export async function s19(page: Page): Promise<unknown> {
  await selectLayer(page, 'Arch Frame');
  // 37 — a big numeral with the masthead's outline and hard shadow.
  await blockText(page, { lines: ['37'], font: 'Bagel Fat One', size: 150, hex: SAFFRON, at: { x: COL_X, y: 700 }, align: 'left', name: '37', tracking: 0 });
  const n37 = await seatTopLeft(page, '37', COL_X, 736);
  await effect(page, 'Stroke', { Width: 5 }, { label: 'Stroke color', hex: INK.toLowerCase() });
  await effect(page, 'Drop Shadow', { 'Offset X': 6, 'Offset Y': 7, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: INK.toLowerCase() });
  await closeEffects(page);
  await selectLayer(page, 'Arch Frame');
  await blockText(page, { lines: ['PATTERNS', 'TO KNIT THIS', 'WINTER'], font: 'Bricolage Grotesque', weight: '800', size: 30, hex: CREAM, at: { x: COL_X, y: 900 }, align: 'left', name: 'Cover Line 1', lineHeight: 1.0, tracking: 1 });
  const c1 = await seatTopLeft(page, 'Cover Line 1', COL_X, n37.y1 + 18);
  await shot(page, '19a-cover-line-37');
  // The dye story: a serif headline and a light standfirst.
  await selectLayer(page, 'Arch Frame');
  await blockText(page, { lines: ['Cochineal,', 'indigo &', "q'olle"], font: 'Young Serif', size: 44, hex: MARIGOLD, at: { x: COL_X, y: 1060 }, align: 'left', name: 'Cover Line 2', lineHeight: 1.0, tracking: 0 });
  const c2 = await seatTopLeft(page, 'Cover Line 2', COL_X, c1.y1 + 34);
  await selectLayer(page, 'Arch Frame');
  await blockText(page, { lines: ['Twelve plant dyes', 'from the Sacred Valley'], font: 'Bricolage Grotesque', weight: '400', size: 21, hex: CREAM, at: { x: COL_X, y: 1250 }, align: 'left', name: 'Standfirst', lineHeight: 1.25, tracking: 0 });
  const sf = await seatTopLeft(page, 'Standfirst', COL_X, c2.y1 + 14);
  RIBBON.y0 = sf.y1 + 30;
  RIBBON.y1 = RIBBON.y0 + 98;
  await shot(page, '19-cover-lines');
  return { n37, c1, c2, sf };
}

/** The ribbon's top follows the standfirst; s19 sets y0 / y1. */
export const RIBBON = { x0: COL_X, y0: 1194, x1: COL_X + 190, y1: 1292 };

export async function s20(page: Page): Promise<unknown> {
  const r = RIBBON;
  const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  await selectLayer(page, 'Standfirst');
  await newLayer(page, 'Ribbon');
  await shapeSetup(page, 'rectangle', VIOLET, CREAM, { width: 3, radius: 14 });
  await dragDoc(page, [{ x: cx, y: cy }, { x: r.x1, y: r.y1 }], { steps: 6 });
  await shot(page, '20a-ribbon-shape');
  await blockText(page, { lines: ['MEET THE', 'WEAVERS OF', 'CHINCHERO'], font: 'Bricolage Grotesque', weight: '800', size: 24, hex: CREAM, at: { x: cx, y: r.y0 + 10 }, align: 'center', name: 'Ribbon Text', lineHeight: 1.05, tracking: 1 });
  const t = await centerContentOn(page, 'Ribbon Text', cx, cy);
  await shot(page, '20-ribbon');
  return { t, box: await contentBounds(page, 'Ribbon') };
}

// ---------------------------------------------------------------------------
// 10. Footer: rules, the INSIDE line and a barcode
// ---------------------------------------------------------------------------

// Right margin matches the INSIDE line's left margin (136 px).
export const BARCODE = { x0: DOC_W - COL_X - 152, y0: 1458, x1: DOC_W - COL_X, y1: 1580 };

export async function s21(page: Page): Promise<unknown> {
  await selectLayer(page, 'Ribbon Text');
  await newLayer(page, 'Footer Rules');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 4);
  await setFg(page, SAFFRON);
  await polyline(page, [{ x: 104, y: FOOT_Y + 6 }, { x: DOC_W - 104, y: FOOT_Y + 6 }]);
  await toolOption(page, 'Size', 2);
  await setFg(page, CREAM);
  await polyline(page, [{ x: 104, y: FOOT_Y + 16 }, { x: DOC_W - 104, y: FOOT_Y + 16 }]);
  await blockText(page, {
    lines: ['INSIDE  —  ALPACA SHEARING IN PITUMARCA', 'PALLAY MOTIFS DECODED  ·  A CHULLO FOR EVERY HEAD', 'WALKING THE GRASS BRIDGE OF Q’ESWACHAKA'],
    font: 'Bricolage Grotesque', weight: '700', size: 17, hex: CREAM, at: { x: COL_X, y: 1480 }, align: 'left', name: 'Inside Line', lineHeight: 1.55, tracking: 1.5,
  });
  const inside = await seatTopLeft(page, 'Inside Line', COL_X, 1474);
  // Barcode: a cream label, bars drawn with Shift-click pencil lines.
  await selectLayer(page, 'Inside Line');
  await newLayer(page, 'Barcode');
  const b = BARCODE;
  await shapeSetup(page, 'rectangle', CREAM, null, { radius: 6 });
  await dragDoc(page, [{ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, { x: b.x1, y: b.y1 }], { steps: 6 });
  await tool(page, 'pencil');
  await setFg(page, INK);
  let x = b.x0 + 14;
  let i = 0;
  while (x < b.x1 - 16) {
    const w = 1 + Math.floor(jit(i, 7) * 3);
    await toolOption(page, 'Size', w);
    const isGuard = i < 2 || x > b.x1 - 24;
    await polyline(page, [{ x, y: b.y0 + 14 }, { x, y: b.y1 - (isGuard ? 26 : 34) }]);
    x += w + 2 + Math.floor(jit(i, 9) * 3);
    i++;
  }
  await shot(page, '21a-barcode-bars');
  await selectLayer(page, 'Barcode');
  await blockText(page, { lines: ['9 771234 567003'], font: 'Bricolage Grotesque', weight: '500', size: 12, hex: INK, at: { x: (b.x0 + b.x1) / 2, y: b.y1 - 20 }, align: 'center', name: 'Barcode Digits', tracking: 1 });
  const digits = await centerContentOn(page, 'Barcode Digits', (b.x0 + b.x1) / 2, b.y1 - 16);
  await selectLayer(page, 'Barcode');
  await blockText(page, { lines: ['US $12.99'], font: 'Bricolage Grotesque', weight: '800', size: 28, hex: MARIGOLD, at: { x: b.x0 - 30, y: 1480 }, align: 'right', name: 'Price', tracking: 1 });
  // Seat the price 30 px left of the label, its baseline on the bars' foot.
  const pb = (await contentBounds(page, 'Price'))!;
  const price = await centerContentOn(page, 'Price', b.x0 - 30 - (pb.x1 - pb.x0) / 2, b.y1 - 34 - (pb.y1 - pb.y0) / 2);
  await shot(page, '21-footer');
  return { inside, digits, price };
}


// ---------------------------------------------------------------------------
// 11. Maximalist finishing: lattice, bigger pom-poms, an extra rosette, stitches
// ---------------------------------------------------------------------------

export async function s22(page: Page): Promise<void> {
  // A tone-on-tone diamond lattice over the ground, like a pallay weave.
  await selectLayer(page, 'Warp Texture');
  await newLayer(page, 'Lattice');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, COCHINEAL_DK);
  // Diagonals at ±45°, clipped to the page so every click lands on the canvas.
  const step = 64;
  const clip = (x0: number, dir: 1 | -1): [Pt, Pt] => {
    const ts: number[] = [];
    // Point at parameter t: (x0 + dir * t, t), t in [0, DOC_H].
    const lo = Math.max(0, dir === 1 ? -x0 : x0 - (DOC_W - 1));
    const hi = Math.min(DOC_H - 1, dir === 1 ? DOC_W - 1 - x0 : x0);
    ts.push(lo, hi);
    return [{ x: x0 + dir * lo, y: lo }, { x: x0 + dir * hi, y: hi }];
  };
  for (let c = -DOC_H + step / 2; c < DOC_W; c += step) {
    const [a, b] = clip(c, 1);
    if (b.y - a.y > 4) await polyline(page, [a, b]);
  }
  for (let c = step / 2; c < DOC_W + DOC_H; c += step) {
    const [a, b] = clip(c, -1);
    if (b.y - a.y > 4) await polyline(page, [a, b]);
  }
  await shot(page, '22a-lattice-lines');
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 45);
  await shot(page, '22-lattice');
}

export async function s24(page: Page): Promise<unknown> {
  // A smaller copy of the pink rosette for the empty lower-right corner.
  const f = ROSETTES[0]!;
  await selectLayer(page, 'Rosettes');
  await ellipseSelect(page, f.cx, f.cy, f.r + 8, f.r + 8);
  await pressKey(page, 'Control+c');
  await pressKey(page, 'Control+v');
  await pause(page, 600);
  await renameActive(page, 'Rosette Small');
  const b = (await contentBounds(page, 'Rosette Small'))!;
  await selectAlpha(page, 'Rosette Small');
  await scaleSelection(page, { x: b.x1 + 1, y: b.y1 + 1 }, -(b.x1 - b.x0) * 0.4, -(b.y1 - b.y0) * 0.4, true, '24a-rosette-scaled');
  const b2 = (await contentBounds(page, 'Rosette Small'))!;
  await rotateSelection(page, b2, 20, '24b-rosette-rotated');
  await deselect(page);
  const b3 = (await contentBounds(page, 'Rosette Small'))!;
  await moveBy(page, { x: (b3.x0 + b3.x1) / 2, y: (b3.y0 + b3.y1) / 2 }, 1068 - (b3.x0 + b3.x1) / 2, 1318 - (b3.y0 + b3.y1) / 2);
  await shot(page, '24-rosette-small');
  // Thin the lattice behind the cover lines with a big, soft eraser.
  await selectLayer(page, 'Lattice');
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 190);
  await toolOption(page, 'Opacity', 70);
  await dragDoc(page, [{ x: 225, y: 740 }, { x: 228, y: 1000 }, { x: 225, y: 1300 }], { steps: 10 });
  await shot(page, '24c-lattice-erased');
  return { b, b2, b3, after: await contentBounds(page, 'Rosette Small') };
}

export async function s25(page: Page): Promise<void> {
  // Running-stitch borders: a round brush at 200% spacing (the maximum) lays a dotted
  // line; Shift-click keeps it straight.
  await selectLayer(page, 'Band Right');
  await newLayer(page, 'Stitches');
  await tool(page, 'brush');
  await brushSettings(page, { Size: 6, Spacing: 200, Hardness: 100 });
  await shot(page, '25a-brush-spacing');
  await closeBrushSettings(page);
  await setFg(page, CREAM);
  for (const x of [102, DOC_W - 102]) await polyline(page, [{ x, y: 6 }, { x, y: DOC_H - 6 }]);
  for (const y of [24, DOC_H - 24]) await polyline(page, [{ x: 110, y }, { x: DOC_W - 110, y }]);
  await shot(page, '25-stitches');
}

async function compositeHash(page: Page, tag: string): Promise<string> {
  const p = join(process.env.AY_HASH_DIR ?? tmpdir(), `andean-yarns-hash-${tag}.png`);
  await exportPng(page, p);
  return createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16);
}

export const COVER_LINES = ['37', 'Cover Line 1', 'Cover Line 2', 'Standfirst', 'Ribbon', 'Ribbon Text'];

export async function s26(page: Page): Promise<unknown> {
  // Group the cover lines, then drop the whole column onto the grid.
  await selectLayer(page, COVER_LINES[0]!);
  for (const n of COVER_LINES.slice(1)) await selectLayer(page, n, ['ControlOrMeta']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Cover Lines');
  await deselect(page);
  await menu(page, 'View', 'Show Grid');
  await shot(page, '26a-grid');
  const before = await compositeHash(page, 'before');
  const b0 = (await contentBounds(page, 'Ribbon'))!;
  await tool(page, 'move');
  const from = await docToScreen(page, 220, 1000);
  const to = await docToScreen(page, 222, 1024);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await pause(page, 200);
  await shot(page, '26b-group-drag-grid');
  await page.mouse.up();
  await pause(page, 400);
  const b1 = (await contentBounds(page, 'Ribbon'))!;
  const moved = await compositeHash(page, 'moved');
  // Undo three steps (move, rename, group), redo them, and compare pixels.
  for (let i = 0; i < 3; i++) await pressKey(page, 'Control+z');
  const undone = await compositeHash(page, 'undone');
  await shot(page, '26c-undo-3');
  for (let i = 0; i < 3; i++) await pressKey(page, 'Control+Shift+z');
  const redone = await compositeHash(page, 'redone');
  await menu(page, 'View', 'Show Grid');
  await shot(page, '26-cover-lines-moved');
  return { before, moved, undone, redone, b0, b1, layers: await layers(page) };
}

// ---------------------------------------------------------------------------
// 12. Save the project, reopen it and compare the exports
// ---------------------------------------------------------------------------

export async function saveProject(page: Page, path: string): Promise<void> {
  await deselect(page);
  await download(page, 'File', 'Save Project', path);
}

export async function reopenProject(page: Page, path: string): Promise<void> {
  page.once('dialog', (d) => { d.accept().catch(() => {}); });
  await page.reload();
  await page.getByText('New Document').waitFor();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Open File…' }).click(),
  ]);
  await chooser.setFiles(path);
  await page.waitForFunction(() => {
    const s = (window as unknown as { __editorStore?: { getState: () => { document: { layers: unknown[] } } } }).__editorStore?.getState();
    return (s?.document.layers.length ?? 0) > 20;
  }, undefined, { timeout: 60000 });
  await pause(page, 3000);
}

export async function roundTrip(page: Page): Promise<unknown> {
  const dir = process.env.AY_OUT_DIR ?? 'e2e/screenshots';
  await saveProject(page, `${dir}/andean-yarns-roundtrip.lopsy`);
  await exportPng(page, `${dir}/andean-yarns-before-reopen.png`);
  await reopenProject(page, `${dir}/andean-yarns-roundtrip.lopsy`);
  await shot(page, '27-reopened');
  await exportPng(page, `${dir}/andean-yarns-after-reopen.png`);
  return layers(page);
}

// ---------------------------------------------------------------------------
// Chakana pattern inside the window (runs after s10)
// ---------------------------------------------------------------------------

/** A three-step chakana (Andean cross) outline, `u` px per step. */
export function chakanaPts(cx: number, cy: number, u: number): Pt[] {
  const q: Array<[number, number]> = [[-1, -4], [1, -4], [1, -3], [2, -3], [2, -2], [3, -2], [3, -1], [4, -1]];
  const quarter = (k: number): Array<[number, number]> => q.map(([x, y]) => {
    const r: [number, number] = k === 0 ? [x, y] : k === 1 ? [-y, x] : k === 2 ? [-x, -y] : [y, -x];
    return r;
  });
  return [0, 1, 2, 3].flatMap((k) => quarter(k)).map(([x, y]) => ({ x: cx + x * u, y: cy + y * u }));
}

export const TILE = { x: 160, y: 1460, size: 56 };

export async function s10b(page: Page): Promise<void> {
  // Draw one chakana on a scratch layer, define it as a pattern, then fill
  // the window with it.
  await newLayer(page, 'Chakana Tile');
  const c = { x: TILE.x + TILE.size / 2, y: TILE.y + TILE.size / 2 };
  await fillPoly(page, chakanaPts(c.x, c.y, 5), TEAL_DK);
  await rectSelect(page, c.x - 5, c.y - 5, 10, 10);
  await pressKey(page, 'Delete');
  await rectSelect(page, TILE.x, TILE.y, TILE.size, TILE.size);
  await shot(page, '10c-chakana-tile');
  await menu(page, 'Edit', 'Define Pattern');
  await deselect(page);
  await page.locator('[aria-label="Delete Layer"]').click();
  await pause(page, 200);
  await selectLayer(page, 'Halftone Dots');
  await newLayer(page, 'Chakana');
  await archSelect(page, 0);
  await menu(page, 'Edit', 'Fill with Pattern');
  await pause(page, 500);
  await shot(page, '10d-pattern-dialog');
  await page.locator('[role="dialog"][aria-label="Pattern Fill"]').getByRole('button', { name: 'Apply' }).click();
  await pause(page, 800);
  await deselect(page);
  await layerOpacity(page, 45);
  await shot(page, '10e-chakana-window');
}

// ---------------------------------------------------------------------------
// The "+12 dye recipes" tag across the arch's right edge (runs after s21)
// ---------------------------------------------------------------------------

export const TAG = { cx: 1022, cy: 1196, hw: 62, hh: 36 };

export async function s21b(page: Page): Promise<unknown> {
  const t = TAG;
  await selectLayer(page, 'Barcode');
  await newLayer(page, 'Tag');
  await shapeSetup(page, 'rectangle', MARIGOLD, INK, { width: 3, radius: 10 });
  await dragDoc(page, [{ x: t.cx, y: t.cy }, { x: t.cx + t.hw, y: t.cy + t.hh }], { steps: 6 });
  await blockText(page, { lines: ['+12 DYE', 'RECIPES'], font: 'Bricolage Grotesque', weight: '800', size: 21, hex: INK, at: { x: t.cx, y: t.cy - 30 }, align: 'center', name: 'Tag Text', lineHeight: 1.05, tracking: 1 });
  const text = await centerContentOn(page, 'Tag Text', t.cx, t.cy);
  await selectLayer(page, 'Tag');
  await selectLayer(page, 'Tag Text', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Recipe Tag');
  await deselect(page);
  const box = (await contentBounds(page, 'Tag'))!;
  await rotateSelection(page, box, 8, '21c-tag-rotating');
  await pressKey(page, 'Enter');
  await shot(page, '21d-recipe-tag');
  return { text, box, after: await contentBounds(page, 'Tag') };
}

export const MIDDLE_STEPS = [s09, s10, s10b, s11, s12, s13, s14, s15, s16, s17, s18, s19, s20, s21, s21b];
export const FINISH_STEPS = [s24, s25];

// ---------------------------------------------------------------------------
// 13. Finish: hide the guides, save the project and export the PNG
// ---------------------------------------------------------------------------

export async function finish(page: Page): Promise<void> {
  const dir = process.env.AY_OUT_DIR ?? 'e2e/screenshots';
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await selectLayer(page, 'YARNS');
  await shot(page, '27-finished-in-editor');
  await saveProject(page, `${dir}/Andean Yarns.lopsy`);
  await exportPng(page, `${dir}/Andean Yarns.png`);
}
