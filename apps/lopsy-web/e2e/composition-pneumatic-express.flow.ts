import type { Page } from '@playwright/test';

import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, layerOpacity, toolOption, polyline, nudge,
  pressKey, vGuide, hGuide, setFont, clickDoc, activeLayerId, contentBounds, effect, docToScreen,
  selectModify, moveBy, dragDoc, rectSelect, ellipseSelect, rotateSelection, scaleSelection, lassoSelect,
  layerIdByName, selectAlpha, openEffects, bezierPts, ellipsePts, sparklePts, centerContentOn, type Pt,
} from './composition-pneumatic-express.steps.ts';

// Palette: a 1950s World's Fair travel poster. Midnight-teal sky falling to a
// coral and apricot horizon, mint and cream architecture, chrome and a coral
// stripe on the capsule, navy title band.
export const NAVY = '#0B2440';
export const TEAL = '#1F5C73';
export const CORAL = '#F08A5D';
export const APRICOT = '#FBD38D';
export const CREAM = '#F6E7C8';
export const MINT = '#9CE6CF';
export const RED = '#E0533D';
export const MUSTARD = '#F2B544';
export const FAR_CITY = '#2E6B7A';
export const NEAR_CITY = '#12304A';

export const HORIZON = 1240;
export const DOME = { x: 790, y: 1110, r: 190 };

// ---------------------------------------------------------------------------
// Generic dialog helpers
// ---------------------------------------------------------------------------

export async function dialogFilter(
  page: Page, item: string, params: Record<string, number>, opts: { buttons?: string[]; selects?: Record<string, string>; shotName?: string } = {},
): Promise<void> {
  await menu(page, 'Filter', item);
  const title = item.replace(/\.\.\.$/, '');
  const modal = page.locator(`[role="dialog"][aria-label="${title}"]`);
  await modal.waitFor({ state: 'visible' });
  for (const [label, value] of Object.entries(opts.selects ?? {})) {
    await modal.locator(`select[aria-label="${label}"]`).first().selectOption({ label: value });
  }
  for (const b of opts.buttons ?? []) await modal.getByRole('button', { name: b, exact: true }).click();
  for (const [label, value] of Object.entries(params)) {
    const input = modal.locator(`[aria-label="${label} value"]`).first();
    await input.fill(String(value));
    await input.press('Tab');
  }
  await pause(page, 500);
  if (opts.shotName) await shot(page, opts.shotName);
  await modal.getByRole('button', { name: 'Apply' }).click();
  await pause(page, 700);
}

export async function download(page: Page, top: string, item: string, path: string): Promise<void> {
  const dl = page.waitForEvent('download', { timeout: 180000 });
  await menu(page, top, item);
  const d = await dl;
  await d.saveAs(path);
  await pause(page, 300);
}

/** Closed outline of a tapered band around a cubic bezier centreline. */
export function taperedBand(p0: Pt, p1: Pt, p2: Pt, p3: Pt, w0: number, w1: number, n = 32): Pt[] {
  const c = bezierPts(p0, p1, p2, p3, n);
  const top: Pt[] = [], bot: Pt[] = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[Math.max(0, i - 1)]!, b = c[Math.min(c.length - 1, i + 1)]!;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const w = (w0 + (w1 - w0) * Math.pow(i / (c.length - 1), 0.8)) / 2;
    top.push({ x: c[i]!.x + nx * w, y: c[i]!.y + ny * w });
    bot.push({ x: c[i]!.x - nx * w, y: c[i]!.y - ny * w });
  }
  return [...top, ...bot.reverse()];
}

/** The centreline point and offset curve of a band at fraction `side` (-1 top … 1 bottom). */
export function bandLine(p0: Pt, p1: Pt, p2: Pt, p3: Pt, w0: number, w1: number, side: number, t0 = 0, t1 = 1, n = 24): Pt[] {
  const c = bezierPts(p0, p1, p2, p3, 64);
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const t = t0 + (t1 - t0) * (k / n);
    const i = Math.round(t * 64);
    const a = c[Math.max(0, i - 1)]!, b = c[Math.min(64, i + 1)]!;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const w = (w0 + (w1 - w0) * Math.pow(i / 64, 0.8)) / 2;
    out.push({ x: c[i]!.x - nx * w * side, y: c[i]!.y - ny * w * side });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. New document and the airbrushed sky
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.PE_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Sky');
  await setGradient(page, 'linear', [
    { pos: 0, hex: NAVY }, { pos: 0.4, hex: TEAL }, { pos: 0.78, hex: CORAL }, { pos: 1, hex: APRICOT },
  ]);
  await gradientDrag(page, { x: 600, y: 0 }, { x: 600, y: HORIZON });
  await shot(page, '01-sky-gradient');
}

// ---------------------------------------------------------------------------
// 2. Sunburst rays behind the dome, confined to the sky
// ---------------------------------------------------------------------------

export async function s02(page: Page): Promise<void> {
  await newLayer(page, 'Rays');
  await rectSelect(page, 0, 0, DOC_W, HORIZON);
  await setFg(page, APRICOT);
  await dialogFilter(page, 'Sunburst...', {
    Rays: 40, Length: 90, Width: 45, Fade: 80, Softness: 20,
    'Center X': Math.round((DOME.x / DOC_W) * 1000) / 10, 'Center Y': Math.round((DOME.y / DOC_H) * 1000) / 10,
  }, { shotName: '02a-sunburst-dialog' });
  await deselect(page);
  await blendMode(page, 'screen');
  await closeEffects(page);
  await layerOpacity(page, 30);
  await shot(page, '02-sunburst');
}

// ---------------------------------------------------------------------------
// 3. The dome: an elliptical marquee filled with a radial gradient
// ---------------------------------------------------------------------------

export async function s03(page: Page): Promise<void> {
  await newLayer(page, 'Dome');
  await ellipseSelect(page, DOME.x, DOME.y, DOME.r, DOME.r);
  await setGradient(page, 'radial', [
    { pos: 0, hex: '#FFF4DE' }, { pos: 0.45, hex: '#F6B27E' }, { pos: 1, hex: '#D2605E' },
  ]);
  await gradientDrag(page, { x: DOME.x - 80, y: DOME.y - 90 }, { x: DOME.x + DOME.r, y: DOME.y + DOME.r });
  await shot(page, '03-dome-gradient');
  await deselect(page);
  // A darker rim separates the dome from the peach rays behind it.
  await effect(page, 'Inner Glow', { Size: 28, Opacity: 70 }, { label: 'Glow color', hex: '#7A2E4A' });
  await closeEffects(page);
  await shot(page, '03b-dome-rim');
}

// ---------------------------------------------------------------------------
// 4. The spire: two lasso triangles, lit side and shadow side
// ---------------------------------------------------------------------------

export const SPIRE = { x: 520, base: 1260, apex: 470, half: 46 };

export async function s04(page: Page): Promise<void> {
  await newLayer(page, 'Spire');
  await setFg(page, CREAM);
  await lassoSelect(page, [
    { x: SPIRE.x, y: SPIRE.apex }, { x: SPIRE.x, y: SPIRE.base }, { x: SPIRE.x - SPIRE.half, y: SPIRE.base },
  ]);
  await fill(page);
  await setFg(page, '#C99A86');
  await lassoSelect(page, [
    { x: SPIRE.x, y: SPIRE.apex }, { x: SPIRE.x + SPIRE.half, y: SPIRE.base }, { x: SPIRE.x, y: SPIRE.base },
  ]);
  await fill(page);
  await shot(page, '04-spire-lasso');
  await deselect(page);
}

// ---------------------------------------------------------------------------
// Selection combine helpers (Shift adds, Alt subtracts at the press)
// ---------------------------------------------------------------------------

export async function addRect(page: Page, x: number, y: number, w: number, h: number, mod: 'Shift' | 'Alt' | null = 'Shift'): Promise<void> {
  await tool(page, 'marquee-rect');
  await dragDoc(page, [{ x, y }, { x: x + w, y: y + h }], { steps: 4, modifiers: mod ? [mod] : [] });
}

export async function addEllipse(page: Page, cx: number, cy: number, rx: number, ry: number, mod: 'Shift' | 'Alt' | null = 'Shift'): Promise<void> {
  await tool(page, 'marquee-ellipse');
  await dragDoc(page, [{ x: cx - rx, y: cy - ry }, { x: cx + rx, y: cy + ry }], { steps: 4, modifiers: mod ? [mod] : [] });
}

export async function addLasso(page: Page, pts: Pt[], mod: 'Shift' | 'Alt' | null = 'Shift'): Promise<void> {
  await tool(page, 'lasso');
  await dragDoc(page, [...pts, pts[0]!], { modifiers: mod ? [mod] : [] });
}

export async function selectionBounds(page: Page): Promise<{ x0: number; y0: number; x1: number; y1: number } | null> {
  return page.evaluate(() => {
    const store = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { selection: { active: boolean; bounds: { x: number; y: number; width: number; height: number } | null } };
    };
    const s = store.getState().selection;
    if (!s?.active || !s.bounds) return null;
    return { x0: s.bounds.x, y0: s.bounds.y, x1: s.bounds.x + s.bounds.width, y1: s.bounds.y + s.bounds.height };
  });
}

export async function transformMode(page: Page, mode: 'Free' | 'Skew' | 'Distort' | 'Perspective'): Promise<void> {
  await page.locator(`[aria-label="Transform mode: ${mode}"]`).first().click();
  await pause(page, 200);
}

export async function editMask(page: Page, layer: string, on: boolean): Promise<void> {
  if (on) {
    await page.locator(`[aria-label="Edit mask for ${layer}"]`).first().click();
  } else {
    await selectLayer(page, layer);
  }
  await pause(page, 200);
}

// ---------------------------------------------------------------------------
// 5. A tilted ring around the dome; its back half masked behind the dome
// ---------------------------------------------------------------------------

export const RING_TILT = -10;

export async function s05(page: Page): Promise<unknown> {
  await newLayer(page, 'Ring');
  await ellipseSelect(page, DOME.x, DOME.y, 320, 64);
  await addEllipse(page, DOME.x, DOME.y, 292, 46, 'Alt');
  await setFg(page, MINT);
  await fill(page);
  await shot(page, '05a-ring-marquee');
  const b = (await selectionBounds(page))!;
  await rotateSelection(page, b, RING_TILT, '05b-ring-rotate');
  await pressKey(page, 'Enter');
  await deselect(page);
  // Hide the half of the ring that passes behind the dome.
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 300);
  await selectAlpha(page, 'Dome');
  const k = Math.tan((-RING_TILT * Math.PI) / 180);
  const yAt = (x: number): number => DOME.y - (x - DOME.x) * k;
  await addLasso(page, [
    { x: 560, y: yAt(560) }, { x: 1030, y: yAt(1030) }, { x: 1030, y: 1340 }, { x: 560, y: 1340 },
  ], 'Alt');
  await editMask(page, 'Ring', true);
  await setFg(page, '#000000');
  await fill(page);
  await shot(page, '05c-ring-mask');
  await deselect(page);
  await editMask(page, 'Ring', false);
  await shot(page, '05-ring');
  return page.evaluate(() => {
    const st = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => Record<string, unknown> };
    const s = st.getState() as { ui?: { maskEditMode?: boolean }; maskEditMode?: boolean };
    return { maskEdit: s.maskEditMode ?? s.ui?.maskEditMode ?? null };
  });
}

// ---------------------------------------------------------------------------
// 6. Far skyline: rectangles and round tops added together with Shift
// ---------------------------------------------------------------------------

const FAR_TOWERS: Array<[number, number, number]> = [
  [20, 64, 1010], [100, 46, 1070], [160, 84, 950], [268, 56, 1090], [610, 44, 1030], [664, 36, 1100],
  [930, 66, 990], [1010, 46, 1060], [1076, 96, 940],
];

export async function s06(page: Page): Promise<void> {
  await selectLayer(page, 'Rays');
  await newLayer(page, 'Far City');
  await deselect(page);
  let first = true;
  for (const [x, w, top] of FAR_TOWERS) {
    await addRect(page, x, top, w, HORIZON + 20 - top, first ? null : 'Shift');
    first = false;
    await addEllipse(page, x + w / 2, top, w / 2, w * 0.32);
  }
  await setFg(page, FAR_CITY);
  await fill(page);
  await shot(page, '06a-far-city-marquee');
  await deselect(page);
  await layerOpacity(page, 75);
  await shot(page, '06-far-city');
}

// ---------------------------------------------------------------------------
// 7. Near skyline with a saucer-top tower, and lit windows from a pattern
// ---------------------------------------------------------------------------

const NEAR_BLOCKS: Array<[number, number, number]> = [
  [0, 136, 1110], [146, 70, 1170], [994, 206, 1080],
];
export const SAUCER = { x: 300, y: 1085 };

export async function s07(page: Page): Promise<void> {
  await selectLayer(page, 'Spire');
  await newLayer(page, 'Near City');
  await deselect(page);
  let first = true;
  for (const [x, w, top] of NEAR_BLOCKS) {
    await addRect(page, x, top, w, HORIZON + 30 - top, first ? null : 'Shift');
    first = false;
  }
  await addRect(page, SAUCER.x - 14, SAUCER.y, 28, HORIZON + 30 - SAUCER.y);
  await addEllipse(page, SAUCER.x, SAUCER.y, 96, 18);
  await addEllipse(page, SAUCER.x, SAUCER.y - 14, 40, 26);
  await setFg(page, NEAR_CITY);
  await fill(page);
  await shot(page, '07a-near-city-marquee');
  await deselect(page);

  // A window tile, defined as a pattern.
  await newLayer(page, 'Window Tile');
  await rectSelect(page, 9, 9, 10, 14);
  await setFg(page, '#FFD58A');
  await fill(page);
  await rectSelect(page, 0, 0, 28, 34);
  await menu(page, 'Edit', 'Define Pattern');
  await deselect(page);
  // With nothing selected, Delete removes the tile layer itself.
  await pressKey(page, 'Delete');

  await newLayer(page, 'Windows');
  await selectAlpha(page, 'Near City');
  await selectModify(page, 'Shrink', 10);
  await menu(page, 'Edit', 'Fill with Pattern...');
  const dlg = page.locator('[role="dialog"][aria-label="Pattern Fill"]');
  await dlg.waitFor({ state: 'visible' });
  await dlg.locator('button[title*="×"]').last().click();
  await pause(page, 300);
  await shot(page, '07b-pattern-dialog');
  await dlg.getByRole('button', { name: 'Apply' }).click();
  await pause(page, 600);
  await deselect(page);
  await dialogFilter(page, 'Bloom...', { Threshold: 40, Radius: 10, Intensity: 120 });
  // Turn a few lights down with a soft, half-strength eraser so the grid isn't mechanical.
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 26);
  await toolOption(page, 'Opacity', 65);
  for (const [x, y] of [[14, 1138], [70, 1172], [98, 1206], [1050, 1138], [1134, 1172], [1162, 1206], [1106, 1240], [182, 1206]]) {
    await clickDoc(page, x, y);
  }
  await toolOption(page, 'Opacity', 100);
  await shot(page, '07-windows');
}

// ---------------------------------------------------------------------------
// 8. The plaza: a gradient ground and a striped promenade put in perspective
// ---------------------------------------------------------------------------

export async function s08(page: Page): Promise<unknown> {
  await selectLayer(page, 'Sky');
  await newLayer(page, 'Plaza');
  await rectSelect(page, 0, HORIZON, DOC_W, DOC_H - HORIZON);
  await setGradient(page, 'linear', [{ pos: 0, hex: '#2A6170' }, { pos: 1, hex: '#0F2E3E' }]);
  await gradientDrag(page, { x: 600, y: HORIZON }, { x: 600, y: 1440 });
  await deselect(page);

  // Stripe tile: one mint line in a 40 px cell.
  await newLayer(page, 'Promenade');
  await rectSelect(page, 16, 0, 8, 40);
  await setFg(page, MINT);
  await fill(page);
  await rectSelect(page, 0, 0, 40, 40);
  await menu(page, 'Edit', 'Define Pattern');
  await pressKey(page, 'Delete');
  await rectSelect(page, 200, 1262, 800, 182);
  await menu(page, 'Edit', 'Fill with Pattern...');
  const dlg = page.locator('[role="dialog"][aria-label="Pattern Fill"]');
  await dlg.waitFor({ state: 'visible' });
  await dlg.locator('button[title*="×"]').last().click();
  await dlg.getByRole('button', { name: 'Apply' }).click();
  await pause(page, 600);
  await shot(page, '08a-promenade-stripes');
  await tool(page, 'move');
  await transformMode(page, 'Perspective');
  // Pull the top-left corner in: the top edge narrows symmetrically toward the dome.
  const c0 = await docToScreen(page, 200, 1262);
  const c1 = await docToScreen(page, 200 + 330, 1262);
  await page.mouse.move(c0.x, c0.y);
  await pause(page, 150);
  await page.mouse.down();
  await page.mouse.move(c1.x, c1.y, { steps: 10 });
  await page.mouse.up();
  await pause(page, 400);
  await shot(page, '08b-perspective');
  await pressKey(page, 'Enter');
  await deselect(page);
  await layerOpacity(page, 45);
  // Fade the near end of the stripes with a big soft eraser at low strength.
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 140);
  await toolOption(page, 'Opacity', 45);
  await dragDoc(page, [{ x: 120, y: 1446 }, { x: 600, y: 1446 }, { x: 1080, y: 1446 }], { steps: 12 });
  await dragDoc(page, [{ x: 160, y: 1420 }, { x: 1040, y: 1420 }], { steps: 12 });
  await toolOption(page, 'Opacity', 100);
  await shot(page, '08-plaza');
  return contentBounds(page, 'Promenade');
}

// ---------------------------------------------------------------------------
// 9. Glass tubes sweeping down to the dome, on boomerang pylons
// ---------------------------------------------------------------------------

export const TUBE_A = { p0: { x: -140, y: 690 }, p1: { x: 330, y: 760 }, p2: { x: 470, y: 1000 }, p3: { x: 720, y: 1120 }, w0: 390, w1: 62 };
export const TUBE_B = { p0: { x: 1330, y: 830 }, p1: { x: 1110, y: 860 }, p2: { x: 1020, y: 1000 }, p3: { x: 880, y: 1112 }, w0: 250, w1: 56 };

function bandOf(t: typeof TUBE_A): Pt[] {
  return taperedBand(t.p0, t.p1, t.p2, t.p3, t.w0, t.w1, 40);
}

/** Lowest point of a polygon's edge at document x (for seating pylons under a tube). */
function bottomAt(poly: Pt[], x: number): number {
  let best = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    if ((a.x - x) * (b.x - x) > 0 || a.x === b.x) continue;
    const y = a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
    best = Math.max(best, y);
  }
  return best;
}

export async function s09(page: Page): Promise<void> {
  const bandA = bandOf(TUBE_A), bandB = bandOf(TUBE_B);
  await selectLayer(page, 'Windows');
  await newLayer(page, 'Pylons');
  await deselect(page);
  const pylons: Array<[Pt[], number]> = [[bandA, 70], [bandA, 225], [bandB, 1110]];
  let first = true;
  for (const [band, x] of pylons) {
    const top = bottomAt(band, x);
    const ground = HORIZON + 70;
    const fork = top + 46;
    // A tapered column, and a Y-fork cradling the tube.
    await addLasso(page, [{ x: x - 7, y: fork }, { x: x + 7, y: fork }, { x: x + 13, y: ground }, { x: x - 13, y: ground }], first ? null : 'Shift');
    first = false;
    await addLasso(page, [{ x: x - 7, y: fork + 4 }, { x: x - 40, y: bottomAt(band, x - 40) - 8 }, { x: x - 30, y: bottomAt(band, x - 30) - 2 }, { x: x + 2, y: fork + 18 }]);
    await addLasso(page, [{ x: x + 7, y: fork + 4 }, { x: x + 40, y: bottomAt(band, x + 40) - 8 }, { x: x + 30, y: bottomAt(band, x + 30) - 2 }, { x: x - 2, y: fork + 18 }]);
    await addEllipse(page, x, ground - 2, 30, 8);
  }
  await setGradient(page, 'linear', [{ pos: 0, hex: CREAM }, { pos: 1, hex: '#D9876A' }]);
  await gradientDrag(page, { x: 600, y: 860 }, { x: 600, y: HORIZON + 70 });
  await shot(page, '09a-pylons-marquee');
  await deselect(page);

  await newLayer(page, 'Tube Glass');
  await lassoSelect(page, bandA);
  await addLasso(page, bandB);
  await setFg(page, '#D8FFF6');
  await fill(page);
  await shot(page, '09b-tube-lasso');
  await deselect(page);
}

export async function s09b(page: Page): Promise<void> {
  await blendMode(page, 'screen');
  await effect(page, 'Inner Glow', { Size: 26, Opacity: 85 }, { label: 'Glow color', hex: '#FFFFFF' });
  await effect(page, 'Stroke', { Width: 3 }, { label: 'Stroke color', hex: '#F3FFFC' });
  await closeEffects(page);
  await layerOpacity(page, 32);
  await shot(page, '09c-tube-glass');

  // Shine: soft white highlights along the upper wall of each tube.
  await newLayer(page, 'Tube Shine');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 16);
  await toolOption(page, 'Hardness', 30);
  await toolOption(page, 'Opacity', 80);
  await setFg(page, '#FFFFFF');
  await dragDoc(page, bandLine(TUBE_A.p0, TUBE_A.p1, TUBE_A.p2, TUBE_A.p3, TUBE_A.w0, TUBE_A.w1, -0.62, 0.02, 0.93), { steps: 2 });
  await dragDoc(page, bandLine(TUBE_B.p0, TUBE_B.p1, TUBE_B.p2, TUBE_B.p3, TUBE_B.w0, TUBE_B.w1, 0.6, 0.02, 0.93), { steps: 2 });
  await toolOption(page, 'Size', 6);
  await dragDoc(page, bandLine(TUBE_A.p0, TUBE_A.p1, TUBE_A.p2, TUBE_A.p3, TUBE_A.w0, TUBE_A.w1, 0.7, 0.05, 0.8), { steps: 2 });
  // Walls: a bright rim along the top edge and a teal one along the bottom edge.
  await toolOption(page, 'Size', 5);
  await toolOption(page, 'Hardness', 90);
  await toolOption(page, 'Opacity', 100);
  for (const t of [TUBE_A, TUBE_B]) {
    const top = t === TUBE_A ? -0.97 : 0.97;
    await setFg(page, '#F3FFFC');
    await dragDoc(page, bandLine(t.p0, t.p1, t.p2, t.p3, t.w0, t.w1, top, 0, 1, 40), { steps: 2 });
    await setFg(page, '#5FB7B5');
    await dragDoc(page, bandLine(t.p0, t.p1, t.p2, t.p3, t.w0, t.w1, -top, 0, 1, 40), { steps: 2 });
  }
  await shot(page, '09-tubes');
}

// ---------------------------------------------------------------------------
// 10. The capsule, drawn level in open sky: chrome hull, stripe, portholes,
//     canopy and a swept fin
// ---------------------------------------------------------------------------

export const HULL = { x0: 320, x1: 760, y0: 330, y1: 450, nose: 190 };

export async function s10(page: Page): Promise<void> {
  const cy = (HULL.y0 + HULL.y1) / 2, ry = (HULL.y1 - HULL.y0) / 2;
  await selectLayer(page, 'Pylons');
  await newLayer(page, 'Fin');
  await setFg(page, RED);
  await lassoSelect(page, [
    { x: HULL.x0 + 10, y: HULL.y0 + 14 }, { x: HULL.x0 + 110, y: HULL.y0 + 14 }, { x: HULL.x0 + 12, y: HULL.y0 - 30 }, { x: HULL.x0 - 16, y: HULL.y0 - 28 },
  ]);
  await fill(page);
  await deselect(page);

  await newLayer(page, 'Hull');
  await rectSelect(page, HULL.x0, HULL.y0, HULL.x1 - HULL.x0, HULL.y1 - HULL.y0);
  await addEllipse(page, HULL.x1, cy, HULL.nose, ry);
  await addEllipse(page, HULL.x0, cy, 44, ry);
  await shot(page, '10a-hull-marquee');
  await setGradient(page, 'linear', [
    { pos: 0, hex: '#FFFFFF' }, { pos: 0.22, hex: '#C3D0D6' }, { pos: 0.42, hex: '#F4F7F8' },
    { pos: 0.64, hex: '#7E95A1' }, { pos: 0.86, hex: '#34505F' }, { pos: 1, hex: '#6E8794' },
  ]);
  await gradientDrag(page, { x: 540, y: HULL.y0 }, { x: 540, y: HULL.y1 });
  await deselect(page);
  await effect(page, 'Inner Glow', { Size: 14, Opacity: 55 }, { label: 'Glow color', hex: '#0B2440' });
  await closeEffects(page);
  await shot(page, '10b-chrome-hull');

  // The stripe: the hull's own alpha, intersected (Shift+Alt) with a band.
  await newLayer(page, 'Stripe');
  await selectAlpha(page, 'Hull');
  await tool(page, 'marquee-rect');
  await dragDoc(page, [{ x: 200, y: cy + 14 }, { x: 1000, y: cy + 30 }], { steps: 4, modifiers: ['Shift', 'Alt'] });
  await shot(page, '10c-stripe-intersect');
  await setFg(page, RED);
  await fill(page);
  await deselect(page);

  await newLayer(page, 'Portholes');
  await deselect(page);
  for (let i = 0; i < 6; i++) await addEllipse(page, 404 + i * 58, cy - 20, 15, 15, i === 0 ? null : 'Shift');
  await addLasso(page, [
    { x: HULL.x1 + 20, y: HULL.y0 + 18 }, { x: HULL.x1 + 92, y: HULL.y0 + 26 }, { x: HULL.x1 + 150, y: cy - 16 },
    { x: HULL.x1 + 100, y: cy - 8 }, { x: HULL.x1 + 24, y: cy - 10 },
  ]);
  await setFg(page, NAVY);
  await fill(page);
  await deselect(page);
  await effect(page, 'Stroke', { Width: 4 }, { label: 'Stroke color', hex: '#E9F0F2' });
  await effect(page, 'Inner Glow', { Size: 9, Opacity: 80 }, { label: 'Glow color', hex: MINT });
  await closeEffects(page);
  await shot(page, '10-capsule-level');
}

// ---------------------------------------------------------------------------
// 11. Group the capsule, scale it, rotate it to the tube and slide it in
// ---------------------------------------------------------------------------

interface Box { x0: number; y0: number; x1: number; y1: number }

export async function unionBounds(page: Page, names: string[]): Promise<Box> {
  const out = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const n of names) {
    const b = await contentBounds(page, n);
    if (!b) continue;
    out.x0 = Math.min(out.x0, b.x0); out.y0 = Math.min(out.y0, b.y0);
    out.x1 = Math.max(out.x1, b.x1); out.y1 = Math.max(out.y1, b.y1);
  }
  return out;
}

export async function rotateBox(page: Page, b: Box, degrees: number, shotName: string): Promise<void> {
  await tool(page, 'move');
  const cx = (b.x0 + b.x1 + 1) / 2, cy = (b.y0 + b.y1 + 1) / 2;
  const h = { x: b.x1 + 1 + 20, y: b.y0 - 20 };
  const r = Math.hypot(h.x - cx, h.y - cy);
  const a0 = Math.atan2(h.y - cy, h.x - cx);
  const s0 = await docToScreen(page, h.x, h.y);
  await page.mouse.move(s0.x, s0.y);
  await pause(page, 200);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    const a = a0 + ((degrees * Math.PI) / 180) * (i / 10);
    const sp = await docToScreen(page, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    await page.mouse.move(sp.x, sp.y, { steps: 2 });
  }
  await pause(page, 200);
  await shot(page, shotName);
  await page.mouse.up();
  await pause(page, 400);
}

export function tubePoint(t: number, tube = TUBE_A): { p: Pt; angle: number; width: number } {
  const { p0, p1, p2, p3, w0, w1 } = tube;
  const u = 1 - t;
  const p = {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  };
  const dx = 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
  const dy = 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);
  return { p, angle: (Math.atan2(dy, dx) * 180) / Math.PI, width: w0 + (w1 - w0) * Math.pow(t, 0.8) };
}

export const CAPSULE_LAYERS = ['Fin', 'Hull', 'Stripe', 'Portholes'];
export const CAPSULE_T = 0.37;
export const CAPSULE_SCALE = 0.72;

export async function s11(page: Page): Promise<unknown> {
  await selectLayer(page, 'Fin');
  await selectLayer(page, 'Portholes', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Capsule');
  await deselect(page);
  await tool(page, 'move');
  const b0 = await unionBounds(page, CAPSULE_LAYERS);
  await shot(page, '11a-capsule-group-box');
  // Scale from the bottom-right corner with Cmd held (uniform).
  const w = b0.x1 - b0.x0 + 1, hgt = b0.y1 - b0.y0 + 1;
  const corner = { x: b0.x1 + 1, y: b0.y1 + 1 };
  const s0 = await docToScreen(page, corner.x, corner.y);
  const s1 = await docToScreen(page, corner.x - w * (1 - CAPSULE_SCALE), corner.y - hgt * (1 - CAPSULE_SCALE));
  await page.mouse.move(s0.x, s0.y);
  await pause(page, 150);
  await page.keyboard.down('Meta');
  await page.mouse.down();
  await page.mouse.move(s1.x, s1.y, { steps: 10 });
  await shot(page, '11b-capsule-scaling');
  await page.mouse.up();
  await page.keyboard.up('Meta');
  await pause(page, 300);
  await pressKey(page, 'Enter');
  const b1 = await unionBounds(page, CAPSULE_LAYERS);
  const target = tubePoint(CAPSULE_T);
  await rotateBox(page, b1, target.angle, '11c-capsule-rotating');
  await pressKey(page, 'Enter');
  const b2 = await unionBounds(page, CAPSULE_LAYERS);
  // Slide the whole group into the tube by dragging it with the Move tool.
  const hc = await contentBounds(page, 'Hull');
  const from = { x: (hc!.x0 + hc!.x1) / 2, y: (hc!.y0 + hc!.y1) / 2 };
  await selectLayer(page, 'Capsule');
  await moveBy(page, from, target.p.x - from.x, target.p.y - from.y);
  await shot(page, '11d-capsule-in-tube');
  const b3 = await unionBounds(page, CAPSULE_LAYERS);

  // Undo the slide and the rotation, then redo both: the capsule must land
  // back exactly where it was.
  await pressKey(page, 'Control+z');
  const undo1 = await unionBounds(page, CAPSULE_LAYERS);
  await pressKey(page, 'Control+z');
  const undo2 = await unionBounds(page, CAPSULE_LAYERS);
  await shot(page, '11e-undo-twice');
  await pressKey(page, 'Control+Shift+z');
  await pressKey(page, 'Control+Shift+z');
  const redo = await unionBounds(page, CAPSULE_LAYERS);
  await shot(page, '11-capsule-placed');
  return { b0, b1, b2, b3, undo1, undo2, redo, target };
}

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


// ---------------------------------------------------------------------------
// 11b. A second capsule leaving along the right-hand tube: duplicate the
//      group, flip it, shrink it and slide it in
// ---------------------------------------------------------------------------

export async function s11b(page: Page): Promise<unknown> {
  await selectLayer(page, 'Capsule');
  await menu(page, 'Layer', 'Duplicate Layer');
  await pause(page, 400);
  await renameActive(page, 'Capsule East');
  await menu(page, 'Image', 'Flip Horizontal');
  await pause(page, 400);
  const names = await childNames(page, 'Capsule East');
  const ids = names;
  await collapseGroup(page, 'Capsule East');
  await shot(page, '11f-capsule-duplicated-flipped');
  await tool(page, 'move');
  const b0 = await unionBoundsIds(page, ids);
  // Shrink from the top-left corner with Cmd held.
  const w = b0.x1 - b0.x0 + 1, h = b0.y1 - b0.y0 + 1;
  const s0 = await docToScreen(page, b0.x0, b0.y0);
  const s1 = await docToScreen(page, b0.x0 + w * 0.45, b0.y0 + h * 0.45);
  await page.mouse.move(s0.x, s0.y);
  await pause(page, 150);
  await page.keyboard.down('Meta');
  await page.mouse.down();
  await page.mouse.move(s1.x, s1.y, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.up('Meta');
  await pause(page, 300);
  await pressKey(page, 'Enter');
  const target = tubePoint(0.55, TUBE_B);
  const b1 = await unionBoundsIds(page, ids);
  // The flipped capsule faces left; the tube runs up-right away from the dome.
  const current = 180 - tubePoint(CAPSULE_T).angle;
  const want = 180 + target.angle;
  await rotateBox(page, b1, want - current - 180, '11g-east-capsule-rotating');
  await pressKey(page, 'Enter');
  const b2 = await unionBoundsIds(page, ids);
  const from = { x: (b2.x0 + b2.x1) / 2, y: (b2.y0 + b2.y1) / 2 };
  await selectLayer(page, 'Capsule East');
  await moveBy(page, from, target.p.x - from.x, target.p.y - from.y);
  await shot(page, '11h-east-capsule-placed');
  return { b0, b1, b2, target, n: ids.length };
}

export async function childNames(page: Page, group: string): Promise<string[]> {
  return page.evaluate((g) => {
    const st = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; name: string; parentId?: string | null }> } };
    };
    const ls = st.getState().document.layers as unknown as Array<{ id: string; name: string; children?: string[] }>;
    return ls.find((l) => l.name === g)?.children ?? [];
  }, group);
}

/** Union of opaque-pixel bounds of layers given by id. */
export async function unionBoundsIds(page: Page, ids: string[]): Promise<Box> {
  return page.evaluate(async (ids) => {
    const st = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; x: number; y: number }> } };
    };
    const fn = (window as unknown as Record<string, unknown>).__readLayerPixels as (id: string) => Promise<{ width: number; height: number; pixels: number[] }>;
    const out = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const id of ids) {
      const l = st.getState().document.layers.find((x) => x.id === id)!;
      const r = await fn(id);
      for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) {
        if (r.pixels[(y * r.width + x) * 4 + 3]! > 100) {
          out.x0 = Math.min(out.x0, x + l.x); out.x1 = Math.max(out.x1, x + l.x);
          out.y0 = Math.min(out.y0, y + l.y); out.y1 = Math.max(out.y1, y + l.y);
        }
      }
    }
    return out;
  }, ids);
}

// ---------------------------------------------------------------------------
// 12. Group the tube line and mask it so the tubes disappear into the dome
// ---------------------------------------------------------------------------

export async function s12(page: Page): Promise<unknown> {
  await selectLayer(page, 'Pylons');
  await selectLayer(page, 'Tube Shine', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Tube Line');
  await collapseGroup(page, 'Capsule');
  await selectAlpha(page, 'Dome');
  await pressKey(page, 'Control+Shift+i');
  await selectLayer(page, 'Tube Line');
  await shot(page, '12a-inverse-dome-selection');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 400);
  await deselect(page);
  await shot(page, '12-tube-line-masked');
  return page.evaluate(() => {
    const st = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ name: string; type: string; mask?: unknown }> } };
    };
    const g = st.getState().document.layers.find((l) => l.name === 'Tube Line');
    return { type: g?.type, hasMask: !!g?.mask };
  });
}

// ---------------------------------------------------------------------------
// 12b. Portal collars where each tube enters the dome: draw one, copy and
//      paste it, move and turn the copy, then merge the two
// ---------------------------------------------------------------------------

export function tubeEntry(tube: typeof TUBE_A): { p: Pt; angle: number; width: number } {
  for (let t = 0.5; t <= 1; t += 0.002) {
    const tp = tubePoint(t, tube);
    if (Math.hypot(tp.p.x - DOME.x, tp.p.y - DOME.y) < DOME.r - 4) return tp;
  }
  return tubePoint(1, tube);
}

export async function s12b(page: Page): Promise<unknown> {
  const a = tubeEntry(TUBE_A), b = tubeEntry(TUBE_B);
  await selectLayer(page, 'Ring');
  await newLayer(page, 'Portals');
  const ry = a.width / 2 + 12;
  await ellipseSelect(page, a.p.x, a.p.y, 19, ry);
  await addEllipse(page, a.p.x, a.p.y, 8, ry - 11, 'Alt');
  await setFg(page, MINT);
  await fill(page);
  const sb = (await selectionBounds(page))!;
  await rotateSelection(page, sb, a.angle, '12b-portal-rotate');
  await pressKey(page, 'Enter');
  await deselect(page);
  await effect(page, 'Stroke', { Width: 2 }, { label: 'Stroke color', hex: NAVY });
  await closeEffects(page);
  const pa = (await contentBounds(page, 'Portals'))!;
  // Copy the collar and paste it as a new layer.
  await rectSelect(page, pa.x0 - 6, pa.y0 - 6, pa.x1 - pa.x0 + 12, pa.y1 - pa.y0 + 12);
  await pressKey(page, 'Control+c');
  await pressKey(page, 'Control+v');
  await pause(page, 400);
  await shot(page, '12c-portal-pasted');
  // The paste lands in place, selected, with the Move tool active: drag the
  // selection to the second tube, then turn it with the corner handle.
  const pastedId = await activeLayerId(page);
  const pb = (await selectionBounds(page))!;
  await moveBy(page, { x: (pb.x0 + pb.x1) / 2, y: (pb.y0 + pb.y1) / 2 }, Math.round(b.p.x - (pb.x0 + pb.x1) / 2), Math.round(b.p.y - (pb.y0 + pb.y1) / 2));
  const pm = (await selectionBounds(page))!;
  await rotateSelection(page, pm, b.angle - a.angle - 180, '12d-portal-copy-rotating');
  await pressKey(page, 'Enter');
  await deselect(page);
  const pr = await unionBoundsIds(page, [pastedId]);
  await menu(page, 'Layer', 'Merge Down');
  await pause(page, 400);
  await shot(page, '12e-portals');
  return { a, b, pa, pb, pm, pr };
}

// ---------------------------------------------------------------------------
// 13. Speed: tapered air streaks behind the capsule, motion-blurred along the tube
// ---------------------------------------------------------------------------

export async function s13(page: Page): Promise<void> {
  await selectLayer(page, 'Pylons');
  await newLayer(page, 'Air Streaks');
  await tool(page, 'brush');
  await brushTaper(page, 60);
  await toolOption(page, 'Size', 7);
  await toolOption(page, 'Hardness', 80);
  await toolOption(page, 'Opacity', 90);
  await setFg(page, '#FFFFFF');
  const { p0, p1, p2, p3, w0, w1 } = TUBE_A;
  for (const [side, t0, t1] of [[-0.5, 0.0, 0.2], [-0.2, 0.0, 0.25], [0.08, 0.02, 0.18], [0.36, 0.0, 0.24], [0.6, 0.04, 0.2]] as const) {
    await dragDoc(page, bandLine(p0, p1, p2, p3, w0, w1, side, t0, t1, 10), { steps: 3 });
  }
  await brushTaper(page, 0);
  await shot(page, '13a-streaks-painted');
  const ang = Math.round(tubePoint(0.1).angle);
  await dialogFilter(page, 'Motion Blur...', { Angle: ang, Distance: 60 }, { shotName: '13b-motion-blur-dialog' });
  await layerOpacity(page, 70);
  await shot(page, '13-air-streaks');
}

export async function brushTaper(page: Page, value: number): Promise<void> {
  const input = page.locator('role=toolbar >> [aria-label="Taper value"]').first();
  if (await input.count()) {
    await input.fill(String(value));
    await input.press('Enter');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
}

// ---------------------------------------------------------------------------
// 14. Horizon haze (Smoke in a feathered marquee) and stars
// ---------------------------------------------------------------------------

export async function s14(page: Page): Promise<void> {
  await selectLayer(page, 'Far City');
  await newLayer(page, 'Haze');
  await tool(page, 'marquee-ellipse');
  await deselect(page);
  await ellipseSelect(page, 600, HORIZON - 30, 760, 110);
  await selectModify(page, 'Feather', 50);
  await setFg(page, '#FFE9C8');
  await dialogFilter(page, 'Smoke...', { Scale: 6, Turbulence: 60 });
  await shot(page, '14a-haze-smoke');
  await deselect(page);
  await blendMode(page, 'screen');
  await closeEffects(page);
  await layerOpacity(page, 45);

  // A soft contact shadow grounds the dome on the plaza.
  await newLayer(page, 'Dome Shadow');
  await ellipseSelect(page, DOME.x, 1292, 215, 24);
  await setFg(page, '#06142A');
  await fill(page);
  await deselect(page);
  await dialogFilter(page, 'Gaussian Blur...', { Radius: 14 });
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 75);

  await selectLayer(page, 'Rays');
  await newLayer(page, 'Stars');
  await deselect(page);
  const big: Array<[number, number, number]> = [[160, 170, 22], [1010, 120, 16], [820, 420, 12], [300, 420, 10], [640, 230, 14]];
  let first = true;
  for (const [x, y, r] of big) {
    await addLasso(page, sparklePts(x, y, r), first ? null : 'Shift');
    first = false;
  }
  const dots: Array<[number, number]> = [[80, 300], [420, 150], [540, 360], [760, 120], [1120, 360], [960, 440], [230, 520], [700, 470], [1080, 230], [380, 260]];
  for (const [x, y] of dots) await addEllipse(page, x, y, 3, 3);
  await setFg(page, '#FFF6E0');
  await fill(page);
  await deselect(page);
  await effect(page, 'Outer Glow', { Size: 14, Opacity: 70 }, { label: 'Glow color', hex: MINT });
  await closeEffects(page);
  await shot(page, '14-stars');
}

// ---------------------------------------------------------------------------
// 15. Guides, grid snapping and the navy title band with pinstripes
// ---------------------------------------------------------------------------

export const BAND_Y = 1450;

async function viewToggle(page: Page, item: string, on: boolean): Promise<void> {
  const bar = page.locator('nav[aria-label="Application menu"]');
  await bar.getByRole('button', { name: 'View', exact: true }).click();
  const it = page.locator('[role="menu"][aria-label="View"]').getByRole('menuitem', { name: new RegExp(item) }).first();
  const checked = /✓/.test((await it.textContent()) ?? '') || (await it.getAttribute('aria-checked')) === 'true';
  if (checked !== on) await it.click();
  else await page.keyboard.press('Escape');
  await pause(page, 200);
}

export async function s15(page: Page): Promise<unknown> {
  await vGuide(page, 60);
  await vGuide(page, 600);
  await vGuide(page, 1140);
  await hGuide(page, BAND_Y);
  await viewToggle(page, 'Show Grid', true);
  await viewToggle(page, 'Snap to Grid', true);
  await selectLayer(page, 'Ring');
  await newLayer(page, 'Title Band');
  // Drawn a little off; grid snapping lands the marquee on the band line.
  await rectSelect(page, -40, BAND_Y + 7, DOC_W + 80, DOC_H - BAND_Y + 60);
  await shot(page, '15a-band-marquee-grid');
  await setFg(page, NAVY);
  await fill(page);
  await deselect(page);
  await viewToggle(page, 'Show Grid', false);
  await viewToggle(page, 'Snap to Grid', false);
  const band = await contentBounds(page, 'Title Band');

  await newLayer(page, 'Pinstripes');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 10);
  await toolOption(page, 'Hardness', 100);
  await toolOption(page, 'Opacity', 100);
  await setFg(page, CORAL);
  await polyline(page, [{ x: -20, y: BAND_Y + 5 }, { x: DOC_W + 20, y: BAND_Y + 5 }]);
  await toolOption(page, 'Size', 3);
  await setFg(page, MINT);
  await polyline(page, [{ x: -20, y: BAND_Y + 20 }, { x: DOC_W + 20, y: BAND_Y + 20 }]);
  await shot(page, '15-title-band');
  return band;
}

// ---------------------------------------------------------------------------
// 16. Type: kicker, PNEUMATIC with a block shadow, EXPRESS with speed lines,
//     and a two-tone shine filled into the title's own letter selection
// ---------------------------------------------------------------------------

export async function s16(page: Page): Promise<unknown> {
  await blockText(page, {
    lines: ['THE TRANS-CONTINENTAL VACUUM TUBE LINE'], font: 'Michroma', size: 19, hex: MINT,
    at: { x: 600, y: 1484 }, align: 'center', name: 'Kicker', tracking: 4,
  });
  const k = await centerContentOn(page, 'Kicker', 600, 1492);
  await blockText(page, {
    lines: ['EXPRESS'], font: 'Michroma', size: 50, hex: CORAL,
    at: { x: 600, y: 1700 }, align: 'center', name: 'Express', tracking: 26,
  });
  const e = await centerContentOn(page, 'Express', 600, 1730);
  await selectLayer(page, 'Pinstripes');
  await blockText(page, {
    lines: ['PNEUMATIC'], font: 'League Gothic', size: 236, hex: CREAM,
    at: { x: 600, y: 1530 }, align: 'center', name: 'Pneumatic', tracking: 10,
  });
  const p = await centerContentOn(page, 'Pneumatic', 600, 1601);
  await shot(page, '16a-pneumatic');
  await effect(page, 'Drop Shadow', { 'Offset X': 7, 'Offset Y': 7, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: RED });
  await closeEffects(page);

  // Airbrushed ramp: the title's letters as a selection, filled top to bottom.
  await selectAlpha(page, 'Pneumatic');
  await newLayer(page, 'Title Ramp');
  await shot(page, '16b-title-letters-selected');
  await setGradient(page, 'linear', [{ pos: 0, hex: '#FFFDF6' }, { pos: 0.55, hex: CREAM }, { pos: 1, hex: '#F7B98A' }]);
  await gradientDrag(page, { x: 600, y: p.y0 }, { x: 600, y: p.y1 });
  await deselect(page);
  await shot(page, '16c-title-ramp');

  // Speed lines either side of EXPRESS: Shift-click straight brush lines.
  await selectLayer(page, 'Pinstripes');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 3);
  await setFg(page, CORAL);
  const midY = Math.round((e.y0 + e.y1) / 2);
  for (const dy of [-10, 0, 10]) {
    const inset = Math.abs(dy) * 4;
    await polyline(page, [{ x: 60 + inset, y: midY + dy }, { x: e.x0 - 34, y: midY + dy }]);
    await polyline(page, [{ x: e.x1 + 34, y: midY + dy }, { x: 1140 - inset, y: midY + dy }]);
  }
  await blockText(page, {
    lines: ['VISIT THE WORLD OF TOMORROW  ·  1962'], font: 'Michroma', size: 22, hex: CREAM,
    at: { x: 600, y: 60 }, align: 'center', name: 'Top Line', tracking: 6,
  });
  const t = await centerContentOn(page, 'Top Line', 600, 78);
  await shot(page, '16-type');
  return { k, p, e, t };
}

// ---------------------------------------------------------------------------
// 17. The badge: a mustard roundel with live text, grouped and rotated
// ---------------------------------------------------------------------------

export const BADGE = { x: 1000, y: 300, r: 112 };

export async function s17(page: Page): Promise<unknown> {
  await selectLayer(page, 'Top Line');
  await leaveTextLayerAbove(page);
  await newLayer(page, 'Roundel');
  await ellipseSelect(page, BADGE.x, BADGE.y, BADGE.r, BADGE.r);
  await setFg(page, MUSTARD);
  await fill(page);
  await ellipseSelect(page, BADGE.x, BADGE.y, BADGE.r - 12, BADGE.r - 12);
  await addEllipse(page, BADGE.x, BADGE.y, BADGE.r - 16, BADGE.r - 16, 'Alt');
  await setFg(page, NAVY);
  await fill(page);
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 6, 'Offset Y': 6, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: NAVY });
  await closeEffects(page);
  // Two arcs drawn with the Pen: one over the top, one under the bottom.
  const k = 0.5523;
  const rt = 74, rb = 86;
  await penPath(page, [
    { p: { x: BADGE.x - rt, y: BADGE.y }, h: { x: BADGE.x - rt, y: BADGE.y - rt * k } },
    { p: { x: BADGE.x, y: BADGE.y - rt }, h: { x: BADGE.x + rt * k, y: BADGE.y - rt } },
    { p: { x: BADGE.x + rt, y: BADGE.y }, h: { x: BADGE.x + rt, y: BADGE.y + rt * k } },
  ]);
  await penPath(page, [
    { p: { x: BADGE.x - rb, y: BADGE.y }, h: { x: BADGE.x - rb, y: BADGE.y + rb * k } },
    { p: { x: BADGE.x, y: BADGE.y + rb }, h: { x: BADGE.x + rb * k, y: BADGE.y + rb } },
    { p: { x: BADGE.x + rb, y: BADGE.y }, h: { x: BADGE.x + rb, y: BADGE.y - rb * k } },
  ]);
  await shot(page, '17a-badge-arcs');
  await selectLayer(page, 'Roundel');
  await blockText(page, {
    lines: ['COAST TO COAST'], font: 'Michroma', size: 15, hex: NAVY,
    at: { x: 600, y: 470 }, align: 'center', name: 'Badge Top', tracking: 3,
  });
  await bindTextToPath(page, 'Path 1');
  await selectLayer(page, 'Roundel');
  await blockText(page, {
    lines: ['MINUTES'], font: 'Michroma', size: 15, hex: NAVY,
    at: { x: 600, y: 470 }, align: 'center', name: 'Badge Minutes', tracking: 6,
  });
  await bindTextToPath(page, 'Path 2');
  await selectLayer(page, 'Roundel');
  await blockText(page, {
    lines: ['90'], font: 'League Gothic', size: 104, hex: NAVY,
    at: { x: 600, y: 420 }, align: 'center', name: 'Badge 90',
  });
  await centerContentOn(page, 'Badge 90', BADGE.x, BADGE.y + 2);
  await deselectPath(page);
  await shot(page, '17b-badge-level');
  await selectLayer(page, 'Roundel');
  await selectLayer(page, 'Badge Top', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Badge');
  await deselect(page);
  const names = ['Roundel', 'Badge Top', 'Badge 90', 'Badge Minutes'];
  const before = await unionBounds(page, names);
  await tool(page, 'move');
  await shot(page, '17c-badge-group');
  const after = before;
  await collapseGroup(page, 'Badge');
  await shot(page, '17-badge');
  return { before, after };
}

/** Place Pen anchors (dragging out handles where given) and commit with the options-bar check. */
export async function penPath(page: Page, anchors: Array<{ p: Pt; h?: Pt }>): Promise<void> {
  await tool(page, 'path');
  await deselectPath(page);
  for (const a of anchors) {
    const s0 = await docToScreen(page, a.p.x, a.p.y);
    await page.mouse.move(s0.x, s0.y);
    await page.mouse.down();
    if (a.h) {
      const s1 = await docToScreen(page, a.h.x, a.h.y);
      await page.mouse.move(s1.x, s1.y, { steps: 6 });
    }
    await page.mouse.up();
    await pause(page, 120);
  }
  await page.locator('[aria-label="Commit path"]').click();
  await pause(page, 300);
}

export async function deselectPath(page: Page): Promise<void> {
  // A path is deselected by clicking its Paths panel row again; simplest is a
  // Pen click on empty pasteboard followed by Escape to drop that new draft.
  await tool(page, 'path');
  const c = await docToScreen(page, -100, 900);
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('Escape');
  await pause(page, 150);
}

export async function bindTextToPath(page: Page, pathName: string): Promise<void> {
  await tool(page, 'text');
  await page.locator('role=toolbar >> select[aria-label="Text path"]').selectOption({ label: pathName });
  await pause(page, 900);
}

async function leaveTextLayerAbove(page: Page): Promise<void> {
  // New layers land above the active one; a raster layer keeps the Text tool
  // from restyling anything when the next type is set.
  await selectLayer(page, 'Pinstripes');
}

// ---------------------------------------------------------------------------
// 18. Print finish: mono grain and an airbrushed vignette
// ---------------------------------------------------------------------------

/** The name of the layer in the top row under the Project group in the Layers panel. */
export async function topLayerName(page: Page): Promise<string> {
  const ids = await page.$$eval('[data-layer-id]', (els) => els.map((e) => e.getAttribute('data-layer-id') ?? ''));
  const id = ids[1] ?? '';
  return page.evaluate((id) => {
    const st = (window as unknown as Record<string, unknown>).__editorStore as {
      getState: () => { document: { layers: Array<{ id: string; name: string }> } };
    };
    return st.getState().document.layers.find((l) => l.id === id)?.name ?? '';
  }, id);
}

export async function s18(page: Page): Promise<unknown> {
  // The finish goes over everything, so start from the top of the stack.
  const top = await topLayerName(page);
  await selectLayer(page, top);
  await newLayer(page, 'Vignette');
  await setGradient(page, 'radial', [{ pos: 0, hex: '#FFFFFF', a: 0 }, { pos: 0.6, hex: '#FFFFFF', a: 0 }, { pos: 1, hex: '#0B1A2C', a: 0.85 }]);
  await gradientDrag(page, { x: 600, y: 860 }, { x: 600 + 980, y: 860 });
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 60);
  await shot(page, '18a-vignette');

  await newLayer(page, 'Grain');
  await setFg(page, '#808080');
  await fill(page);
  await dialogFilter(page, 'Add Noise...', { Amount: 30 }, { buttons: ['Mono'] });
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 55);
  await shot(page, '18-grain');
  return { top, nowTop: await topLayerName(page) };
}

export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await tool(page, 'move');
  await selectLayer(page, 'Grain');
  await shot(page, '99-final-editor');
  const out = process.env.PE_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Pneumatic Express.png`);
  await download(page, 'File', 'Save Project', `${out}/Pneumatic Express.lopsy`);
  await menu(page, 'View', 'Show Guides');
}

/** Reopen the saved project through the New Document dialog's Open File… and re-export it. */
export async function reopenCheck(page: Page): Promise<void> {
  const out = process.env.PE_OUT_DIR ?? 'e2e/screenshots';
  await page.goto(process.env.PE_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  const fc = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Open File/ }).click();
  const chooser = await fc;
  await chooser.setFiles(`${out}/Pneumatic Express.lopsy`, { timeout: 180000 });
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 6000);
  await shot(page, '98-reopened');
  await download(page, 'File', 'Quick Export PNG', `${out}/Pneumatic Express reopened.png`);
}
