import type { Page } from '@playwright/test';

import { copyFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, layerOpacity, toolOption, polyline, nudge,
  pressKey, vGuide, hGuide, setFont, clickDoc, activeLayerId, contentBounds, effect, docToScreen,
  selectModify, ellipseSelect, moveBy, dragDoc, rectSelect, rotateSelection, scaleSelection, lassoSelect,
  layerIdByName, selectAlpha, type Pt,
} from './composition-royal-zeppelin.steps.ts';

const FIXTURES = 'e2e/fixtures/royal-zeppelin';

// Palette: a vaporwave dusk. Indigo night fading through orchid and hot pink
// to a peach horizon, a gold-to-magenta sun, cyan neon linework.
export const NIGHT = '#140832';
export const INDIGO = '#2B0F5C';
export const ORCHID = '#7A2A9C';
export const HOTPINK = '#FF3D8B';
export const PEACH = '#FFB38A';
export const GOLD = '#FFE66B';
export const CYAN = '#3DF5FF';
export const MINT = '#B9FFF4';
export const FLOOR = '#12052B';
export const WIN_GREY = '#C3C3C3';
export const WIN_NAVY = '#0A1E7A';

export const MARGIN = 60;
export const CX = Math.round(DOC_W / 2);
export const HORIZON = 1080;

// ---------------------------------------------------------------------------
// Text helpers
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

// ---------------------------------------------------------------------------
// 1. Dusk sky
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.RZ_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, NIGHT);
  await fill(page);
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Sky');
  await setGradient(page, 'linear', [
    { pos: 0, hex: NIGHT }, { pos: 0.4, hex: INDIGO }, { pos: 0.68, hex: ORCHID }, { pos: 0.88, hex: HOTPINK }, { pos: 1, hex: PEACH },
  ]);
  await gradientDrag(page, { x: CX, y: 0 }, { x: CX, y: HORIZON });
  await shot(page, '01-dusk-sky');
}

// ---------------------------------------------------------------------------
// 2. Guides and the sliced sun
// ---------------------------------------------------------------------------

export const SUN = { cx: CX, cy: 870, r: 330 };
// Slats get thicker toward the horizon.
export const SLATS: Array<{ y: number; h: number }> = [
  { y: 860, h: 7 }, { y: 902, h: 11 }, { y: 942, h: 15 }, { y: 982, h: 19 }, { y: 1022, h: 24 }, { y: 1062, h: 30 },
];

export async function s02(page: Page): Promise<void> {
  for (const x of [MARGIN, CX, DOC_W - MARGIN]) await vGuide(page, x);
  for (const y of [MARGIN, HORIZON, DOC_H - MARGIN]) await hGuide(page, y);
  await shot(page, '02a-guides');
  await newLayer(page, 'Sun');
  await ellipseSelect(page, SUN.cx, SUN.cy, SUN.r, SUN.r);
  await setGradient(page, 'linear', [{ pos: 0, hex: GOLD }, { pos: 0.5, hex: '#FF9A3C' }, { pos: 1, hex: HOTPINK }]);
  await gradientDrag(page, { x: SUN.cx, y: SUN.cy - SUN.r }, { x: SUN.cx, y: HORIZON });
  await shot(page, '02b-sun-gradient');
  // Venetian slats: one marquee, then Shift-drag to add the rest.
  await rectSelect(page, SUN.cx - SUN.r - 20, SLATS[0]!.y, SUN.r * 2 + 40, SLATS[0]!.h);
  for (const s of SLATS.slice(1)) {
    await dragDoc(page, [{ x: SUN.cx - SUN.r - 20, y: s.y }, { x: SUN.cx + SUN.r + 20, y: s.y + s.h }], { steps: 6, modifiers: ['Shift'] });
  }
  await shot(page, '02c-slat-marquees');
  await pressKey(page, 'Delete');
  await deselect(page);
  await effect(page, 'Outer Glow', { Size: 70, Opacity: 55 }, { label: 'Glow color', hex: HOTPINK.toLowerCase() });
  await closeEffects(page);
  await shot(page, '02-sliced-sun');
}

// ---------------------------------------------------------------------------
// 3. Neon mountains on the horizon
// ---------------------------------------------------------------------------

export const RIDGE_BACK: Pt[] = [
  { x: -10, y: HORIZON + 4 }, { x: -10, y: 960 }, { x: 70, y: 905 }, { x: 150, y: 950 }, { x: 240, y: 870 },
  { x: 330, y: 945 }, { x: 400, y: 990 }, { x: 470, y: HORIZON + 4 },
];
export const RIDGE_RIGHT: Pt[] = [
  { x: 800, y: HORIZON + 4 }, { x: 880, y: 1000 }, { x: 960, y: 930 }, { x: 1030, y: 975 }, { x: 1120, y: 880 },
  { x: 1200, y: 940 }, { x: DOC_W + 10, y: 900 }, { x: DOC_W + 10, y: HORIZON + 4 },
];

export async function s03(page: Page): Promise<void> {
  await newLayer(page, 'Mountains');
  await lassoSelect(page, RIDGE_BACK);
  await tool(page, 'lasso');
  const closed = [...RIDGE_RIGHT, RIDGE_RIGHT[0]!];
  await dragDoc(page, closed, { modifiers: ['Shift'] });
  await shot(page, '03a-ridge-lasso');
  await setGradient(page, 'linear', [{ pos: 0, hex: ORCHID }, { pos: 1, hex: FLOOR }]);
  await gradientDrag(page, { x: CX, y: 870 }, { x: CX, y: HORIZON });
  await deselect(page);
  await effect(page, 'Stroke', { Width: 3 }, { label: 'Stroke color', hex: CYAN.toLowerCase() });
  await effect(page, 'Outer Glow', { Size: 18, Opacity: 60 }, { label: 'Glow color', hex: CYAN.toLowerCase() });
  await closeEffects(page);
  await shot(page, '03-neon-mountains');
}

// ---------------------------------------------------------------------------
// 4. Floor and the perspective grid
// ---------------------------------------------------------------------------

async function duplicateLayer(page: Page): Promise<void> {
  await page.locator('[aria-label="Duplicate Layer"]').click();
  await pause(page, 250);
}

/** Duplicate the layer, nudge the copy, merge it down: doubles the lines. */
async function doubleLines(page: Page, offsets: number[], axis: 'x' | 'y'): Promise<void> {
  await tool(page, 'move');
  for (const d of offsets) {
    await duplicateLayer(page);
    await nudge(page, axis === 'x' ? d : 0, axis === 'y' ? d : 0);
    await pressKey(page, 'Control+e');
  }
}

export const GRID_STEP = 80;

export async function s04(page: Page): Promise<void> {
  await newLayer(page, 'Floor');
  await rectSelect(page, -20, HORIZON, DOC_W + 40, DOC_H - HORIZON + 20);
  await setGradient(page, 'linear', [{ pos: 0, hex: '#3A0F5E' }, { pos: 0.35, hex: FLOOR }, { pos: 1, hex: '#05010F' }]);
  await gradientDrag(page, { x: CX, y: HORIZON }, { x: CX, y: DOC_H });
  await deselect(page);
  await shot(page, '04a-floor');
  // A flat square grid first: one column line and one row line, doubled.
  await newLayer(page, 'Grid');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, CYAN);
  const x0 = CX - 7 * GRID_STEP;
  await polyline(page, [{ x: x0, y: HORIZON }, { x: x0, y: DOC_H + 4 }]);
  await doubleLines(page, [GRID_STEP, 2 * GRID_STEP, 4 * GRID_STEP, 8 * GRID_STEP], 'x');
  await newLayer(page, 'Grid Rows');
  await tool(page, 'pencil');
  await polyline(page, [{ x: -4, y: HORIZON }, { x: DOC_W + 4, y: HORIZON }]);
  await doubleLines(page, [GRID_STEP, 2 * GRID_STEP, 4 * GRID_STEP], 'y');
  await pressKey(page, 'Control+e');
  await shot(page, '04b-flat-grid');
  // Perspective: drag a bottom corner outward; the other mirrors it.
  await rectSelect(page, 0, HORIZON, DOC_W, DOC_H - HORIZON);
  await tool(page, 'move');
  await page.locator('button:has-text("Perspective")').click();
  await pause(page, 200);
  const c = await docToScreen(page, 0, DOC_H);
  const t = await docToScreen(page, -1100, DOC_H);
  await page.mouse.move(c.x, c.y);
  await pause(page, 150);
  await page.mouse.down();
  await page.mouse.move(t.x, t.y, { steps: 12 });
  await page.mouse.up();
  await pause(page, 400);
  await shot(page, '04c-perspective-drag');
  await page.keyboard.press('Enter');
  await pause(page, 400);
  await page.locator('button:has-text("Free")').click().catch(() => {});
  await deselect(page);
  await renameActive(page, 'Grid');
  await effect(page, 'Outer Glow', { Size: 14, Opacity: 70 }, { label: 'Glow color', hex: CYAN.toLowerCase() });
  await closeEffects(page);
  await shot(page, '04-perspective-grid');
}

// ---------------------------------------------------------------------------
// 5. The airship: drop the photo, trace it with the Lasso, knock out the sky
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

// The USS Macon's silhouette in the 1600 px photo: top fin, back of the hull,
// nose, belly, lower fin, port fin and tail cone. Struts and cables stay out.
export const MACON_OUTLINE: Pt[] = [
  { x: 521, y: 76 }, { x: 547, y: 84 }, { x: 600, y: 130 }, { x: 645, y: 180 }, { x: 688, y: 245 }, { x: 704, y: 305 },
  { x: 716, y: 354 }, { x: 790, y: 372 }, { x: 870, y: 392 }, { x: 945, y: 425 }, { x: 1010, y: 468 }, { x: 1065, y: 515 },
  { x: 1115, y: 570 }, { x: 1160, y: 630 }, { x: 1198, y: 690 }, { x: 1228, y: 752 }, { x: 1244, y: 812 }, { x: 1242, y: 872 },
  { x: 1222, y: 915 }, { x: 1195, y: 950 }, { x: 1150, y: 985 }, { x: 1090, y: 1015 }, { x: 1000, y: 1030 }, { x: 900, y: 1032 },
  { x: 820, y: 1020 }, { x: 750, y: 998 }, { x: 708, y: 975 }, { x: 699, y: 1010 }, { x: 690, y: 1050 }, { x: 662, y: 1062 },
  { x: 640, y: 1058 }, { x: 580, y: 1030 }, { x: 517, y: 998 }, { x: 512, y: 900 }, { x: 515, y: 748 }, { x: 488, y: 718 },
  { x: 440, y: 680 }, { x: 400, y: 648 }, { x: 362, y: 642 }, { x: 300, y: 632 }, { x: 230, y: 618 }, { x: 160, y: 614 },
  { x: 124, y: 612 }, { x: 72, y: 560 }, { x: 110, y: 550 }, { x: 220, y: 548 }, { x: 330, y: 544 }, { x: 337, y: 515 },
  { x: 336, y: 480 }, { x: 352, y: 446 }, { x: 385, y: 414 }, { x: 440, y: 388 }, { x: 519, y: 360 }, { x: 518, y: 250 },
];

/** Catmull-Rom through a closed outline, so the lasso drag follows curves instead of chords. */
export function smoothClosed(pts: Pt[], sub: number): Pt[] {
  const out: Pt[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!, p1 = pts[i]!, p2 = pts[(i + 1) % n]!, p3 = pts[(i + 2) % n]!;
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  return out;
}

export async function s05(page: Page): Promise<unknown> {
  await selectLayer(page, 'Grid');
  await dropPhoto(page, 'uss-macon-mooring-mast.jpg');
  await renameActive(page, 'Airship');
  await shot(page, '05a-photo-dropped');
  await deselect(page);
  const b = (await contentBounds(page, 'Airship'))!;
  const s = (b.x1 - b.x0 + 1) / 1600;
  const outline = smoothClosed(MACON_OUTLINE, 4).map((p) => ({ x: b.x0 + p.x * s, y: b.y0 + p.y * s }));
  await lassoSelect(page, outline);
  await shot(page, '05b-lasso-trace');
  await selectModify(page, 'Feather', 1.5);
  await pressKey(page, 'Control+Shift+i');
  await shot(page, '05c-inverse');
  await pressKey(page, 'Delete');
  await deselect(page);
  await shot(page, '05d-sky-knocked-out');
  return { b, s };
}

// ---------------------------------------------------------------------------
// 6. Scale and tilt the airship, then a Gradient Map duotone on its group
// ---------------------------------------------------------------------------

export const AIRSHIP_SCALE = 1.06;
export const AIRSHIP_TILT = -9;
export const AIRSHIP_CENTER: Pt = { x: 600, y: 588 };

/** Add a Gradient Map to the active group's adjustment stack and colour its stops. */
export async function gradientMap(page: Page, stops: Array<{ pos: number; hex: string }>): Promise<void> {
  await openEffectsDrawer(page);
  const drawer = page.getByTestId('effects-drawer');
  await page.locator('[aria-label="Add Adjustment"]').click();
  const item = page.getByRole('menuitem', { name: 'Gradient Map', exact: true });
  await item.waitFor({ state: 'visible' });
  await item.click();
  await pause(page, 300);
  const hex = drawer.getByRole('textbox', { name: 'Hex color', exact: true });
  const setHex = async (v: string) => {
    await hex.scrollIntoViewIfNeeded();
    await hex.fill(v.replace('#', ''));
    await hex.press('Enter');
    await pause(page, 120);
  };
  const sorted = [...stops].sort((a, b) => a.pos - b.pos);
  await drawer.getByTestId('gradient-stop-0').click();
  await setHex(sorted[0]!.hex);
  await drawer.getByTestId('gradient-stop-1').click();
  await setHex(sorted[sorted.length - 1]!.hex);
  const bar = drawer.getByTestId('gradient-bar');
  for (const st of sorted.slice(1, -1)) {
    await bar.scrollIntoViewIfNeeded();
    const bb = (await bar.boundingBox())!;
    await page.mouse.click(bb.x + st.pos * bb.width, bb.y + bb.height / 2);
    await pause(page, 120);
    await setHex(st.hex);
  }
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function openEffectsDrawer(page: Page): Promise<void> {
  const drawer = page.getByTestId('effects-drawer');
  if (await drawer.isVisible().catch(() => false)) return;
  const id = await activeLayerId(page);
  await page.locator(`[data-layer-id="${id}"]`).locator('button[aria-label*="effects"]').click();
  await drawer.waitFor({ state: 'visible' });
}

export async function s06(page: Page): Promise<unknown> {
  await selectLayer(page, 'Airship');
  await selectAlpha(page, 'Airship');
  const b0 = (await contentBounds(page, 'Airship'))!;
  const w = b0.x1 - b0.x0 + 1, h = b0.y1 - b0.y0 + 1;
  await shot(page, '06a-airship-selected');
  await scaleSelection(page, { x: b0.x1 + 1, y: b0.y1 + 1 }, w * (AIRSHIP_SCALE - 1), h * (AIRSHIP_SCALE - 1), true, '06b-airship-scaled');
  const b1 = { x0: b0.x0, y0: b0.y0, x1: b0.x0 + w * AIRSHIP_SCALE - 1, y1: b0.y0 + h * AIRSHIP_SCALE - 1 };
  await rotateSelection(page, b1, AIRSHIP_TILT, '06c-airship-rotated');
  await deselect(page);
  const b2 = (await contentBounds(page, 'Airship'))!;
  const cx = (b2.x0 + b2.x1) / 2, cy = (b2.y0 + b2.y1) / 2;
  await moveBy(page, { x: cx, y: cy }, AIRSHIP_CENTER.x - cx, AIRSHIP_CENTER.y - cy);
  await shot(page, '06d-airship-placed');
  // Group it and give the group a duotone Gradient Map.
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Airship Duotone');
  await gradientMap(page, [
    { pos: 0, hex: '#2A1060' }, { pos: 0.4, hex: '#7E1E8C' }, { pos: 0.72, hex: '#FF4F9E' }, { pos: 1, hex: '#F7A6DA' },
  ]);
  await shot(page, '06e-gradient-map');
  await closeEffects(page);
  await shot(page, '06-duotone-airship');
  return { b0, b2, after: await contentBounds(page, 'Airship') };
}

// ---------------------------------------------------------------------------
// 7. Punch the contrast and add VHS glitch slices
// ---------------------------------------------------------------------------

export const GLITCH_BANDS: Array<{ y: number; h: number; dx: number }> = [
  { y: 430, h: 10, dx: 22 }, { y: 560, h: 14, dx: -26 }, { y: 655, h: 6, dx: 16 }, { y: 742, h: 12, dx: 28 },
];

export async function s07(page: Page): Promise<unknown> {
  await selectLayer(page, 'Airship');
  await filter(page, 'Brightness/Contrast...', { Brightness: 8, Contrast: 34 });
  await shot(page, '07a-contrast');
  for (const g of GLITCH_BANDS) {
    await rectSelect(page, -20, g.y, DOC_W + 40, g.h);
    await shot(page, `07b-glitch-band-${g.y}`);
    await moveBy(page, { x: 640, y: g.y + g.h / 2 }, g.dx, 0);
  }
  await deselect(page);
  await shot(page, '07c-glitch-slices');
  await shot(page, '07-glitched-airship');
  return contentBounds(page, 'Airship');
}

// ---------------------------------------------------------------------------
// 8. Masthead behind the airship, kicker on top
// ---------------------------------------------------------------------------

export async function s08(page: Page): Promise<unknown> {
  // New layers go above the active one: start from the Grid so the masthead sits under the airship group.
  await selectLayer(page, 'Grid');
  await blockText(page, { lines: ['ZEPHYR'], font: 'Monoton', size: 237, hex: '#FF71CE', at: { x: CX, y: 96 }, align: 'center', name: 'Masthead' });
  await shot(page, '08a-masthead-typed');
  const b0 = (await contentBounds(page, 'Masthead'))!;
  await tool(page, 'move');
  await nudge(page, Math.round(CX - (b0.x0 + b0.x1) / 2), 118 - b0.y0);
  await effect(page, 'Outer Glow', { Size: 26, Opacity: 80 }, { label: 'Glow color', hex: '#ff2e97' });
  await closeEffects(page);
  await shot(page, '08b-masthead-glow');
  await selectLayer(page, 'Masthead');
  await blockText(page, { lines: ['THE QUARTERLY OF SLOW AIR TRAVEL'], font: 'VT323', size: 30, hex: MINT, at: { x: MARGIN, y: 52 }, align: 'left', name: 'Kicker Left', tracking: 3 });
  await blockText(page, { lines: ['VOL.07  SUMMER 1995  \u00a5980'], font: 'VT323', size: 30, hex: MINT, at: { x: DOC_W - MARGIN, y: 52 }, align: 'right', name: 'Kicker Right', tracking: 3 });
  await shot(page, '08-masthead');
  return { masthead: await contentBounds(page, 'Masthead'), kl: await contentBounds(page, 'Kicker Left'), kr: await contentBounds(page, 'Kicker Right') };
}

// ---------------------------------------------------------------------------
// 9. The cover line: script title, tilted to match the airship
// ---------------------------------------------------------------------------

async function collapseGroup(page: Page, name: string): Promise<void> {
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

export async function s09(page: Page): Promise<unknown> {
  // Collapse the airship group so new layers land above it, not inside it.
  await selectLayer(page, 'Airship Duotone');
  await collapseGroup(page, 'Airship Duotone');
  await blockText(page, { lines: ['Royal  Zeppelin'], font: 'Mr Dafoe', size: 190, hex: '#FFF4FB', at: { x: CX, y: 1104 }, align: 'center', name: 'Title Script', tracking: 0 });
  await shot(page, '09a-script-typed');
  await effect(page, 'Stroke', { Width: 5 }, { label: 'Stroke color', hex: HOTPINK.toLowerCase() });
  await effect(page, 'Drop Shadow', { 'Offset X': 10, 'Offset Y': 12, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: '#2b0f5c' });
  await effect(page, 'Outer Glow', { Size: 30, Opacity: 55 }, { label: 'Glow color', hex: HOTPINK.toLowerCase() });
  await closeEffects(page);
  await shot(page, '09b-script-effects');
  // Rotate the live text by its own corner handle.
  await tool(page, 'move');
  await rotateTextLayer(page, 'Title Script', -7, '09c-script-rotating');
  // Back to the group before the next text: with a text layer selected, the
  // options bar restyles that layer.
  await selectLayer(page, 'Airship Duotone');
  // A dark band under the deck keeps the grid lines from striking through it.
  await newLayer(page, 'Deck Band');
  await rectSelect(page, MARGIN, 1418, DOC_W - 2 * MARGIN, 44);
  await setFg(page, '#120A2E');
  await fill(page);
  await deselect(page);
  await layerOpacity(page, 82);
  await blockText(page, { lines: ['FIRST CLASS ABOVE THE CLOUDS'], font: 'Syncopate', weight: '700', size: 28, hex: MINT, at: { x: CX, y: 1420 }, align: 'center', name: 'Title Deck', tracking: 6 });
  await effect(page, 'Stroke', { Width: 2 }, { label: 'Stroke color', hex: '#0d0628' });
  await closeEffects(page);
  const db = (await contentBounds(page, 'Title Deck'))!;
  await tool(page, 'move');
  await nudge(page, Math.round(CX - (db.x0 + db.x1) / 2), Math.round(1440 - (db.y0 + db.y1) / 2));
  await shot(page, '09-cover-line');
  return { title: await contentBounds(page, 'Title Script'), deck: await contentBounds(page, 'Title Deck') };
}

// ---------------------------------------------------------------------------
// 10. Group the cover line and move it as one, snapped to the grid
// ---------------------------------------------------------------------------

export async function s10(page: Page): Promise<unknown> {
  await selectLayer(page, 'Title Script');
  await selectLayer(page, 'Deck Band', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Cover Line');
  await pressKey(page, "Control+'");
  await shot(page, '10a-grid-on');
  const before = await contentBounds(page, 'Title Deck');
  await tool(page, 'move');
  const t = (await contentBounds(page, 'Title Script'))!;
  await moveBy(page, { x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 }, 0, -34);
  await shot(page, '10b-group-moved-snapped');
  const after = await contentBounds(page, 'Title Deck');
  // Undo the group move and redo it: the deck goes back and returns exactly.
  await pressKey(page, 'Control+z');
  const undone = await contentBounds(page, 'Title Deck');
  await pressKey(page, 'Control+Shift+z');
  const redone = await contentBounds(page, 'Title Deck');
  await pressKey(page, "Control+'");
  return { before, after, undone, redone };
}


// ---------------------------------------------------------------------------
// 11. Vertical katakana down the right margin, and sparkles
// ---------------------------------------------------------------------------

async function verticalToggle(page: Page, on: boolean): Promise<void> {
  const btn = page.locator('role=toolbar >> button[title="Vertical text"]');
  const pressed = (await btn.getAttribute('aria-pressed')) === 'true';
  if (pressed !== on) await btn.click();
  await pause(page, 150);
}

export const SPARKLES: Array<{ x: number; y: number; r: number }> = [
  { x: 150, y: 372, r: 26 }, { x: 236, y: 470, r: 12 }, { x: 1060, y: 346, r: 17 },
];

export async function s11(page: Page): Promise<unknown> {
  await selectLayer(page, 'Cover Line');
  await collapseGroup(page, 'Cover Line');
  await tool(page, 'text');
  await verticalToggle(page, true);
  await blockText(page, { lines: ['\u30ed\u30a4\u30e4\u30eb\u30fb\u30c4\u30a7\u30c3\u30da\u30ea\u30f3\u53f7'], font: 'Dela Gothic One', size: 30, hex: CYAN, at: { x: 1150, y: 340 }, align: 'left', name: 'Katakana', tracking: 2 });
  await shot(page, '11a-vertical-katakana');
  const k0 = (await contentBounds(page, 'Katakana'))!;
  await tool(page, 'move');
  await nudge(page, DOC_W - MARGIN - k0.x1, 340 - k0.y0);
  await effect(page, 'Outer Glow', { Size: 8, Opacity: 75 }, { label: 'Glow color', hex: '#3ff3ff' });
  await closeEffects(page);
  // Four-point sparkles in the sky.
  await selectLayer(page, 'Cover Line');
  await newLayer(page, 'Sparkles');
  // Vertical off again now that a raster layer is active (with a text layer
  // active, the toggle would restyle that layer).
  await tool(page, 'text');
  await verticalToggle(page, false);
  await setFg(page, '#FFFFFF');
  for (const sp of SPARKLES) {
    await lassoSelect(page, sparkle(sp.x, sp.y, sp.r));
    await fill(page);
  }
  await deselect(page);
  await effect(page, 'Outer Glow', { Size: 22, Opacity: 85 }, { label: 'Glow color', hex: '#ff9ad5' });
  await closeEffects(page);
  await shot(page, '11-katakana-sparkles');
  return { k: await contentBounds(page, 'Katakana') };
}

/** Four-point sparkle with pinched sides. */
function sparkle(cx: number, cy: number, r: number): Pt[] {
  const out: Pt[] = [];
  const n = 48;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t), si = Math.sin(t);
    out.push({ x: cx + Math.sign(c) * Math.pow(Math.abs(c), 3) * r, y: cy + Math.sign(si) * Math.pow(Math.abs(si), 3) * r * 1.35 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 12. A Windows 95 dialog for the cover stories
// ---------------------------------------------------------------------------

export const WIN = { x0: 60, y0: 1466, x1: 580, y1: 1590 };

export async function s12(page: Page): Promise<unknown> {
  await selectLayer(page, 'Sparkles');
  await newLayer(page, 'Window');
  await rectSelect(page, WIN.x0, WIN.y0, WIN.x1 - WIN.x0, WIN.y1 - WIN.y0);
  await setFg(page, WIN_GREY);
  await fill(page);
  await deselect(page);
  // Bevel: light top and left edges, dark bottom and right.
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, '#FFFFFF');
  await polyline(page, [{ x: WIN.x0 + 1, y: WIN.y1 - 2 }, { x: WIN.x0 + 1, y: WIN.y0 + 1 }, { x: WIN.x1 - 2, y: WIN.y0 + 1 }]);
  await setFg(page, '#404040');
  await polyline(page, [{ x: WIN.x0 + 1, y: WIN.y1 - 1 }, { x: WIN.x1 - 1, y: WIN.y1 - 1 }, { x: WIN.x1 - 1, y: WIN.y0 + 1 }]);
  await effect(page, 'Drop Shadow', { 'Offset X': 9, 'Offset Y': 9, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: '#05010f' });
  await closeEffects(page);
  await shot(page, '12a-window-body');
  // Title bar: a navy-to-blue gradient inside a marquee.
  await newLayer(page, 'Title Bar');
  await rectSelect(page, WIN.x0 + 4, WIN.y0 + 4, WIN.x1 - WIN.x0 - 8, 26);
  await setGradient(page, 'linear', [{ pos: 0, hex: WIN_NAVY }, { pos: 1, hex: '#1084D0' }]);
  await gradientDrag(page, { x: WIN.x0 + 4, y: WIN.y0 + 16 }, { x: WIN.x1 - 4, y: WIN.y0 + 16 });
  await deselect(page);
  // Close button with a pencil X.
  await rectSelect(page, WIN.x1 - 26, WIN.y0 + 7, 19, 19);
  await setFg(page, WIN_GREY);
  await fill(page);
  await deselect(page);
  await tool(page, 'pencil');
  await setFg(page, '#000000');
  await polyline(page, [{ x: WIN.x1 - 22, y: WIN.y0 + 11 }, { x: WIN.x1 - 11, y: WIN.y0 + 22 }]);
  await polyline(page, [{ x: WIN.x1 - 11, y: WIN.y0 + 11 }, { x: WIN.x1 - 22, y: WIN.y0 + 22 }]);
  await shot(page, '12b-title-bar');
  await blockText(page, { lines: ['COVER_STORIES.TXT'], font: 'VT323', size: 24, hex: '#FFFFFF', at: { x: WIN.x0 + 12, y: WIN.y0 + 4 }, align: 'left', name: 'Window Title', tracking: 1, lineHeight: 1.1 });
  await selectLayer(page, 'Title Bar');
  await blockText(page, {
    lines: ['> 47 HOURS TO RIO, BY AIR', '> SLEEPING BERTHS AT 2,000 FT', '> THE LAST MOORING MAST'],
    font: 'VT323', size: 24, hex: '#141414', at: { x: WIN.x0 + 14, y: WIN.y0 + 36 }, align: 'left', name: 'Window Text', tracking: 1, lineHeight: 1.1,
  });
  // Seat the copy: equal space under the title bar and above the bottom bevel.
  const wt = (await contentBounds(page, 'Window Text'))!;
  await tool(page, 'move');
  await nudge(page, 0, Math.round((WIN.y0 + 30 + WIN.y1 - 2) / 2 - (wt.y0 + wt.y1) / 2));
  await shot(page, '12c-window-text');
  await selectLayer(page, 'Window');
  await selectLayer(page, 'Window Title', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Win95 Window');
  await collapseGroup(page, 'Win95 Window');
  await shot(page, '12-win95-window');
  return { title: await contentBounds(page, 'Window Title'), text: await contentBounds(page, 'Window Text') };
}

// ---------------------------------------------------------------------------
// 13. Barcode box
// ---------------------------------------------------------------------------

export const BAR = { x0: 1045, y0: 1466, x1: 1215, y1: 1590 };
// Bar positions and pencil sizes, left to right.
export const BARS: Array<[number, number]> = [
  [1060, 3], [1066, 2], [1072, 4], [1080, 2], [1085, 2], [1092, 5], [1100, 2], [1106, 3], [1113, 2], [1119, 4],
  [1127, 2], [1131, 3], [1138, 2], [1144, 5], [1152, 2], [1158, 3], [1165, 2], [1170, 4], [1178, 2], [1184, 3], [1191, 2], [1197, 4],
];

export async function s13(page: Page): Promise<unknown> {
  await selectLayer(page, 'Win95 Window');
  await newLayer(page, 'Barcode');
  await rectSelect(page, BAR.x0, BAR.y0, BAR.x1 - BAR.x0, BAR.y1 - BAR.y0);
  await setFg(page, '#F2ECFF');
  await fill(page);
  await deselect(page);
  await tool(page, 'pencil');
  await setFg(page, '#000000');
  for (const [x, w] of BARS) {
    await toolOption(page, 'Size', w);
    await polyline(page, [{ x, y: BAR.y0 + 14 }, { x, y: BAR.y1 - 34 }]);
  }
  await blockText(page, { lines: ['4 910197 0795 07'], font: 'VT323', size: 22, hex: '#000000', at: { x: (BAR.x0 + BAR.x1) / 2, y: BAR.y1 - 30 }, align: 'center', name: 'Barcode Digits', tracking: 1, lineHeight: 1.1 });
  await shot(page, '13-barcode');
  return contentBounds(page, 'Barcode Digits');
}

// ---------------------------------------------------------------------------
// 14. Scanlines and grain; undo four steps and redo them
// ---------------------------------------------------------------------------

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

async function layerProps(page: Page, name: string): Promise<string> {
  return page.evaluate((n) => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ name: string; opacity: number; blendMode: string }> } };
    };
    const l = store.getState().document.layers.find((x) => x.name === n);
    return l ? `${l.opacity.toFixed(2)}/${l.blendMode}` : 'missing';
  }, name);
}

export async function s14(page: Page): Promise<unknown> {
  await selectLayer(page, 'Katakana');
  await newLayer(page, 'Scanlines');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 1);
  await setFg(page, '#000000');
  await polyline(page, [{ x: -4, y: 1 }, { x: DOC_W + 4, y: 1 }]);
  await doubleLines(page, [4, 8, 16, 32, 64, 128, 256, 512, 1024], 'y');
  await layerOpacity(page, 14);
  await shot(page, '14a-scanlines');
  // Grain: mid grey, mono Gaussian noise, Overlay.
  await newLayer(page, 'Grain');
  const before = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await setFg(page, '#808080');
  await fill(page);
  await filter(page, 'Add Noise...', { Amount: 21 }, ['Mono', 'Gaussian']);
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 40);
  const done = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '14b-grain');
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+z');
  const undone = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '14c-undone-x4');
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+Shift+z');
  const redone = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '14-grain-redone');
  return { before, done, undone, redone };
}

// ---------------------------------------------------------------------------
// Finish: export the PNG and save the project
// ---------------------------------------------------------------------------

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

export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await tool(page, 'move');
  await shot(page, '99-final-editor');
  const out = process.env.RZ_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Royal Zeppelin.png`);
  await download(page, 'File', 'Save Project', `${out}/Royal Zeppelin.lopsy`);
  await menu(page, 'View', 'Show Guides');
}
