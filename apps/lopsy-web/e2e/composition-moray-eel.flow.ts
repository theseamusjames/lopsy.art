import type { Page } from '@playwright/test';
import {
  shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, effect, layerOpacity,
  clickDoc, type Pt, ellipseSelect, rectSelect, lassoSelect, pressKey, vGuide, hGuide, docToScreen,
  dragDoc, layerIdByName, activeLayerId, selectAlpha, pickColorIn, toolOption, contentBounds,
} from './composition-moray-eel.steps.ts';
import { C, polar, BODY, FIN, BELLY as BELLY_PTS, HEAD, MOUTH, UPPER_TEETH, LOWER_TEETH, EYE, GILL, BROW } from './composition-moray-eel.geo.ts';
import { rotateSelection, moveBy, brushSettings, closeBrushSettings, setFont, centerContentOn, layerBounds } from './composition-moray-eel.steps.ts';
import { spineAt } from './composition-moray-eel.geo.ts';

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

export const GRAPE = '#2A1845';
export const CREAM = '#FFF6E5';
export const INK = '#141018';
export const MAGENTA = '#FF2E88';
export const TEAL = '#13A595';
export const TEAL_LIGHT = '#35CDB8';
export const SUN = '#FFD23F';
export const STEEL = '#9AA3B5';
export const LIME = '#B6EE4A';
export const EEL = '#6CC23A';
export const EEL_DARK = '#2F6B2A';
export const BELLY = '#E4F79A';
export const MOUTH_RED = '#5A0F2A';
export const DOT_PLUM = '#5B2C86';

export const DOC = 1600;

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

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

/** Hash of the flattened canvas, for undo/redo round-trip checks. */
export async function compositeHash(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const fn = (window as unknown as Record<string, unknown>).__readCompositedPixels as () => Promise<{ width: number; height: number; pixels: ArrayLike<number> }>;
    const r = await fn();
    let h = 2166136261;
    for (let i = 0; i < r.pixels.length; i += 7) { h ^= r.pixels[i]!; h = Math.imul(h, 16777619); }
    return `${r.width}x${r.height}:${(h >>> 0).toString(16)}`;
  });
}

export async function undoN(page: Page, n: number): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < n; i++) { await page.keyboard.press('ControlOrMeta+z'); await pause(page, 250); }
  await pause(page, 400);
}

export async function redoN(page: Page, n: number): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let i = 0; i < n; i++) { await page.keyboard.press('ControlOrMeta+Shift+Z'); await pause(page, 250); }
  await pause(page, 400);
}

export async function exportPng(page: Page, path: string): Promise<void> {
  const dl = page.waitForEvent('download', { timeout: 300000 });
  await menu(page, 'File', 'Quick Export PNG');
  const d = await dl;
  await d.saveAs(path);
}

async function setGridSize(page: Page, px: number): Promise<void> {
  const slider = page.locator('input[type="range"][aria-label="Grid size"]');
  await slider.waitFor({ state: 'visible' });
  for (let i = 0; i < 12; i++) {
    const t = await slider.getAttribute('aria-valuetext');
    const cur = Number((t ?? '').split(' ')[0]);
    if (cur === px) return;
    await slider.focus();
    await page.keyboard.press(cur > px ? 'ArrowLeft' : 'ArrowRight');
    await pause(page, 100);
  }
}

async function shapeSettings(page: Page, mode: 'rectangle' | 'ellipse' | 'polygon', fillHex: string, radius?: number): Promise<void> {
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption(mode);
  await page.locator('[aria-labelledby="shape-output-label"]').selectOption('pixels');
  if (radius !== undefined) await toolOption(page, 'Corner Radius', radius);
  const bar = page.getByRole('toolbar');
  // Fill swatch: the first swatch button after the "Fill" label.
  const fillGroup = bar.locator('span:text-is("Fill") + div');
  const add = fillGroup.locator('[aria-label="Add fill color"]');
  if (await add.count()) await add.click();
  else await fillGroup.locator('button').first().click();
  const pop = page.locator('[class*="olorPopover"]').filter({ has: page.locator('[aria-label="Hue"]') }).first();
  await pop.waitFor({ state: 'visible' });
  await pickColorIn(page, pop, fillHex);
  await page.keyboard.press('Escape');
  await pause(page, 100);
  const removeStroke = bar.locator('span:text-is("Stroke") + div');
  if (!(await removeStroke.locator('[aria-label="Add stroke color"]').count())) {
    await removeStroke.locator('button').first().click();
    await page.getByRole('button', { name: 'Remove stroke' }).click();
  }
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/** The Shape tool draws from the centre out: press at the centre, release on a corner. */
async function shapeDrag(page: Page, x0: number, y0: number, x1: number, y1: number): Promise<void> {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  await dragDoc(page, [{ x: cx, y: cy }, { x: (cx + x1) / 2, y: (cy + y1) / 2 }, { x: x1, y: y1 }], { steps: 6 });
  await pause(page, 300);
}

async function copyEffects(page: Page): Promise<void> {
  await openEffectsDrawer(page);
  await page.getByTestId('effects-drawer').locator('[aria-label="Copy effects"]').click();
  await pause(page, 150);
}

async function pasteEffects(page: Page): Promise<void> {
  await openEffectsDrawer(page);
  await page.getByTestId('effects-drawer').locator('[aria-label="Paste effects"]').click();
  await pause(page, 300);
}

async function openEffectsDrawer(page: Page): Promise<void> {
  const drawer = page.getByTestId('effects-drawer');
  if (await drawer.isVisible().catch(() => false)) return;
  const id = await activeLayerId(page);
  await page.locator(`[data-layer-id="${id}"]`).locator('button[aria-label^="Layer effects"]').click();
  await pause(page, 250);
}

async function unionBounds(page: Page, names: string[]): Promise<{ x0: number; y0: number; x1: number; y1: number }> {
  const u = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const n of names) {
    const b = await contentBounds(page, n);
    if (!b) continue;
    u.x0 = Math.min(u.x0, b.x0); u.y0 = Math.min(u.y0, b.y0); u.x1 = Math.max(u.x1, b.x1); u.y1 = Math.max(u.y1, b.y1);
  }
  return u;
}

// ---------------------------------------------------------------------------
// 1. Canvas, grid and guides
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByText('New Document').first().waitFor({ timeout: 60000 });
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, GRAPE);
  await fill(page);
  await menu(page, 'View', 'Show Grid');
  await setGridSize(page, 16);
  await vGuide(page, 800);
  await hGuide(page, 800);
  await shot(page, '01-canvas-grid');
}

// ---------------------------------------------------------------------------
// 2. Halftone dots in the backdrop
// ---------------------------------------------------------------------------

export async function s02(page: Page): Promise<void> {
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Dots');
  await setGradient(page, 'radial', [
    { pos: 0, hex: '#FFFFFF' }, { pos: 0.5, hex: '#FFFFFF' }, { pos: 1, hex: '#000000' },
  ]);
  await gradientDrag(page, C, { x: 1600, y: 1600 });
  await shot(page, '02a-dots-gradient');
  await filter(page, 'Halftone...', { 'Dot Size': 28, 'Angle': 45, 'Softness': 0.5 });
  await shot(page, '02b-dots-halftone');
  await menu(page, 'Filter', 'Invert');
  await pause(page, 400);
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: DOT_PLUM });
  await closeEffects(page);
  await layerOpacity(page, 70);
  await shot(page, '02-dots');
}

// ---------------------------------------------------------------------------
// 3. Sticker and rings
// ---------------------------------------------------------------------------

async function fillCircle(page: Page, r: number, hex: string, shotName?: string): Promise<void> {
  await setFg(page, hex);
  await ellipseSelect(page, C.x, C.y, r, r);
  if (shotName) await shot(page, shotName);
  await fill(page);
}

export async function s03(page: Page): Promise<void> {
  await newLayer(page, 'Sticker');
  await fillCircle(page, 608, CREAM, '03a-sticker-marquee');
  await deselect(page);
  await newLayer(page, 'Water');
  await fillCircle(page, 400, TEAL);
  await deselect(page);
  await newLayer(page, 'Ring');
  await fillCircle(page, 560, INK);
  await fillCircle(page, 544, MAGENTA);
  await fillCircle(page, 400, INK);
  await ellipseSelect(page, C.x, C.y, 384, 384);
  await shot(page, '03b-ring-hole-marquee');
  await pressKey(page, 'Delete');
  await deselect(page);
  await shot(page, '03-rings');
}

// ---------------------------------------------------------------------------
// 4. Sunburst rays, masked to the water disc
// ---------------------------------------------------------------------------

export async function s04(page: Page): Promise<{ before: string; undone: string; redone: string }> {
  await selectLayer(page, 'Water');
  await newLayer(page, 'Rays');
  await deselect(page);
  await tool(page, 'lasso');
  for (let i = 0; i < 16; i++) {
    const a0 = i * 22.5 - 90 - 5, a1 = a0 + 10;
    const pts = [C, polar(460, a0), polar(460, a1), C];
    await dragDoc(page, pts, { modifiers: i === 0 ? [] : ['Shift'] });
  }
  await shot(page, '04a-rays-selection');
  await setFg(page, TEAL_LIGHT);
  await fill(page);
  await deselect(page);
  const before = await compositeHash(page);
  await undoN(page, 1);
  const undone = await compositeHash(page);
  await redoN(page, 1);
  const redone = await compositeHash(page);
  await selectAlpha(page, 'Water');
  await selectLayer(page, 'Rays');
  await shot(page, '04b-rays-water-selection');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 400);
  await deselect(page);
  await shot(page, '04-rays');
  return { before, undone, redone };
}

// ---------------------------------------------------------------------------
// 5. The skateboard deck
// ---------------------------------------------------------------------------

export const DECK = { x0: 704, y0: 416, x1: 896, y1: 1184 };

export async function s05(page: Page): Promise<void> {
  await selectLayer(page, 'Ring');
  await newLayer(page, 'Deck');
  await shapeSettings(page, 'rectangle', SUN, 96);
  await shapeDrag(page, DECK.x0, DECK.y0, DECK.x1, DECK.y1);
  await shot(page, '05a-deck-shape');

  // Stripes: bands wider than the deck, trimmed with the deck's own outline.
  await newLayer(page, 'Stripes');
  await setFg(page, GRAPE);
  await deselect(page);
  await tool(page, 'marquee-rect');
  await dragDoc(page, [{ x: 672, y: 544 }, { x: 928, y: 608 }], { steps: 6 });
  await dragDoc(page, [{ x: 672, y: 992 }, { x: 928, y: 1056 }], { steps: 6, modifiers: ['Shift'] });
  await fill(page);
  await deselect(page);
  await setFg(page, MAGENTA);
  await tool(page, 'marquee-rect');
  await dragDoc(page, [{ x: 672, y: 624 }, { x: 928, y: 640 }], { steps: 6 });
  await dragDoc(page, [{ x: 672, y: 960 }, { x: 928, y: 976 }], { steps: 6, modifiers: ['Shift'] });
  await fill(page);
  await deselect(page);
  await shot(page, '05b-stripe-bands');
  await selectAlpha(page, 'Deck');
  await selectLayer(page, 'Stripes');
  await menu(page, 'Select', 'Inverse');
  await shot(page, '05c-stripes-inverse');
  await pressKey(page, 'Delete');
  await deselect(page);
  await shot(page, '05-deck-stripes');
}

// ---------------------------------------------------------------------------
// 6. Trucks, wheels (copy / paste), group, rotate the whole deck
// ---------------------------------------------------------------------------


export async function s06(page: Page): Promise<unknown> {
  await newLayer(page, 'Trucks');
  await shapeSettings(page, 'rectangle', STEEL, 16);
  await shapeDrag(page, 672, 512, 928, 544);
  await shapeDrag(page, 672, 1056, 928, 1088);
  await toolOption(page, 'Corner Radius', 12);
  await shapeDrag(page, 768, 504, 832, 552);
  await shapeDrag(page, 768, 1048, 832, 1096);
  await shot(page, '06a-trucks');

  await newLayer(page, 'Wheels');
  await shapeSettings(page, 'rectangle', CREAM, 16);
  await shapeDrag(page, 640, 480, 688, 576);
  await rectSelect(page, 624, 464, 80, 128);
  await shot(page, '06b-wheel-marquee');
  await pressKey(page, 'ControlOrMeta+c');
  await pressKey(page, 'ControlOrMeta+v');
  await pause(page, 500);
  await moveBy(page, { x: 664, y: 528 }, 272, 0);
  await shot(page, '06c-wheel-pasted');
  await deselect(page);
  await menu(page, 'Layer', 'Merge Down');
  await rectSelect(page, 624, 464, 352, 128);
  await shot(page, '06c2-wheels-marquee');
  await pressKey(page, 'ControlOrMeta+c');
  await pressKey(page, 'ControlOrMeta+v');
  await pause(page, 500);
  await shot(page, '06c3-wheels-pasted');
  console.log('[moray] after paste', JSON.stringify(await layers(page)));
  await moveBy(page, { x: 936, y: 528 }, 0, 560);
  await shot(page, '06c4-wheels-moved');
  console.log('[moray] after move', JSON.stringify(await layers(page)));
  await deselect(page);
  await menu(page, 'Layer', 'Merge Down');
  await shot(page, '06d-wheels');

  // Ink outlines: style the deck once, then copy the style to the other parts.
  await selectLayer(page, 'Deck');
  await effect(page, 'Stroke', { 'Width': 8 }, { label: 'Stroke color', hex: INK });
  await copyEffects(page);
  await closeEffects(page);
  for (const n of ['Trucks', 'Wheels']) {
    await selectLayer(page, n);
    await pasteEffects(page);
    await closeEffects(page);
  }
  await shot(page, '06e-outlines');

  // Group the four deck layers.
  await selectLayer(page, 'Deck');
  await selectLayer(page, 'Wheels', ['Shift']);
  await menu(page, 'Layer', 'Group Layers');
  await pause(page, 400);
  await renameActive(page, 'Skateboard');

  // Rotate the whole group 30 degrees (grid snap gives 15 degree steps).
  const parts = ['Deck', 'Stripes', 'Trucks', 'Wheels'];
  const before = await unionBounds(page, parts);
  await deselect(page);
  await selectLayer(page, 'Skateboard');
  await rotateSelection(page, before, 30, '06f-group-rotate-handles');
  await pressKey(page, 'Enter');
  await pause(page, 800);
  const after = await unionBounds(page, parts);
  await shot(page, '06-deck-rotated');
  return { before, after };
}

// ---------------------------------------------------------------------------
// 7. Reference photo in the Reference drawer
// ---------------------------------------------------------------------------

export async function s07(page: Page): Promise<void> {
  await page.locator('button[aria-label="Reference"]').click();
  await pause(page, 400);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Drop an image here or click to browse').click();
  const fc = await chooser;
  await fc.setFiles(process.env.MORAY_REF ?? 'e2e/screenshots/moray-eel-reference-photo.jpg');
  await pause(page, 1200);
  await shot(page, '07-reference');
}

async function alphaSelect(page: Page, name: string, modifiers: Array<'Shift' | 'Alt'> = []): Promise<void> {
  const id = await layerIdByName(page, name);
  const row = page.locator(`[data-layer-id="${id}"]`);
  await row.scrollIntoViewIfNeeded();
  await row.locator('[class*="_thumbnail_"]').first().click({ modifiers: ['ControlOrMeta', ...modifiers] });
  await pause(page, 400);
}

async function lassoAdd(page: Page, polys: Pt[][]): Promise<void> {
  await deselect(page);
  await tool(page, 'lasso');
  for (let i = 0; i < polys.length; i++) {
    const pts = polys[i]!;
    await dragDoc(page, [...pts, pts[0]!], { modifiers: i === 0 ? [] : ['Shift'] });
  }
  await pause(page, 200);
}

// ---------------------------------------------------------------------------
// 8. The eel: fin, body + head silhouette, belly
// ---------------------------------------------------------------------------

export async function s08(page: Page): Promise<void> {
  await selectLayer(page, 'Ring');
  await newLayer(page, 'Fin');
  // The new layer sits just above Ring, under the Skateboard group: lift it to the top.
  await lassoAdd(page, [FIN]);
  await setFg(page, EEL_DARK);
  await fill(page);
  await deselect(page);
  await shot(page, '08a-fin');

  await newLayer(page, 'Eel');
  await lassoAdd(page, [BODY, HEAD]);
  await shot(page, '08b-eel-selection');
  await setGradient(page, 'linear', [{ pos: 0, hex: LIME }, { pos: 0.55, hex: EEL }, { pos: 1, hex: EEL_DARK }]);
  await gradientDrag(page, { x: 640, y: 600 }, { x: 900, y: 1120 });
  await deselect(page);
  await shot(page, '08c-eel-gradient');

  await newLayer(page, 'Belly');
  await lassoAdd(page, [BELLY_PTS]);
  await setFg(page, BELLY);
  await fill(page);
  await deselect(page);
  await layerOpacity(page, 85);
  await shot(page, '08-eel-body');
}

// ---------------------------------------------------------------------------
// 9. Mouth, fangs and eye
// ---------------------------------------------------------------------------

export async function s09(page: Page): Promise<void> {
  await newLayer(page, 'Mouth');
  await lassoAdd(page, [MOUTH]);
  await setFg(page, MOUTH_RED);
  await fill(page);
  await deselect(page);

  await newLayer(page, 'Fangs');
  await lassoAdd(page, [...UPPER_TEETH, ...LOWER_TEETH]);
  await shot(page, '09a-fangs-selection');
  await setFg(page, CREAM);
  await fill(page);
  await deselect(page);

  await newLayer(page, 'Eye');
  await menu(page, 'View', 'Show Grid');
  await setFg(page, SUN);
  await ellipseSelect(page, EYE.x, EYE.y, EYE.r, EYE.r);
  await fill(page);
  await setFg(page, INK);
  await ellipseSelect(page, EYE.x - 5, EYE.y + 1, 12, 13);
  await fill(page);
  await setFg(page, CREAM);
  await ellipseSelect(page, EYE.x - 9, EYE.y - 5, 4, 4);
  await fill(page);
  await deselect(page);
  await menu(page, 'View', 'Show Grid');
  await shot(page, '09-head');
}

// ---------------------------------------------------------------------------
// 10. Tuck the body behind the deck, then outline and shade
// ---------------------------------------------------------------------------

async function dragRowBelow(page: Page, name: string, target: string): Promise<void> {
  const grip = page.locator(`[aria-label="Drag to reorder ${name}"]`);
  const row = page.locator(`[data-layer-id="${await layerIdByName(page, target)}"]`);
  await grip.scrollIntoViewIfNeeded();
  const g = (await grip.boundingBox())!;
  const r = (await row.boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  // Into the bottom quarter of the target row: the gap below it, same depth.
  await page.mouse.move(g.x + g.width / 2, r.y + r.height * 0.85, { steps: 12 });
  await pause(page, 200);
  await page.mouse.up();
  await pause(page, 400);
}

export async function s10(page: Page): Promise<void> {
  // Collapse the board's group and drop it under the eel's layers.
  await page.locator('button[aria-label="Collapse group Skateboard"]').click();
  await pause(page, 200);
  await dragRowBelow(page, 'Skateboard', 'Fin');
  await shot(page, '10r-reorder');
  await page.locator('button[aria-label="Expand group Skateboard"]').click();
  await pause(page, 200);

  // The eel layers stack above the Skateboard group. Where the loop passes
  // behind the board (lower left), knock the eel out of the board's shape.
  await alphaSelect(page, 'Deck');
  await alphaSelect(page, 'Trucks', ['Shift']);
  await alphaSelect(page, 'Wheels', ['Shift']);
  await tool(page, 'lasso');
  const box: Pt[] = [{ x: 540, y: 930 }, { x: 760, y: 930 }, { x: 760, y: 1160 }, { x: 540, y: 1160 }];
  await dragDoc(page, [...box, box[0]!], { modifiers: ['Shift', 'Alt'] });
  await shot(page, '10a-tuck-selection');
  console.log('[moray] order', JSON.stringify(await layers(page)));
  for (const n of ['Eel', 'Fin', 'Belly']) {
    await selectLayer(page, n);
    await pressKey(page, 'Delete');
  }
  await deselect(page);
  await shot(page, '10b-tucked');

  await selectLayer(page, 'Eel');
  await effect(page, 'Stroke', { 'Width': 8 }, { label: 'Stroke color', hex: INK });
  await effect(page, 'Inner Glow', { 'Size': 26, 'Opacity': 55 }, { label: 'Glow color', hex: EEL_DARK });
  await closeEffects(page);
  await selectLayer(page, 'Fin');
  await effect(page, 'Stroke', { 'Width': 8 }, { label: 'Stroke color', hex: INK });
  await closeEffects(page);
  for (const n of ['Mouth', 'Fangs', 'Eye']) {
    await selectLayer(page, n);
    await effect(page, 'Stroke', { 'Width': 4 }, { label: 'Stroke color', hex: INK });
    await closeEffects(page);
  }
  await shot(page, '10-eel-outlined');
}

// ---------------------------------------------------------------------------
// 11. Halftone shading, spots and gill wrinkles
// ---------------------------------------------------------------------------

export async function s11(page: Page): Promise<void> {
  await selectLayer(page, 'Belly');
  await newLayer(page, 'Shade');
  await alphaSelect(page, 'Eel');
  await setGradient(page, 'linear', [{ pos: 0, hex: '#FFFFFF' }, { pos: 0.35, hex: '#FFFFFF' }, { pos: 1, hex: '#000000' }]);
  await gradientDrag(page, { x: 700, y: 600 }, { x: 860, y: 1120 });
  await deselect(page);
  await shot(page, '11a-shade-gradient');
  await filter(page, 'Halftone...', { 'Dot Size': 12, 'Angle': 45, 'Softness': 0.5 });
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: EEL_DARK });
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 70);
  await shot(page, '11b-shade-halftone');

  await newLayer(page, 'Spots');
  await selectLayer(page, 'Spots');
  await alphaSelect(page, 'Eel');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 18);
  await toolOption(page, 'Hardness', 90);
  await brushSettings(page, { 'Spacing': 200, 'Scatter': 100, 'Size Jitter': 70 });
  await closeBrushSettings(page);
  await setFg(page, EEL_DARK);
  for (const off of [26, -6]) {
    await dragDoc(page, spineAt(0.0, 0.8, 40, off), { steps: 3 });
  }
  await dragDoc(page, [{ x: 330, y: 660 }, { x: 420, y: 640 }, { x: 540, y: 650 }, { x: 650, y: 700 }], { steps: 6 });
  await deselect(page);
  await layerOpacity(page, 75);
  await shot(page, '11c-spots');

  // A single round gill opening, and a scowling brow drawn with the Pen.
  await newLayer(page, 'Brow');
  await setFg(page, EEL_DARK);
  await ellipseSelect(page, GILL.x, GILL.y, GILL.rx, GILL.ry);
  await fill(page);
  await deselect(page);
  await tool(page, 'path');
  await toolOption(page, 'Stroke', 10);
  await clickDoc(page, BROW.a.x, BROW.a.y);
  await dragDoc(page, [BROW.b, { x: BROW.b.x + 30, y: BROW.b.y + 4 }], { steps: 4 });
  await shot(page, '11d-brow-path');
  await pressKey(page, 'Enter');
  // The Pen also keeps the brow as a path. Delete it in the Paths panel so
  // the lettering paths drawn next are Path 1, 2 and 3.
  await page.locator('button[aria-label="Paths"]').click();
  await pause(page, 300);
  const list = page.locator('[role="listbox"][aria-label="Paths"]');
  await shot(page, '11e-paths-panel');
  const row = list.locator('[role="option"]').first();
  // A path committed with Enter stays selected; clicking it again would deselect it.
  if ((await row.getAttribute('aria-selected')) !== 'true') await row.click();
  await page.locator('button[aria-label="Delete Path"]').click();
  await pause(page, 200);
  await page.locator('button[aria-label="Paths"]').click();
  await pause(page, 300);
  await shot(page, '11-eel-texture');
}

// ---------------------------------------------------------------------------
// 12. Paths for the lettering, then text on the paths
// ---------------------------------------------------------------------------

/** A half-circle path through three anchors with dragged-out handles. */
async function arcPath(page: Page, r: number, top: boolean): Promise<void> {
  const k = 0.5523 * r;
  const ys = top ? -1 : 1;
  await tool(page, 'path');
  const anchors: Array<{ p: Pt; h: Pt }> = [
    { p: { x: C.x - r, y: C.y }, h: { x: C.x - r, y: C.y + ys * k } },
    { p: { x: C.x, y: C.y + ys * r }, h: { x: C.x + k, y: C.y + ys * r } },
    { p: { x: C.x + r, y: C.y }, h: { x: C.x + r, y: C.y - ys * k } },
  ];
  for (const a of anchors) await dragDoc(page, [a.p, a.h], { steps: 5 });
  await shot(page, top ? '12a-top-arc-path' : '12b-bottom-arc-path');
  await page.locator('[aria-label="Commit path"]').click();
  await pause(page, 300);
}

/** A short clockwise arc on the right of the ring, from -deg to +deg. */
async function rightArcPath(page: Page, r: number, deg: number): Promise<void> {
  await tool(page, 'path');
  const half = deg / 2;
  const k = (4 / 3) * Math.tan((half * Math.PI) / 180 / 4) * r * 2;
  const pts: Array<{ p: Pt; h: Pt }> = [-deg, 0, deg].map((a) => {
    const p = polar(r, a);
    const t = { x: -Math.sin((a * Math.PI) / 180), y: Math.cos((a * Math.PI) / 180) };
    return { p, h: { x: p.x + t.x * k, y: p.y + t.y * k } };
  });
  for (const a of pts) await dragDoc(page, [a.p, a.h], { steps: 5 });
  await shot(page, '12c-right-arc-path');
  await page.locator('[aria-label="Commit path"]').click();
  await pause(page, 300);
}

async function letterSpacing(page: Page, px: number): Promise<void> {
  await page.locator('button[aria-label="Text"]').click();
  await pause(page, 300);
  const input = page.locator('[aria-label="Letter spacing value"]').first();
  await input.fill(String(px));
  await input.press('Enter');
  await pause(page, 800);
  await shot(page, `12-letter-spacing-${px}`);
  await page.locator('button[aria-label="Text"]').click();
  await pause(page, 300);
}

async function typeText(page: Page, at: Pt, text: string, font: string, size: number, hex: string): Promise<void> {
  await tool(page, 'text');
  await setFont(page, font);
  await toolOption(page, 'Size', size);
  await setFg(page, hex);
  await tool(page, 'text');
  await clickDoc(page, at.x, at.y);
  await page.keyboard.type(text);
  await pause(page, 300);
}

async function bindPath(page: Page, label: string): Promise<void> {
  const sel = page.locator('[aria-label="Text path"]');
  const opts = await sel.locator('option').allInnerTexts();
  await sel.selectOption({ label: opts.find((o) => o.trim() === label) ?? label });
  await pause(page, 800);
  await page.locator('select[aria-labelledby="text-align-label"]').selectOption('center');
  await pause(page, 800);
}

async function commitText(page: Page): Promise<void> {
  await page.keyboard.press('Tab');
  await pause(page, 600);
}

export const TITLE_FONT = 'Rammetto One';

export async function s12(page: Page): Promise<void> {
  await selectLayer(page, 'Background');
  await arcPath(page, 440, true);
  await clickDoc(page, 60, 60); // empty canvas: deselect the stored path before the next one
  await tool(page, 'move');
  await arcPath(page, 502, false);
  await clickDoc(page, 60, 60);
  await tool(page, 'move');
  await rightArcPath(page, 458, 20);
  await page.locator('button[aria-label="Paths"]').click();
  await pause(page, 300);
  await shot(page, '12d-paths-panel');
  await page.locator('button[aria-label="Paths"]').click();
  await pause(page, 300);

  await selectLayer(page, 'Eye');
  await typeText(page, { x: 120, y: 120 }, 'MORAY EEL', TITLE_FONT, 92, CREAM);
  await commitText(page);
  await bindPath(page, 'Path 1');
  await letterSpacing(page, 8);
  await shot(page, '12e-title-on-path');
  await selectLayer(page, 'Eye');
  await typeText(page, { x: 120, y: 1480 }, 'SKATEBOARDS', TITLE_FONT, 80, CREAM);
  await commitText(page);
  await bindPath(page, 'Path 2');
  await letterSpacing(page, 6);
  await shot(page, '12-lettering');
}

// ---------------------------------------------------------------------------
// 13. Lettering style (copied between layers) and the rotated EST. 2026
// ---------------------------------------------------------------------------

async function textLayerName(page: Page, prefix: string): Promise<string> {
  return page.evaluate((p) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ name: string; type: string }> } };
    };
    return store.getState().document.layers.find((l) => l.type === 'text' && l.name.startsWith(p))?.name ?? '';
  }, prefix);
}

export async function s13(page: Page): Promise<unknown> {
  const title = await textLayerName(page, 'MORAY');
  const sub = await textLayerName(page, 'SKATE');
  await selectLayer(page, title);
  await effect(page, 'Stroke', { 'Width': 6 }, { label: 'Stroke color', hex: INK });
  await effect(page, 'Drop Shadow', { 'Offset X': 6, 'Offset Y': 6, 'Blur': 0, 'Opacity': 100 }, { label: 'Shadow color', hex: INK });
  await copyEffects(page);
  await closeEffects(page);
  await selectLayer(page, sub);
  await pasteEffects(page);
  await closeEffects(page);
  await shot(page, '13a-lettering-styled');

  // EST. 2026 on the short arc in the free stretch of ring on the right.
  await selectLayer(page, 'Eye');
  await typeText(page, { x: 1180, y: 1460 }, 'EST. 2026', TITLE_FONT, 40, CREAM);
  await commitText(page);
  await bindPath(page, 'Path 3');
  const est = await textLayerName(page, 'EST');
  await selectLayer(page, est);
  await pasteEffects(page);
  await effect(page, 'Stroke', { 'Width': 3 });
  await effect(page, 'Drop Shadow', { 'Offset X': 3, 'Offset Y': 3 });
  await closeEffects(page);
  const placed = await contentBounds(page, est);
  await shot(page, '13-lettering');
  return { title: await contentBounds(page, title), sub: await contentBounds(page, sub), est: placed };
}

// ---------------------------------------------------------------------------
// 14. Groups, a whole-group move, and multi-step undo / redo
// ---------------------------------------------------------------------------

async function groupRange(page: Page, top: string, bottom: string, name: string): Promise<void> {
  await selectLayer(page, bottom);
  await selectLayer(page, top, ['Shift']);
  await menu(page, 'Layer', 'Group Layers');
  await pause(page, 400);
  await renameActive(page, name);
}

export async function s14(page: Page): Promise<unknown> {
  await groupRange(page, 'Eye', 'Fin', 'Moray');
  const title = await textLayerName(page, 'MORAY');
  const est = await textLayerName(page, 'EST');
  await groupRange(page, est, title, 'Lettering');
  await groupRange(page, 'Ring', 'Sticker', 'Badge');
  await shot(page, '14a-groups');

  // Move the whole eel group and put it back: a group drag, then undo.
  const before = await compositeHash(page);
  await deselect(page);
  await selectLayer(page, 'Moray');
  await moveBy(page, { x: 900, y: 1000 }, 160, 96);
  await shot(page, '14b-group-moved');
  const moved = await compositeHash(page);
  await undoN(page, 1);
  const undone = await compositeHash(page);
  const gUndone = await grabComposite(page);

  // Five steps back (the groups and their names), then forward again.
  await undoN(page, 5);
  await shot(page, '14c-undo-five');
  const back5 = await compositeHash(page);
  const gBack = await grabComposite(page);
  await redoN(page, 5);
  const fwd5 = await compositeHash(page);
  const gFwd = await grabComposite(page);
  console.log(`[moray] undo5 vs undone: ${diffBox(gUndone, gBack)}; redo5 vs undone: ${diffBox(gUndone, gFwd)}`);
  await shot(page, '14-groups');
  return { before, moved, undone, back5, fwd5 };
}

// ---------------------------------------------------------------------------
// 15. Sticker shadow and print grain
// ---------------------------------------------------------------------------

export async function s15(page: Page): Promise<void> {
  await selectLayer(page, 'Sticker');
  await effect(page, 'Drop Shadow', { 'Offset X': 16, 'Offset Y': 18, 'Blur': 0, 'Opacity': 85 }, { label: 'Shadow color', hex: '#0B0614' });
  await closeEffects(page);
  await shot(page, '15a-sticker-shadow');

  await selectLayer(page, 'Lettering');
  await page.locator('button[aria-label="Collapse group Lettering"]').click().catch(() => undefined);
  await newLayer(page, 'Grain');
  await setFg(page, '#808080');
  await menu(page, 'Select', 'All');
  await fill(page);
  await deselect(page);
  await filter(page, 'Add Noise...', { 'Amount': 22 }, ['Mono']);
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 45);
  await shot(page, '15-grain');
}

// ---------------------------------------------------------------------------
// 16. Export and save, then reopen the project and compare
// ---------------------------------------------------------------------------

export async function s16(page: Page, pngPath: string, projectPath: string): Promise<{ a: string; b: string }> {
  await page.locator('button[aria-label="Reference"]').click().catch(() => undefined);
  await menu(page, 'View', 'Fit to Screen');
  await pause(page, 600);
  await shot(page, '16-finished-canvas');
  await exportPng(page, pngPath);
  const a = await compositeHash(page);
  const dl = page.waitForEvent('download', { timeout: 300000 });
  await menu(page, 'File', 'Save Project');
  await (await dl).saveAs(projectPath);
  const chooser = page.waitForEvent('filechooser');
  await menu(page, 'File', 'Open Project...');
  await (await chooser).setFiles(projectPath);
  await pause(page, 4000);
  await shot(page, '16b-reopened');
  await exportPng(page, pngPath.replace('.png', ' (reopened).png'));
  const b = await compositeHash(page);
  return { a, b };
}

/** Where two composite reads differ: count, max channel delta and the box (canvas px). */
export async function grabComposite(page: Page): Promise<{ w: number; h: number; px: number[] }> {
  return page.evaluate(async () => {
    const fn = (window as unknown as Record<string, unknown>).__readCompositedPixels as () => Promise<{ width: number; height: number; pixels: ArrayLike<number> }>;
    const r = await fn();
    return { w: r.width, h: r.height, px: Array.from(r.pixels) };
  });
}

export function diffBox(a: { w: number; h: number; px: number[] }, b: { w: number; h: number; px: number[] }): string {
  let n = 0, mx = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let i = 0; i < a.px.length; i++) {
    const d = Math.abs(a.px[i]! - b.px[i]!);
    if (!d) continue;
    n++; mx = Math.max(mx, d);
    const p = i >> 2, x = p % a.w, y = a.h - 1 - Math.floor(p / a.w);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return n ? `${n} bytes, max ${mx}, box ${x0},${y0}-${x1},${y1}` : 'identical';
}
