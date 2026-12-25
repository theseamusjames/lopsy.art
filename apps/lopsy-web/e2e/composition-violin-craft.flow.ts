import type { Page } from '@playwright/test';

import { copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FIXTURES = 'e2e/fixtures/violin-craft';
import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, layerOpacity,
  toolOption, polyline, nudge, pressKey, vGuide, hGuide, setFont, clickDoc, activeLayerId, contentBounds,
  centerContentOn, effect, openEffects, docToScreen, selectModify, ellipseSelect, moveBy, dragDoc, brushSettings, closeBrushSettings, scaleSelection, fillRect, rectSelect, rotateSelection, fillPoly, type Pt,
} from './composition-violin-craft.steps.ts';

// Palette: Prussian blueprint ground, cyan and chalk linework, a redline accent.
export const PRUSSIAN = '#0E3A6E';
export const PRUSSIAN_DK = '#082247';
export const PRUSSIAN_LT = '#1F5A9C';
export const CYAN = '#8FD3FF';
export const CHALK = '#EEF6FF';
export const REDLINE = '#E8392B';
export const NOTE = '#CFE6FF';
export const PAPER = '#F3EAD7';

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.VC_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, PRUSSIAN);
  await fill(page);
  await shot(page, '01a-prussian-ground');
  // A radial wash, lighter where the lamp would hit the sheet.
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Cyanotype Wash');
  await setGradient(page, 'radial', [{ pos: 0, hex: PRUSSIAN_LT }, { pos: 0.55, hex: PRUSSIAN }, { pos: 1, hex: PRUSSIAN_DK }]);
  await gradientDrag(page, { x: 560, y: 820 }, { x: 1280, y: 1700 });
  await shot(page, '01-cyanotype-wash');
}

export async function s02(page: Page): Promise<void> {
  // Mottled cyanotype paper: clouds on Overlay, then a rough paper tooth.
  await newLayer(page, 'Paper Mottle');
  await filter(page, 'Clouds...', { Scale: 4 });
  await filter(page, 'Gaussian Blur...', { Radius: 24 });
  await shot(page, '02a-clouds');
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 16);
  await shot(page, '02b-clouds-overlay');
  await newLayer(page, 'Paper Tooth');
  await setFg(page, '#808080');
  await fill(page);
  await openTexture(page);
  await blendMode(page, 'soft-light');
  await closeEffects(page);
  await layerOpacity(page, 45);
  await shot(page, '02-paper-texture');
}

async function openTexture(page: Page): Promise<void> {
  await menu(page, 'Filter', 'Texture...');
  const modal = page.locator('[role="dialog"][aria-label="Texture"]');
  await modal.waitFor({ state: 'visible' });
  await shot(page, '02c-texture-dialog');
  await modal.getByRole('button', { name: 'Rough', exact: true }).click();
  for (const [label, v] of [['Amount', 30], ['Size', 2], ['Detail', 70]] as const) {
    const n = modal.locator(`[aria-label="${label} value"]`).first();
    await n.fill(String(v));
    await n.press('Tab');
  }
  await pause(page, 400);
  await modal.getByRole('button', { name: 'Apply' }).click();
  await pause(page, 500);
}

// ---------------------------------------------------------------------------
// Shared helpers for this cover
// ---------------------------------------------------------------------------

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

async function duplicateLayer(page: Page): Promise<void> {
  await page.locator('[aria-label="Duplicate Layer"]').click();
  await pause(page, 250);
}

/** Double a set of lines: duplicate the layer, nudge the copy, merge it down. */
async function doubleLines(page: Page, offsets: number[], axis: 'x' | 'y'): Promise<void> {
  await tool(page, 'move');
  for (const d of offsets) {
    await duplicateLayer(page);
    await nudge(page, axis === 'x' ? d : 0, axis === 'y' ? d : 0);
    await pressKey(page, 'Control+e');
  }
}

// ---------------------------------------------------------------------------
// 3. Drafting grid: one line, doubled by duplicate + nudge + merge
// ---------------------------------------------------------------------------

export async function s03(page: Page): Promise<void> {
  await newLayer(page, 'Grid Fine');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 1);
  await setFg(page, CYAN);
  await polyline(page, [{ x: 40, y: -4 }, { x: 40, y: DOC_H + 4 }]);
  await shot(page, '03a-first-grid-line');
  await doubleLines(page, [40, 80], 'x');
  await shot(page, '03b-grid-doubled');
  await doubleLines(page, [160, 320, 640], 'x');
  await newLayer(page, 'Grid Rows');
  await tool(page, 'pencil');
  await polyline(page, [{ x: -4, y: 40 }, { x: DOC_W + 4, y: 40 }]);
  await doubleLines(page, [40, 80, 160, 320, 640, 1280], 'y');
  await pressKey(page, 'Control+e');
  await layerOpacity(page, 22);
  await shot(page, '03c-fine-grid');
  await newLayer(page, 'Grid Major');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await polyline(page, [{ x: 200, y: -4 }, { x: 200, y: DOC_H + 4 }]);
  await doubleLines(page, [200, 400, 800], 'x');
  await newLayer(page, 'Grid Major Rows');
  await tool(page, 'pencil');
  await polyline(page, [{ x: -4, y: 200 }, { x: DOC_W + 4, y: 200 }]);
  await doubleLines(page, [200, 400, 800], 'y');
  await pressKey(page, 'Control+e');
  await layerOpacity(page, 30);
  await shot(page, '03-drafting-grid');
}

// ---------------------------------------------------------------------------
// 4. Guides and the masthead
// ---------------------------------------------------------------------------

export const AXIS_X = 460;
export const COL_X = 730;

export async function s04(page: Page): Promise<void> {
  for (const x of [60, AXIS_X, COL_X, 1140]) await vGuide(page, x);
  for (const y of [60, 1540]) await hGuide(page, y);
  // Shapes and marquees snap their corners to a guide within a few pixels,
  // which would pull circles near the margin into ellipses.
  await menu(page, 'View', 'Snap to Guides');
  await shot(page, '04a-guides');
  await blockText(page, { lines: ['VIOLIN CRAFT'], font: 'Big Shoulders Stencil', weight: '800', size: 230, hex: CHALK, at: { x: 600, y: 50 }, align: 'center', name: 'Masthead' });
  await shot(page, '04b-masthead');
}

export async function s05(page: Page): Promise<unknown> {
  // Seat the masthead: centred, cap tops on the 60 px margin.
  await selectLayer(page, 'Masthead');
  await tool(page, 'move');
  const b0 = (await contentBounds(page, 'Masthead'))!;
  await nudge(page, Math.round(600 - (b0.x0 + b0.x1) / 2), 62 - b0.y0);
  const b = (await contentBounds(page, 'Masthead'))!;
  // A faint cyan bleed, like ink spreading into the sheet.
  await effect(page, 'Outer Glow', { Size: 8, Opacity: 30 }, { label: 'Glow color', hex: CYAN.toLowerCase() });
  await closeEffects(page);
  await shot(page, '05a-masthead-glow');
  // Rules and kicker under the masthead.
  await newLayer(page, 'Masthead Rules');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, CHALK);
  const r1 = b.y1 + 22;
  await polyline(page, [{ x: 60, y: r1 }, { x: 1140, y: r1 }]);
  await polyline(page, [{ x: 60, y: r1 + 44 }, { x: 1140, y: r1 + 44 }]);
  await blockText(page, { lines: ["THE LUTHIER'S QUARTERLY"], font: 'Share Tech Mono', size: 22, hex: CYAN, at: { x: 62, y: r1 + 9 }, align: 'left', name: 'Kicker Left', tracking: 4 });
  await blockText(page, { lines: ['Nº 47  ·  WINTER 2026  ·  $14.95'], font: 'Share Tech Mono', size: 22, hex: CYAN, at: { x: 1138, y: r1 + 9 }, align: 'right', name: 'Kicker Right', tracking: 4 });
  await shot(page, '05-masthead-kicker');
  return { b, kl: await contentBounds(page, 'Kicker Left'), kr: await contentBounds(page, 'Kicker Right'), r1 };
}

// ---------------------------------------------------------------------------
// 5. The violin: body outline with the Pen tool
// ---------------------------------------------------------------------------

export const K = 1.88;
export const BODY_TOP = 836;
/** Violin millimetres (x from the centre line, y down from the top of the body) to document px. */
export function mm(x: number, y: number): Pt {
  return { x: AXIS_X + x * K, y: BODY_TOP + y * K };
}

export interface Anchor { at: Pt; out?: Pt }
/** An anchor in mm with an optional out-handle offset in mm. */
export function A(x: number, y: number, ox?: number, oy?: number): Anchor {
  return { at: mm(x, y), out: ox === undefined ? undefined : { x: ox * K, y: (oy ?? 0) * K } };
}

// Clockwise from the top of the upper bout. The corners are plain clicks so
// the bouts and C-bouts meet in points; the anchors either side of each corner
// carry handles that steer the curve out to the tip.
export const BODY: Anchor[] = [
  A(0, 0, 46, 0), A(84, 72, 0, 30), A(77, 121, 1, 8), A(82, 134), A(57, 182, 0, 34), A(94, 226),
  A(90, 239, 6, 15), A(104, 282, 0, 36), A(0, 356, -62, 0),
  A(-104, 282, 0, -36), A(-90, 239, 6, -15), A(-94, 226), A(-57, 182, 0, -34), A(-82, 134),
  A(-77, 121, 1, -8), A(-84, 72, 0, -30),
];

/** Place Pen anchors: click for a corner, drag along the out handle for a smooth one. */
export async function penPath(page: Page, anchors: Anchor[], close: boolean | Pt): Promise<void> {
  await tool(page, 'path');
  for (const a of anchors) {
    const s = await docToScreen(page, a.at.x, a.at.y);
    if (!a.out) {
      await page.mouse.click(s.x, s.y);
    } else {
      const e = await docToScreen(page, a.at.x + a.out.x, a.at.y + a.out.y);
      await page.mouse.move(s.x, s.y);
      await page.mouse.down();
      await page.mouse.move(e.x, e.y, { steps: 6 });
      await page.mouse.up();
    }
    await pause(page, 80);
  }
  if (close) {
    const c = close === true ? anchors[0]!.at : close;
    const f = await docToScreen(page, c.x, c.y);
    await page.mouse.click(f.x, f.y);
    await pause(page, 150);
  }
}

async function openReference(page: Page, file: string): Promise<void> {
  await page.locator('[role="toolbar"][aria-label="Panel visibility"] button[aria-label="Reference"]').click();
  await page.getByTestId('reference-drawer').waitFor();
  await page.getByTestId('reference-file-input').setInputFiles(`${FIXTURES}/${file}`);
  await pause(page, 800);
}

export async function s06(page: Page): Promise<void> {
  await openReference(page, '1280px-Violin_MET_DP163304.jpg');
  await shot(page, '06a-reference-drawer');
  await s06b(page);
}

export async function s06b(page: Page): Promise<void> {
  await newLayer(page, 'Body Outline');
  await tool(page, 'path');
  await toolOption(page, 'Stroke', 4);
  await setFg(page, CHALK);
  await penPath(page, BODY.slice(0, 9), false);
  await shot(page, '06b-pen-half');
  const rest = BODY.slice(9);
  await penPath(page, rest, BODY[0]!.at);
  await shot(page, '06c-pen-closed');
  await pressKey(page, 'Enter');
  await pause(page, 400);
  await shot(page, '06-body-stroked');
}

// ---------------------------------------------------------------------------
// 6. Purfling and arching contours: shrink the body selection, turn each
//    step back into a path and stroke it
// ---------------------------------------------------------------------------

export async function openPanel(page: Page, name: string): Promise<void> {
  await page.locator(`[role="toolbar"][aria-label="Panel visibility"] button[aria-label="${name}"]`).click();
  await pause(page, 300);
}

async function pathsPanelVisible(page: Page): Promise<boolean> {
  return page.locator('[role="listbox"][aria-label="Paths"]').isVisible().catch(() => false);
}

export async function selectPathRow(page: Page, index: number): Promise<void> {
  if (!(await pathsPanelVisible(page))) await openPanel(page, 'Paths');
  const row = page.locator('[role="listbox"][aria-label="Paths"] [role="option"]').nth(index);
  if ((await row.getAttribute('aria-selected')) !== 'true') await row.click();
  await pause(page, 150);
}

export async function pathToSelection(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Path to Selection' }).click();
  await pause(page, 300);
}

/** Select → Selection → Path, then Enter strokes the new (selected) path with the Pen. */
export async function strokeSelectionOutline(page: Page): Promise<void> {
  await menu(page, 'Select', 'Selection → Path');
  await tool(page, 'path');
  await pressKey(page, 'Enter');
  await pause(page, 300);
}

export async function s07(page: Page): Promise<void> {
  await newLayer(page, 'Purfling');
  await selectPathRow(page, 0);
  await pathToSelection(page);
  await shot(page, '07a-body-selection');
  await tool(page, 'path');
  await toolOption(page, 'Stroke', 2);
  await setFg(page, CHALK);
  await selectModify(page, 'Shrink', 9);
  await strokeSelectionOutline(page);
  await selectModify(page, 'Shrink', 5);
  await strokeSelectionOutline(page);
  await shot(page, '07b-purfling');
  await newLayer(page, 'Arching Contours');
  await tool(page, 'path');
  await toolOption(page, 'Stroke', 1);
  await setFg(page, CYAN);
  for (let i = 0; i < 4; i++) {
    await selectModify(page, 'Shrink', 20);
    await strokeSelectionOutline(page);
    if (i === 0) await shot(page, '07c-first-contour');
  }
  await deselect(page);
  await layerOpacity(page, 60);
  await shot(page, '07-arching-contours');
}

// ---------------------------------------------------------------------------
// 7. f-holes: one drawn with the Pen, the other a flipped copy
// ---------------------------------------------------------------------------

export const F_UPPER = { x: 22, y: 192 };

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
}

/** Points along the middle of the f-hole's S (the Pen path's two segments), in document px. */
function fholeMiddle(): Pt[] {
  const a = { x: 22, y: 192 }, b = { x: 19, y: 207 }, c = { x: 27, y: 217 }, d = { x: 36, y: 227 };
  const e = { x: 45, y: 237 }, f = { x: 47, y: 248 }, g = { x: 50, y: 262 };
  const out: Pt[] = [];
  for (const t of [0.55, 0.7, 0.85]) out.push(cubic(a, b, c, d, t));
  for (const t of [0, 0.15, 0.3, 0.45]) out.push(cubic(d, e, f, g, t));
  return out.map((q) => mm(q.x, q.y));
}
export const F_LOWER = { x: 50, y: 262 };

export async function s08(page: Page): Promise<unknown> {
  await newLayer(page, 'f-hole Right');
  await tool(page, 'path');
  await toolOption(page, 'Stroke', 6);
  await setFg(page, CHALK);
  await penPath(page, [A(F_UPPER.x, F_UPPER.y, -3, 15), A(36, 227, 9, 10), A(F_LOWER.x, F_LOWER.y, 3, 14)], false);
  await shot(page, '08a-fhole-path');
  await pressKey(page, 'Enter');
  // The round eyes at each end, and the two nicks that mark the bridge line.
  const up = mm(F_UPPER.x, F_UPPER.y), lo = mm(F_LOWER.x, F_LOWER.y);
  await ellipseSelect(page, up.x, up.y, 9, 9);
  await fill(page);
  await ellipseSelect(page, lo.x, lo.y, 11, 11);
  await fill(page);
  await shot(page, '08b-fhole-eyes');
  await deselect(page);
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  // Thicken the middle of the stem, then cut the nick across it.
  await toolOption(page, 'Size', 8);
  await polyline(page, fholeMiddle());
  await toolOption(page, 'Size', 3);
  await polyline(page, [mm(31.5, 227), mm(40.5, 227)]);
  await shot(page, '08c-fhole-right');
  // Duplicate, flip and slide the copy across the centre line.
  await page.locator('[aria-label="Duplicate Layer"]').click();
  await pause(page, 250);
  await renameActive(page, 'f-hole Left');
  await menu(page, 'Image', 'Flip Horizontal');
  await shot(page, '08d-fhole-flipped');
  const r = (await contentBounds(page, 'f-hole Right'))!;
  const target = 2 * AXIS_X - r.x1;
  await moveBy(page, { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }, target - r.x0 - 4, 0);
  await shot(page, '08e-fhole-dragged');
  const l0 = (await contentBounds(page, 'f-hole Left'))!;
  await nudge(page, target - l0.x0, r.y0 - l0.y0);
  const l = (await contentBounds(page, 'f-hole Left'))!;
  await shot(page, '08-fholes');
  return { r, l, symmetric: AXIS_X - l.x1 === r.x0 - AXIS_X };
}

// ---------------------------------------------------------------------------
// 8. Fingerboard, tailpiece and bridge: filled Pen shapes, outlined
// ---------------------------------------------------------------------------

async function fillPathThenStroke(page: Page, anchors: Anchor[], fillHex: string, strokeHex: string, width: number): Promise<void> {
  await tool(page, 'path');
  await toolOption(page, 'Stroke', width);
  await penPath(page, anchors, true);
  await pathToSelection(page);
  await setFg(page, fillHex);
  await fill(page);
  await deselect(page);
  await setFg(page, strokeHex);
  await tool(page, 'path');
  await pressKey(page, 'Enter');
}

export async function s09(page: Page): Promise<void> {
  await s09a(page);
  await s09b(page);
}

export async function s09a(page: Page): Promise<void> {
  await newLayer(page, 'Fingerboard');
  if (!(await pathsPanelVisible(page))) await openPanel(page, 'Paths');
  await fillPathThenStroke(page, [A(-12, -130), A(12, -130), A(21, 140), A(0, 146, -12, 0), A(-21, 140)], PRUSSIAN_DK, CHALK, 3);
  await shot(page, '09a-fingerboard');
  await newLayer(page, 'Tailpiece');
  await fillPathThenStroke(page, [A(-20, 290), A(20, 290), A(12, 344), A(0, 351, -9, 0), A(-12, 344)], PRUSSIAN_DK, CHALK, 3);
  await shot(page, '09b-tailpiece');
}

export async function s09b(page: Page): Promise<void> {
  // The bridge, seen edge-on from the front: a Shape-tool rectangle.
  await newLayer(page, 'Bridge');
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('rectangle');
  await shapeColor(page, 'Fill color', PRUSSIAN_DK);
  await shapeColor(page, 'Stroke color', CHALK);
  await toolOption(page, 'Width', 2);
  await toolOption(page, 'Corner Radius', 4);
  const unlock = page.locator('[aria-label="Unlock aspect ratio"]');
  if (await unlock.isVisible().catch(() => false)) await unlock.click();
  await shot(page, '09c-shape-options');
  // Shapes grow from the press point, so start at the bridge's centre.
  const a = mm(0, 227), b = mm(21, 231);
  await dragDoc(page, [a, b], { steps: 8 });
  await shot(page, '09-bridge');
}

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

// ---------------------------------------------------------------------------
// 9. Pegbox, scroll and pegs
// ---------------------------------------------------------------------------

/** A Shape-tool ellipse from its centre (mm) out to its radii (mm). */
async function shapeEllipse(page: Page, cx: number, cy: number, rx: number, ry: number): Promise<void> {
  await dragDoc(page, [mm(cx, cy), mm(cx + rx, cy + ry)], { steps: 8 });
}

export const PEGS: Array<{ side: -1 | 1; y: number }> = [
  { side: -1, y: -147 }, { side: 1, y: -160 }, { side: -1, y: -181 }, { side: 1, y: -193 },
];

export async function s10(page: Page): Promise<void> {
  await newLayer(page, 'Pegbox');
  await fillPathThenStroke(page, [A(-12, -130), A(12, -130), A(10.5, -199), A(-10.5, -199)], PRUSSIAN, CHALK, 3);
  // The open cavity the strings wind into.
  await fillPathThenStroke(page, [A(-5.5, -137), A(5.5, -137), A(4.5, -193), A(-4.5, -193)], PRUSSIAN_DK, CHALK, 2);
  await shot(page, '10a-pegbox');
  // The scroll seen head-on: three stacked ellipses from the Shape tool.
  await newLayer(page, 'Scroll');
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('ellipse');
  await shapeColor(page, 'Fill color', PRUSSIAN_DK);
  await shapeColor(page, 'Stroke color', CHALK);
  await toolOption(page, 'Width', 3);
  await shapeEllipse(page, 0, -217, 15, 20);
  await toolOption(page, 'Width', 2);
  await shapeEllipse(page, 0, -220, 9.5, 13);
  await shapeEllipse(page, 0, -223, 4, 5.5);
  await shot(page, '10b-scroll');
  // Pegs: shaft and collar with the Pencil, thumb pieces with the Shape tool.
  await newLayer(page, 'Pegs');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 4);
  await setFg(page, CHALK);
  for (const p of PEGS) {
    // One shaft right through the pegbox, poking out on the far side.
    await polyline(page, [mm(-p.side * 14, p.y), mm(p.side * 31, p.y)]);
    await polyline(page, [mm(p.side * 31, p.y - 5), mm(p.side * 31, p.y + 5)]);
  }
  await tool(page, 'shape');
  for (const p of PEGS) await shapeEllipse(page, p.side * 41, p.y, 10, 7.5);
  await shot(page, '10-pegs');
  await page.getByTestId('reference-drawer').locator('[aria-label="Close reference"]').click().catch(() => {});
}

// ---------------------------------------------------------------------------
// 10. Strings, saddle, end button and the centre line
// ---------------------------------------------------------------------------

export const STRINGS: Array<[number, number, number, number]> = [
  // nut x, bridge x, tailpiece x, peg y
  [-8, -17, -13, -181], [-2.7, -5.7, -4.3, -147], [2.7, 5.7, 4.3, -160], [8, 17, 13, -193],
];

export async function s11(page: Page): Promise<void> {
  await newLayer(page, 'Strings');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, CHALK);
  for (const [n, b, t, py] of STRINGS) {
    await polyline(page, [mm(Math.sign(n) * 3, py), mm(n, -130), mm(b, 223), mm(t, 290)]);
  }
  await shot(page, '11a-strings');
  await setFg(page, CHALK);
  await toolOption(page, 'Size', 3);
  await polyline(page, [mm(-10, 353), mm(10, 353)]);
  await tool(page, 'shape');
  await shapeEllipse(page, 0, 358, 3.5, 3.5);
  await shot(page, '11b-end-button');
  // A chain line (long dash, gap, dot, gap) made as a pattern tile and
  // filled down a 3 px strip.
  await newLayer(page, 'Centre Line');
  await fillRect(page, 0, 0, 3, 18, CYAN);
  await fillRect(page, 0, 23, 3, 3, CYAN);
  await rectSelect(page, 0, 0, 3, 31);
  await shot(page, '11c-chain-tile');
  await menu(page, 'Edit', 'Define Pattern');
  await pressKey(page, 'Delete');
  await rectSelect(page, AXIS_X - 1, 372, 3, 1528 - 372);
  await menu(page, 'Edit', 'Fill with Pattern');
  await pause(page, 500);
  await shot(page, '11d-pattern-dialog');
  await page.locator('[role="dialog"][aria-label="Pattern Fill"]').getByRole('button', { name: 'Apply' }).click();
  await pause(page, 800);
  await deselect(page);
  await layerOpacity(page, 80);
  await shot(page, '11-centre-line');
}

// ---------------------------------------------------------------------------
// 11. Detail A: a cyanotype of Tielke's carved head in a callout circle
// ---------------------------------------------------------------------------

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

export const DETAIL = { cx: 940, cy: 548, r: 188 };

export async function s12(page: Page): Promise<unknown> {
  await selectLayer(page, 'Centre Line');
  await dropPhoto(page, '1280px-Violin_MET_DP163305.jpg');
  await renameActive(page, 'Tielke Head');
  await shot(page, '12a-photo-dropped');
  return s12b(page);
}

export const PHOTO_SCALE = 0.5;

export async function s12b(page: Page): Promise<unknown> {
  // Cmd-drag the bottom-right handle in to about half size, then drag the
  // carving into the callout and commit.
  await scaleSelection(page, { x: DOC_W, y: DOC_H }, -DOC_W * (1 - PHOTO_SCALE), -DOC_H * (1 - PHOTO_SCALE), true, '12b-photo-scaled');
  const roi = { x: 600 * PHOTO_SCALE, y: 600 * PHOTO_SCALE };
  await moveBy(page, roi, DETAIL.cx - roi.x, DETAIL.cy - roi.y);
  await shot(page, '12c-photo-moved');
  await pressKey(page, 'Enter');
  await pause(page, 500);
  return { b: await contentBounds(page, 'Tielke Head') };
}

/** Click with the Magic Wand; Shift adds to the selection. */
async function wandClick(page: Page, p: Pt, isAdd: boolean): Promise<void> {
  const s = await docToScreen(page, p.x, p.y);
  if (isAdd) await page.keyboard.down('Shift');
  await page.mouse.click(s.x, s.y);
  if (isAdd) await page.keyboard.up('Shift');
  await pause(page, 400);
}

export async function s13(page: Page): Promise<unknown> {
  // A cyanotype print: no colour, more snap, a little grain, then Screen so
  // the darks drop out into the blue sheet.
  await selectLayer(page, 'Tielke Head');
  await menu(page, 'Filter', 'Desaturate');
  await filter(page, 'Brightness/Contrast...', { Brightness: -22, Contrast: 55 });
  await filter(page, 'Add Noise...', { Amount: 6 });
  await shot(page, '13a-desaturated');
  await blendMode(page, 'screen');
  await closeEffects(page);
  await shot(page, '13b-screen');
  // Clip it to the callout circle with a mask made from an elliptical marquee.
  await ellipseSelect(page, DETAIL.cx, DETAIL.cy, DETAIL.r, DETAIL.r);
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 400);
  await shot(page, '13c-mask-added');
  await deselect(page);
  await editLayerPixels(page, 'Tielke Head');
  await shot(page, '13-detail-masked');
  return { mask: await layerState(page, 'Tielke Head') };
}

/** Leave mask edit mode by clicking the layer's own thumbnail. */
export async function editLayerPixels(page: Page, name: string): Promise<void> {
  const id = await selectLayer(page, name);
  await page.locator(`[data-layer-id="${id}"]`).locator('[class*="_thumbnail_"]').first().click();
  await pause(page, 300);
}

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
  const p = join(process.env.VC_HASH_DIR ?? tmpdir(), `violin-craft-hash-${tag}.png`);
  await download(page, 'File', 'Quick Export PNG', p);
  return createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16);
}

export async function layerState(page: Page, name: string): Promise<string> {
  return page.evaluate((n) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { undoStack: unknown[]; redoStack: unknown[]; document: { layers: Array<{ name: string; blendMode: string; mask: unknown; x: number; y: number; width: number; height: number }> } };
    };
    const s = store.getState();
    const l = s.document.layers.find((x) => x.name === n);
    return l ? `${l.blendMode} mask=${l.mask ? 'yes' : 'no'} ${l.x},${l.y} ${l.width}x${l.height} undo=${s.undoStack.length} redo=${s.redoStack.length}` : 'missing';
  }, name);
}

export async function deselectPath(page: Page): Promise<void> {
  if (!(await pathsPanelVisible(page))) return;
  const row = page.locator('[role="listbox"][aria-label="Paths"] [role="option"][aria-selected="true"]');
  if (await row.count()) await row.first().click();
  await pause(page, 150);
}

async function removeShapeFill(page: Page): Promise<void> {
  const sw = page.locator('[aria-label^="Fill color:"]');
  if (!(await sw.isVisible().catch(() => false))) return;
  await sw.click();
  await page.getByRole('button', { name: 'Remove fill' }).click();
  await pause(page, 150);
}

/** A Shape-tool ellipse in document px, dragged from its centre. */
async function shapeCircle(page: Page, cx: number, cy: number, r: number): Promise<void> {
  await dragDoc(page, [{ x: cx, y: cy }, { x: cx + r, y: cy + r }], { steps: 8 });
}

// ---------------------------------------------------------------------------
// 12. Callout ring, detail bubble, leader and caption
// ---------------------------------------------------------------------------

export const BUBBLE = { x: 584, y: 392, r: 19 };

export async function s14(page: Page): Promise<unknown> {
  await deselectPath(page);
  await newLayer(page, 'Detail Ring');
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('ellipse');
  await removeShapeFill(page);
  await shapeColor(page, 'Stroke color', CHALK);
  await toolOption(page, 'Width', 4);
  await shapeCircle(page, DETAIL.cx, DETAIL.cy, DETAIL.r);
  await shapeColor(page, 'Stroke color', CYAN);
  await toolOption(page, 'Width', 1);
  await shapeCircle(page, DETAIL.cx, DETAIL.cy, DETAIL.r + 8);
  await shot(page, '14a-detail-ring');
  // Bubble "A" beside the scroll, with leaders to the scroll and the ring.
  await shapeColor(page, 'Fill color', PRUSSIAN_DK);
  await shapeColor(page, 'Stroke color', CHALK);
  await toolOption(page, 'Width', 2);
  await shapeCircle(page, BUBBLE.x, BUBBLE.y, BUBBLE.r);
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, CHALK);
  const dx = BUBBLE.x - DETAIL.cx, dy = BUBBLE.y - DETAIL.cy, d = Math.hypot(dx, dy);
  const ring = { x: DETAIL.cx + (dx / d) * (DETAIL.r + 8), y: DETAIL.cy + (dy / d) * (DETAIL.r + 8) };
  const fromBubble = { x: BUBBLE.x - (dx / d) * BUBBLE.r, y: BUBBLE.y - (dy / d) * BUBBLE.r };
  await polyline(page, [fromBubble, ring]);
  await polyline(page, [{ x: BUBBLE.x - BUBBLE.r, y: BUBBLE.y + 6 }, mm(16, -214)]);
  await blockText(page, { lines: ['A'], font: 'Share Tech Mono', size: 24, hex: CHALK, at: { x: BUBBLE.x, y: BUBBLE.y - 14 }, align: 'center', name: 'Bubble A' });
  const a = await centerContentOn(page, 'Bubble A', BUBBLE.x, BUBBLE.y);
  await shot(page, '14b-bubble-leader');
  // Caption under the ring.
  const capY = DETAIL.cy + DETAIL.r + 20;
  await blockText(page, { lines: ['DETAIL A  ·  THE CARVED HEAD'], font: 'Share Tech Mono', size: 19, hex: CHALK, at: { x: COL_X, y: capY }, align: 'left', name: 'Detail Caption', tracking: 2 });
  await blockText(page, { lines: ['after Joachim Tielke, Hamburg, c. 1685'], font: 'Instrument Serif', size: 24, hex: NOTE, at: { x: COL_X, y: capY + 40 }, align: 'left', name: 'Detail Credit', italic: true });
  await shot(page, '14-detail-caption');
  return { a, cap: await contentBounds(page, 'Detail Caption'), credit: await contentBounds(page, 'Detail Credit') };
}

// ---------------------------------------------------------------------------
// 13. Cover lines in the right-hand column
// ---------------------------------------------------------------------------

export async function s15(page: Page): Promise<unknown> {
  const x = COL_X;
  await blockText(page, { lines: ['THE CREMONA', 'METHOD'], font: 'Big Shoulders', weight: '800', size: 78, hex: CHALK, at: { x, y: 862 }, align: 'left', name: 'Cover Line 1', lineHeight: 0.95, tracking: 1 });
  await blockText(page, { lines: ['Graduating a spruce top', 'to 2.8 mm, step by step'], font: 'Instrument Serif', size: 29, hex: NOTE, at: { x, y: 1028 }, align: 'left', name: 'Standfirst 1', italic: true, lineHeight: 1.1 });
  await shot(page, '15a-cover-line-1');
  // One rule, then copy and paste it for the second.
  await newLayer(page, 'Column Rules');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, CYAN);
  await polyline(page, [{ x, y: 1104 }, { x: 1140, y: 1104 }]);
  await menu(page, 'Select', 'All');
  await pressKey(page, 'Control+c');
  await pressKey(page, 'Control+v');
  await pause(page, 400);
  await tool(page, 'move');
  await nudge(page, 0, 120);
  await shot(page, '15b-rule-pasted');
  await deselect(page);
  await pressKey(page, 'Control+e');
  await blockText(page, { lines: ['VARNISH, DECODED'], font: 'Big Shoulders', weight: '800', size: 44, hex: CHALK, at: { x, y: 1116 }, align: 'left', name: 'Cover Line 2', tracking: 1 });
  await blockText(page, { lines: ['Ground, colour and the 1720 recipe'], font: 'Instrument Serif', size: 27, hex: NOTE, at: { x, y: 1178 }, align: 'left', name: 'Standfirst 2', italic: true });
  await shot(page, '15-cover-lines');
  const out: Record<string, unknown> = {};
  for (const n of ['Cover Line 1', 'Standfirst 1', 'Column Rules', 'Cover Line 2', 'Standfirst 2']) out[n] = await contentBounds(page, n);
  return out;
}

// ---------------------------------------------------------------------------
// 14. The plan tag and the title block
// ---------------------------------------------------------------------------

export const TAG = { x0: COL_X, y0: 1240, x1: 1070, y1: 1284 };

export async function s16(page: Page): Promise<unknown> {
  await newLayer(page, 'Plan Tag');
  await fillRect(page, TAG.x0, TAG.y0, TAG.x1 - TAG.x0, TAG.y1 - TAG.y0, REDLINE);
  await blockText(page, { lines: ['FULL-SIZE PLAN INSIDE'], font: 'Share Tech Mono', size: 20, hex: CHALK, at: { x: (TAG.x0 + TAG.x1) / 2, y: TAG.y0 + 12 }, align: 'center', name: 'Plan Tag Text', tracking: 3 });
  const t = await centerContentOn(page, 'Plan Tag Text', (TAG.x0 + TAG.x1) / 2, (TAG.y0 + TAG.y1) / 2);
  await shot(page, '16a-plan-tag');
  return { t };
}

export const TB = { x0: COL_X, y0: 1306, x1: 1140, y1: 1540, r1: 1384, r2: 1462, split: 960 };

/** Two-line cell text: label line recoloured cyan while still editing. */
async function cellText(page: Page, label: string, value: string, at: Pt, name: string): Promise<void> {
  await selectLayer(page, 'Title Block');
  await tool(page, 'text');
  await setFont(page, 'Share Tech Mono');
  await fontStyle(page, false);
  await toolOption(page, 'Size', 18);
  await textAlign(page, 'left');
  await setFg(page, CHALK);
  await clickDoc(page, at.x, at.y);
  await page.keyboard.type(label, { delay: 20 });
  await page.keyboard.press('Enter');
  await page.keyboard.type(value, { delay: 20 });
  // Up to the label line, Home, then Shift+End selects just the label.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await pause(page, 150);
  if (name === 'TB Title') await shot(page, '16b-label-selected');
  await setFg(page, CYAN);
  await pause(page, 300);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await pause(page, 600);
  if (name === 'TB Title') await textPanelSetting(page, 'Line height', 1.45);
  if ((await activeName(page)) !== name) await renameActive(page, name);
}

export async function s17(page: Page): Promise<unknown> {
  await newLayer(page, 'Title Block');
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('rectangle');
  await toolOption(page, 'Corner Radius', 0);
  await removeShapeFill(page);
  await shapeColor(page, 'Stroke color', CHALK);
  await toolOption(page, 'Width', 2);
  await dragDoc(page, [{ x: (TB.x0 + TB.x1) / 2, y: (TB.y0 + TB.y1) / 2 }, { x: TB.x1, y: TB.y1 }], { steps: 8 });
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 1);
  await setFg(page, CHALK);
  await polyline(page, [{ x: TB.x0, y: TB.r1 }, { x: TB.x1, y: TB.r1 }]);
  await polyline(page, [{ x: TB.x0, y: TB.r2 }, { x: TB.x1, y: TB.r2 }]);
  await polyline(page, [{ x: TB.split, y: TB.r1 }, { x: TB.split, y: TB.y1 }]);
  await shot(page, '16c-title-block-grid');
  const pad = 13;
  await cellText(page, 'TITLE', 'VIOLIN, AFTER J. TIELKE 1685', { x: TB.x0 + pad, y: TB.y0 + 14 }, 'TB Title');
  await cellText(page, 'SCALE', '1 : 2', { x: TB.x0 + pad, y: TB.r1 + 14 }, 'TB Scale');
  await cellText(page, 'DWG Nº', 'VC-047', { x: TB.split + pad, y: TB.r1 + 14 }, 'TB Drawing');
  await cellText(page, 'TONEWOOD', 'SPRUCE / MAPLE', { x: TB.x0 + pad, y: TB.r2 + 14 }, 'TB Wood');
  await cellText(page, 'SHEET', '1 OF 1', { x: TB.split + pad, y: TB.r2 + 14 }, 'TB Sheet');
  await shot(page, '16-title-block');
  const out: Record<string, unknown> = {};
  for (const n of ['TB Title', 'TB Scale', 'TB Drawing', 'TB Wood', 'TB Sheet']) out[n] = await contentBounds(page, n);
  return out;
}

// ---------------------------------------------------------------------------
// 15. Dimension lines and draftsman's notes
// ---------------------------------------------------------------------------

export const DIM_X = 690;
export const DIM_Y = 1556;

function arrow(tip: Pt, dir: 'up' | 'down' | 'left' | 'right', len = 18, half = 5): Pt[] {
  if (dir === 'up') return [tip, { x: tip.x + half, y: tip.y + len }, { x: tip.x - half, y: tip.y + len }];
  if (dir === 'down') return [tip, { x: tip.x - half, y: tip.y - len }, { x: tip.x + half, y: tip.y - len }];
  if (dir === 'left') return [tip, { x: tip.x + len, y: tip.y - half }, { x: tip.x + len, y: tip.y + half }];
  return [tip, { x: tip.x - len, y: tip.y + half }, { x: tip.x - len, y: tip.y - half }];
}

/** Rotate the active live text layer a quarter turn with the Move options-bar button. */
async function rotateTextCCW(page: Page): Promise<void> {
  await tool(page, 'move');
  await page.getByRole('button', { name: 'Rotate 90° CCW' }).click();
  await pause(page, 500);
}

export async function s18(page: Page): Promise<unknown> {
  await newLayer(page, 'Dimensions');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, CHALK);
  const top = BODY_TOP, bot = BODY_TOP + 356 * K;
  // Body length, to the right of the violin.
  await polyline(page, [{ x: 502, y: top }, { x: DIM_X + 10, y: top }]);
  await polyline(page, [{ x: 480, y: bot }, { x: DIM_X + 10, y: bot }]);
  await polyline(page, [{ x: DIM_X, y: top }, { x: DIM_X, y: bot }]);
  // Lower bout width, under it.
  await polyline(page, [{ x: AXIS_X - 104 * K, y: 1384 }, { x: AXIS_X - 104 * K, y: DIM_Y + 10 }]);
  await polyline(page, [{ x: AXIS_X + 104 * K, y: 1384 }, { x: AXIS_X + 104 * K, y: DIM_Y + 10 }]);
  await polyline(page, [{ x: AXIS_X - 104 * K, y: DIM_Y }, { x: AXIS_X + 104 * K, y: DIM_Y }]);
  await shot(page, '18a-dimension-lines');
  for (const pts of [arrow({ x: DIM_X, y: top }, 'up'), arrow({ x: DIM_X, y: bot }, 'down'),
    arrow({ x: AXIS_X - 104 * K, y: DIM_Y }, 'left'), arrow({ x: AXIS_X + 104 * K, y: DIM_Y }, 'right')]) {
    await fillPoly(page, pts, CHALK);
  }
  await shot(page, '18b-arrowheads');
  // Break each dimension line where its number goes.
  await rectSelect(page, DIM_X - 12, (top + bot) / 2 - 40, 24, 80);
  await pressKey(page, 'Delete');
  await rectSelect(page, AXIS_X - 40, DIM_Y - 10, 80, 20);
  await pressKey(page, 'Delete');
  await deselect(page);
  await blockText(page, { lines: ['356'], font: 'Share Tech Mono', size: 22, hex: CHALK, at: { x: DIM_X, y: (top + bot) / 2 - 20 }, align: 'center', name: 'Dim 356' });
  await rotateTextCCW(page);
  const d1 = await centerContentOn(page, 'Dim 356', DIM_X, (top + bot) / 2);
  await shot(page, '18c-rotated-label');
  await selectLayer(page, 'Dimensions');
  await blockText(page, { lines: ['208'], font: 'Share Tech Mono', size: 22, hex: CHALK, at: { x: AXIS_X, y: DIM_Y - 20 }, align: 'center', name: 'Dim 208' });
  const d2 = await centerContentOn(page, 'Dim 208', AXIS_X, DIM_Y);
  await shot(page, '18-dimensions');
  return { d1, d2 };
}

export const NOTES: Array<{ lines: string[]; at: Pt; to: Pt; name: string }> = [
  { lines: ['pegs: ebony,', 'reamed to a 1:30 taper'], at: { x: 62, y: 560 }, to: mm(-41, -181), name: 'Note Pegs' },
  { lines: ['top: spruce, graduated', '2.8 mm → 2.5 mm'], at: { x: 62, y: 735 }, to: mm(-62, 70), name: 'Note Top' },
  { lines: ['f-hole: 72 mm,', 'eyes 9 & 11 mm'], at: { x: 62, y: 1140 }, to: mm(-34, 222), name: 'Note f-hole' },
  { lines: ['purfling:', 'three strips'], at: { x: 62, y: 1286 }, to: mm(-98, 272), name: 'Note Purfling' },
];

export async function s19(page: Page): Promise<unknown> {
  await selectLayer(page, 'Dimensions');
  await blockText(page, { lines: ['FIG. 1 — FRONT ELEVATION'], font: 'Share Tech Mono', size: 18, hex: CHALK, at: { x: 62, y: 346 }, align: 'left', name: 'Fig Label', tracking: 2 });
  const out: Record<string, unknown> = {};
  for (const n of NOTES) {
    await selectLayer(page, 'Dimensions');
    await blockText(page, { lines: n.lines, font: 'Architects Daughter', size: 23, hex: NOTE, at: n.at, align: 'left', name: n.name, lineHeight: 1.25 });
    out[n.name] = await contentBounds(page, n.name);
  }
  await shot(page, '19a-notes');
  // Leaders: from the end of each note's first line to a dot on the drawing.
  await newLayer(page, 'Leaders');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 1);
  await setFg(page, CYAN);
  for (const n of NOTES) {
    const b = out[n.name] as { x0: number; y0: number; x1: number; y1: number };
    await polyline(page, [{ x: b.x1 + 12, y: b.y0 + 13 }, n.to]);
  }
  for (const n of NOTES) {
    await ellipseSelect(page, n.to.x, n.to.y, 4, 4);
    await fill(page);
  }
  await deselect(page);
  // A thin dark outline lifts the hand lettering off the mottled paper:
  // set it once, then copy and paste it onto the other notes.
  await selectLayer(page, NOTES[0]!.name);
  await effect(page, 'Stroke', { Width: 2 }, { label: 'Stroke color', hex: PRUSSIAN_DK.toLowerCase() });
  await page.getByRole('button', { name: 'Copy effects' }).click();
  for (const n of NOTES.slice(1)) {
    await selectLayer(page, n.name);
    await openEffects(page);
    await page.getByRole('button', { name: 'Paste effects' }).click();
    await pause(page, 150);
  }
  await closeEffects(page);
  await shot(page, '19-notes-leaders');
  return out;
}

// ---------------------------------------------------------------------------
// 16. The redline stamp: rings, text on a circular path, rotated as a group
// ---------------------------------------------------------------------------

export const STAMP = { x: 1058, y: 404, r: 74 };

async function unionBounds(page: Page, names: string[]): Promise<{ x0: number; y0: number; x1: number; y1: number }> {
  const u = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const n of names) {
    const b = await contentBounds(page, n);
    if (!b) continue;
    u.x0 = Math.min(u.x0, b.x0); u.y0 = Math.min(u.y0, b.y0); u.x1 = Math.max(u.x1, b.x1); u.y1 = Math.max(u.y1, b.y1);
  }
  return u;
}

export async function s20(page: Page): Promise<unknown> {
  await selectLayer(page, 'Detail Credit');
  await newLayer(page, 'Stamp Rings');
  await tool(page, 'shape');
  await page.locator('[aria-labelledby="shape-mode-label"]').selectOption('ellipse');
  await removeShapeFill(page);
  await shapeColor(page, 'Stroke color', REDLINE);
  await toolOption(page, 'Width', 4);
  await shapeCircle(page, STAMP.x, STAMP.y, STAMP.r);
  await toolOption(page, 'Width', 1);
  await shapeCircle(page, STAMP.x, STAMP.y, STAMP.r - 21);
  // The same tool, set to Path output, draws the circle the lettering runs on.
  await page.locator('[aria-labelledby="shape-output-label"]').selectOption('path');
  await shapeCircle(page, STAMP.x, STAMP.y, STAMP.r - 17);
  await page.locator('[aria-labelledby="shape-output-label"]').selectOption('pixels');
  await shot(page, '20a-stamp-rings-path');
  await blockText(page, { lines: ['SPECIAL PLANS ISSUE • CREMONA METHOD • '], font: 'Share Tech Mono', size: 15, hex: REDLINE, at: { x: 120, y: 1590 }, align: 'left', name: 'Stamp Ring Text', tracking: 1 });
  await tool(page, 'text');
  const sel = page.locator('[aria-label="Text path"]');
  const opts = await sel.locator('option').allTextContents();
  await sel.selectOption({ label: opts[opts.length - 1]! });
  await pause(page, 800);
  await shot(page, '20b-text-on-path');
  // Path text can't be transformed with other layers, so bake it to pixels.
  await page.getByRole('button', { name: 'Rasterize Layer' }).click();
  await pause(page, 500);
  await selectLayer(page, 'Stamp Rings');
  await blockText(page, { lines: ['APPROVED'], font: 'Big Shoulders', weight: '800', size: 20, hex: REDLINE, at: { x: STAMP.x, y: STAMP.y - 16 }, align: 'center', name: 'Stamp Number' });
  const n = await centerContentOn(page, 'Stamp Number', STAMP.x, STAMP.y);
  await deselectPath(page);
  await shot(page, '20c-stamp');
  await selectLayer(page, 'Stamp Rings');
  await selectLayer(page, 'Stamp Ring Text', ['ControlOrMeta']);
  await selectLayer(page, 'Stamp Number', ['ControlOrMeta']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Stamp');
  await shot(page, '20d-stamp-grouped');
  const b = await unionBounds(page, ['Stamp Rings', 'Stamp Ring Text', 'Stamp Number']);
  await rotateSelection(page, b, -14, '20e-stamp-rotating');
  await pressKey(page, 'Enter');
  await shot(page, '20-stamp-rotated');
  return { n, b, after: await unionBounds(page, ['Stamp Rings', 'Stamp Ring Text', 'Stamp Number']) };
}

// ---------------------------------------------------------------------------
// 17. Group the drawing, give it ink bleed, test a snapped group move
// ---------------------------------------------------------------------------

export const VIOLIN_LAYERS = ['Body Outline', 'Purfling', 'Arching Contours', 'f-hole Right', 'f-hole Left', 'Fingerboard', 'Tailpiece', 'Bridge', 'Pegbox', 'Scroll', 'Pegs', 'Strings', 'Centre Line'];

export async function s21(page: Page): Promise<unknown> {
  // Ink bleed on the outline, then copy the effect onto the other parts.
  await selectLayer(page, 'Body Outline');
  await effect(page, 'Outer Glow', { Size: 3, Opacity: 35 }, { label: 'Glow color', hex: CYAN.toLowerCase() });
  await page.getByRole('button', { name: 'Copy effects' }).click();
  await shot(page, '21a-outline-glow');
  for (const n of ['Purfling', 'f-hole Right', 'f-hole Left', 'Fingerboard', 'Tailpiece', 'Pegbox', 'Scroll', 'Pegs']) {
    await selectLayer(page, n);
    await openEffects(page);
    await page.getByRole('button', { name: 'Paste effects' }).click();
    await pause(page, 150);
  }
  await closeEffects(page);
  await shot(page, '21b-glow-pasted');
  await selectLayer(page, VIOLIN_LAYERS[0]!);
  await selectLayer(page, VIOLIN_LAYERS[VIOLIN_LAYERS.length - 1]!, ['Shift']);
  await shot(page, '21c-violin-layers-selected');
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Violin Drawing');
  await shot(page, '21d-violin-group');
  await menu(page, 'View', 'Show Grid');
  if (!(await menuChecked(page, 'View', 'Snap to Grid'))) await menu(page, 'View', 'Snap to Grid');
  await shot(page, '21e-grid-on');
  const before = await compositeHash(page, 'before');
  const b0 = (await contentBounds(page, 'Body Outline'))!;
  await moveBy(page, { x: AXIS_X, y: 1200 }, 60, 0);
  await shot(page, '21f-group-moved');
  const moved = await compositeHash(page, 'moved');
  const b1 = (await contentBounds(page, 'Body Outline'))!;
  await pressKey(page, 'Control+z');
  const undone = await compositeHash(page, 'undone');
  await pressKey(page, 'Control+Shift+z');
  const redone = await compositeHash(page, 'redone');
  await pressKey(page, 'Control+z');
  const back = await compositeHash(page, 'back');
  await menu(page, 'View', 'Show Grid');
  if (await menuChecked(page, 'View', 'Snap to Grid')) await menu(page, 'View', 'Snap to Grid');
  await shot(page, '21-group-back');
  return { before, moved, undone, redone, back, dx: b1.x0 - b0.x0 };
}

// ---------------------------------------------------------------------------
// 18. Sheet group with a vignette, then export and save
// ---------------------------------------------------------------------------

export async function addAdjustment(page: Page, label: string, settings: Record<string, number>): Promise<void> {
  await page.getByRole('button', { name: 'Add Adjustment' }).click();
  await page.locator('[role="menu"][aria-label="Adjustment types"]').getByRole('menuitem', { name: label, exact: true }).click();
  await pause(page, 300);
  for (const [k, v] of Object.entries(settings)) {
    const input = page.getByTestId('effects-drawer').locator(`[aria-label="${k} value"]`).first();
    await input.fill(String(v));
    await input.press('Enter');
  }
  await pause(page, 300);
}

export async function s22(page: Page): Promise<void> {
  await selectLayer(page, 'Cyanotype Wash');
  await selectLayer(page, 'Grid Major', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Sheet');
  await openEffects(page);
  await addAdjustment(page, 'Vignette', { Vignette: 55 });
  await addAdjustment(page, 'Contrast', { Contrast: 12 });
  await shot(page, '22a-sheet-adjustments');
  await closeEffects(page);
  await shot(page, '22-sheet-vignette');
}

export async function finish(page: Page): Promise<void> {
  await deselectPath(page);
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await tool(page, 'move');
  await shot(page, '99-final-editor');
  await download(page, 'File', 'Quick Export PNG', 'e2e/screenshots/Violin Craft.png');
  await download(page, 'File', 'Save Project', 'e2e/screenshots/Violin Craft.lopsy');
  await menu(page, 'View', 'Show Guides');
}

export async function menuChecked(page: Page, top: string, item: string): Promise<boolean> {
  const bar = page.locator('nav[aria-label="Application menu"]');
  await bar.getByRole('button', { name: top, exact: true }).click();
  const texts = await page.locator(`[role="menu"][aria-label="${top}"] [role="menuitem"]`).allInnerTexts();
  await page.keyboard.press('Escape');
  await pause(page, 100);
  const t = texts.find((x) => x.replace('\u2713', '').trim().startsWith(item));
  return !!t && t.includes('\u2713');
}

