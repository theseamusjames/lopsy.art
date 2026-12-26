import type { Page } from '@playwright/test';

import { copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, layerOpacity, toolOption, polyline, nudge,
  pressKey, setFont, clickDoc, contentBounds, centerContentOn, effect, openEffects, docToScreen,
  ellipseSelect, moveBy, dragDoc, brushSettings, closeBrushSettings, rectSelect, rotateSelection,
  lassoSelect, selectAlpha, type Pt,
} from './composition-cake-layers.steps.ts';

// Palette: warm concrete card, ink black planes, vermilion construction
// lines, and the cake's own sweet colours (frosting pink, sponge ochre, cocoa).
export const CONCRETE = '#D9D4CA';
export const CONCRETE_DK = '#A39D92';
export const CREAM = '#F4EEE2';
export const INK = '#16151A';
export const VERMILION = '#F2421B';
export const PINK = '#F6A9C6';
export const PINK_DK = '#E2789F';
export const OCHRE = '#E9B248';
export const OCHRE_DK = '#C98C2A';
export const COCOA = '#4B2A1F';
export const COCOA_LT = '#80492F';
export const FLAME = '#FFE35C';
export const FLAME_OUT = '#FF7A1A';

// ---------------------------------------------------------------------------
// 1. Card ground
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.CL_URL ?? '/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, CONCRETE);
  await fill(page);
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Concrete Wash');
  await setGradient(page, 'linear', [{ pos: 0, hex: CREAM }, { pos: 1, hex: CONCRETE_DK }]);
  await gradientDrag(page, { x: 200, y: 0 }, { x: 1050, y: DOC_H });
  await layerOpacity(page, 70);
  await shot(page, '01-concrete-wash');
}

// ---------------------------------------------------------------------------
// 2. Cast-concrete grain: mono noise, embossed, on Overlay
// ---------------------------------------------------------------------------

export async function s02(page: Page): Promise<void> {
  await newLayer(page, 'Concrete Grain');
  await setFg(page, '#808080');
  await fill(page);
  await filter(page, 'Add Noise...', { Amount: 40 }, ['Mono', 'Gaussian']);
  await shot(page, '02a-noise');
  await filter(page, 'Gaussian Blur...', { Radius: 1 });
  await filter(page, 'Emboss...', { Angle: 120, Strength: 70 });
  await shot(page, '02b-emboss');
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 100);
  // Aggregate: coarse noise thresholded into dark specks, multiplied in lightly.
  await newLayer(page, 'Aggregate');
  await setFg(page, '#808080');
  await fill(page);
  await filter(page, 'Add Noise...', { Amount: 100 }, ['Mono', 'Gaussian']);
  await filter(page, 'Threshold...', { Level: 40 });
  await shot(page, '02c-aggregate');
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 22);
  await shot(page, '02-concrete-grain');
}

// ---------------------------------------------------------------------------
// 3. The fault plane: an ink slab, skewed, tilted, then cracked apart
// ---------------------------------------------------------------------------

export async function transformMode(page: Page, mode: 'Free' | 'Skew' | 'Distort' | 'Perspective'): Promise<void> {
  await page.locator(`[aria-label="Transform mode: ${mode}"]`).click();
  await pause(page, 200);
}

/** Drag a transform handle (document coords) by (dx, dy). */
export async function dragHandle(page: Page, at: Pt, dx: number, dy: number, shotName?: string): Promise<void> {
  const s0 = await docToScreen(page, at.x, at.y);
  await page.mouse.move(s0.x, s0.y);
  await pause(page, 150);
  await page.mouse.down();
  const s1 = await docToScreen(page, at.x + dx, at.y + dy);
  await page.mouse.move(s1.x, s1.y, { steps: 10 });
  if (shotName) await shot(page, shotName);
  await page.mouse.up();
  await pause(page, 400);
}

export async function s03(page: Page): Promise<void> {
  await newLayer(page, 'Fault Plane');
  await setFg(page, INK);
  await rectSelect(page, 140, 1080, 1110, 270);
  await fill(page);
  await tool(page, 'move');
  await shot(page, '03a-ink-slab-selected');
  await transformMode(page, 'Skew');
  await dragHandle(page, { x: 695, y: 1080 }, 240, 0, '03b-skewing');
  await shot(page, '03c-skewed');
  await transformMode(page, 'Free');
  await shot(page, '03d-free-after-skew');
}

export async function s03b(page: Page): Promise<void> {
  await rotateSelection(page, { x0: 140, y0: 1080, x1: 1249, y1: 1349 }, -11, '03e-rotating');
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '03f-plane-tilted');
  // Crack the slab: a hard eraser line straight through it.
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 16);
  await clickDoc(page, 610, 960);
  await polyline(page, [{ x: 610, y: 960 }, { x: 700, y: 1420 }]);
  await shot(page, '03g-cracked');
  // Lasso the right-hand piece and shove it down and outward.
  // Trace down the middle of the crack so the whole right piece comes away.
  await lassoSelect(page, [{ x: 598, y: 900 }, { x: 1250, y: 760 }, { x: 1250, y: 1500 }, { x: 716, y: 1500 }]);
  await shot(page, '03h-right-shard-selected');
  await moveBy(page, { x: 1000, y: 1120 }, 36, 44);
  await shot(page, '03i-shard-moved');
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '03-fault-plane');
}

// ---------------------------------------------------------------------------
// 4. Halftone field: a gradient screened into dots, tinted vermilion
// ---------------------------------------------------------------------------

export async function s04(page: Page): Promise<void> {
  await selectLayer(page, 'Concrete Grain');
  await newLayer(page, 'Dot Field');
  await rectSelect(page, 360, 0, 890, 1100);
  await setGradient(page, 'radial', [{ pos: 0, hex: '#000000' }, { pos: 1, hex: '#FFFFFF' }]);
  await gradientDrag(page, { x: 1250, y: 0 }, { x: 1250, y: 960 });
  await shot(page, '04a-dot-gradient');
  await deselect(page);
  await filter(page, 'Halftone...', { 'Dot Size': 22, Angle: 45, Softness: 0.4 });
  await shot(page, '04b-halftone');
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: VERMILION.toLowerCase() });
  await blendMode(page, 'multiply');
  await shot(page, '04c-dot-overlay');
  await closeEffects(page);
  await shot(page, '04-dot-field');
}

// ---------------------------------------------------------------------------
// 5. The exploded cake: six slabs, each knocked off its axis
// ---------------------------------------------------------------------------

export async function shapeColor(page: Page, label: string, hex: string): Promise<void> {
  const add = page.locator(`role=toolbar >> [aria-label="Add ${label.toLowerCase()}"]`);
  if (await add.isVisible().catch(() => false)) await add.click();
  else await page.locator(`[aria-label^="${label}:"]`).first().click();
  const hexInput = page.locator('[aria-label="Hex color"]').last();
  await hexInput.waitFor({ state: 'visible' });
  await hexInput.fill(hex.replace('#', ''));
  await hexInput.press('Enter');
  await page.keyboard.press('Escape');
  await pause(page, 150);
}

export async function removeShapeStroke(page: Page): Promise<void> {
  const sw = page.locator('[aria-label^="Stroke color:"]');
  if (!(await sw.isVisible().catch(() => false))) return;
  await sw.click();
  await page.getByRole('button', { name: 'Remove stroke' }).click();
  await pause(page, 150);
}

export interface Box { x: number; y: number; w: number; h: number }

/** A Shape-tool rectangle, dragged from its centre out to a corner. */
export async function shapeRect(page: Page, b: Box, hex: string): Promise<void> {
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('rectangle');
  await shapeColor(page, 'Fill color', hex);
  await removeShapeStroke(page);
  await dragDoc(page, [{ x: b.x + b.w / 2, y: b.y + b.h / 2 }, { x: b.x + b.w, y: b.y + b.h }], { steps: 8 });
}

export function bb(b: Box): { x0: number; y0: number; x1: number; y1: number } {
  return { x0: b.x, y0: b.y, x1: b.x + b.w - 1, y1: b.y + b.h - 1 };
}

export const SPONGE1: Box = { x: 380, y: 880, w: 640, h: 130 };
export const JAM: Box = { x: 350, y: 815, w: 600, h: 38 };
export const COCOA_SLAB: Box = { x: 400, y: 650, w: 600, h: 135 };
export const FROSTING: Box = { x: 430, y: 588, w: 590, h: 36 };
export const SPONGE2: Box = { x: 395, y: 440, w: 610, h: 122 };
export const ICING: Box = { x: 380, y: 372, w: 650, h: 46 };

export async function s05(page: Page): Promise<void> {
  await selectLayer(page, 'Fault Plane');
  // Bottom sponge: a Shape rectangle, then a +6° turn.
  await newLayer(page, 'Sponge Base');
  await shapeRect(page, SPONGE1, OCHRE);
  await shot(page, '05a-sponge-base');
  await selectAlpha(page, 'Sponge Base');
  await filter(page, 'Add Noise...', { Amount: 22 }, ['Mono']);
  await rotateSelection(page, bb(SPONGE1), 6, '05b-sponge-rotating');
  await pressKey(page, 'Enter');
  await deselect(page);
  // Jam: a thin pink strip, slid left and tipped the other way.
  await newLayer(page, 'Jam');
  await shapeRect(page, JAM, PINK_DK);
  await selectAlpha(page, 'Jam');
  await rotateSelection(page, bb(JAM), -3);
  await pressKey(page, 'Enter');
  await deselect(page);
  await jamWave(page);
  await shot(page, '05c-jam');
}

/** Mesh Warp the jam into a ribbon: alternate interior columns up and down. */
async function jamWave(page: Page): Promise<void> {
  const b = (await contentBounds(page, 'Jam'))!;
  const box = { x: b.x0 - 10, y: b.y0 - 50, w: b.x1 - b.x0 + 21, h: b.y1 - b.y0 + 101 };
  await rectSelect(page, box.x, box.y, box.w, box.h);
  await tool(page, 'move');
  await page.locator('[aria-label="Activate mesh warp"]').click();
  await pause(page, 300);
  await page.locator('[aria-label="Grid size"]').selectOption('6');
  await page.getByRole('group', { name: 'Mesh warp controls' }).getByText('Preview').click();
  await pause(page, 300);
  await shot(page, '05b2-mesh-grid');
  const n = 6;
  for (let i = 1; i < n - 1; i++) {
    for (let j = 1; j < n - 1; j++) {
      const at = { x: box.x + (box.w * i) / (n - 1), y: box.y + (box.h * j) / (n - 1) };
      await dragHandle(page, at, 0, i % 2 === 1 ? -16 : 16);
    }
  }
  await shot(page, '05b3-mesh-warped');
  await page.getByRole('group', { name: 'Mesh warp controls' }).getByRole('button', { name: 'Apply' }).click();
  await pause(page, 500);
  await deselect(page);
}

export async function s05b(page: Page): Promise<void> {
  // Cocoa: a marquee filled with a linear gradient, then skewed.
  await newLayer(page, 'Cocoa');
  await rectSelect(page, COCOA_SLAB.x, COCOA_SLAB.y, COCOA_SLAB.w, COCOA_SLAB.h);
  await setGradient(page, 'linear', [{ pos: 0, hex: COCOA_LT }, { pos: 1, hex: COCOA }]);
  await gradientDrag(page, { x: COCOA_SLAB.x, y: COCOA_SLAB.y }, { x: COCOA_SLAB.x + 200, y: COCOA_SLAB.y + COCOA_SLAB.h });
  await tool(page, 'move');
  await transformMode(page, 'Skew');
  await dragHandle(page, { x: COCOA_SLAB.x + COCOA_SLAB.w / 2, y: COCOA_SLAB.y }, -90, 0, '05d-cocoa-skewing');
  await transformMode(page, 'Free');
  await pressKey(page, 'Enter');
  await deselect(page);
  // Frosting strip.
  await newLayer(page, 'Frosting');
  await shapeRect(page, FROSTING, PINK);
  await selectAlpha(page, 'Frosting');
  await rotateSelection(page, bb(FROSTING), 4);
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '05e-frosting');
}

export async function s05c(page: Page): Promise<void> {
  // Top sponge in perspective: the far edge pinched in.
  await newLayer(page, 'Sponge Top');
  await shapeRect(page, SPONGE2, OCHRE);
  await selectAlpha(page, 'Sponge Top');
  await filter(page, 'Add Noise...', { Amount: 22 }, ['Mono']);
  await tool(page, 'move');
  await transformMode(page, 'Perspective');
  await dragHandle(page, { x: SPONGE2.x, y: SPONGE2.y }, 70, 0, '05f-perspective');
  await transformMode(page, 'Free');
  await pressKey(page, 'Enter');
  await deselect(page);
  // Icing cap, tipped back.
  await newLayer(page, 'Icing');
  await shapeRect(page, ICING, PINK);
  await selectAlpha(page, 'Icing');
  await rotateSelection(page, bb(ICING), -5);
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '05-cake-slabs');
}

// ---------------------------------------------------------------------------
// 6. Thickness: hard drop shadows read as each slab's side face
// ---------------------------------------------------------------------------

async function pasteEffectsTo(page: Page, names: string[]): Promise<void> {
  for (const n of names) {
    await selectLayer(page, n);
    await openEffects(page);
    await page.getByRole('button', { name: 'Paste effects' }).click();
    await pause(page, 150);
  }
}

async function setShadowColor(page: Page, name: string, hex: string): Promise<void> {
  await selectLayer(page, name);
  await effect(page, 'Drop Shadow', {}, { label: 'Shadow color', hex: hex.toLowerCase() });
}

export async function s06(page: Page): Promise<void> {
  await selectLayer(page, 'Sponge Base');
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 26, Blur: 0, Spread: 0, Opacity: 100 }, { label: 'Shadow color', hex: OCHRE_DK.toLowerCase() });
  await shot(page, '06a-sponge-thickness');
  await page.getByRole('button', { name: 'Copy effects' }).click();
  await pasteEffectsTo(page, ['Sponge Top', 'Cocoa', 'Jam', 'Frosting', 'Icing']);
  await setShadowColor(page, 'Cocoa', '#2A140C');
  for (const n of ['Jam', 'Frosting', 'Icing']) {
    await selectLayer(page, n);
    await effect(page, 'Drop Shadow', { 'Offset Y': 12 }, { label: 'Shadow color', hex: '#b8496f' });
  }
  await closeEffects(page);
  await shot(page, '06-slab-thickness');
}

// ---------------------------------------------------------------------------
// 7. Icing drips: round brush strokes pulled down off the cap
// ---------------------------------------------------------------------------

function icingBottom(x: number): number {
  const cx = ICING.x + ICING.w / 2, cy = ICING.y + ICING.h / 2;
  return cy + ICING.h / 2 - (x - cx) * Math.tan((5 * Math.PI) / 180);
}

export const DRIPS: Array<{ x: number; len: number }> = [
  { x: 430, len: 58 }, { x: 505, len: 96 }, { x: 590, len: 40 }, { x: 670, len: 120 }, { x: 790, len: 70 }, { x: 880, len: 104 }, { x: 975, len: 48 },
];

export async function s07(page: Page): Promise<void> {
  await selectLayer(page, 'Icing');
  await tool(page, 'brush');
  await brushSettings(page, { Size: 22, Hardness: 100, Spacing: 5, Opacity: 100 });
  await closeBrushSettings(page);
  await setFg(page, PINK);
  for (const d of DRIPS) {
    const y0 = icingBottom(d.x) - 6;
    await dragDoc(page, [{ x: d.x, y: y0 }, { x: d.x, y: y0 + d.len / 2 }, { x: d.x, y: y0 + d.len }], { steps: 6 });
  }
  // A fatter bead at the foot of each drip.
  await toolOption(page, 'Size', 30);
  for (const d of DRIPS) await clickDoc(page, d.x, icingBottom(d.x) - 6 + d.len);
  await shot(page, '07-icing-drips');
}

// ---------------------------------------------------------------------------
// 8. Candles: one drawn, the rest copy-pasted, each set at its own angle
// ---------------------------------------------------------------------------

function icingTop(x: number): number {
  const cx = ICING.x + ICING.w / 2, cy = ICING.y + ICING.h / 2;
  return cy - ICING.h / 2 - (x - cx) * Math.tan((5 * Math.PI) / 180);
}

export const CANDLE_W = 26;
export const CANDLE_H = 190;
export const CANDLES: Array<{ x: number; deg: number }> = [
  { x: 505, deg: -14 }, { x: 605, deg: 7 }, { x: 705, deg: -3 }, { x: 805, deg: 17 }, { x: 905, deg: -9 },
];

export function candleBox(x: number): Box {
  const bottom = Math.round(icingTop(x) + 16);
  return { x: x - CANDLE_W / 2, y: bottom - CANDLE_H, w: CANDLE_W, h: CANDLE_H };
}

/** Where the wick ends up once a candle is turned about its centre. */
export function wick(x: number, deg: number): Pt {
  const b = candleBox(x);
  const cy = b.y + b.h / 2;
  const a = (deg * Math.PI) / 180;
  return { x: x + (CANDLE_H / 2) * Math.sin(a), y: cy - (CANDLE_H / 2) * Math.cos(a) };
}

export async function s08(page: Page): Promise<void> {
  await selectLayer(page, 'Sponge Top');
  await newLayer(page, 'Candle 1');
  const first = CANDLES[0]!;
  const b0 = candleBox(first.x);
  await setFg(page, INK);
  await rectSelect(page, b0.x, b0.y, b0.w, b0.h);
  await fill(page);
  await deselect(page);
  // Two cream bands near the top, Shift-clicked with the pencil.
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 5);
  await setFg(page, CREAM);
  for (const dy of [22, 34]) await polyline(page, [{ x: b0.x + 3, y: b0.y + dy }, { x: b0.x + b0.w - 4, y: b0.y + dy }]);
  await shot(page, '08a-first-candle');
  for (let i = 1; i < CANDLES.length; i++) {
    const c = CANDLES[i]!;
    const b = candleBox(c.x);
    await selectLayer(page, 'Candle 1');
    await rectSelect(page, b0.x - 4, b0.y - 4, b0.w + 8, b0.h + 8);
    await pressKey(page, 'Control+c');
    await pressKey(page, 'Control+v');
    await pause(page, 400);
    if (i === 1) await shot(page, '08b-candle-pasted');
    await moveBy(page, { x: first.x, y: b0.y + b0.h / 2 }, c.x - first.x, b.y - b0.y);
    await rotateSelection(page, { x0: b.x - 4, y0: b.y - 4, x1: b.x + b.w + 3, y1: b.y + b.h + 3 }, c.deg, i === 3 ? '08c-candle-rotating' : undefined);
    await pressKey(page, 'Enter');
    await deselect(page);
    await renameActive(page, `Candle ${i + 1}`);
  }
  await selectLayer(page, 'Candle 1');
  await rectSelect(page, b0.x - 4, b0.y - 4, b0.w + 8, b0.h + 8);
  await rotateSelection(page, { x0: b0.x - 4, y0: b0.y - 4, x1: b0.x + b0.w + 3, y1: b0.y + b0.h + 3 }, first.deg);
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '08-candles');
}

// ---------------------------------------------------------------------------
// 9. Flames: upright ellipses at each wick, bloomed
// ---------------------------------------------------------------------------

export async function s09(page: Page): Promise<void> {
  await selectLayer(page, 'Icing');
  await newLayer(page, 'Flames');
  for (const c of CANDLES) {
    const w = wick(c.x, c.deg);
    await setFg(page, FLAME_OUT);
    await ellipseSelect(page, w.x, w.y - 30, 15, 30);
    await fill(page);
    await setFg(page, FLAME);
    await ellipseSelect(page, w.x, w.y - 22, 8, 17);
    await fill(page);
  }
  await deselect(page);
  await shot(page, '09a-flames');
  await effect(page, 'Outer Glow', { Size: 22, Spread: 10, Opacity: 70 }, { label: 'Glow color', hex: '#ff9a2e' });
  await closeEffects(page);
  await shot(page, '09-flames-glow');
}
export async function activeName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string; layers: Array<{ id: string; name: string }> } };
    };
    const s = store.getState();
    return s.document.layers.find((l) => l.id === s.document.activeLayerId)?.name ?? '';
  });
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

export interface TextOpts {
  lines: string[]; font: string; weight?: string; size: number; hex: string; at: Pt;
  align: 'left' | 'center' | 'right'; name: string; lineHeight?: number; tracking?: number; italic?: boolean;
}

/** Type point text (Enter between lines) and commit it with Tab. */
interface LayerInfo { id: string; name: string; type: string; parentId?: string | null }

/** If a text layer is active, step down to the nearest raster layer so new type settings don't restyle it. */
async function leaveTextLayer(page: Page): Promise<void> {
  const target = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { activeLayerId: string; layerOrder: string[]; layers: LayerInfo[] } };
    };
    const d = store.getState().document;
    const byId = new Map(d.layers.map((l) => [l.id, l]));
    const active = byId.get(d.activeLayerId);
    if (!active || active.type !== 'text') return null;
    const i = d.layerOrder.indexOf(active.id);
    for (let j = i - 1; j >= 0; j--) {
      const l = byId.get(d.layerOrder[j]!);
      if (l && l.type === 'raster' && (l.parentId ?? null) === (active.parentId ?? null)) return l.name;
    }
    return null;
  });
  if (target) await selectLayer(page, target);
}

async function fontStyle(page: Page, italic: boolean): Promise<void> {
  const sel = page.locator('role=toolbar >> [aria-label="Font style"]');
  if (await sel.count()) await sel.selectOption(italic ? 'italic' : 'normal');
}

export async function blockText(page: Page, o: TextOpts): Promise<void> {
  await leaveTextLayer(page);
  await tool(page, 'text');
  await setFont(page, o.font);
  await fontStyle(page, !!o.italic);
  if (o.weight) await page.locator('role=toolbar >> [aria-label="Font weight"]').selectOption(o.weight);
  await toolOption(page, 'Size', o.size);
  await textAlign(page, o.align);
  await setFg(page, o.hex);
  await clickDoc(page, o.at.x, o.at.y);
  for (let i = 0; i < o.lines.length; i++) {
    if (i > 0) await page.keyboard.press('Enter');
    await page.keyboard.type(o.lines[i]!, { delay: 20 });
  }
  await pause(page, 400);
  await page.keyboard.press('Tab');
  await pause(page, 600);
  if (o.lineHeight) await textPanelSetting(page, 'Line height', o.lineHeight);
  if (o.tracking !== undefined) await textPanelSetting(page, 'Letter spacing', o.tracking);
  if ((await activeName(page)) !== o.name) await renameActive(page, o.name);
}

// ---------------------------------------------------------------------------
// 10. HAPPY: cream type laid along the fault plane, then split on the crack
// ---------------------------------------------------------------------------

export const PLANE_TILT = -11;

export async function s10(page: Page): Promise<void> {
  await selectLayer(page, 'Fault Plane');
  await blockText(page, { lines: ['HAPPY'], font: 'Archivo Black', size: 212, hex: CREAM, at: { x: 760, y: 1080 }, align: 'center', name: 'Happy', tracking: 6 });
  await shot(page, '10a-happy-typed');
  const b = (await contentBounds(page, 'Happy'))!;
  await tool(page, 'move');
  await shot(page, '10b-happy-handles');
  return void b;
}

export async function s10b(page: Page): Promise<void> {
  await selectLayer(page, 'Happy');
  await tool(page, 'move');
  // Turn the live text by its own box's corner handle.
  const box = await handleBox(page);
  await rotateSelection(page, box, PLANE_TILT, '10c-happy-rotating');
  await pressKey(page, 'Enter');
  await shot(page, '10d-happy-rotated');
  await centerContentOn(page, 'Happy', 772, 1220);
  // Slide the word along the slab until the crack falls in a gap between letters.
  const dx = await bestCrackShift(page);
  await nudge(page, dx, Math.round(dx * Math.tan((PLANE_TILT * Math.PI) / 180)));
  await shot(page, '10e-happy-seated');
}

/**
 * The transform box the canvas is showing, in document space: found from the
 * blue (#00aaff) handle outline in a screenshot of the canvas.
 */
export async function handleBox(page: Page): Promise<{ x0: number; y0: number; x1: number; y1: number }> {
  await pause(page, 200);
  const el = page.locator('[data-testid="canvas-container"]');
  const r = (await el.boundingBox())!;
  const png = (await el.screenshot()).toString('base64');
  const zz = await (await import('./composition-cake-layers.steps.ts')).zoom(page);
  const o = await docToScreen(page, 0, 0);
  const lim = { x0: o.x - r.x - 60 * zz, y0: o.y - r.y - 60 * zz, x1: o.x - r.x + (DOC_W + 60) * zz, y1: o.y - r.y + (DOC_H + 60) * zz };
  const sb = await page.evaluate(async ({ b64, lim }) => {
    const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
    const bmp = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height).data;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let y = Math.max(0, Math.floor(lim.y0)); y < Math.min(bmp.height, lim.y1); y++) for (let x = Math.max(0, Math.floor(lim.x0)); x < Math.min(bmp.width, lim.x1); x++) {
      const i = (y * bmp.width + x) * 4;
      if (d[i]! < 60 && d[i + 1]! > 140 && d[i + 1]! < 200 && d[i + 2]! > 220) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    return { x0, y0, x1, y1 };
  }, { b64: png, lim });
  // The outline's extremes are the rotation circles, 21 document px outside the box corners.
  const toDoc = (sx: number, sy: number): Pt => ({ x: (sx + r.x - o.x) / zz, y: (sy + r.y - o.y) / zz });
  const a = toDoc(sb.x0, sb.y0), b = toDoc(sb.x1, sb.y1);
  return { x0: Math.round(a.x + 21), y0: Math.round(a.y + 21), x1: Math.round(b.x - 21), y1: Math.round(b.y - 21) };
}

/** The horizontal shift (−60…60) that leaves the fewest HAPPY pixels inside the crack. */
async function bestCrackShift(page: Page): Promise<number> {
  const id = await (await import('./composition-cake-layers.steps.ts')).layerIdByName(page, 'Happy');
  return page.evaluate(async ({ id, crack }) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; x: number; y: number }> } };
    };
    const l = store.getState().document.layers.find((x) => x.id === id)!;
    const fn = (window as unknown as Record<string, unknown>).__readLayerPixels as (id: string) => Promise<{ width: number; height: number; pixels: number[] }>;
    const r = await fn(id);
    const [a, b] = crack;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const pts: Array<[number, number]> = [];
    for (let y = 0; y < r.height; y += 2) for (let x = 0; x < r.width; x += 2) {
      if (r.pixels[(y * r.width + x) * 4 + 3]! > 128) pts.push([x + l.x, y + l.y]);
    }
    let best = 0, bestN = Infinity;
    for (let dx = -60; dx <= 60; dx += 2) {
      const dy = dx * Math.tan((-11 * Math.PI) / 180);
      let n = 0;
      for (const [px, py] of pts) {
        const d = Math.abs((b.x - a.x) * (a.y - (py + dy)) - (a.x - (px + dx)) * (b.y - a.y)) / len;
        if (d < 18) n++;
      }
      if (n < bestN || (n === bestN && Math.abs(dx) < Math.abs(best))) { bestN = n; best = dx; }
    }
    return best;
  }, { id, crack: CRACK });
}

export const CRACK: [Pt, Pt] = [{ x: 610, y: 960 }, { x: 700, y: 1420 }];
export const SHARD_LASSO: Pt[] = [{ x: 598, y: 900 }, { x: 1250, y: 760 }, { x: 1250, y: 1500 }, { x: 716, y: 1500 }];

export async function s10c(page: Page): Promise<void> {
  // Bake the type so it can break with the slab.
  await selectLayer(page, 'Happy');
  await tool(page, 'text');
  await page.getByRole('button', { name: 'Rasterize Layer' }).click();
  await pause(page, 500);
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 16);
  await clickDoc(page, CRACK[0].x, CRACK[0].y);
  await polyline(page, CRACK);
  await lassoSelect(page, SHARD_LASSO);
  await shot(page, '10f-happy-split-selected');
  await moveBy(page, { x: 950, y: 1180 }, 36, 44);
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '10-happy-split');
}

// ---------------------------------------------------------------------------
// 11. BIRTHDAY: ink type under the slab, sliced and slipped (Weingart shift)
// ---------------------------------------------------------------------------

export async function s11(page: Page): Promise<unknown> {
  await selectLayer(page, 'Happy');
  await blockText(page, { lines: ['BIRTHDAY'], font: 'Archivo Black', size: 190, hex: INK, at: { x: 52, y: 1412 }, align: 'left', name: 'Birthday', tracking: 6 });
  await shot(page, '11a-birthday');
  const b = (await contentBounds(page, 'Birthday'))!;
  // Counter-tilt against the slab.
  await tool(page, 'move');
  await shot(page, '11b-birthday-handles');
  return b;
}

export async function s11b(page: Page): Promise<unknown> {
  await selectLayer(page, 'Birthday');
  await tool(page, 'text');
  await page.getByRole('button', { name: 'Rasterize Layer' }).click();
  await pause(page, 500);
  const b = (await contentBounds(page, 'Birthday'))!;
  // One clean band through the middle of the caps, slipped right with Shift+arrow.
  const cap = b.y1 - b.y0;
  const top = Math.round(b.y0 + cap * 0.36);
  const h = Math.round(cap * 0.3);
  await rectSelect(page, 0, top, DOC_W, h);
  await tool(page, 'move');
  await shot(page, '11d-slice-selected');
  await nudge(page, 40, 0);
  await shot(page, '11e-slice-moved');
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '11-birthday-sliced');
  return { b, top, h };
}

export const LABEL_X = 1061;
export const LABEL_W = 125;
export const LABEL_H = 34;
export const SLAB_LABELS: Array<{ layer: string; text: string }> = [
  { layer: 'Icing', text: '01 ICING' }, { layer: 'Sponge Top', text: '02 SPONGE' }, { layer: 'Frosting', text: '03 CREAM' },
  { layer: 'Cocoa', text: '04 COCOA' }, { layer: 'Jam', text: '05 JAM' }, { layer: 'Sponge Base', text: '06 SPONGE' },
];

/** Rightmost opaque pixel of a layer on document row y. */
export async function rowEnd(page: Page, name: string, y: number): Promise<number> {
  const id = await (await import('./composition-cake-layers.steps.ts')).layerIdByName(page, name);
  return page.evaluate(async ({ id, y }) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; x: number; y: number }> } };
    };
    const l = store.getState().document.layers.find((x) => x.id === id)!;
    const fn = (window as unknown as Record<string, unknown>).__readLayerPixels as (id: string) => Promise<{ width: number; height: number; pixels: number[] }>;
    const r = await fn(id);
    const ly = y - l.y;
    for (let x = r.width - 1; x >= 0; x--) if (r.pixels[(ly * r.width + x) * 4 + 3]! > 128) return x + l.x;
    return -1;
  }, { id, y });
}

export const LABEL_ROWS = [388, 501, 606, 717, 834, 945];

export async function s12(page: Page): Promise<unknown> {
  const ends: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < SLAB_LABELS.length; i++) {
    const y = LABEL_ROWS[i]!;
    ends.push({ x: await rowEnd(page, SLAB_LABELS[i]!.layer, y), y });
  }
  await selectLayer(page, 'Flames');
  await newLayer(page, 'Label Blocks');
  await setFg(page, INK);
  for (const e of ends) {
    await rectSelect(page, LABEL_X, e.y - LABEL_H / 2, LABEL_W, LABEL_H);
    await fill(page);
  }
  await deselect(page);
  await shot(page, '12a-label-blocks');
  await newLayer(page, 'Leaders');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, INK);
  for (const e of ends) await polyline(page, [{ x: e.x - 3, y: e.y }, { x: LABEL_X - 2, y: e.y }]);
  // A dot where each leader meets its slab.
  await toolOption(page, 'Size', 9);
  for (const e of ends) await clickDoc(page, e.x - 3, e.y);
  await shot(page, '12b-leaders');
  for (let i = 0; i < SLAB_LABELS.length; i++) {
    const e = ends[i]!;
    const name = `Label ${SLAB_LABELS[i]!.text.slice(0, 2)}`;
    await blockText(page, { lines: [SLAB_LABELS[i]!.text], font: 'Space Mono', weight: '700', size: 18, hex: CREAM, at: { x: LABEL_X + LABEL_W / 2, y: e.y - 14 }, align: 'center', name, tracking: 0 });
  }
  await shot(page, '12-labels');
  return ends;
}

// ---------------------------------------------------------------------------
// 13. Left column: a tall vertical title and the figure caption
// ---------------------------------------------------------------------------

export async function s13(page: Page): Promise<unknown> {
  await selectLayer(page, 'Concrete Grain');
  await selectLayer(page, 'Dot Field');
  await blockText(page, { lines: ['CAKE LAYERS'], font: 'Six Caps', size: 280, hex: VERMILION, at: { x: 64, y: 300 }, align: 'left', name: 'Cake Layers Title', tracking: 0 });
  await shot(page, '13a-title-typed');
  await tool(page, 'move');
  await page.getByRole('button', { name: 'Rotate 90° CCW' }).click();
  await pause(page, 600);
  await shot(page, '13b-title-rotated');
  const t = await centerContentOn(page, 'Cake Layers Title', 182, 600);
  await shot(page, '13c-title-placed');
  await blockText(page, { lines: ['FIG. 40 — EXPLODED VIEW', 'ONE (1) BIRTHDAY CAKE', 'SCALE 1:1 · SERVES ALL'], font: 'Space Mono', weight: '700', size: 19, hex: INK, at: { x: 64, y: 58 }, align: 'left', name: 'Caption', lineHeight: 1.45, tracking: 0 });
  await shot(page, '13-left-column');
  return { t, cap: await contentBounds(page, 'Caption') };
}

// ---------------------------------------------------------------------------
// 14. Construction geometry: a tilted axis, a compass circle, a crosshair
// ---------------------------------------------------------------------------

export const AXIS: [Pt, Pt] = [{ x: 742, y: 70 }, { x: 657, y: 1040 }];
export const CAKE_C: Pt = { x: 700, y: 640 };

async function removeShapeFill(page: Page): Promise<void> {
  const sw = page.locator('[aria-label^="Fill color:"]');
  if (!(await sw.isVisible().catch(() => false))) return;
  await sw.click();
  await page.getByRole('button', { name: 'Remove fill' }).click();
  await pause(page, 150);
}

export async function s14(page: Page): Promise<void> {
  await selectLayer(page, 'Label 01');
  await newLayer(page, 'Construction');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, VERMILION);
  await polyline(page, AXIS);
  // Tick marks across the axis every slab.
  for (const y of LABEL_ROWS) {
    const t = (y - AXIS[0].y) / (AXIS[1].y - AXIS[0].y);
    const x = AXIS[0].x + t * (AXIS[1].x - AXIS[0].x);
    await polyline(page, [{ x: x - 14, y: y - 1 }, { x: x + 14, y: y + 1 }]);
  }
  await shot(page, '14a-axis');
  // The compass circle: a Shape-tool ellipse, stroke only, from the centre.
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('ellipse');
  await removeShapeFill(page);
  await shapeColor(page, 'Stroke color', VERMILION);
  await toolOption(page, 'Width', 3);
  await dragDoc(page, [CAKE_C, { x: CAKE_C.x + 345, y: CAKE_C.y + 345 }], { steps: 8, modifiers: ['Meta'] });
  await toolOption(page, 'Width', 2);
  await dragDoc(page, [CAKE_C, { x: CAKE_C.x + 22, y: CAKE_C.y + 22 }], { steps: 6, modifiers: ['Meta'] });
  await shot(page, '14b-compass');
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await shot(page, '14-construction');
}

// ---------------------------------------------------------------------------
// 15. A Difference bar that inverts whatever it crosses
// ---------------------------------------------------------------------------

export const BAR: Box = { x: 250, y: 1360, w: 440, h: 62 };
// Close to the card's own tone: Difference turns it near-black on the card and cream on ink.
export const BAR_TONE = '#E2DCD1';

export async function download(page: Page, top: string, item: string, path: string): Promise<void> {
  const dir = process.env.VC_DL_DIR;
  if (!dir) {
    const dl = page.waitForEvent('download', { timeout: 120000 });
    await menu(page, top, item);
    const d = await dl;
    await d.saveAs(path);
    return;
  }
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

export async function compositeHash(page: Page, tag: string): Promise<string> {
  const p = join(process.env.CL_HASH_DIR ?? tmpdir(), `cake-layers-hash-${tag}.png`);
  await download(page, 'File', 'Quick Export PNG', p);
  return createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16);
}

export async function hasLayer(page: Page, name: string): Promise<boolean> {
  return page.evaluate((n) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { document: { layers: Array<{ name: string }> } } };
    return store.getState().document.layers.some((l) => l.name === n);
  }, name);
}

export async function undoDepth(page: Page): Promise<number> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { undoStack: unknown[] } };
    return store.getState().undoStack.length;
  });
}

export async function s15(page: Page): Promise<unknown> {
  await selectLayer(page, 'Construction');
  const before = await compositeHash(page, 'bar-before');
  const d0 = await undoDepth(page);
  await newLayer(page, 'Difference Bar');
  await shapeRect(page, BAR, BAR_TONE);
  await shot(page, '15a-bar');
  await blendMode(page, 'difference');
  await closeEffects(page);
  await selectAlpha(page, 'Difference Bar');
  await rotateSelection(page, bb(BAR), -62, '15b-bar-rotating');
  await pressKey(page, 'Enter');
  await deselect(page);
  await shot(page, '15c-difference-bar');
  const after = await compositeHash(page, 'bar-after');
  // Undo every step back to before the bar, check, then redo them all.
  // History is capped at 50 entries, so count the undos it takes for the bar layer to go.
  void d0;
  let steps = 0;
  while (await hasLayer(page, 'Difference Bar')) {
    await pressKey(page, 'Control+z');
    steps++;
    if (steps > 12) throw new Error('bar never undone');
  }
  await shot(page, '15d-bar-undone');
  const undone = await compositeHash(page, 'bar-undone');
  for (let i = 0; i < steps; i++) await pressKey(page, 'Control+Shift+z');
  await shot(page, '15-difference-bar');
  const redone = await compositeHash(page, 'bar-redone');
  return { steps, before, after, undone, redone, undoOk: undone === before, redoOk: redone === after };
}

export async function s16(page: Page): Promise<unknown> {
  await selectLayer(page, 'Difference Bar');
  await blockText(page, { lines: ['FOR JUNE — FORTY LAYERS DEEP · 27.12.2026'], font: 'Space Mono', weight: '700', size: 19, hex: INK, at: { x: 64, y: 1668 }, align: 'left', name: 'Footer', tracking: 0 });
  await shot(page, '16-footer');
  return contentBounds(page, 'Footer');
}

// ---------------------------------------------------------------------------
// 17. Groups, and a grid-snapped move of the whole cake (undone and redone)
// ---------------------------------------------------------------------------

export async function menuChecked(page: Page, top: string, item: string): Promise<boolean> {
  const bar = page.locator('nav[aria-label="Application menu"]');
  await bar.getByRole('button', { name: top, exact: true }).click();
  const texts = await page.locator(`[role="menu"][aria-label="${top}"] [role="menuitem"]`).allInnerTexts();
  await page.keyboard.press('Escape');
  await pause(page, 100);
  const t = texts.find((x) => x.replace('✓', '').trim().startsWith(item));
  return !!t && t.includes('✓');
}

export async function s17(page: Page): Promise<unknown> {
  await selectLayer(page, 'Sponge Base');
  await selectLayer(page, 'Flames', ['Shift']);
  await shot(page, '17a-cake-layers-selected');
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Cake');
  await selectLayer(page, 'Label Blocks');
  await selectLayer(page, 'Label 01', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Spec Labels');
  await shot(page, '17b-groups');
  // Grid on, snap on: nudge the whole cake two grid cells and back.
  await selectLayer(page, 'Cake');
  await menu(page, 'View', 'Show Grid');
  if (!(await menuChecked(page, 'View', 'Snap to Grid'))) await menu(page, 'View', 'Snap to Grid');
  await shot(page, '17c-grid-on');
  const before = await compositeHash(page, 'group-before');
  const b0 = (await contentBounds(page, 'Cocoa'))!;
  await moveBy(page, { x: 700, y: 720 }, -58, 0);
  await shot(page, '17d-cake-moved');
  const moved = await compositeHash(page, 'group-moved');
  const b1 = (await contentBounds(page, 'Cocoa'))!;
  await pressKey(page, 'Control+z');
  const undone = await compositeHash(page, 'group-undone');
  await pressKey(page, 'Control+Shift+z');
  const redone = await compositeHash(page, 'group-redone');
  await pressKey(page, 'Control+z');
  const back = await compositeHash(page, 'group-back');
  await menu(page, 'View', 'Show Grid');
  if (await menuChecked(page, 'View', 'Snap to Grid')) await menu(page, 'View', 'Snap to Grid');
  await shot(page, '17-groups-back');
  return { dx: b1.x0 - b0.x0, movedDiffers: moved !== before, undoOk: undone === before, redoOk: redone === moved, backOk: back === before };
}

// ---------------------------------------------------------------------------
// Export and save
// ---------------------------------------------------------------------------

export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await tool(page, 'move');
  await shot(page, '99-final-editor');
  const out = process.env.CL_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Cake Layers.png`);
  await download(page, 'File', 'Save Project', `${out}/Cake Layers.lopsy`);
}

/** Reopen the saved project through File → Open Project… and re-export it. */
export async function reopenCheck(page: Page): Promise<void> {
  const out = process.env.CL_OUT_DIR ?? 'e2e/screenshots';
  const chooser = page.waitForEvent('filechooser');
  await menu(page, 'File', 'Open Project...');
  const fc = await chooser;
  await fc.setFiles(`${out}/Cake Layers.lopsy`);
  await pause(page, 4000);
  await shot(page, '98-reopened');
  await download(page, 'File', 'Quick Export PNG', `${out}/Cake Layers reopened.png`);
}
