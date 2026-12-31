import type { Page } from '@playwright/test';
import { copyFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';

import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, layerOpacity, toolOption, polyline, nudge,
  pressKey, vGuide, hGuide, setFont, clickDoc, activeLayerId, contentBounds, effect, docToScreen,
  selectModify, ellipseSelect, centerContentOn, moveBy, dragDoc, rectSelect, rotateSelection, scaleSelection, lassoSelect,
  layerIdByName, selectAlpha, pickColorIn, layerBounds, type Pt,
} from './composition-late-arrivals.steps.ts';
// ---------------------------------------------------------------------------
// Helpers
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

/** Shape tool settings: mode, fill (null = none), stroke (null = none), stroke width, corner radius. */
export async function shapeSetup(page: Page, o: { mode: 'rectangle' | 'ellipse' | 'polygon'; fill: string | null; stroke: string | null; width?: number; radius?: number; sides?: number }): Promise<void> {
  await tool(page, 'shape');
  const bar = page.locator('role=toolbar');
  await bar.locator('[aria-labelledby="shape-mode-label"]').selectOption(o.mode);
  await bar.locator('[aria-labelledby="shape-output-label"]').selectOption('pixels');
  if (o.sides) {
    await bar.locator('#polygon-sides').fill(String(o.sides));
  }
  await setShapeColor(page, 'fill', o.fill);
  await setShapeColor(page, 'stroke', o.stroke);
  if (o.stroke && o.width) await toolOption(page, 'Width', o.width);
  if (o.mode !== 'ellipse' && o.radius !== undefined) await toolOption(page, 'Corner Radius', o.radius);
}

async function setShapeColor(page: Page, which: 'fill' | 'stroke', hex: string | null): Promise<void> {
  const bar = page.locator('role=toolbar');
  const label = which === 'fill' ? 'Fill color' : 'Stroke color';
  const swatch = bar.locator(`[aria-label^="${label}"]`).first();
  const add = bar.locator(`[aria-label="Add ${which} color"]`);
  const hasColor = await swatch.isVisible().catch(() => false);
  if (hex === null) {
    if (!hasColor) return;
    await swatch.click();
    await page.getByRole('button', { name: which === 'fill' ? 'Remove fill' : 'Remove stroke' }).click();
    await pause(page, 100);
    return;
  }
  if (hasColor) await swatch.click();
  else await add.click();
  await pause(page, 150);
  const pop = page.getByRole('button', { name: which === 'fill' ? 'Remove fill' : 'Remove stroke' }).locator('xpath=../..');
  await pickColorIn(page, pop, hex);
  await page.keyboard.press('Escape');
  await pause(page, 100);
}

/** Click-to-create a shape of an exact size centred on (cx, cy). */
export async function shapeAt(page: Page, cx: number, cy: number, w: number, h: number): Promise<void> {
  await tool(page, 'shape');
  await clickDoc(page, cx, cy);
  const dlg = page.locator('[role="dialog"][aria-label="Shape Size"]');
  await dlg.waitFor({ state: 'visible' });
  const inputs = dlg.locator('input[type="number"]');
  await inputs.nth(0).fill(String(w));
  await inputs.nth(1).fill(String(h));
  await dlg.getByRole('button', { name: 'Create' }).click();
  await pause(page, 300);
}

export async function radialSymmetry(page: Page, segments: number, center: Pt): Promise<void> {
  const bar = page.locator('role=toolbar');
  const btn = bar.locator('[aria-label="Radial Symmetry"]');
  if ((await btn.getAttribute('aria-pressed')) !== 'true') await btn.click();
  await bar.locator('#radial-segments').fill(String(segments));
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const s = await docToScreen(page, center.x, center.y);
  await page.keyboard.down('Control');
  await page.mouse.click(s.x, s.y);
  await page.keyboard.up('Control');
  await pause(page, 150);
}

export async function symmetryOff(page: Page): Promise<void> {
  const btn = page.locator('role=toolbar >> [aria-label="Radial Symmetry"]');
  if ((await btn.getAttribute('aria-pressed')) === 'true') await btn.click();
  await pause(page, 100);
}
export async function toggleVisible(page: Page, name: string): Promise<void> {
  const id = await layerIdByName(page, name);
  const row = page.locator(`[data-layer-id="${id}"]`);
  await row.scrollIntoViewIfNeeded();
  await row.locator('button[aria-label="Hide layer"], button[aria-label="Show layer"]').first().click();
  await pause(page, 150);
}

export async function duplicateLayer(page: Page): Promise<void> {
  await menu(page, 'Layer', 'Duplicate Layer');
  await pause(page, 250);
}

// 10. Subhead and two buttons
// ---------------------------------------------------------------------------

/** Centre a layer's ink on (cx, cy), then lift it by `lift` px (optical centring for descenders). */
export async function seat(page: Page, name: string, cx: number, cy: number, lift = 0): Promise<void> {
  await selectLayer(page, name);
  await tool(page, 'move');
  await centerContentOn(page, name, cx, cy);
  if (lift) await nudge(page, 0, -lift);
}

export const BTN_Y = 1036;

export async function pasteEffectsFrom(page: Page, from: string, to: string): Promise<void> {
  await selectLayer(page, from);
  await openEffectsDrawer(page);
  await page.getByTestId('effects-drawer').getByRole('button', { name: 'Copy effects', exact: true }).click();
  await closeEffects(page);
  await selectLayer(page, to);
  await openEffectsDrawer(page);
  await page.getByTestId('effects-drawer').getByRole('button', { name: 'Paste effects', exact: true }).click();
  await pause(page, 200);
  await closeEffects(page);
}

async function openEffectsDrawer(page: Page): Promise<void> {
  const drawer = page.getByTestId('effects-drawer');
  if (await drawer.isVisible().catch(() => false)) return;
  const id = await activeLayerId(page);
  await page.locator(`[data-layer-id="${id}"]`).locator('button[aria-label*="effects"]').click();
  await pause(page, 200);
}

/** Make the topmost layer in the panel active. */
export async function selectTop(page: Page): Promise<void> {
  const name = await page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layerOrder: string[]; layers: Array<{ id: string; name: string; type: string }> } };
    };
    const d = store.getState().document;
    for (let i = d.layerOrder.length - 1; i >= 0; i--) {
      const l = d.layers.find((x) => x.id === d.layerOrder[i]);
      if (l && l.type !== 'group' && document.querySelector(`[data-layer-id="${l.id}"]`)) return l.name;
    }
    return '';
  });
  await selectLayer(page, name);
}

/** Hover around `near` (doc px) until the cursor turns into the rotate crosshair, then turn by `degrees` about `center`. */
export async function rotateByHandle(page: Page, near: Pt, center: Pt, degrees: number, shotName?: string): Promise<Pt> {
  await tool(page, 'move');
  const z = await page.evaluate(() => (window as unknown as { __editorStore: { getState: () => { viewport: { zoom: number } } } }).__editorStore.getState().viewport.zoom);
  const stepDoc = 4 / z;
  let hit: Pt | null = null;
  for (let r = 0; r <= 16 && !hit; r++) {
    for (let dy = -r; dy <= r && !hit; dy++) for (let dx = -r; dx <= r && !hit; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const p = { x: near.x + dx * stepDoc, y: near.y + dy * stepDoc };
      const sp = await docToScreen(page, p.x, p.y);
      await page.mouse.move(sp.x, sp.y);
      const cur = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el ? getComputedStyle(el).cursor : '';
      }, sp);
      if (cur === 'crosshair' || cur.includes('rotate')) hit = p;
    }
  }
  if (!hit) throw new Error('no rotate handle near ' + JSON.stringify(near));
  const rad = Math.hypot(hit.x - center.x, hit.y - center.y);
  const a0 = Math.atan2(hit.y - center.y, hit.x - center.x);
  const s0 = await docToScreen(page, hit.x, hit.y);
  await page.mouse.move(s0.x, s0.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const a = a0 + ((degrees * Math.PI) / 180) * (i / 10);
    const sp = await docToScreen(page, center.x + Math.cos(a) * rad, center.y + Math.sin(a) * rad);
    await page.mouse.move(sp.x, sp.y, { steps: 2 });
  }
  if (shotName) await shot(page, shotName);
  await page.mouse.up();
  await pause(page, 500);
  return hit;
}

// ---------------------------------------------------------------------------
// Shared text, layer and file helpers
// ---------------------------------------------------------------------------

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
  align: 'left' | 'center' | 'right'; name: string; lineHeight?: number; tracking?: number; italic?: boolean; safe?: boolean;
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
      if (l && l.type === 'raster' && document.querySelector(`[data-layer-id="${l.id}"]`)) return l.name;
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
  // `safe` starts the text in the pasteboard left of the canvas, where no other text box can catch the click; the caller moves it into place.
  await clickDoc(page, o.safe ? -360 : o.at.x, o.at.y);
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


export async function collapseGroup(page: Page, name: string): Promise<void> {
  const id = await layerIdByName(page, name);
  const btn = page.locator(`[data-layer-id="${id}"]`).locator(`button[aria-label="Collapse group ${name}"]`);
  if (await btn.count()) await btn.first().click();
  await pause(page, 150);
}

/** Find a live text layer's top-right rotate handle by its crosshair cursor, then drag it round the box centre. */
export async function rotateTextLayer(page: Page, name: string, degrees: number, shotName?: string): Promise<void> {
  const c = (await contentBounds(page, name))!;
  const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
  let hit: Pt | null = null;
  for (let dy = -90; dy <= 90 && !hit; dy += 6) {
    for (let dx = -40; dx <= 70 && !hit; dx += 6) {
      const p = { x: c.x1 + 20 + dx, y: c.y0 - 20 + dy };
      const sp = await docToScreen(page, p.x, p.y);
      await page.mouse.move(sp.x, sp.y);
      const cur = await page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return el ? getComputedStyle(el).cursor : '';
      }, sp);
      if (cur === 'crosshair') hit = p;
    }
  }
  if (!hit) throw new Error(`no rotate handle found for ${name}`);
  const r = Math.hypot(hit.x - cx, hit.y - cy);
  const a0 = Math.atan2(hit.y - cy, hit.x - cx);
  const s0 = await docToScreen(page, hit.x, hit.y);
  await page.mouse.move(s0.x, s0.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    const a = a0 + ((degrees * Math.PI) / 180) * (i / 8);
    const sp = await docToScreen(page, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    await page.mouse.move(sp.x, sp.y, { steps: 2 });
  }
  if (shotName) await shot(page, shotName);
  await page.mouse.up();
  await pause(page, 400);
}


export async function layerHash(page: Page, name: string): Promise<string> {
  const id = await page.evaluate((n) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { document: { layers: Array<{ id: string; name: string }> } } };
    return store.getState().document.layers.find((l) => l.name === n)?.id ?? '';
  }, name);
  if (!id) return 'missing';
  return page.evaluate(async (id) => {
    const fn = (window as unknown as Record<string, unknown>).__readLayerPixels as (id: string) => Promise<{ width: number; height: number; pixels: number[] }>;
    const r = await fn(id);
    let h = 2166136261;
    for (let i = 0; i < r.pixels.length; i += 7) h = Math.imul(h ^ r.pixels[i]!, 16777619) >>> 0;
    return `${r.width}x${r.height}:${h.toString(16)}`;
  }, id);
}

export async function layerProps(page: Page, name: string): Promise<string> {
  return page.evaluate((n) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ name: string; opacity: number; blendMode: string }> } };
    };
    const l = store.getState().document.layers.find((x) => x.name === n);
    return l ? `${l.opacity.toFixed(2)}/${l.blendMode}` : 'missing';
  }, name);
}


export async function download(page: Page, top: string, item: string, path: string): Promise<void> {
  const dir = process.env.RZ_DL_DIR;
  if (!dir) {
    const dl = page.waitForEvent('download', { timeout: 120000 });
    await menu(page, top, item);
    const d = await dl;
    await d.saveAs(path);
    return;
  }
  for (const f of readdirSync(dir)) rmSync(`${dir}/${f}`, { force: true });
  await menu(page, top, item);
  for (let i = 0; i < 600; i++) {
    const files = readdirSync(dir);
    const done = files.filter((f) => !f.endsWith('.crdownload'));
    if (done.length && !files.some((f) => f.endsWith('.crdownload'))) {
      await pause(page, 500);
      copyFileSync(`${dir}/${done[0]}`, path);
      return;
    }
    await pause(page, 200);
  }
  throw new Error(`no download from ${top} > ${item}`);
}


// ---------------------------------------------------------------------------
// Finish: export the PNG and save the project
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// "Late Arrivals": an anti-design album cover for the (made-up) band Points
// Failure. A Solari departure board photo, sliced and misregistered, under
// colliding type, frozen error dialogs and red-pen corrections.
// ---------------------------------------------------------------------------

export const COBALT = '#1C2BFF';
export const SOLARI = '#F2E600';
export const INK = '#0D0D0D';
export const SIGNAL = '#FF2E1F';
export const BUBBLE = '#FF9ED2';
export const PAPER = '#F4F1E8';
export const CHROME = '#C3C3C3';
export const NAVY = '#0A1470';
export const HOT_PINK = '#FF4FA3';

export const M = 100;
export const FIXTURES = 'e2e/fixtures/late-arrivals';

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
// 1. Cobalt field and guides (one deliberately off-grid)
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.LA_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, COBALT);
  await fill(page);
  for (const x of [M, DOC_W - M, 1290]) await vGuide(page, x);
  for (const y of [M, DOC_H - M]) await hGuide(page, y);
  await shot(page, '01-cobalt-guides');
}

// ---------------------------------------------------------------------------
// 2. A broken timetable grid: Pencil lines, rows even, columns not
// ---------------------------------------------------------------------------

export const ROWS = [250, 375, 500, 625, 750, 875, 1000, 1125, 1250, 1375, 1500, 1625, 1750];
export const COLS = [180, 430, 470, 905, 1290, 1640];

export async function s02(page: Page): Promise<void> {
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Timetable');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, INK);
  for (const y of ROWS) await polyline(page, [{ x: -10, y }, { x: DOC_W + 10, y }]);
  for (const x of COLS) await polyline(page, [{ x, y: -10 }, { x, y: DOC_H + 10 }]);
  await shot(page, '02a-grid-lines');
  await layerOpacity(page, 45);
  await shot(page, '02-timetable');
}

// ---------------------------------------------------------------------------
// 3. Drop the departure-board photo
// ---------------------------------------------------------------------------

export async function s03(page: Page): Promise<unknown> {
  // An empty layer for the halftone sun, made now so it sits under the photo.
  await newLayer(page, 'Sun');
  await dropPhoto(page, 'solari-board.jpg');
  await renameActive(page, 'Board');
  await shot(page, '03a-photo-dropped');
  const b = await contentBounds(page, 'Board');
  return b;
}

export async function s03b(page: Page): Promise<unknown> {
  // The drop leaves the photo selected with handles: turn it 12 degrees clockwise.
  await rotateSelection(page, { x0: 0, y0: 0, x1: 1919, y1: 1279 }, 12, '03b-photo-rotating');
  await page.keyboard.press('Enter');
  await pause(page, 400);
  await deselect(page);
  await moveBy(page, { x: 900, y: 700 }, 140, 420);
  await shot(page, '03c-photo-placed');
  return contentBounds(page, 'Board');
}

// ---------------------------------------------------------------------------
// 4. Misregistration: lift two horizontal slices of the photo and shove them
// ---------------------------------------------------------------------------

export const SLICES: Array<{ y: number; h: number; dx: number }> = [
  { y: 1020, h: 120, dx: 90 },
  { y: 1430, h: 70, dx: 50 },
];

export async function s04(page: Page): Promise<unknown> {
  await selectLayer(page, 'Board');
  const before = await layerHash(page, 'Board');
  for (const [i, s] of SLICES.entries()) {
    await rectSelect(page, -40, s.y, DOC_W + 80, s.h);
    if (i === 0) await shot(page, '04a-slice-marquee');
    await moveBy(page, { x: 1000, y: s.y + s.h / 2 }, s.dx, 0);
    if (i === 0) await shot(page, '04b-slice-shoved');
    await page.keyboard.press('Enter');
    await pause(page, 300);
  }
  await deselect(page);
  const done = await layerHash(page, 'Board');
  // Two undos put the slices back; two redos shove them again.
  await pressKey(page, 'Control+z');
  await pressKey(page, 'Control+z');
  await pause(page, 500);
  const undone = await layerHash(page, 'Board');
  await shot(page, '04c-undone');
  await pressKey(page, 'Control+Shift+z');
  await pressKey(page, 'Control+Shift+z');
  await pause(page, 500);
  const redone = await layerHash(page, 'Board');
  await shot(page, '04-slices');
  return { before, done, undone, redone };
}

// ---------------------------------------------------------------------------
// 5. A Pixel Stretch drip inside a tall marquee, then a torn-edge mask
// ---------------------------------------------------------------------------

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A jagged keep-shape: torn top and left edges, straight elsewhere (runs off the canvas). */
export function tornPolygon(): Pt[] {
  const r = rng(7);
  const pts: Pt[] = [];
  const topY = (x: number) => 741 - 0.238 * (x - 174);
  for (let x = 310; x <= 2060; x += 36) pts.push({ x, y: topY(x) + (r() - 0.5) * 30 });
  // Tear the bottom just under the last row of flaps, so the dark housing below goes.
  const botY = (x: number) => 1700 - 0.224 * (x - 802);
  for (let x = 2060; x >= 120; x -= 36) pts.push({ x, y: botY(x) + (r() - 0.5) * 28 });
  // The left tear runs inside the photo's dark frame so none of it shows.
  for (let y = 1900; y >= topY(310) + 20; y -= 40) {
    const x = 250 + (310 - 250) * (1 - (y - 724) / (1900 - 724));
    pts.push({ x: x + (r() - 0.5) * 26, y });
  }
  return pts;
}

export async function s05(page: Page): Promise<void> {
  await selectLayer(page, 'Board');
  await rectSelect(page, 1480, 560, 240, 1180);
  await shot(page, '05a-drip-marquee');
  await filter(page, 'Pixel Stretch...', { Amount: 160, Bands: 9, Seed: 42, 'RGB Split': 0.8 });
  await deselect(page);
  await shot(page, '05b-pixel-stretch');
  await lassoSelect(page, tornPolygon());
  await shot(page, '05c-torn-lasso');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 500);
  await deselect(page);
  await shot(page, '05-torn-mask');
}

export async function layerThumb(page: Page, name: string): Promise<void> {
  const id = await layerIdByName(page, name);
  const row = page.locator(`[data-layer-id="${id}"]`);
  await row.locator('[class*="_thumbnail_"]').first().click();
  await pause(page, 300);
}

// ---------------------------------------------------------------------------
// 6. A halftoned pink sun behind the board
// ---------------------------------------------------------------------------

export const SUN: Pt = { x: 1680, y: 390 };
export const SUN_R = 340;

export async function s06(page: Page): Promise<void> {
  await layerThumb(page, 'Board');
  await shot(page, '06a-mask-edit-off');
  await selectLayer(page, 'Sun');
  await ellipseSelect(page, SUN.x, SUN.y, SUN_R, SUN_R);
  // Halftone sizes each dot by how dark its cell is, so paint the tones in grey first...
  await setGradient(page, 'radial', [{ pos: 0, hex: INK }, { pos: 1, hex: '#F2F2F2' }]);
  await gradientDrag(page, { x: SUN.x - 60, y: SUN.y + 60 }, { x: SUN.x + SUN_R * 0.75, y: SUN.y - SUN_R * 0.75 });
  await shot(page, '06b-sun-gradient');
  await filter(page, 'Halftone...', { 'Dot Size': 32, Angle: 30, Softness: 0.5 });
  await deselect(page);
  // ...then tint the dots with a Color Overlay.
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: BUBBLE.toLowerCase() });
  await closeEffects(page);
  await shot(page, '06-halftone-sun');
}

// ---------------------------------------------------------------------------
// 7. LATE: huge, black, tight, bleeding off the left edge
// ---------------------------------------------------------------------------

export async function s07(page: Page): Promise<unknown> {
  await selectLayer(page, 'Board');
  await blockText(page, { lines: ['LATE'], font: 'Archivo Black', size: 700, hex: INK, at: { x: 0, y: 300 }, align: 'left', name: 'LATE', tracking: -6, lineHeight: 0.9, safe: true });
  await shot(page, '07a-late-typed');
  await placeInk(page, 'LATE', -30, 110);
  await shot(page, '07b-late-placed');
  // Lean it forward like it's running for the train: Skew mode, drag the frame's top edge right.
  await tool(page, 'move');
  await page.locator('[aria-label="Transform mode: Skew"]').first().click();
  await pause(page, 300);
  const b = (await contentBounds(page, 'LATE'))!;
  const top = await skewHandleY(page, (b.x0 + b.x1) / 2, b.y0);
  await dragDoc(page, [{ x: (b.x0 + b.x1) / 2, y: top }, { x: (b.x0 + b.x1) / 2 + 45, y: top }, { x: (b.x0 + b.x1) / 2 + 90, y: top }], { steps: 6 });
  await shot(page, '07c-late-skewing');
  await page.locator('[aria-label="Transform mode: Free"]').first().click();
  await pause(page, 300);
  await shot(page, '07-late');
  return contentBounds(page, 'LATE');
}

// ---------------------------------------------------------------------------
// 8. arrivals: pink italic serif on Difference, tilted to the board's rows
// ---------------------------------------------------------------------------

export async function s08(page: Page): Promise<unknown> {
  await blockText(page, { lines: ['arrivals'], font: 'Instrument Serif', italic: true, size: 570, hex: HOT_PINK, at: { x: 0, y: 1290 }, align: 'left', name: 'arrivals', tracking: -2, lineHeight: 0.9, safe: true });
  await shot(page, '08a-arrivals');
  await placeInk(page, 'arrivals', 70, 1420);
  await shot(page, '08b-arrivals-placed');
  await rotateTextBox(page, 'arrivals', -11, '08c-arrivals-rotating');
  // Seat the tilted word: clear of the left edge, its lowest point a margin above the bottom.
  const t = (await contentBounds(page, 'arrivals'))!;
  await tool(page, 'move');
  await nudge(page, 80 - t.x0, 1900 - t.y1);
  // A hard, offset black shadow: a misregistered second ink that keeps the pink readable over yellow.
  await effect(page, 'Drop Shadow', { 'Offset X': 12, 'Offset Y': 12, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: INK.toLowerCase() });
  await closeEffects(page);
  await shot(page, '08-arrivals');
  return contentBounds(page, 'arrivals');
}


/** Drag a layer with the Move tool so its ink's top-left lands on (x, y), then nudge to the pixel. */
export async function placeInk(page: Page, name: string, x: number, y: number): Promise<void> {
  await selectLayer(page, name);
  const b = (await contentBounds(page, name))!;
  await moveBy(page, { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, x - b.x0, y - b.y0);
  const c = (await contentBounds(page, name))!;
  await nudge(page, x - c.x0, y - c.y0);
}

/** Rotate a live text layer from its box's top-right rotate handle, about the box centre. */
export async function rotateTextBox(page: Page, name: string, degrees: number, shotName?: string): Promise<void> {
  await selectLayer(page, name);
  const l = await layerBounds(page, name);
  const c = (await contentBounds(page, name))!;
  // Point text has no stored width: the box's right edge sits at the ink's right edge.
  const near = { x: c.x1 + 20, y: Math.min(l.y, c.y0) - 20 };
  await rotateByHandle(page, near, { x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, degrees, shotName);
}

// ---------------------------------------------------------------------------
// 9. A frozen error dialog: a grey window built from marquees, a gradient
//    title bar, a wand-selected inset panel, buttons, an icon and Arimo type
// ---------------------------------------------------------------------------

export const WIN = { x: 1040, y: 630, w: 720, h: 300 };
export const TITLE_H = 46;

export async function s09(page: Page): Promise<unknown> {
  await selectLayer(page, 'Board');
  await newLayer(page, 'Window');
  await setFg(page, CHROME);
  await rectSelect(page, WIN.x, WIN.y, WIN.w, WIN.h);
  await shot(page, '09a-window-marquee');
  await fill(page);
  // Title bar: a navy-to-cobalt gradient inside a marquee along the top.
  await rectSelect(page, WIN.x + 6, WIN.y + 6, WIN.w - 12, TITLE_H);
  await setGradient(page, 'linear', [{ pos: 0, hex: NAVY }, { pos: 1, hex: COBALT }]);
  await gradientDrag(page, { x: WIN.x + 6, y: WIN.y + 30 }, { x: WIN.x + WIN.w - 6, y: WIN.y + 30 });
  await deselect(page);
  // Magic Wand on the grey body picks up just the body, not the title bar; shrink it into an inset panel.
  await tool(page, 'wand');
  await clickDoc(page, WIN.x + 300, WIN.y + 180);
  await selectModify(page, 'Shrink', 14);
  await shot(page, '09b-wand-shrunk');
  await setFg(page, PAPER);
  await fill(page);
  await deselect(page);
  await effect(page, 'Stroke', { Width: 4 }, { label: 'Stroke color', hex: INK.toLowerCase() });
  await effect(page, 'Drop Shadow', { 'Offset X': 16, 'Offset Y': 16, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: INK.toLowerCase() });
  await closeEffects(page);
  await shot(page, '09c-window');

  // Buttons on their own layer so their outline effect stays separate.
  await newLayer(page, 'Buttons');
  await setFg(page, CHROME);
  await rectSelect(page, WIN.x + 330, WIN.y + 218, 160, 50);
  await tool(page, 'marquee-rect');
  await dragDoc(page, [{ x: WIN.x + 515, y: WIN.y + 218 }, { x: WIN.x + 675, y: WIN.y + 268 }], { steps: 6, modifiers: ['Shift'] });
  await shot(page, '09d-buttons-marquee');
  await fill(page);
  await deselect(page);
  await effect(page, 'Stroke', { Width: 3 }, { label: 'Stroke color', hex: INK.toLowerCase() });
  await closeEffects(page);

  // A yellow warning triangle.
  await newLayer(page, 'Warning Icon');
  await shapeSetup(page, { mode: 'polygon', fill: SOLARI, stroke: INK, width: 5, sides: 3 });
  await shapeAt(page, WIN.x + 92, WIN.y + 134, 96, 84);
  await shot(page, '09e-icon');
  return contentBounds(page, 'Warning Icon');
}

export async function s10(page: Page): Promise<unknown> {
  await selectLayer(page, 'Warning Icon');
  await blockText(page, { lines: ['!'], font: 'Arimo', weight: '700', size: 54, hex: INK, at: { x: 0, y: 900 }, align: 'left', name: 'Bang', safe: true, lineHeight: 1, tracking: 0 });
  await seat(page, 'Bang', WIN.x + 92, WIN.y + 146);
  await blockText(page, { lines: ['Departures.exe'], font: 'Arimo', weight: '700', size: 26, hex: '#FFFFFF', at: { x: 0, y: 960 }, align: 'left', name: 'Title Text', safe: true, lineHeight: 1, tracking: 0 });
  await placeInk(page, 'Title Text', WIN.x + 22, WIN.y + 19);
  await blockText(page, { lines: ['Train 12:55 to Waldwick', 'is not responding.'], font: 'Arimo', size: 34, hex: INK, at: { x: 0, y: 1020 }, align: 'left', name: 'Message', safe: true, lineHeight: 1.25, tracking: 0 });
  await placeInk(page, 'Message', WIN.x + 170, WIN.y + 92);
  for (const [i, cx] of [WIN.x + 410, WIN.x + 595].entries()) {
    const name = i === 0 ? 'Wait 1' : 'Wait 2';
    await blockText(page, { lines: [i === 0 ? 'Wait' : 'Wait longer'], font: 'Arimo', size: 26, hex: INK, at: { x: 0, y: 1100 + i * 60 }, align: 'left', name, safe: true, lineHeight: 1, tracking: 0 });
    await seatCaps(page, name, cx, WIN.y + 218 + 16);
  }
  await shot(page, '10a-dialog-type');
  // Group everything that makes up the window.
  await selectLayer(page, 'Window');
  // New type lands above the nearest raster layer, so the stack runs Window ... Bang.
  await selectLayer(page, 'Bang', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Dialog');
  await shot(page, '10-dialog-group');
  return contentBounds(page, 'Message');
}

// ---------------------------------------------------------------------------
// 11. Freeze trail: duplicate the Dialog group twice and step the copies
// ---------------------------------------------------------------------------

export const TRAIL = 60;

export async function groupNames(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const d = (window as unknown as { __editorStore: { getState: () => { document: { layerOrder: string[]; layers: Array<{ id: string; name: string; type: string }> } } } }).__editorStore.getState().document;
    return d.layerOrder.map((id) => d.layers.find((l) => l.id === id)!).filter((l) => l.type === 'group' && l.name.startsWith('Dialog')).map((l) => l.name);
  });
}

export async function s11(page: Page): Promise<unknown> {
  await collapseGroup(page, 'Dialog');
  await selectLayer(page, 'Dialog');
  await duplicateLayer(page);
  await duplicateLayer(page);
  await shot(page, '11a-duplicated-groups');
  const order = await groupNames(page);
  // layerOrder runs bottom to top: the top copy becomes the front window.
  const [, mid, top] = order;
  const msgBefore = await contentBounds(page, 'Message');
  await selectLayer(page, top!);
  await collapseGroup(page, top!);
  await moveBy(page, { x: WIN.x + 200, y: WIN.y + 150 }, TRAIL * 2, TRAIL * 2);
  await selectLayer(page, mid!);
  await collapseGroup(page, mid!);
  await moveBy(page, { x: WIN.x + 200, y: WIN.y + 150 }, TRAIL, TRAIL);
  await shot(page, '11b-freeze-trail');
  const msgAfter = await contentBounds(page, 'Message');
  return { order, msgBefore, msgAfter };
}

/** Centre a label's ink horizontally on cx with its cap line at `top`, so a descender doesn't lift it off the baseline. */
export async function seatCaps(page: Page, name: string, cx: number, top: number): Promise<void> {
  await selectLayer(page, name);
  await tool(page, 'move');
  for (let i = 0; i < 2; i++) {
    const b = (await contentBounds(page, name))!;
    const dx = Math.round(cx - (b.x0 + b.x1) / 2), dy = top - b.y0;
    if (!dx && !dy) return;
    await nudge(page, dx, dy);
  }
}

// ---------------------------------------------------------------------------
// 12. Tilt the whole freeze trail: three groups selected, one transform
// ---------------------------------------------------------------------------

export async function s12(page: Page): Promise<unknown> {
  const [bottom, , top] = await groupNames(page);
  await selectLayer(page, top!);
  await selectLayer(page, bottom!, ['Shift']);
  await tool(page, 'move');
  await shot(page, '12a-three-groups-framed');
  const before = await contentBounds(page, 'Window');
  // The multi-layer frame spans the trail from the back window to the front one's shadow.
  const x1 = WIN.x + WIN.w + TRAIL * 2 + 20, y0 = WIN.y;
  await rotateByHandle(page, { x: x1 + 20, y: y0 - 20 }, { x: WIN.x + WIN.w / 2 + TRAIL, y: WIN.y + WIN.h / 2 + TRAIL }, 4, '12b-trail-rotating');
  await page.keyboard.press('Enter');
  await pause(page, 600);
  await shot(page, '12c-trail-rotated');
  const after = await contentBounds(page, 'Window');
  await pressKey(page, 'Control+z');
  await pause(page, 600);
  const undone = await contentBounds(page, 'Window');
  await pressKey(page, 'Control+Shift+z');
  await pause(page, 600);
  const redone = await contentBounds(page, 'Window');
  await shot(page, '12-trail-tilted');
  return { before, after, undone, redone };
}

// ---------------------------------------------------------------------------
// 13. Red pen: circle 12:57, strike 12:53, scrawl the new time
// ---------------------------------------------------------------------------

export const LOOP = { x: 548, y: 1206, rx: 330, ry: 118 };

function loopPts(): Pt[] {
  const r = rng(11);
  const pts: Pt[] = [];
  const rot = (-13 * Math.PI) / 180;
  const n = 64;
  for (let i = 0; i <= n * 1.12; i++) {
    const t = Math.PI * 0.9 + (i / n) * Math.PI * 2;
    const grow = 1 + 0.06 * (i / n);
    const ex = Math.cos(t) * LOOP.rx * grow + (r() - 0.5) * 6, ey = Math.sin(t) * LOOP.ry * grow + (r() - 0.5) * 6;
    pts.push({ x: LOOP.x + ex * Math.cos(rot) - ey * Math.sin(rot), y: LOOP.y + ex * Math.sin(rot) + ey * Math.cos(rot) });
  }
  return pts;
}

export async function s13(page: Page): Promise<unknown> {
  await selectLayer(page, 'Dialog copy copy');
  await newLayer(page, 'Red Pen');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 14);
  await toolOption(page, 'Hardness', 90);
  await setFg(page, SIGNAL);
  await dragDoc(page, loopPts(), { steps: 2 });
  await shot(page, '13a-red-loop');
  // Two quick strikes through the old time.
  await dragDoc(page, [{ x: 320, y: 990 }, { x: 600, y: 925 }, { x: 905, y: 852 }], { steps: 4 });
  await dragDoc(page, [{ x: 340, y: 1012 }, { x: 620, y: 948 }, { x: 890, y: 884 }], { steps: 4 });
  // An arrow from the note down to the circled time.
  await dragDoc(page, [{ x: 330, y: 760 }, { x: 290, y: 880 }, { x: 300, y: 1000 }, { x: 330, y: 1078 }], { steps: 4 });
  await polyline(page, [{ x: 290, y: 1040 }, { x: 330, y: 1084 }, { x: 368, y: 1036 }]);
  await shot(page, '13b-red-marks');
  await blockText(page, { lines: ['+45 MIN'], font: 'Permanent Marker', size: 112, hex: SIGNAL, at: { x: 0, y: 700 }, align: 'left', name: 'Scrawl', safe: true, lineHeight: 1, tracking: 0 });
  await placeInk(page, 'Scrawl', 50, 632);
  await rotateTextBox(page, 'Scrawl', -7, '13c-scrawl-rotating');
  await shot(page, '13-red-pen');
  return contentBounds(page, 'Scrawl');
}

// ---------------------------------------------------------------------------
// 14. Band name on a strip of paper tape, skewed and slapped on crooked
// ---------------------------------------------------------------------------

// The tape's bottom edge snaps to the y = 100 guide, so draw it to end there.
export const TAPE = { x: 1180, y: 28, w: 860, h: 100 };

export async function s14(page: Page): Promise<unknown> {
  await selectLayer(page, 'LATE');
  await newLayer(page, 'Tape');
  await setFg(page, PAPER);
  await rectSelect(page, TAPE.x, TAPE.y, TAPE.w, TAPE.h);
  await fill(page);
  await deselect(page);
  await blockText(page, { lines: ['POINTS FAILURE'], font: 'Space Mono', weight: '700', size: 56, hex: INK, at: { x: 0, y: 300 }, align: 'left', name: 'Band', safe: true, lineHeight: 1, tracking: 3 });
  await placeInk(page, 'Band', TAPE.x + 50, TAPE.y + 30);
  await shot(page, '14a-band-on-tape');
  // Merge the type into the tape so the two transform as one strip of paper.
  await menu(page, 'Layer', 'Merge Down');
  await pause(page, 500);
  await selectAlpha(page, 'Tape');
  const b = (await contentBounds(page, 'Tape'))!;

  await page.locator('[aria-label="Transform mode: Skew"]').click();
  await pause(page, 200);
  await shot(page, '14b-skew-mode');
  await dragDoc(page, [{ x: (b.x0 + b.x1) / 2, y: b.y0 }, { x: (b.x0 + b.x1) / 2 + 40, y: b.y0 }, { x: (b.x0 + b.x1) / 2 + 70, y: b.y0 }], { steps: 6 });
  await shot(page, '14c-skewed');
  await page.locator('[aria-label="Transform mode: Free"]').click();
  await pause(page, 300);
  const c = (await contentBounds(page, 'Tape'))!;

  await rotateByHandle(page, { x: c.x1 + 20, y: c.y0 - 20 }, { x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 }, -5, '14d-tape-rotating');
  await page.keyboard.press('Enter');
  await pause(page, 400);
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 6, 'Offset Y': 8, Blur: 10, Opacity: 45 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await shot(page, '14-tape');
  return contentBounds(page, 'Tape');
}

// ---------------------------------------------------------------------------
// 15. A "schedule advisory" sticker, grouped and knocked off square
// ---------------------------------------------------------------------------

export const ADV = { x: 1590, y: 1712, w: 330, h: 200 };

export async function s15(page: Page): Promise<unknown> {
  await selectLayer(page, 'Tape');
  await newLayer(page, 'Advisory Box');
  await setFg(page, INK);
  await rectSelect(page, ADV.x, ADV.y, ADV.w, ADV.h);
  await fill(page);
  await setFg(page, PAPER);
  await rectSelect(page, ADV.x + 10, ADV.y + 62, ADV.w - 20, 80);
  await fill(page);
  await deselect(page);
  await effect(page, 'Stroke', { Width: 6 }, { label: 'Stroke color', hex: PAPER.toLowerCase() });
  await closeEffects(page);
  const cx = ADV.x + ADV.w / 2;
  const lines: Array<[string, string, number, string, number]> = [
    ['Adv Top', 'SCHEDULE', 34, PAPER, ADV.y + 18],
    ['Adv Mid', 'ADVISORY', 54, INK, ADV.y + 83],
    ['Adv Bottom', 'EXPLICIT DELAYS', 26, PAPER, ADV.y + 161],
  ];
  for (const [name, text, size, hex, top] of lines) {
    await blockText(page, { lines: [text], font: 'Arimo', weight: '700', size, hex, at: { x: 0, y: 1100 }, align: 'left', name, safe: true, lineHeight: 1, tracking: name === 'Adv Mid' ? -1 : 2 });
    await seatCaps(page, name, cx, top);
  }
  await shot(page, '15a-advisory');
  await selectLayer(page, 'Advisory Box');
  await selectLayer(page, 'Adv Top', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Advisory');
  await collapseGroup(page, 'Advisory');
  await rotateByHandle(page, { x: ADV.x + ADV.w + 26, y: ADV.y - 26 }, { x: cx, y: ADV.y + ADV.h / 2 }, -4, '15b-advisory-rotating');
  await page.keyboard.press('Enter');
  await pause(page, 400);
  await shot(page, '15-advisory');
  return contentBounds(page, 'Advisory Box');
}

// ---------------------------------------------------------------------------
// 16. Catalogue line and a worn barcode down the left edge
// ---------------------------------------------------------------------------

// Every edge sits on the 16 px grid, which is centred on the document.
export const BAR = { x: 24, y: 824, w: 112, h: 400 };

export async function s16(page: Page): Promise<unknown> {
  await selectLayer(page, 'Advisory');
  await blockText(page, { lines: ['PF-012  /  LP  /  33 1/3 RPM  /  SIDE A'], font: 'Space Mono', weight: '400', size: 24, hex: PAPER, at: { x: 0, y: 400 }, align: 'left', name: 'Catalogue', safe: true, lineHeight: 1, tracking: 1 });
  await placeInk(page, 'Catalogue', M, 44);
  await newLayer(page, 'Barcode');
  await setFg(page, PAPER);
  // Show Grid also turns on Snap to Grid, so the label's marquee locks to the 16 px lattice.
  await pressKey(page, "Control+'");
  await rectSelect(page, BAR.x + 3, BAR.y - 4, BAR.w - 2, BAR.h + 5);
  await shot(page, '16a-barcode-marquee-grid');
  await pressKey(page, "Control+'");
  await fill(page);
  await deselect(page);
  const label = await contentBounds(page, 'Barcode');
  await tool(page, 'pencil');
  await setFg(page, INK);
  const r = rng(1255);
  let y = BAR.y + 22;
  const bars: Array<[number, number]> = [];
  while (y < BAR.y + BAR.h - 26) {
    const size = [3, 3, 6, 9][Math.floor(r() * 4)]!;
    bars.push([y + size / 2, size]);
    y += size + 4 + Math.floor(r() * 3) * 3;
  }
  for (const size of [3, 6, 9]) {
    await toolOption(page, 'Size', size);
    for (const [by, s] of bars) if (s === size) await polyline(page, [{ x: BAR.x + 14, y: by }, { x: BAR.x + BAR.w - 14, y: by }]);
  }
  await shot(page, '16b-barcode-bars');
  // Scuff it with a soft, low-opacity eraser, like a sticker that has been in a pocket.
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 70);
  await toolOption(page, 'Opacity', 35);
  await dragDoc(page, [{ x: BAR.x + 10, y: BAR.y + 250 }, { x: BAR.x + 60, y: BAR.y + 300 }, { x: BAR.x + 120, y: BAR.y + 340 }], { steps: 4 });
  await dragDoc(page, [{ x: BAR.x + 90, y: BAR.y - 10 }, { x: BAR.x + 110, y: BAR.y + 60 }], { steps: 4 });
  await toolOption(page, 'Opacity', 100);
  // Tear a corner off: lasso it and press Delete.
  await lassoSelect(page, [{ x: BAR.x + BAR.w + 10, y: BAR.y + BAR.h - 70 }, { x: BAR.x + BAR.w + 10, y: BAR.y + BAR.h + 10 }, { x: BAR.x + 30, y: BAR.y + BAR.h + 10 }, { x: BAR.x + 58, y: BAR.y + BAR.h - 22 }, { x: BAR.x + 80, y: BAR.y + BAR.h - 40 }]);
  await shot(page, '16c-torn-corner-lasso');
  await pressKey(page, 'Delete');
  await deselect(page);
  await rotateLayerSelection(page, 'Barcode', 3);
  await shot(page, '16-barcode');
  return label;
}

/** Select a layer's pixels and turn them a few degrees with the handle, then commit. */
export async function rotateLayerSelection(page: Page, name: string, degrees: number): Promise<void> {
  await selectAlpha(page, name);
  const b = (await contentBounds(page, name))!;
  await rotateByHandle(page, { x: b.x1 + 20, y: b.y0 - 20 }, { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, degrees);
  await page.keyboard.press('Enter');
  await pause(page, 300);
  await deselect(page);
}

// ---------------------------------------------------------------------------
// 17. Finish: punch up the board, split its channels, photocopy grain
// ---------------------------------------------------------------------------

export async function s17(page: Page): Promise<unknown> {
  await selectLayer(page, 'Board');
  await filter(page, 'Hue/Saturation...', { Saturation: 35, Lightness: 4 });
  await filter(page, 'Chromatic Aberration...', { Amount: 5, Direction: 20 });
  await shot(page, '17a-board-punched');
  await selectTop(page);
  await newLayer(page, 'Photocopy');
  await setFg(page, '#808080');
  await menu(page, 'Select', 'All');
  await fill(page);
  await deselect(page);
  await filter(page, 'Texture...', { Amount: 70, Size: 2.5, Detail: 60, Contrast: 35 }, ['Rough']);
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 55);
  await shot(page, '17b-photocopy-grain');
  // Toner speckle on the blue field only: noise, thresholded to specks, multiplied, masked off the board.
  await newLayer(page, 'Toner');
  await setFg(page, '#FFFFFF');
  await menu(page, 'Select', 'All');
  await fill(page);
  await deselect(page);
  await filter(page, 'Add Noise...', { Amount: 100 }, ['Mono']);
  await filter(page, 'Threshold...', { Level: 40 });
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await selectAlpha(page, 'Board');
  await pressKey(page, 'Control+Shift+i');
  await shot(page, '17c-board-inverse');
  await selectLayer(page, 'Toner');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 500);
  await deselect(page);
  await layerThumb(page, 'Toner');
  // The sticker gets its own rougher print.
  await expandGroup(page, 'Advisory');
  await selectLayer(page, 'Advisory Box');
  await filter(page, 'Texture...', { Amount: 45, Size: 2, Contrast: 50 }, ['Rough']);
  await shot(page, '17-photocopy-grain');
  return null;
}

// ---------------------------------------------------------------------------
// 18. Undo the grain stage step by step, then redo it: nothing drifts
// ---------------------------------------------------------------------------

export async function s18(page: Page): Promise<unknown> {
  const snap = async () => ({ toner: await layerHash(page, 'Toner'), props: await layerProps(page, 'Toner'), sticker: await layerHash(page, 'Advisory Box'), grain: await layerHash(page, 'Photocopy') });
  const done = await snap();
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+z');
  await pause(page, 600);
  const undone = await snap();
  await shot(page, '18a-grain-undone');
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+Shift+z');
  await pause(page, 600);
  const redone = await snap();
  await shot(page, '18-grain-redone');
  return { done, undone, redone };
}

export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await tool(page, 'move');
  await pressKey(page, 'Control+0');
  await shot(page, '99-final-editor');
  const out = process.env.LA_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Late Arrivals.png`);
  await download(page, 'File', 'Save Project', `${out}/Late Arrivals.lopsy`);
  await menu(page, 'View', 'Show Guides');
}

/** Reopen the saved project through the New Document dialog's Open File… and re-export it. */
export async function reopenCheck(page: Page): Promise<void> {
  const out = process.env.LA_OUT_DIR ?? 'e2e/screenshots';
  await page.goto(process.env.LA_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  const fc = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Open File/ }).click();
  const chooser = await fc;
  await chooser.setFiles(`${out}/Late Arrivals.lopsy`, { timeout: 180000 });
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 6000);
  await shot(page, '98-reopened');
  await download(page, 'File', 'Quick Export PNG', `${out}/Late Arrivals reopened.png`);
}

/** Walk up from the ink's top until the cursor shows the frame's top-edge (ns-resize) handle. */
export async function skewHandleY(page: Page, x: number, inkTop: number): Promise<number> {
  for (let y = inkTop; y > inkTop - 160; y -= 4) {
    const sp = await docToScreen(page, x, y);
    await page.mouse.move(sp.x, sp.y);
    const cur = await page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, sp);
    if (cur === 'ns-resize') return y;
  }
  throw new Error('no top-edge handle above ' + inkTop);
}

export async function expandGroup(page: Page, name: string): Promise<void> {
  const id = await layerIdByName(page, name);
  const btn = page.locator(`[data-layer-id="${id}"]`).locator(`button[aria-label="Expand group ${name}"]`);
  if (await btn.count()) await btn.first().click();
  await pause(page, 150);
}
