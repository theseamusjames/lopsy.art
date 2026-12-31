import type { Page } from '@playwright/test';

import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer, filter,
  blendMode, closeEffects, layerOpacity, toolOption, polyline, nudge, pressKey, vGuide, hGuide, clickDoc,
  contentBounds, effect, dragDoc, rectSelect, lassoSelect, selectAlpha, starPts, bezierPts, centerContentOn,
  layerBounds, shapeSetup, shapeAt, blockText, seat, placeLeft, collapseGroup, rotateByHandle, layerHash,
  layerProps, download, selectTop, type Pt,
} from './composition-tortilla-bakery.steps.ts';

// Palette: chile red, masa gold, blue-corn indigo on warm paper.
export const PAPER = '#F4EAD5';
export const MASA = '#EDB43C';
export const MASA_LT = '#F7D47A';
export const MASA_DK = '#C98D22';
export const CHILE = '#C23B22';
export const CHILE_DK = '#962A15';
export const CHILE_LT = '#D4512F';
export const INDIGO = '#2D2A5A';
export const INK = '#21160E';
export const CHAR = '#5B2C0E';

export const M = 100;
export const HEAD_B = 660;
export const FOOT_Y = 1856;
export const RULE_Y = 1384;
export const TORT: Pt = { x: 1380, y: 316 };
export const TORT_D = 540;

// ---------------------------------------------------------------------------
// 1. Paper, guides and the chile-red header band
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.TB_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, PAPER);
  await fill(page);
  for (const x of [M, DOC_W / 2, DOC_W - M]) await vGuide(page, x);
  for (const y of [HEAD_B, RULE_Y, FOOT_Y]) await hGuide(page, y);
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Header');
  await setFg(page, CHILE);
  await rectSelect(page, -20, -20, DOC_W + 40, HEAD_B + 20);
  await shot(page, '01a-header-marquee');
  await fill(page);
  await shot(page, '01b-header-filled');
  await deselect(page);
  await shot(page, '01-header');
}

// ---------------------------------------------------------------------------
// 2. Heat rays behind the tortilla: Sunburst inside the header selection
// ---------------------------------------------------------------------------

export async function s02(page: Page): Promise<void> {
  await newLayer(page, 'Rays');
  await rectSelect(page, -20, -20, DOC_W + 40, HEAD_B + 20);
  await setFg(page, CHILE_LT);
  await filter(page, 'Sunburst...', {
    Rays: 36, Length: 100, Width: 50, Fade: 55, 'Center X': Math.round((TORT.x / DOC_W) * 100), 'Center Y': Math.round((TORT.y / DOC_H) * 100),
  });
  await shot(page, '02a-sunburst');
  await deselect(page);
  await shot(page, '02-rays');
}

// ---------------------------------------------------------------------------
// 3. A stack of tortillas: three Shape-tool circles, drop shadow, toasted rim
// ---------------------------------------------------------------------------

export async function s03(page: Page): Promise<void> {
  await layerOpacity(page, 55);
  await newLayer(page, 'Tortilla Stack');
  for (const [dy, hex] of [[36, MASA_DK], [18, MASA]] as const) {
    await shapeSetup(page, { mode: 'ellipse', fill: hex, stroke: null });
    await shapeAt(page, TORT.x + dy / 3, TORT.y + dy, TORT_D, TORT_D);
  }
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 22, Blur: 30, Opacity: 55 }, { label: 'Shadow color', hex: '#5a1508' });
  await closeEffects(page);
  await shot(page, '03a-stack');
  await newLayer(page, 'Tortilla Top');
  await shapeSetup(page, { mode: 'ellipse', fill: MASA_LT, stroke: null });
  await shapeAt(page, TORT.x, TORT.y, TORT_D, TORT_D);
  await effect(page, 'Inner Glow', { Size: 70, Opacity: 85 }, { label: 'Glow color', hex: '#b9701a' });
  await closeEffects(page);
  await shot(page, '03-tortilla-stack');
}

// ---------------------------------------------------------------------------
// 4. Comal char: Spray and Brush on a masked layer, then a Dodge sheen
// ---------------------------------------------------------------------------

/** Evenly spread, slightly jittered points inside a circle (deterministic). */
export function scatterPts(c: Pt, radius: number, n: number, seed = 7): Pt[] {
  const out: Pt[] = [];
  let s = seed;
  const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const rr = radius * Math.sqrt((i + 0.5) / n) + (rnd() - 0.5) * 18;
    const a = i * golden + (rnd() - 0.5) * 0.5;
    out.push({ x: c.x + Math.cos(a) * rr, y: c.y + Math.sin(a) * rr });
  }
  return out;
}

export const CHAR_SPOT = '#7A3E12';
export const BLISTER = '#8E4A16';

export async function s04(page: Page): Promise<unknown> {
  await newLayer(page, 'Char');
  await selectAlpha(page, 'Tortilla Top');
  await shot(page, '04a-tortilla-selected');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 400);
  await shot(page, '04b-mask-added');
  // Adding a mask enters mask edit mode; clicking the layer row goes back to painting pixels.
  await selectLayer(page, 'Char');
  const r = TORT_D / 2;
  await tool(page, 'spray');
  await toolOption(page, 'Size', 80);
  await toolOption(page, 'Density', 14);
  await toolOption(page, 'Opacity', 80);
  await toolOption(page, 'Softness', 60);
  await setFg(page, CHAR_SPOT);
  // Fine speckle spread evenly over the tortilla; the mask trims any that lands past its edge.
  for (const c of scatterPts(TORT, r * 0.95, 30)) await dragDoc(page, [c, { x: c.x + 10, y: c.y + 4 }], { steps: 3 });
  // Then a dozen small, dense patches: the blisters where the comal scorched it.
  await toolOption(page, 'Size', 36);
  await toolOption(page, 'Density', 30);
  await toolOption(page, 'Opacity', 90);
  await setFg(page, BLISTER);
  for (const c of scatterPts(TORT, r * 0.82, 12, 31)) await dragDoc(page, [c, { x: c.x + 9, y: c.y + 7 }, { x: c.x + 16, y: c.y + 4 }], { steps: 3 });
  await shot(page, '04c-sprayed');
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 70);
  const mask = await page.evaluate(() => {
    const s = (window as unknown as { __editorStore: { getState: () => { document: { activeLayerId: string; layers: Array<{ id: string; mask: unknown }> } } } }).__editorStore.getState();
    return !!s.document.layers.find((l) => l.id === s.document.activeLayerId)?.mask;
  });
  // A soft sheen where the tortilla puffs: one sweep of the Dodge tool.
  await selectLayer(page, 'Tortilla Top');
  await tool(page, 'dodge');
  await page.locator('role=toolbar >> [aria-labelledby="dodge-mode-label"]').selectOption('dodge');
  await toolOption(page, 'Exposure', 8);
  await toolOption(page, 'Size', 200);
  await dragDoc(page, bezierPts({ x: TORT.x - r * 0.45, y: TORT.y + r * 0.1 }, { x: TORT.x - r * 0.4, y: TORT.y - r * 0.35 }, { x: TORT.x - r * 0.1, y: TORT.y - r * 0.5 }, { x: TORT.x + r * 0.2, y: TORT.y - r * 0.45 }, 16), { steps: 2 });
  await shot(page, '04-char-and-sheen');
  return { mask };
}

// ---------------------------------------------------------------------------
// 5. Header type: kicker, two-colour title, subtitle
// ---------------------------------------------------------------------------

export async function s05(page: Page): Promise<unknown> {
  await selectLayer(page, 'Char');
  await blockText(page, { lines: ['TORTILLER\u00CDA  \u00B7  EST. 1987  \u00B7  BARRIO LOGAN'], font: 'Chivo Mono', weight: '500', size: 24, hex: PAPER, at: { x: M, y: 90 }, align: 'left', safe: true, name: 'Kicker', tracking: 4 });
  await placeLeft(page, 'Kicker', M, 104);
  await blockText(page, { lines: ['TRES', 'BRASAS'], font: 'Bricolage Grotesque', weight: '800', size: 240, hex: PAPER, at: { x: M, y: 140 }, align: 'left', safe: true, name: 'Title', lineHeight: 0.86, tracking: -1 });
  await placeLeft(page, 'Title', M - 6, 335);
  await shot(page, '05a-title');
  // Colour the second line: edit the text, select BRASAS with the keyboard, pick masa gold.
  const t = (await contentBounds(page, 'Title'))!;
  await tool(page, 'text');
  await clickDoc(page, t.x0 + 200, t.y1 - 60);
  await pause(page, 300);
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Shift+Home');
  await shot(page, '05b-brasas-selected');
  await setFg(page, MASA);
  await page.getByRole('button', { name: 'Commit text' }).first().click();
  await pause(page, 400);
  await effect(page, 'Drop Shadow', { 'Offset X': 9, 'Offset Y': 9, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: CHILE_DK.toLowerCase() });
  await closeEffects(page);
  await blockText(page, { lines: ['Corn tortillas, stone-ground and', 'pressed by hand every morning.'], font: 'Instrument Sans', weight: '500', size: 36, hex: PAPER, at: { x: M, y: 540 }, align: 'left', safe: true, name: 'Subtitle', lineHeight: 1.3 });
  const t2 = (await contentBounds(page, 'Title'))!;
  const sub = (await contentBounds(page, 'Subtitle'))!;
  await placeLeft(page, 'Subtitle', M, t2.y1 + 40 + (sub.y1 - sub.y0) / 2);
  await shot(page, '05-header-type');
  return { kicker: await contentBounds(page, 'Kicker'), title: await contentBounds(page, 'Title'), sub: await contentBounds(page, 'Subtitle') };
}

// ---------------------------------------------------------------------------
// 6. Process section: heading, four indigo discs, dashed connectors, badges
// ---------------------------------------------------------------------------

export const STEP_Y = 1036;
export const STEP_D = 240;
export const STEP_X = [250, 650, 1050, 1450];

/** Put a layer's ink so its horizontal centre is cx and its top is y0. */
export async function placeTop(page: Page, name: string, cx: number, y0: number): Promise<void> {
  await selectLayer(page, name);
  await tool(page, 'move');
  const b = (await contentBounds(page, name))!;
  await nudge(page, Math.round(cx - (b.x0 + b.x1) / 2), Math.round(y0 - b.y0));
}

export async function s06(page: Page): Promise<unknown> {
  await selectLayer(page, 'Subtitle');
  await blockText(page, { lines: ['HOW WE MAKE IT'], font: 'Chivo Mono', weight: '600', size: 24, hex: CHILE, at: { x: M, y: 730 }, align: 'left', safe: true, name: 'Section Label', tracking: 4 });
  await placeLeft(page, 'Section Label', M, 744);
  await blockText(page, { lines: ['From kernel to comal'], font: 'Bricolage Grotesque', weight: '800', size: 96, hex: INDIGO, at: { x: M, y: 770 }, align: 'left', safe: true, name: 'Section Heading', tracking: -1 });
  await placeLeft(page, 'Section Heading', M - 4, 816);
  await shot(page, '06a-section-heading');
  await newLayer(page, 'Discs');
  await shapeSetup(page, { mode: 'ellipse', fill: INDIGO, stroke: null });
  for (const x of STEP_X) await shapeAt(page, x, STEP_Y, STEP_D, STEP_D);
  await shot(page, '06b-discs');
  // Dashed connectors with the Pencil: a dash, then Shift-click to the dash's end.
  await newLayer(page, 'Connectors');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 6);
  await setFg(page, CHILE);
  const r = STEP_D / 2;
  for (let i = 0; i < 3; i++) {
    await tool(page, 'pencil');
    const x0 = STEP_X[i]! + r + 22, x1 = STEP_X[i + 1]! - r - 34;
    for (let x = x0; x < x1 - 18; x += 26) await polyline(page, [{ x, y: STEP_Y }, { x: x + 13, y: STEP_Y }]);
    await lassoSelect(page, [{ x: x1 - 16, y: STEP_Y - 15 }, { x: x1 + 12, y: STEP_Y }, { x: x1 - 16, y: STEP_Y + 15 }]);
    await fill(page);
    await deselect(page);
  }
  await shot(page, '06c-connectors');
  await newLayer(page, 'Badges');
  await shapeSetup(page, { mode: 'ellipse', fill: CHILE, stroke: PAPER, width: 6 });
  for (const x of STEP_X) await shapeAt(page, x - 86, STEP_Y - 86, 74, 74);
  for (let i = 0; i < 4; i++) {
    await blockText(page, { lines: [String(i + 1)], font: 'Bricolage Grotesque', weight: '800', size: 40, hex: PAPER, at: { x: 0, y: 0 }, align: 'left', safe: true, name: `Badge ${i + 1}` });
    await seat(page, `Badge ${i + 1}`, STEP_X[i]! - 86, STEP_Y - 86);
  }
  await shot(page, '06-process-discs');
  return { heading: await contentBounds(page, 'Section Heading'), b1: await contentBounds(page, 'Badge 1') };
}

// ---------------------------------------------------------------------------
// 7. Four flat icons drawn with shapes, lasso fills and brush strokes
// ---------------------------------------------------------------------------

/** A teardrop (point up) standing on (cx, base). */
export function dropPts(cx: number, base: number, w: number, h: number, n = 40): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    out.push({ x: cx + (w / 2) * Math.sin(t) * Math.sin(t / 2), y: base - h / 2 - (h / 2) * Math.cos(t) });
  }
  return out;
}

/** Upper half of an ellipse, flat side down on y = base. */
export function domePts(cx: number, base: number, w: number, h: number, n = 32): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = Math.PI + (i / n) * Math.PI;
    out.push({ x: cx + (w / 2) * Math.cos(t), y: base + h * Math.sin(t) });
  }
  return out;
}

async function steam(page: Page, x: number, yBottom: number, height: number): Promise<void> {
  await tool(page, 'brush');
  await toolOption(page, 'Size', 7);
  await toolOption(page, 'Hardness', 100);
  await setFg(page, PAPER);
  const w = 10;
  await dragDoc(page, bezierPts({ x, y: yBottom }, { x: x + w * 2, y: yBottom - height / 3 }, { x: x - w * 2, y: yBottom - (2 * height) / 3 }, { x, y: yBottom - height }, 16), { steps: 2 });
}

async function iconSoak(page: Page, c: Pt): Promise<void> {
  await shapeSetup(page, { mode: 'rectangle', fill: MASA, stroke: null, radius: 18 });
  await shapeAt(page, c.x, c.y + 26, 124, 76);
  await shapeSetup(page, { mode: 'rectangle', fill: PAPER, stroke: null, radius: 8 });
  await shapeAt(page, c.x, c.y - 16, 156, 16);
  await shapeSetup(page, { mode: 'rectangle', fill: MASA, stroke: null, radius: 6 });
  await shapeAt(page, c.x - 76, c.y + 6, 26, 12);
  await shapeAt(page, c.x + 76, c.y + 6, 26, 12);
  for (const dx of [-30, 0, 30]) await steam(page, c.x + dx, c.y - 34, 48);
}

/** A capsule (rounded bar) from a to b, `w` thick. */
export function capsulePts(a: Pt, b: Pt, w: number, n = 14): Pt[] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = ang - Math.PI / 2 - (i / n) * Math.PI;
    out.push({ x: a.x + Math.cos(t) * (w / 2), y: a.y + Math.sin(t) * (w / 2) });
  }
  for (let i = 0; i <= n; i++) {
    const t = ang + Math.PI / 2 - (i / n) * Math.PI;
    out.push({ x: b.x + Math.cos(t) * (w / 2), y: b.y + Math.sin(t) * (w / 2) });
  }
  return out;
}

async function iconGrind(page: Page, c: Pt): Promise<void> {
  // A metate: a thick sloping stone on three stubby legs, the mano rolling on top
  // and a mound of masa at the low end.
  const slope = (x: number): number => c.y + 10 - (x - c.x) * (22 / 168);
  await setFg(page, PAPER);
  await lassoSelect(page, [{ x: c.x - 84, y: slope(c.x - 84) }, { x: c.x + 84, y: slope(c.x + 84) }, { x: c.x + 80, y: slope(c.x + 84) + 30 }, { x: c.x - 80, y: slope(c.x - 84) + 30 }]);
  await fill(page);
  for (const dx of [-60, 0, 60]) {
    const top = slope(c.x + dx) + 24;
    await lassoSelect(page, [{ x: c.x + dx - 13, y: top }, { x: c.x + dx + 13, y: top }, { x: c.x + dx + 9, y: top + 26 }, { x: c.x + dx - 9, y: top + 26 }]);
    await fill(page);
  }
  await deselect(page);
  await setFg(page, MASA_LT);
  const m0 = { x: c.x - 18, y: slope(c.x - 18) - 13 }, m1 = { x: c.x + 56, y: slope(c.x + 56) - 13 };
  await lassoSelect(page, capsulePts(m0, m1, 24));
  await fill(page);
  await deselect(page);
  await setFg(page, MASA);
  await lassoSelect(page, domePts(c.x - 62, slope(c.x - 62) + 1, 40, 22));
  await fill(page);
  await deselect(page);
}

async function iconPress(page: Page, c: Pt): Promise<void> {
  // A tortilla press, side on: base plate, a round of masa, the lid swung open on its hinge.
  const deg = Math.PI / 180;
  await shapeSetup(page, { mode: 'rectangle', fill: PAPER, stroke: null, radius: 6 });
  await shapeAt(page, c.x, c.y + 44, 164, 20);
  await shapeSetup(page, { mode: 'rectangle', fill: MASA, stroke: null, radius: 5 });
  await shapeAt(page, c.x + 6, c.y + 29, 104, 10);
  const h = { x: c.x - 76, y: c.y + 30 };
  const u = { x: Math.cos(-30 * deg), y: Math.sin(-30 * deg) };
  const n = { x: -u.y, y: u.x };
  const L = 138, T = 18;
  const at = (l: number, t: number): Pt => ({ x: h.x + u.x * l - n.x * t, y: h.y + u.y * l - n.y * t });
  await setFg(page, PAPER);
  await lassoSelect(page, [at(0, 0), at(L, 0), at(L, T), at(0, T)]);
  await fill(page);
  await deselect(page);
  await tool(page, 'brush');
  await toolOption(page, 'Size', 12);
  await toolOption(page, 'Hardness', 100);
  await polyline(page, [at(L - 6, T / 2), at(L + 26, T / 2)]);
  await shapeSetup(page, { mode: 'ellipse', fill: MASA_LT, stroke: null });
  const knob = at(L + 30, T / 2);
  await shapeAt(page, knob.x, knob.y, 26, 26);
  await shapeSetup(page, { mode: 'ellipse', fill: MASA_LT, stroke: null });
  await shapeAt(page, h.x, h.y + 6, 22, 22);
}

async function iconCook(page: Page, c: Pt): Promise<void> {
  for (const [dx, h, hex] of [[-42, 40, CHILE_LT], [0, 52, MASA], [42, 40, CHILE_LT]] as const) {
    await setFg(page, hex);
    await lassoSelect(page, dropPts(c.x + dx, c.y + 84, 30, h));
    await fill(page);
    await deselect(page);
  }
  await shapeSetup(page, { mode: 'rectangle', fill: PAPER, stroke: null, radius: 7 });
  await shapeAt(page, c.x, c.y + 30, 176, 14);
  await shapeSetup(page, { mode: 'rectangle', fill: MASA, stroke: null, radius: 6 });
  await shapeAt(page, c.x, c.y + 17, 126, 12);
  await setFg(page, MASA_LT);
  await lassoSelect(page, domePts(c.x + 6, c.y + 12, 84, 34));
  await fill(page);
  await deselect(page);
  for (const dx of [-22, 22]) await steam(page, c.x + dx, c.y - 34, 46);
}

export async function s07(page: Page): Promise<unknown> {
  await selectLayer(page, 'Connectors');
  const fns = [iconSoak, iconGrind, iconPress, iconCook];
  for (let i = 0; i < 4; i++) {
    await newLayer(page, `Icon ${i + 1}`);
    await fns[i]!(page, { x: STEP_X[i]!, y: STEP_Y });
    await shot(page, `07${'abcd'[i]}-icon-${i + 1}`);
  }
  // Step back through the last three strokes (two steam curves and the dome), then forward again.
  const done = await layerHash(page, 'Icon 4');
  for (let i = 0; i < 3; i++) await pressKey(page, 'Control+z');
  const undone = await layerHash(page, 'Icon 4');
  await shot(page, '07e-icons-undone-x3');
  for (let i = 0; i < 3; i++) await pressKey(page, 'Control+Shift+z');
  const redone = await layerHash(page, 'Icon 4');
  await shot(page, '07-icons');
  return { done, undone, redone };
}

// ---------------------------------------------------------------------------
// 8. Step captions; group each step, then the whole process, and move it
// ---------------------------------------------------------------------------

export const STEPS = [
  { title: 'Soak', stat: '12 HOURS', desc: ['Corn simmers in limewater,', 'then rests overnight.'] },
  { title: 'Grind', stat: '2 VOLCANIC STONES', desc: ['The soaked corn is milled', 'into soft, fresh masa.'] },
  { title: 'Press', stat: '15 CM ROUNDS', desc: ['Each ball of masa is', 'pressed thin by hand.'] },
  { title: 'Cook', stat: '260 \u00B0C COMAL', desc: ['Flipped three times,', 'until it puffs up.'] },
];
export const CAPTION_Y = 1180;
export const PROCESS_SHIFT = 12;

/** Put a text layer's box top at y, keeping its ink centred on cx (rows line up whatever the glyphs). */
export async function placeBoxTop(page: Page, name: string, cx: number, y: number): Promise<void> {
  await selectLayer(page, name);
  await tool(page, 'move');
  const ink = (await contentBounds(page, name))!;
  const box = await layerBounds(page, name);
  await nudge(page, Math.round(cx - (ink.x0 + ink.x1) / 2), Math.round(y - box.y));
}

async function caption(page: Page, i: number): Promise<void> {
  const st = STEPS[i]!, cx = STEP_X[i]!;
  await blockText(page, { lines: [st.title], font: 'Bricolage Grotesque', weight: '800', size: 50, hex: INDIGO, at: { x: 0, y: 0 }, align: 'left', safe: true, name: `Title ${i + 1}`, tracking: -1, lineHeight: 1 });
  await placeBoxTop(page, `Title ${i + 1}`, cx, CAPTION_Y);
  await blockText(page, { lines: [st.stat], font: 'Chivo Mono', weight: '600', size: 21, hex: CHILE, at: { x: 0, y: 0 }, align: 'left', safe: true, name: `Stat ${i + 1}`, tracking: 3, lineHeight: 1 });
  await placeBoxTop(page, `Stat ${i + 1}`, cx, CAPTION_Y + 64);
  await blockText(page, { lines: st.desc, font: 'Instrument Sans', weight: '500', size: 25, hex: INK, at: { x: 0, y: 0 }, align: 'center', safe: true, name: `Desc ${i + 1}`, lineHeight: 1.35, tracking: 0 });
  await placeBoxTop(page, `Desc ${i + 1}`, cx, CAPTION_Y + 100);
}

export async function s08(page: Page): Promise<unknown> {
  await selectLayer(page, 'Icon 4');
  for (let i = 0; i < 4; i++) await caption(page, i);
  await shot(page, '08a-captions');
  // One group per step: Cmd-click the step's layers, then Cmd+G.
  for (let i = 1; i <= 4; i++) {
    await selectLayer(page, `Icon ${i}`);
    for (const n of [`Badge ${i}`, `Title ${i}`, `Stat ${i}`, `Desc ${i}`]) await selectLayer(page, n, ['ControlOrMeta']);
    await pressKey(page, 'Control+g');
    await renameActive(page, `Step ${i}`);
    await collapseGroup(page, `Step ${i}`);
  }
  await selectLayer(page, 'Discs');
  for (const n of ['Connectors', 'Badges', 'Step 1', 'Step 2', 'Step 3', 'Step 4']) await selectLayer(page, n, ['ControlOrMeta']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Process');
  await shot(page, '08b-process-group');
  // Make the group the active layer and drag the whole diagram down a touch.
  await selectLayer(page, 'Process');
  const before = { disc: await contentBounds(page, 'Discs'), desc: await contentBounds(page, 'Desc 4') };
  await tool(page, 'move');
  await dragDoc(page, [{ x: 650, y: STEP_Y }, { x: 650, y: STEP_Y + PROCESS_SHIFT / 2 }, { x: 650, y: STEP_Y + PROCESS_SHIFT }], { steps: 6 });
  await pause(page, 300);
  await shot(page, '08c-process-moved');
  const after = { disc: await contentBounds(page, 'Discs'), desc: await contentBounds(page, 'Desc 4') };
  await pressKey(page, 'Control+z');
  const undone = { disc: await contentBounds(page, 'Discs'), desc: await contentBounds(page, 'Desc 4') };
  await shot(page, '08d-process-undone');
  await pressKey(page, 'Control+Shift+z');
  const redone = { disc: await contentBounds(page, 'Discs'), desc: await contentBounds(page, 'Desc 4') };
  await collapseGroup(page, 'Process');
  await shot(page, '08-process');
  return { before, after, undone, redone };
}

// ---------------------------------------------------------------------------
// 9. The big number and an isotype row: Alt-drag copies of one tortilla
// ---------------------------------------------------------------------------

export const ISO = { x: M + 24, y: 1708, d: 48, step: 60 };

export async function s09(page: Page): Promise<unknown> {
  await selectLayer(page, 'Process');
  await newLayer(page, 'Rule');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, INDIGO);
  await polyline(page, [{ x: M, y: RULE_Y }, { x: DOC_W - M, y: RULE_Y }]);
  await blockText(page, { lines: ['EVERY MORNING'], font: 'Chivo Mono', weight: '600', size: 22, hex: CHILE, at: { x: 0, y: 0 }, align: 'left', safe: true, name: 'Stat Label', tracking: 4 });
  await placeLeft(page, 'Stat Label', M, RULE_Y + 44);
  await blockText(page, { lines: ['2,400'], font: 'Bricolage Grotesque', weight: '800', size: 200, hex: CHILE, at: { x: 0, y: 0 }, align: 'left', safe: true, name: 'Big Number', tracking: -3, lineHeight: 1 });
  await placeTop(page, 'Big Number', 0, 0);
  const bn0 = (await contentBounds(page, 'Big Number'))!;
  await nudge(page, M - 6 - bn0.x0, RULE_Y + 74 - bn0.y0);
  const bn = (await contentBounds(page, 'Big Number'))!;
  await blockText(page, { lines: ['tortillas come off the comal'], font: 'Instrument Sans', weight: '500', size: 32, hex: INDIGO, at: { x: 0, y: 0 }, align: 'left', safe: true, name: 'Number Caption', tracking: 0, lineHeight: 1.2 });
  const nc = (await contentBounds(page, 'Number Caption'))!;
  await placeLeft(page, 'Number Caption', M, bn.y1 + 24 + (nc.y1 - nc.y0) / 2);
  await shot(page, '09a-big-number');
  // One isotype tortilla, then Alt-drag copies of it along the row.
  await selectLayer(page, 'Number Caption');
  await newLayer(page, 'Isotype');
  await shapeSetup(page, { mode: 'ellipse', fill: MASA, stroke: MASA_DK, width: 4 });
  await shapeAt(page, ISO.x, ISO.y, ISO.d, ISO.d);
  await rectSelect(page, ISO.x - ISO.d / 2 - 4, ISO.y - ISO.d / 2 - 4, ISO.d + 8, ISO.d + 8);
  await shot(page, '09b-iso-marquee');
  await tool(page, 'move');
  for (let i = 1; i < 12; i++) {
    const from = { x: ISO.x + (i - 1) * ISO.step, y: ISO.y };
    await dragDoc(page, [from, { x: from.x + ISO.step / 2, y: from.y }, { x: from.x + ISO.step, y: from.y }], { steps: 5, modifiers: ['Alt'] });
    if (i === 3) await shot(page, '09c-alt-drag-copies');
  }
  await deselect(page);
  const row = (await contentBounds(page, 'Isotype'))!;
  // The second row: select the whole first row and Alt-drag it down.
  await rectSelect(page, row.x0 - 4, row.y0 - 4, row.x1 - row.x0 + 9, row.y1 - row.y0 + 9);
  await tool(page, 'move');
  await dragDoc(page, [{ x: ISO.x, y: ISO.y }, { x: ISO.x, y: ISO.y + 30 }, { x: ISO.x, y: ISO.y + ISO.step + 2 }], { steps: 6, modifiers: ['Alt'] });
  await shot(page, '09d-second-row');
  await deselect(page);
  const iso = (await contentBounds(page, 'Isotype'))!;
  await blockText(page, { lines: ['EACH CIRCLE = 100 TORTILLAS'], font: 'Chivo Mono', weight: '600', size: 18, hex: INDIGO, at: { x: 0, y: 0 }, align: 'left', safe: true, name: 'Iso Legend', tracking: 2 });
  await placeLeft(page, 'Iso Legend', M, iso.y1 + 22);
  await shot(page, '09-isotype');
  return { iso, row, legend: await contentBounds(page, 'Iso Legend') };
}

// ---------------------------------------------------------------------------
// 10. Bar chart on the grid: corn varieties ground each week
// ---------------------------------------------------------------------------

export const CHART_X = 1026;
export const BARS = [
  { name: 'WHITE', kg: 320, cells: 28, hex: '#FFF8EA' },
  { name: 'YELLOW', kg: 260, cells: 23, hex: MASA },
  { name: 'BLUE', kg: 180, cells: 16, hex: INDIGO },
  { name: 'RED', kg: 90, cells: 8, hex: CHILE },
];
export const BAR_TOP = 1468;
export const BAR_H = 48;
export const BAR_GAP = 96;

export async function s10(page: Page): Promise<unknown> {
  await selectLayer(page, 'Iso Legend');
  await blockText(page, { lines: ['CORN WE GRIND EACH WEEK'], font: 'Chivo Mono', weight: '600', size: 22, hex: CHILE, at: { x: 0, y: 0 }, align: 'left', safe: true, name: 'Chart Label', tracking: 4 });
  await placeLeft(page, 'Chart Label', 900, RULE_Y + 44);
  await selectLayer(page, 'Chart Label');
  await newLayer(page, 'Bars');
  await pressKey(page, "Control+'");
  await shot(page, '10a-grid');
  for (let i = 0; i < BARS.length; i++) {
    const b = BARS[i]!;
    await setFg(page, b.hex);
    // Drag a hair past the cell corners: the marquee snaps both ends to the grid.
    await rectSelect(page, CHART_X + 3, BAR_TOP + i * BAR_GAP + 3, b.cells * 16 - 3, BAR_H - 3);
    if (i === 0) await shot(page, '10b-bar-marquee');
    await fill(page);
  }
  await deselect(page);
  await pressKey(page, "Control+'");
  return s10b(page);
}

export async function s10b(page: Page): Promise<unknown> {
  await effect(page, 'Stroke', { Width: 3 }, { label: 'Stroke color', hex: INDIGO.toLowerCase() });
  await closeEffects(page);
  // Axis line.
  await newLayer(page, 'Axis');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, INDIGO);
  await polyline(page, [{ x: CHART_X - 12, y: BAR_TOP - 16 }, { x: CHART_X - 12, y: BAR_TOP + 3 * BAR_GAP + BAR_H + 16 }]);
  await shot(page, '10c-bars');
  const bars = (await contentBounds(page, 'Bars'))!;
  for (let i = 0; i < BARS.length; i++) {
    const b = BARS[i]!;
    const cy = BAR_TOP + i * BAR_GAP + BAR_H / 2;
    await blockText(page, { lines: [b.name], font: 'Chivo Mono', weight: '600', size: 22, hex: INDIGO, at: { x: 0, y: 0 }, align: 'left', safe: true, name: `Bar Name ${i + 1}`, tracking: 2 });
    await placeLeft(page, `Bar Name ${i + 1}`, 900, cy);
    await blockText(page, { lines: [`${b.kg} KG`], font: 'Bricolage Grotesque', weight: '800', size: 30, hex: INDIGO, at: { x: 0, y: 0 }, align: 'left', safe: true, name: `Bar Value ${i + 1}`, tracking: 0 });
    await placeLeft(page, `Bar Value ${i + 1}`, CHART_X + b.cells * 16 + 18, cy);
  }
  await shot(page, '10-bar-chart');
  return { bars, v1: await contentBounds(page, 'Bar Value 1') };
}

// ---------------------------------------------------------------------------
// 11. Footer band and eight tear-off tabs (rotated text, duplicated)
// ---------------------------------------------------------------------------

export const TAB_TOP = 2016;
export const TAB_W = DOC_W / 8;
export const FOOT_H = 140;

export async function s11(page: Page): Promise<unknown> {
  await selectTop(page);
  await newLayer(page, 'Footer');
  await rectSelect(page, -20, FOOT_Y, DOC_W + 40, FOOT_H);
  await setFg(page, INDIGO);
  await fill(page);
  await deselect(page);
  await blockText(page, { lines: ['2214 LOGAN AVE  \u00B7  OPEN DAILY 6 AM\u20132 PM  \u00B7  BY THE DOZEN OR THE KILO'], font: 'Chivo Mono', weight: '600', size: 26, hex: PAPER, at: { x: 0, y: 0 }, align: 'left', safe: true, name: 'Footer Info', tracking: 2 });
  await seat(page, 'Footer Info', DOC_W / 2, FOOT_Y + 46);
  await blockText(page, { lines: ['ORDER AHEAD  \u00B7  (619) 555-0142'], font: 'Bricolage Grotesque', weight: '800', size: 40, hex: MASA, at: { x: 0, y: 0 }, align: 'left', safe: true, name: 'Footer CTA', tracking: 1 });
  await seat(page, 'Footer CTA', DOC_W / 2, FOOT_Y + 98);
  await selectLayer(page, 'Footer CTA');
  await newLayer(page, 'Cut Lines');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, INK);
  for (let x = 8; x < DOC_W; x += 24) await polyline(page, [{ x, y: TAB_TOP }, { x: x + 12, y: TAB_TOP }]);
  for (let k = 1; k < 8; k++) {
    const x = Math.round(k * TAB_W);
    for (let y = TAB_TOP + 14; y < DOC_H; y += 24) await polyline(page, [{ x, y }, { x, y: y + 12 }]);
  }
  await shot(page, '11a-cut-lines');
  await blockText(page, { lines: ['TRES BRASAS', '555-0142'], font: 'Chivo Mono', weight: '700', size: 22, hex: INDIGO, at: { x: 0, y: 0 }, align: 'center', safe: true, name: 'Tab 1', lineHeight: 1.4, tracking: 0 });
  await tool(page, 'move');
  await page.locator('role=toolbar >> [aria-label="Rotate 90\u00B0 CCW"]').click();
  await pause(page, 400);
  await shot(page, '11b-tab-rotated');
  const tabY = (TAB_TOP + DOC_H) / 2 + 2;
  await centerContentOn(page, 'Tab 1', TAB_W / 2, tabY);
  for (let k = 2; k <= 8; k++) {
    await pressKey(page, 'Control+j');
    await renameActive(page, `Tab ${k}`);
    await centerContentOn(page, `Tab ${k}`, (k - 0.5) * TAB_W, tabY);
  }
  await selectLayer(page, 'Tab 1');
  for (let k = 2; k <= 8; k++) await selectLayer(page, `Tab ${k}`, ['ControlOrMeta']);
  await selectLayer(page, 'Cut Lines', ['ControlOrMeta']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Tear-off Tabs');
  await collapseGroup(page, 'Tear-off Tabs');
  await shot(page, '11-tear-off-tabs');
  return { t1: await contentBounds(page, 'Tab 1'), t8: await contentBounds(page, 'Tab 8'), info: await contentBounds(page, 'Footer Info') };
}

// ---------------------------------------------------------------------------
// 12. A scalloped "hot off the comal" sticker, grouped and rotated
// ---------------------------------------------------------------------------

export const STICKER: Pt = { x: 1086, y: 636 };

export async function s12(page: Page): Promise<unknown> {
  await selectLayer(page, 'Subtitle');
  await newLayer(page, 'Sticker');
  await setFg(page, MASA);
  await lassoSelect(page, starPts(STICKER.x, STICKER.y, 112, 100, 24));
  await shot(page, '12a-star-lasso');
  await fill(page);
  await deselect(page);
  await shapeSetup(page, { mode: 'ellipse', fill: null, stroke: INDIGO, width: 3 });
  await shapeAt(page, STICKER.x, STICKER.y, 172, 172);
  await effect(page, 'Drop Shadow', { 'Offset X': 7, 'Offset Y': 7, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: CHILE_DK.toLowerCase() });
  await closeEffects(page);
  await blockText(page, { lines: ['HOT OFF', 'THE COMAL'], font: 'Bricolage Grotesque', weight: '800', size: 27, hex: INDIGO, at: { x: 0, y: 0 }, align: 'center', safe: true, name: 'Sticker Text', lineHeight: 1.0, tracking: 0 });
  await seat(page, 'Sticker Text', STICKER.x - 3, STICKER.y);
  await selectLayer(page, 'Sticker');
  await selectLayer(page, 'Sticker Text', ['ControlOrMeta']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Sticker Group');
  await shot(page, '12b-sticker-flat');
  await rotateByHandle(page, { x: STICKER.x + 112 + 20, y: STICKER.y - 112 - 20 }, STICKER, -12, '12c-sticker-rotating');
  await collapseGroup(page, 'Sticker Group');
  await shot(page, '12-sticker');
  return { text: await contentBounds(page, 'Sticker Text') };
}

// ---------------------------------------------------------------------------
// 13. Paper grain: Texture on an Overlay layer; undo four steps, redo four
// ---------------------------------------------------------------------------

export async function s13(page: Page): Promise<unknown> {
  // Footer Info is the top row of the panel: the new layer goes above it, over everything.
  await selectLayer(page, 'Footer Info');
  await newLayer(page, 'Grain');
  const before = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await setFg(page, '#808080');
  await fill(page);
  await filter(page, 'Texture...', { Amount: 24, Size: 1.5 });
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 45);
  const done = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '13a-grain');
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+z');
  const undone = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '13b-undone-x4');
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+Shift+z');
  const redone = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '13-grain-redone');
  return { before, done, undone, redone };
}

// ---------------------------------------------------------------------------
// Finish: export the PNG and save the project
// ---------------------------------------------------------------------------

export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await tool(page, 'move');
  await pressKey(page, 'Control+0');
  await shot(page, '99-final-editor');
  const out = process.env.TB_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Tortilla Bakery.png`);
  await download(page, 'File', 'Save Project', `${out}/Tortilla Bakery.lopsy`);
  await menu(page, 'View', 'Show Guides');
}
