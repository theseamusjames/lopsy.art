import type { Page } from '@playwright/test';

import { readFileSync } from 'node:fs';
import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, layerOpacity, toolOption, polyline, nudge,
  pressKey, vGuide, hGuide, setFont, clickDoc, activeLayerId, contentBounds, effect, docToScreen,
  selectModify, moveBy, dragDoc, rectSelect, ellipseSelect, rotateSelection, scaleSelection, lassoSelect,
  layerIdByName, selectAlpha, openEffects, type Pt,
} from './composition-venomous-serpents.steps.ts';

const FIXTURES = 'e2e/fixtures/venomous-serpents';

// Palette: a Victorian natural-history plate. Aged vellum, sepia ink, adder
// khaki and umber, bone, and the two anatomical inks: oxblood arteries and
// Prussian-blue veins.
export const VELLUM = '#EFE4C8';
export const VELLUM_DK = '#D9C7A0';
export const SEPIA = '#3A2A1C';
export const INK = '#2A1E14';
export const OXBLOOD = '#8E1F1B';
export const PRUSSIAN = '#25405E';
export const KHAKI = '#9C8B63';
export const UMBER = '#5B4A33';
export const ZIGZAG = '#2B2016';
export const BONE = '#F4EEDC';
export const FLESH = '#C98C78';

export const CX = DOC_W / 2;
export const MARGIN = 70;

// ---------------------------------------------------------------------------
// Texture filter: the dialog has a Type picker plus sliders
// ---------------------------------------------------------------------------

export async function texture(page: Page, type: string, params: Record<string, number>, mode?: string): Promise<void> {
  await menu(page, 'Filter', 'Texture...');
  const modal = page.locator('[role="dialog"][aria-label="Texture"]');
  await modal.waitFor({ state: 'visible' });
  await pickInDialog(page, modal, 'Type', type);
  if (mode) await pickInDialog(page, modal, 'Mode', mode);
  for (const [label, value] of Object.entries(params)) {
    const input = modal.locator(`[aria-label="${label} value"]`).first();
    await input.fill(String(value));
    await input.press('Tab');
  }
  await pause(page, 300);
  await modal.getByRole('button', { name: 'Apply' }).click();
  await pause(page, 600);
}

async function pickInDialog(page: Page, modal: ReturnType<Page['locator']>, label: string, value: string): Promise<void> {
  const sel = modal.locator(`select[aria-label="${label}"]`);
  if (await sel.count()) {
    await sel.first().selectOption({ label: value });
    return;
  }
  const btn = modal.getByRole('button', { name: value, exact: true });
  if (await btn.count()) {
    await btn.first().click();
    return;
  }
  const radio = modal.getByRole('radio', { name: value, exact: true });
  if (await radio.count()) {
    await radio.first().click();
    return;
  }
  throw new Error(`no ${label}=${value} control in dialog`);
}


// ---------------------------------------------------------------------------
// Serpent geometry: a Catmull-Rom spine from tail tip to neck, with a width
// profile, sampled by arc length.
// ---------------------------------------------------------------------------

export const SPINE: Pt[] = [
  { x: 150, y: 640 }, { x: 280, y: 612 }, { x: 450, y: 622 }, { x: 640, y: 664 }, { x: 820, y: 716 },
  { x: 965, y: 800 }, { x: 1012, y: 912 }, { x: 925, y: 1008 }, { x: 705, y: 1046 }, { x: 470, y: 1072 },
  { x: 302, y: 1150 }, { x: 228, y: 1290 }, { x: 270, y: 1392 }, { x: 385, y: 1400 },
];

function catmull(pts: Pt[], per = 40): Pt[] {
  const out: Pt[] = [];
  const P = [pts[0]!, ...pts, pts[pts.length - 1]!];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1]!, p1 = P[i]!, p2 = P[i + 1]!, p3 = P[i + 2]!;
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

export interface Sample { p: Pt; n: Pt; tan: Pt; s: number; t: number; w: number }

export function bodyWidth(t: number): number {
  if (t < 0.4) return 7 + 119 * Math.pow(t / 0.4, 0.75);
  if (t < 0.82) return 126;
  return 126 - 50 * Math.pow((t - 0.82) / 0.18, 1.4);
}

/** Spine samples every `step` px of arc length. Normal points to the snake's left. */
export function spineSamples(step = 4): Sample[] {
  const dense = catmull(SPINE, 60);
  const cum: number[] = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1]! + Math.hypot(dense[i]!.x - dense[i - 1]!.x, dense[i]!.y - dense[i - 1]!.y));
  const total = cum[cum.length - 1]!;
  const out: Sample[] = [];
  let j = 0;
  for (let s = 0; s <= total; s += step) {
    while (j < cum.length - 2 && cum[j + 1]! < s) j++;
    const a = dense[j]!, b = dense[j + 1]!;
    const f = (s - cum[j]!) / Math.max(1e-6, cum[j + 1]! - cum[j]!);
    const p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const tan = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
    out.push({ p, tan, n: { x: tan.y, y: -tan.x }, s, t: s / total, w: bodyWidth(s / total) });
  }
  return out;
}

export function offsetPt(sm: Sample, k: number): Pt {
  return { x: sm.p.x + sm.n.x * k, y: sm.p.y + sm.n.y * k };
}

/** The body outline: left edge tail→neck, then right edge back, with a rounded tail tip. */
export function bodyOutline(): Pt[] {
  const ss = spineSamples(6);
  const left = ss.map((sm) => offsetPt(sm, sm.w / 2));
  const right = ss.map((sm) => offsetPt(sm, -sm.w / 2)).reverse();
  const tip = ss[0]!;
  return [...left, ...right, { x: tip.p.x - tip.tan.x * 6, y: tip.p.y - tip.tan.y * 6 }];
}

/** Viper head in the neck's frame: u along the head direction, half-width h(u). */
export const HEAD_PROFILE: Array<[number, number]> = [
  [-14, 37], [0, 37], [12, 46], [30, 68], [50, 80], [72, 79], [104, 69], [138, 55], [164, 41], [181, 27], [189, 12], [191, 0],
];

export function headFrame(): { o: Pt; d: Pt; n: Pt } {
  const ss = spineSamples(4);
  const last = ss[ss.length - 1]!;
  return { o: last.p, d: last.tan, n: last.n };
}

export const HEAD_SCALE = 1.15;

export function headPt(u0: number, v0: number): Pt {
  const u = u0 * HEAD_SCALE, v = v0 * HEAD_SCALE;
  const f = headFrame();
  return { x: f.o.x + f.d.x * u + f.n.x * v, y: f.o.y + f.d.y * u + f.n.y * v };
}

export function headOutline(): Pt[] {
  const top = HEAD_PROFILE.map(([u, h]) => headPt(u, h));
  const bottom = [...HEAD_PROFILE].reverse().slice(1).map(([u, h]) => headPt(u, -h * 0.92));
  return [...top, ...bottom];
}

// ---------------------------------------------------------------------------
// 1. Vellum paper
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.VS_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, VELLUM);
  await fill(page);
  await shot(page, '01a-vellum');
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Paper Tooth');
  await setFg(page, '#808080');
  await fill(page);
  await texture(page, 'Rough', { Amount: 40, Size: 6, Detail: 70 });
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 55);
  await shot(page, '01-paper-tooth');
}

// ---------------------------------------------------------------------------
// 2. Age the paper: foxing clouds, a burnt-edge vignette, Burn tool corners
// ---------------------------------------------------------------------------

export async function s02(page: Page): Promise<void> {
  await newLayer(page, 'Foxing');
  await setFg(page, UMBER);
  await fill(page);
  await filter(page, 'Clouds...', { Scale: 6 });
  await shot(page, '02a-clouds');
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 9);
  await shot(page, '02b-foxing');
  await newLayer(page, 'Edge Burn');
  await setGradient(page, 'radial', [
    { pos: 0, hex: VELLUM, a: 0 }, { pos: 0.62, hex: VELLUM, a: 0 }, { pos: 1, hex: '#8A6A3E' },
  ]);
  await gradientDrag(page, { x: CX, y: DOC_H / 2 }, { x: DOC_W + 120, y: DOC_H + 60 });
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 60);
  await shot(page, '02c-edge-burn');
  await shot(page, '02-aged-paper');
}

// ---------------------------------------------------------------------------
// 3. Guides and the double-rule plate border
// ---------------------------------------------------------------------------

export const FRAME_OUT = 44;
export const FRAME_IN = 58;

export async function selectionActive(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const st = (window as unknown as Record<string, unknown>).__editorStore as { getState: () => { selection: { active: boolean } } };
    return st.getState().selection.active;
  });
}

/** Select a rectangular ring: drag the outer box, then Alt-drag the inner one out of it. */
export async function ringSelect(page: Page, inset: number, thickness: number): Promise<void> {
  await rectSelect(page, inset, inset, DOC_W - 2 * inset, DOC_H - 2 * inset);
  const i = inset + thickness;
  await dragDoc(page, [{ x: i, y: i }, { x: DOC_W - i, y: DOC_H - i }], { steps: 6, modifiers: ['Alt'] });
}

export async function s03(page: Page): Promise<void> {
  for (const x of [MARGIN, CX, DOC_W - MARGIN]) await vGuide(page, x);
  for (const y of [MARGIN, 470, 1560, DOC_H - MARGIN]) await hGuide(page, y);
  await shot(page, '03a-guides');
  await selectLayer(page, 'Edge Burn');
  await newLayer(page, 'Border');
  await setFg(page, INK);
  await ringSelect(page, FRAME_OUT, 4);
  await shot(page, '03b-border-ring-marquee');
  const ringOk = await selectionActive(page);
  await fill(page);
  if (!ringOk) throw new Error('border ring selection is empty');
  await deselect(page);
  // The hairline inner rule: Pencil, click a corner then Shift-click round the box.
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  const a = FRAME_IN, b = DOC_W - FRAME_IN, c = DOC_H - FRAME_IN;
  await polyline(page, [{ x: a, y: a }, { x: b, y: a }, { x: b, y: c }, { x: a, y: c }, { x: a, y: a }]);
  // Diamond studs where the rules meet the corners.
  for (const [x, y] of [[FRAME_OUT + 7, FRAME_OUT + 7], [DOC_W - FRAME_OUT - 7, FRAME_OUT + 7], [FRAME_OUT + 7, DOC_H - FRAME_OUT - 7], [DOC_W - FRAME_OUT - 7, DOC_H - FRAME_OUT - 7]] as Array<[number, number]>) {
    await lassoSelect(page, [{ x, y: y - 14 }, { x: x + 14, y }, { x, y: y + 14 }, { x: x - 14, y }]);
    await fill(page);
  }
  await deselect(page);
  await shot(page, '03-border');
}

// ---------------------------------------------------------------------------
// 4. The serpent's silhouette: lasso the body and the head
// ---------------------------------------------------------------------------

export async function s04(page: Page): Promise<unknown> {
  await selectLayer(page, 'Border');
  await newLayer(page, 'Body');
  await setFg(page, KHAKI);
  await lassoSelect(page, bodyOutline());
  await shot(page, '04a-body-lasso');
  await fill(page);
  await deselect(page);
  await newLayer(page, 'Head');
  await setFg(page, '#A6956C');
  await lassoSelect(page, headOutline());
  await shot(page, '04b-head-lasso');
  await fill(page);
  await deselect(page);
  await shot(page, '04-silhouette');
  return { body: await contentBounds(page, 'Body'), head: await contentBounds(page, 'Head') };
}

// ---------------------------------------------------------------------------
// 5. Adder markings, shading and scales, painted inside the body's selection
// ---------------------------------------------------------------------------

/** Zigzag down the back: alternate sides every half period. */
export function zigzagPts(t0: number, t1: number, period = 46): Pt[] {
  const ss = spineSamples(2);
  const out: Pt[] = [];
  let side = 1;
  for (const sm of ss) {
    if (sm.t < t0 || sm.t > t1) continue;
    if (out.length === 0 || sm.s - lastS >= period / 2) {
      out.push(offsetPt(sm, side * sm.w * 0.2));
      side = -side;
      lastS = sm.s;
    }
  }
  return out;
}
let lastS = 0;

/** Points along the body at a fraction of the half-width; side>0 is the snake's left. */
export function railPts(t0: number, t1: number, frac: number, step = 10, faceLight = false): Pt[] {
  return spineSamples(step).filter((sm) => sm.t >= t0 && sm.t <= t1).map((sm) => {
    let k = frac;
    // Light from the upper left: put the rail on whichever side faces it.
    if (faceLight && sm.n.x + sm.n.y > 0) k = -frac;
    return offsetPt(sm, (k * sm.w) / 2);
  });
}

export function lateralSpots(t0: number, t1: number, period = 46): Pt[] {
  const out: Pt[] = [];
  let last = -1e9;
  for (const sm of spineSamples(2)) {
    if (sm.t < t0 || sm.t > t1) continue;
    if (sm.s - last >= period) {
      out.push(offsetPt(sm, sm.w * 0.36), offsetPt(sm, -sm.w * 0.36));
      last = sm.s;
    }
  }
  return out;
}

export async function brushSetup(page: Page, size: number, hardness: number, opacity: number): Promise<void> {
  await tool(page, 'brush');
  await toolOption(page, 'Size', size);
  await page.locator('[aria-label="Open brush presets"]').click();
  const dialog = page.locator('[role="dialog"][aria-label="Brushes"]');
  await dialog.waitFor({ state: 'visible' });
  const presetHard = dialog.getByRole('button', { name: /Hard Round/ }).first();
  if (await presetHard.count()) await presetHard.click().catch(() => {});
  const { brushSettings: bs, closeBrushSettings } = await import('./composition-venomous-serpents.steps.ts');
  await bs(page, { Size: size, Hardness: hardness, Opacity: opacity });
  await closeBrushSettings(page);
}

export async function s05(page: Page): Promise<void> {
  await selectLayer(page, 'Body');
  await selectAlpha(page, 'Body');
  await shot(page, '05a-body-selection');
  // The dorsal zigzag: a hard brush, click then Shift-click from peak to peak.
  await brushSetup(page, 22, 100, 100);
  await setFg(page, ZIGZAG);
  lastS = 0;
  await polyline(page, zigzagPts(0.05, 0.995));
  await shot(page, '05b-zigzag');
  // A row of dark spots down each flank.
  await setFg(page, '#3A2B1E');
  const spots = lateralSpots(0.12, 0.99);
  await toolOption(page, 'Size', 15);
  for (let i = 0; i < spots.length; i += 4) { await clickDoc(page, spots[i]!.x, spots[i]!.y); if (spots[i + 1]) await clickDoc(page, spots[i + 1]!.x, spots[i + 1]!.y); }
  await toolOption(page, 'Size', 10);
  for (let i = 2; i < spots.length; i += 4) { await clickDoc(page, spots[i]!.x, spots[i]!.y); if (spots[i + 1]) await clickDoc(page, spots[i + 1]!.x, spots[i + 1]!.y); }
  await shot(page, '05c-flank-spots');
  // Soft shading: dark along the shadow side, a pale sheen on the lit side.
  await brushSetup(page, 70, 0, 35);
  await setFg(page, INK);
  await dragDoc(page, railPts(0.03, 1, -0.9, 14, true), { steps: 2 });
  await brushSetup(page, 46, 0, 30);
  await setFg(page, BONE);
  await dragDoc(page, railPts(0.03, 1, 0.45, 14, true), { steps: 2 });
  await shot(page, '05d-shading');
  await deselect(page);
  // Scales: the Texture filter's Cells type.
  await texture(page, 'Cells', { Amount: 45, Size: 7, Detail: 15, Stretch: 1.6, Contrast: 45 }, 'Darken');
  await shot(page, '05e-scales');
  await effect(page, 'Inner Glow', { Size: 22, Opacity: 65 }, { label: 'Glow color', hex: '#1f150d' });
  await effect(page, 'Drop Shadow', { 'Offset X': 5, 'Offset Y': 8, Blur: 24, Opacity: 24 }, { label: 'Shadow color', hex: '#3a2a1c' });
  await closeEffects(page);
  // Fade the very tip of the tail with a soft, light Eraser.
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 70);
  await toolOption(page, 'Opacity', 45).catch(() => {});
  await dragDoc(page, railPts(0, 0.035, 0, 4), { steps: 3 });
  await shot(page, '05-patterned-body');
}

// ---------------------------------------------------------------------------
// 6. The head: crown V, eye stripes, copper eyes, nostrils and a forked tongue
// ---------------------------------------------------------------------------

export const COPPER = '#9C4A22';

export async function s06(page: Page): Promise<unknown> {
  await selectLayer(page, 'Head');
  await selectAlpha(page, 'Head');
  await brushSetup(page, 16, 100, 100);
  await setFg(page, '#3E2D1F');
  // The adder's crown V, opening back toward the zigzag.
  await polyline(page, [headPt(18, 34), headPt(92, 0), headPt(18, -34)]);
  await toolOption(page, 'Size', 11);
  // Dark stripes run back from each eye to the angle of the jaw.
  for (const side of [1, -1]) await polyline(page, [headPt(122, 44 * side), headPt(80, 66 * side), headPt(32, 62 * side)]);
  await shot(page, '06a-head-markings');
  // Shading, the same way as the body.
  await brushSetup(page, 40, 0, 30);
  await setFg(page, INK);
  await dragDoc(page, [headPt(0, -52), headPt(70, -66), headPt(140, -48), headPt(185, -16)], { steps: 6 });
  await setFg(page, BONE);
  await dragDoc(page, [headPt(10, 18), headPt(80, 24), headPt(150, 16)], { steps: 6 });
  // A pale brow ridge over each eye.
  await brushSetup(page, 12, 30, 45);
  for (const side of [1, -1]) await dragDoc(page, [headPt(112, 48 * side), headPt(132, 50 * side), headPt(150, 44 * side)], { steps: 4 });
  await deselect(page);
  await texture(page, 'Cells', { Amount: 45, Size: 7, Detail: 30, Contrast: 30 }, 'Darken');
  // Eyes: copper irises with a dark slit, under a pale brow scale.
  await setFg(page, COPPER);
  for (const side of [1, -1]) {
    const e = headPt(132, 37 * side);
    await ellipseSelect(page, e.x, e.y, 10, 10);
    await fill(page);
  }
  await deselect(page);
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, '#0d0906');
  for (const side of [1, -1]) await polyline(page, [headPt(132, 31 * side), headPt(132, 43 * side)]);
  await toolOption(page, 'Size', 5);
  for (const side of [1, -1]) await polyline(page, [headPt(178, 13 * side), headPt(181, 13 * side)]);
  await shot(page, '06b-eyes');
  // Copy the body's effects onto the head.
  await selectLayer(page, 'Body');
  await openEffects(page);
  await page.getByRole('button', { name: 'Copy effects' }).click();
  await selectLayer(page, 'Head');
  await openEffects(page);
  await page.getByRole('button', { name: 'Paste effects' }).click();
  await pause(page, 200);
  await closeEffects(page);
  // The tongue, on its own layer under the head: oxblood, forked.
  await selectLayer(page, 'Body');
  await newLayer(page, 'Tongue');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 4);
  await setFg(page, OXBLOOD);
  await polyline(page, [headPt(186, 0), headPt(208, 2), headPt(222, -1)]);
  await toolOption(page, 'Size', 3);
  await polyline(page, [headPt(222, -1), headPt(236, 9)]);
  await polyline(page, [headPt(222, -1), headPt(237, -10)]);
  await shot(page, '06-head');
  return { head: await contentBounds(page, 'Head'), tongue: await contentBounds(page, 'Tongue') };
}

// ---------------------------------------------------------------------------
// 7. The dissection window: cut the skin away and lay flesh underneath
// ---------------------------------------------------------------------------

export const WIN_X0 = 500;
export const WIN_X1 = 870;

/** Body samples on the long middle run between WIN_X0 and WIN_X1. */
export function windowSamples(step = 6): Sample[] {
  return spineSamples(step).filter((sm) => sm.t > 0.42 && sm.t < 0.7 && sm.p.x >= WIN_X0 && sm.p.x <= WIN_X1);
}

/** The window outline: inset from both flanks, with ends bowed like a scalpel cut. */
export function windowOutline(inset = 13, grow = 0, ragged = 0): Pt[] {
  const ws = windowSamples(6);
  const n = ws.length;
  const bow = (i: number) => Math.sin((i / (n - 1)) * Math.PI);
  // A torn, uneven cut: a little deterministic wobble along each flank.
  const rag = (i: number, k: number) => ragged * (Math.sin(i * 2.7 + k) * 0.6 + Math.sin(i * 5.3 + 2 * k) * 0.4);
  const left = ws.map((sm, i) => offsetPt(sm, (sm.w / 2 - inset) * (0.55 + 0.45 * Math.pow(bow(i), 0.35)) + grow + rag(i, 0)));
  const right = ws.map((sm, i) => offsetPt(sm, -((sm.w / 2 - inset) * (0.55 + 0.45 * Math.pow(bow(i), 0.35)) + grow + rag(i, 1.7)))).reverse();
  const a = ws[0]!, b = ws[n - 1]!;
  const capA: Pt[] = [], capB: Pt[] = [];
  for (let k = 1; k < 6; k++) {
    const f = k / 6;
    const v = (0.5 - f) * 2;
    capB.push({ x: b.p.x + b.tan.x * (14 + grow) * Math.cos(v * 1.2) + b.n.x * v * (b.w / 2 - inset) * 0.55, y: b.p.y + b.tan.y * (14 + grow) * Math.cos(v * 1.2) + b.n.y * v * (b.w / 2 - inset) * 0.55 });
    capA.push({ x: a.p.x - a.tan.x * (14 + grow) * Math.cos(v * 1.2) - a.n.x * v * (a.w / 2 - inset) * 0.55, y: a.p.y - a.tan.y * (14 + grow) * Math.cos(v * 1.2) - a.n.y * v * (a.w / 2 - inset) * 0.55 });
  }
  return [...left, ...capB, ...right, ...capA];
}

export function windowFrame(): { c: Pt; angle: number; len: number } {
  const ws = windowSamples(2);
  const a = ws[0]!, b = ws[ws.length - 1]!;
  const c = ws[Math.floor(ws.length / 2)]!.p;
  // Angle of the run measured from the tail end toward the head end, in screen degrees.
  const angle = (Math.atan2(b.p.y - a.p.y, b.p.x - a.p.x) * 180) / Math.PI;
  return { c, angle, len: Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y) };
}

export async function s07(page: Page): Promise<unknown> {
  await selectLayer(page, 'Body');
  await lassoSelect(page, windowOutline(13, 0, 4));
  await shot(page, '07a-window-lasso');
  await pressKey(page, 'Delete');
  await shot(page, '07b-skin-cut');
  // Flesh goes under the skin, a little larger than the hole.
  await selectLayer(page, 'Border');
  await newLayer(page, 'Flesh');
  await lassoSelect(page, windowOutline(13, 10));
  await setFg(page, FLESH);
  await fill(page);
  await deselect(page);
  const f = windowFrame();
  // Muscle fibre running along the body.
  await texture(page, 'Streaks', { Amount: 30, Size: 3, Detail: 40, Angle: Math.round(((f.angle % 180) + 180) % 180) });
  await effect(page, 'Inner Glow', { Size: 16, Opacity: 70 }, { label: 'Glow color', hex: '#5a1410' });
  await closeEffects(page);
  await shot(page, '07-flesh');
  return f;
}

// ---------------------------------------------------------------------------
// 8. Anatomy, drawn level first: vessels with the Pen, ribs with a mirrored
//    brush, a chain of vertebrae. Then group, rotate onto the body, mask.
// ---------------------------------------------------------------------------

export const ANAT_HALF = 215;
export const RIB_STEP = 18;

/** Pen tool: click/drag anchors, Enter strokes the path with the foreground colour. */
export async function penStroke(page: Page, anchors: Array<{ p: Pt; h?: Pt }>, width: number): Promise<void> {
  await tool(page, 'path');
  await toolOption(page, 'Stroke', width);
  for (const a of anchors) {
    const s0 = await docToScreen(page, a.p.x, a.p.y);
    await page.mouse.move(s0.x, s0.y);
    await page.mouse.down();
    if (a.h) {
      const s1 = await docToScreen(page, a.p.x + a.h.x, a.p.y + a.h.y);
      await page.mouse.move(s1.x, s1.y, { steps: 5 });
    }
    await page.mouse.up();
    await pause(page, 120);
  }
  await pause(page, 150);
}

/** A press on empty canvas with the Pen deselects the path (and starts a draft); Escape drops the draft. */
export async function deselectPath(page: Page): Promise<void> {
  await clickDoc(page, 30, 30);
  await page.keyboard.press('Escape');
  await pause(page, 150);
}

export async function symmetry(page: Page, label: 'Symmetry Horizontal' | 'Symmetry Vertical', on: boolean): Promise<void> {
  const btn = page.locator(`role=toolbar >> [aria-label="${label}"]`).first();
  const pressed = (await btn.getAttribute('aria-pressed')) === 'true';
  if (pressed !== on) await btn.click();
  await pause(page, 120);
}

export async function s08(page: Page): Promise<unknown> {
  const f = windowFrame();
  const C = { x: Math.round(f.c.x), y: Math.round(f.c.y) };
  const x0 = C.x - ANAT_HALF, x1 = C.x + ANAT_HALF;
  await selectLayer(page, 'Flesh');
  // Vessels: the dorsal aorta (oxblood) and the vena cava (Prussian blue).
  await newLayer(page, 'Vessels');
  await setFg(page, '#9A3B30');
  await penStroke(page, [
    { p: { x: x0, y: C.y + 20 } }, { p: { x: C.x - 70, y: C.y + 13 }, h: { x: 60, y: 0 } },
    { p: { x: C.x + 90, y: C.y + 24 }, h: { x: 60, y: 0 } }, { p: { x: x1, y: C.y + 17 } },
  ], 7);
  await shot(page, '08a-pen-aorta');
  await page.keyboard.press('Enter');
  await pause(page, 400);
  await setFg(page, '#4A5E73');
  await penStroke(page, [
    { p: { x: x0, y: C.y - 20 } }, { p: { x: C.x - 40, y: C.y - 26 }, h: { x: 60, y: 0 } },
    { p: { x: C.x + 110, y: C.y - 16 }, h: { x: 60, y: 0 } }, { p: { x: x1, y: C.y - 22 } },
  ], 6);
  await page.keyboard.press('Enter');
  await pause(page, 400);
  await deselectPath(page);
  await shot(page, '08b-vessels');
  // Ribs: one side drawn, the mirror draws the other.
  await newLayer(page, 'Ribs');
  await brushSetup(page, 4, 100, 100);
  const { brushSettings: bs, closeBrushSettings } = await import('./composition-venomous-serpents.steps.ts');
  await bs(page, { Taper: 60 });
  await closeBrushSettings(page);
  await setFg(page, BONE);
  await symmetry(page, 'Symmetry Horizontal', true);
  const cs = await docToScreen(page, C.x, C.y);
  await page.keyboard.down('Control');
  await page.mouse.click(cs.x, cs.y);
  await page.keyboard.up('Control');
  await pause(page, 150);
  await shot(page, '08c-symmetry-centre');
  const { bezierPts } = await import('./composition-venomous-serpents.steps.ts');
  for (let x = x0 + 4; x <= x1 - 30; x += RIB_STEP) {
    await dragDoc(page, bezierPts({ x, y: C.y - 6 }, { x: x + 2, y: C.y - 30 }, { x: x + 16, y: C.y - 54 }, { x: x + 40, y: C.y - 64 }, 12), { steps: 1 });
  }
  await shot(page, '08d-ribs-mirrored');
  await symmetry(page, 'Symmetry Horizontal', false);
  // Vertebrae: Shift-drag a chain of small ellipses, then fill once.
  await newLayer(page, 'Vertebrae');
  await deselect(page);
  await tool(page, 'marquee-rect');
  let first = true;
  for (let x = x0 + 4; x <= x1 - 10; x += RIB_STEP) {
    await dragDoc(page, [{ x: x - 6, y: C.y - 8 }, { x: x + 6, y: C.y + 8 }], { steps: 3, modifiers: first ? [] : ['Shift'] });
    first = false;
  }
  await shot(page, '08e-vertebra-marquees');
  await fill(page);
  await deselect(page);
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, SEPIA);
  await polyline(page, [{ x: x0, y: C.y }, { x: x1, y: C.y }]);
  // Engraved outlines and a little depth.
  await effect(page, 'Stroke', { Width: 2 }, { label: 'Stroke color', hex: '#3a2a1c' });
  await effect(page, 'Drop Shadow', { 'Offset X': 2, 'Offset Y': 4, Blur: 4, Opacity: 55 }, { label: 'Shadow color', hex: '#5a1410' });
  await openEffects(page);
  await page.getByRole('button', { name: 'Copy effects' }).click();
  await selectLayer(page, 'Ribs');
  await openEffects(page);
  await page.getByRole('button', { name: 'Paste effects' }).click();
  await closeEffects(page);
  await shot(page, '08f-anatomy-flat');
  return { C, angle: f.angle };
}

// ---------------------------------------------------------------------------
// 9. Group the anatomy, rotate it onto the body, mask it to the flesh
// ---------------------------------------------------------------------------

type Box = { x0: number; y0: number; x1: number; y1: number };

async function unionBounds(page: Page, names: string[]): Promise<Box> {
  const out: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const n of names) {
    const b = await contentBounds(page, n);
    if (!b) continue;
    out.x0 = Math.min(out.x0, b.x0); out.y0 = Math.min(out.y0, b.y0);
    out.x1 = Math.max(out.x1, b.x1); out.y1 = Math.max(out.y1, b.y1);
  }
  return out;
}

/** Drag the top-right rotation handle round the box centre; screenshot before release. */
export async function rotateBox(page: Page, b: Box, degrees: number, shotName: string): Promise<void> {
  await tool(page, 'move');
  const cx = (b.x0 + b.x1 + 1) / 2, cy = (b.y0 + b.y1 + 1) / 2;
  const h = { x: b.x1 + 1 + 20, y: b.y0 - 20 };
  const r = Math.hypot(h.x - cx, h.y - cy);
  const a0 = Math.atan2(h.y - cy, h.x - cx);
  const s0 = await docToScreen(page, h.x, h.y);
  await page.mouse.move(s0.x, s0.y);
  await pause(page, 200);
  const cursor = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el ? getComputedStyle(el).cursor : '';
  }, s0);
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
  if (cursor !== 'crosshair') console.log(`rotate handle cursor was "${cursor}"`);
}

export async function s09(page: Page): Promise<unknown> {
  const f = windowFrame();
  await selectLayer(page, 'Vessels');
  await selectLayer(page, 'Vertebrae', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Anatomy');
  await deselect(page);
  const names = ['Vessels', 'Ribs', 'Vertebrae'];
  const before = await unionBounds(page, names);
  await tool(page, 'move');
  await shot(page, '09a-anatomy-group-box');
  await rotateBox(page, before, f.angle - 180, '09b-anatomy-rotating');
  await page.keyboard.press('Enter');
  await pause(page, 400);
  const after = await unionBounds(page, names);
  await shot(page, '09c-anatomy-rotated');
  // Mask the group to the flesh: Cmd-click the Flesh thumbnail, then Add Mask.
  await selectAlpha(page, 'Flesh');
  await selectLayer(page, 'Anatomy');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 400);
  await shot(page, '09d-anatomy-mask');
  const thumb = page.locator('[aria-label="Edit mask for Anatomy"]');
  // Clicking the group's own row leaves mask edit mode.
  await selectLayer(page, 'Anatomy');
  await deselect(page);
  await pause(page, 300);
  await shot(page, '09-dissection');
  return { before, after, maskEdit: await thumb.getAttribute('aria-pressed') };
}

// ---------------------------------------------------------------------------
// 10. The specimen medallion: a photo of an adder's head, masked to a circle,
//     printed as a sepia halftone like an 1890s photogravure plate
// ---------------------------------------------------------------------------

export const MED = { x: 850, y: 1296, r: 178 };
// Where the adder's head sits in the source photo (1920 x 1311).
const PHOTO_W = 1920;
const PHOTO_HEAD = { x: 975, y: 650 };
// The adder's outline in the source photo: upper coil, head and throat, lower coil.
const PHOTO_SNAKE: Pt[] = [
  { x: 0, y: 195 }, { x: 150, y: 205 }, { x: 300, y: 220 }, { x: 450, y: 245 }, { x: 560, y: 275 }, { x: 650, y: 310 },
  { x: 720, y: 355 }, { x: 780, y: 400 }, { x: 830, y: 450 }, { x: 870, y: 488 }, { x: 950, y: 462 }, { x: 1050, y: 437 },
  { x: 1150, y: 408 }, { x: 1220, y: 396 }, { x: 1290, y: 400 }, { x: 1335, y: 424 }, { x: 1358, y: 465 }, { x: 1370, y: 525 },
  { x: 1362, y: 575 }, { x: 1335, y: 625 }, { x: 1290, y: 680 }, { x: 1230, y: 740 }, { x: 1160, y: 800 }, { x: 1080, y: 860 },
  { x: 990, y: 915 }, { x: 900, y: 965 }, { x: 800, y: 1010 }, { x: 700, y: 1050 }, { x: 620, y: 1090 }, { x: 560, y: 1115 },
  { x: 650, y: 1125 }, { x: 780, y: 1140 }, { x: 900, y: 1180 }, { x: 980, y: 1230 }, { x: 1000, y: 1311 }, { x: 0, y: 1311 },
];
export const PHOTO_SCALE = 0.56;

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

/** Map a point in the source photo to the document, given where the scaled photo landed. */
export function photoToDoc(b: Box, p: Pt): Pt {
  const s = (b.x1 - b.x0 + 1) / PHOTO_W;
  return { x: b.x0 + p.x * s, y: b.y0 + p.y * s };
}

export async function s10(page: Page): Promise<unknown> {
  await selectLayer(page, 'Head');
  // A cream mat behind the photo, ruled with a Stroke effect.
  await newLayer(page, 'Medallion Mat');
  await ellipseSelect(page, MED.x, MED.y, MED.r + 18, MED.r + 18);
  await setFg(page, '#F6EFDD');
  await fill(page);
  await deselect(page);
  await effect(page, 'Stroke', { Width: 3 }, { label: 'Stroke color', hex: '#2a1e14' });
  await effect(page, 'Drop Shadow', { 'Offset X': 6, 'Offset Y': 10, Blur: 18, Opacity: 40 }, { label: 'Shadow color', hex: '#3a2a1c' });
  await closeEffects(page);
  await shot(page, '10a-mat');
  await dropPhoto(page, 'adder-profile.jpg');
  await renameActive(page, 'Adder Photo');
  await deselect(page);
  await shot(page, '10b-photo-dropped');
  // Scale it down with the Move tool: load its pixels, Cmd-drag a corner.
  await selectAlpha(page, 'Adder Photo');
  const b0 = (await contentBounds(page, 'Adder Photo'))!;
  const w = b0.x1 - b0.x0 + 1, h = b0.y1 - b0.y0 + 1;
  await scaleSelection(page, { x: b0.x1 + 1, y: b0.y1 + 1 }, w * (PHOTO_SCALE - 1), h * (PHOTO_SCALE - 1), true, '10c-photo-scaling');
  await page.keyboard.press('Enter');
  await pause(page, 400);
  await deselect(page);
  const b1 = (await contentBounds(page, 'Adder Photo'))!;
  // Drag it so the head sits in the middle of the mat.
  const head = photoToDoc(b1, PHOTO_HEAD);
  await moveBy(page, { x: (b1.x0 + b1.x1) / 2, y: (b1.y0 + b1.y1) / 2 }, MED.x - head.x, MED.y - head.y);
  await shot(page, '10d-photo-placed');
  // Trace the snake with the Lasso and knock out the grass.
  const b2 = (await contentBounds(page, 'Adder Photo'))!;
  await lassoSelect(page, PHOTO_SNAKE.map((p) => photoToDoc(b2, p)));
  await selectModify(page, 'Feather', 2);
  await shot(page, '10e-snake-lasso');
  await pressKey(page, 'Control+Shift+i');
  // Lift the grass to a pale ghost so the circle stays full but the snake leads.
  await filter(page, 'Brightness/Contrast...', { Brightness: 45, Contrast: -40 });
  await deselect(page);
  await shot(page, '10f-grass-lifted');
  // Engrave it: desaturate, lift the contrast, halftone, tint sepia, multiply.
  await menu(page, 'Filter', 'Desaturate');
  await pause(page, 400);
  await filter(page, 'Brightness/Contrast...', { Brightness: 0, Contrast: 45 });
  await filter(page, 'Halftone...', { 'Dot Size': 3, Angle: 45, Softness: 0.5 });
  await shot(page, '10g-halftone');
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: '#3a2a1c' });
  await blendMode(page, 'multiply');
  await closeEffects(page);
  // Mask the photo to a circle.
  await ellipseSelect(page, MED.x, MED.y, MED.r, MED.r);
  await shot(page, '10h-circle-marquee');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 400);
  await selectLayer(page, 'Adder Photo');
  await deselect(page);
  await shot(page, '10-medallion');
  return { b0, b1, after: await contentBounds(page, 'Adder Photo') };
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
// 11. Hand-colouring the plate: venom gland, duct and fang, keyed a and b
// ---------------------------------------------------------------------------

const PHOTO_DOC_SCALE = (DOC_W * PHOTO_SCALE) / PHOTO_W;

/** A point in the source photo, in document space once the photo sits in the medallion. */
export function med(p: Pt): Pt {
  return { x: MED.x + (p.x - PHOTO_HEAD.x) * PHOTO_DOC_SCALE, y: MED.y + (p.y - PHOTO_HEAD.y) * PHOTO_DOC_SCALE };
}

export const GLAND_PTS: Pt[] = (() => {
  const out: Pt[] = [];
  for (let i = 0; i < 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    // An almond: fuller at the back, pointed toward the eye.
    const x = Math.cos(t) * 100, y = Math.sin(t) * 46 * (0.75 + 0.25 * Math.cos(t + Math.PI));
    const a = -0.16;
    out.push({ x: 860 + x * Math.cos(a) - y * Math.sin(a), y: 700 + x * Math.sin(a) + y * Math.cos(a) });
  }
  return out;
})();

export const FANG_PTS: Pt[] = [
  { x: 1222, y: 640 }, { x: 1252, y: 636 }, { x: 1254, y: 668 }, { x: 1246, y: 700 }, { x: 1232, y: 728 }, { x: 1214, y: 744 },
  { x: 1222, y: 716 }, { x: 1228, y: 684 }, { x: 1226, y: 660 },
];

export async function s11(page: Page): Promise<unknown> {
  await selectLayer(page, 'Adder Photo');
  await newLayer(page, 'Venom Gland');
  await lassoSelect(page, GLAND_PTS.map(med));
  await setFg(page, OXBLOOD);
  await fill(page);
  await deselect(page);
  // Hatch it, like a tint laid on an engraving.
  await texture(page, 'Streaks', { Amount: 70, Size: 2, Angle: 45, Contrast: 70 }, 'Lighten');
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 70);
  // The duct runs forward along the upper jaw to the fang.
  await brushSetup(page, 4, 100, 100);
  await setFg(page, OXBLOOD);
  await polyline(page, [med({ x: 955, y: 676 }), med({ x: 1070, y: 650 }), med({ x: 1170, y: 640 }), med({ x: 1228, y: 646 })]);
  await shot(page, '11a-gland');
  await newLayer(page, 'Fang');
  await lassoSelect(page, FANG_PTS.map(med));
  await setFg(page, BONE);
  await fill(page);
  await deselect(page);
  await effect(page, 'Stroke', { Width: 1 }, { label: 'Stroke color', hex: '#2a1e14' });
  await closeEffects(page);
  await shot(page, '11b-fang');
  // Hand-colour the eye copper, the way plates were tinted by hand.
  await selectLayer(page, 'Venom Gland');
  await brushSetup(page, 22, 60, 80);
  await setFg(page, COPPER);
  const eye = med({ x: 985, y: 556 });
  await clickDoc(page, eye.x, eye.y);
  await shot(page, '11c-eye-tint');
  // Key letters in the clear paper, set in italic like an old plate.
  await selectLayer(page, 'Fang');
  const ka = med({ x: 1085, y: 985 });
  await blockText(page, { lines: ['a'], font: 'IM Fell English', italic: true, size: 32, hex: INK, at: { x: ka.x, y: FREE_Y }, align: 'center', name: 'Key a', tracking: 0 });
  await seat(page, 'Key a', ka.x, ka.y);
  await selectLayer(page, 'Fang');
  const kb = med({ x: 1300, y: 772 });
  await blockText(page, { lines: ['b'], font: 'IM Fell English', italic: true, size: 32, hex: INK, at: { x: kb.x, y: FREE_Y }, align: 'center', name: 'Key b', tracking: 0 });
  await seat(page, 'Key b', kb.x, kb.y);
  // A hairline from a to the gland.
  await selectLayer(page, 'Fang');
  await newLayer(page, 'Key Leader');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 1);
  await setFg(page, INK);
  const ab = (await contentBounds(page, 'Key a'))!;
  await polyline(page, [{ x: ab.x0 - 4, y: ab.y0 + 2 }, med({ x: 880, y: 712 })]);
  const bb = (await contentBounds(page, 'Key b'))!;
  await polyline(page, [{ x: bb.x0 - 4, y: bb.y0 + 2 }, med({ x: 1222, y: 735 })]);
  await shot(page, '11-hand-coloured');
  return { a: await contentBounds(page, 'Key a'), b: await contentBounds(page, 'Key b'), gland: await contentBounds(page, 'Venom Gland') };
}

// ---------------------------------------------------------------------------
// 12. The title block: kicker, VENOMOUS in Caslon, Serpents in Fell italic
// ---------------------------------------------------------------------------

/** Nudge a layer so its ink is centred on x and its top sits at y. */
export async function seat(page: Page, name: string, cx: number, top: number): Promise<{ x0: number; y0: number; x1: number; y1: number }> {
  await selectLayer(page, name);
  await tool(page, 'move');
  const b0 = (await contentBounds(page, name))!;
  const ddx = cx - (b0.x0 + b0.x1) / 2, ddy = top - b0.y0;
  if (Math.abs(ddx) > 12 || Math.abs(ddy) > 12) {
    // Drag it most of the way with the Move tool, from the middle of its ink.
    await moveBy(page, { x: (b0.x0 + b0.x1) / 2, y: (b0.y0 + b0.y1) / 2 }, ddx, ddy);
  }
  for (let i = 0; i < 2; i++) {
    const b = (await contentBounds(page, name))!;
    const dx = Math.round(cx - (b.x0 + b.x1) / 2), dy = Math.round(top - b.y0);
    if (dx === 0 && dy === 0) return b;
    await nudge(page, dx, dy);
  }
  return (await contentBounds(page, name))!;
}

export async function titleRule(page: Page, y: number, half: number): Promise<void> {
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, INK);
  await polyline(page, [{ x: CX - half, y }, { x: CX - 16, y }]);
  await polyline(page, [{ x: CX + 16, y }, { x: CX + half, y }]);
  await lassoSelect(page, [{ x: CX, y: y - 9 }, { x: CX + 9, y }, { x: CX, y: y + 9 }, { x: CX - 9, y }]);
  await fill(page);
  await deselect(page);
}

// New type is set in an empty strip near the foot of the page and then moved
// into place: a Text click inside an existing text box edits that box.
export const FREE_Y = 1660;

export async function s12(page: Page): Promise<unknown> {
  // Text above everything else: start from the top layer.
  await selectLayer(page, 'Key b');
  await selectLayer(page, 'Edge Burn');
  await blockText(page, { lines: ['A NATURAL HISTORY IN TWELVE PLATES'], font: 'IM Fell English SC', size: 26, hex: SEPIA, at: { x: CX, y: FREE_Y }, align: 'center', name: 'Kicker', tracking: 5 });
  const k = await seat(page, 'Kicker', CX, 98);
  await shot(page, '12a-kicker');
  await selectLayer(page, 'Edge Burn');
  await blockText(page, { lines: ['VENOMOUS'], font: 'Libre Caslon Display', size: 150, hex: INK, at: { x: CX, y: FREE_Y }, align: 'center', name: 'Title Venomous', tracking: 8 });
  const v = await seat(page, 'Title Venomous', CX, 168);
  await shot(page, '12b-venomous');
  await selectLayer(page, 'Edge Burn');
  await blockText(page, { lines: ['Serpents'], font: 'IM Fell English', italic: true, size: 160, hex: OXBLOOD, at: { x: CX, y: FREE_Y }, align: 'center', name: 'Title Serpents', tracking: 0 });
  const sp = await seat(page, 'Title Serpents', CX, v.y1 + 16);
  await shot(page, '12c-serpents');
  await selectLayer(page, 'Edge Burn');
  await blockText(page, { lines: ['their Anatomy, their Venom, & the Adder of the British Heath'], font: 'IM Fell English', italic: true, size: 31, hex: SEPIA, at: { x: CX, y: FREE_Y }, align: 'center', name: 'Subtitle', tracking: 0 });
  const sub = await seat(page, 'Subtitle', CX, sp.y1 + 26);
  await selectLayer(page, 'Edge Burn');
  await newLayer(page, 'Title Rules');
  await titleRule(page, Math.round((k.y1 + v.y0) / 2) - 8, 300);
  await shot(page, '12-title-block');
  return { k, v, sp, sub };
}

// ---------------------------------------------------------------------------
// 12b. Select the title's letters and fill them with an inked gradient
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

export async function s12b(page: Page): Promise<unknown> {
  const v = (await contentBounds(page, 'Title Venomous'))!;
  await selectLayer(page, 'Title Venomous');
  await selectAlpha(page, 'Title Venomous');
  await shot(page, '12d-title-letters-selected');
  await newLayer(page, 'Title Ink');
  await setGradient(page, 'linear', [{ pos: 0, hex: '#120C08' }, { pos: 0.55, hex: INK }, { pos: 1, hex: '#6A4428' }]);
  await gradientDrag(page, { x: CX, y: v.y0 }, { x: CX, y: v.y1 });
  await deselect(page);
  const filled = await layerHash(page, 'Title Ink');
  // Worn type: a Rough texture that only lightens, like ink that missed the paper.
  await texture(page, 'Rough', { Amount: 35, Size: 2, Detail: 60, Contrast: 40 }, 'Lighten');
  const worn = await layerHash(page, 'Title Ink');
  await shot(page, '12e-title-ink');
  // Undo the texture and the gradient, check, then redo both.
  await pressKey(page, 'Control+z');
  const undo1 = await layerHash(page, 'Title Ink');
  await pressKey(page, 'Control+z');
  await shot(page, '12f-title-ink-undone');
  await pressKey(page, 'Control+Shift+z');
  const redo1 = await layerHash(page, 'Title Ink');
  await pressKey(page, 'Control+Shift+z');
  const redo2 = await layerHash(page, 'Title Ink');
  await shot(page, '12g-title-ink-redone');
  return { undoMatchesFilled: undo1 === filled, redoMatchesFilled: redo1 === filled, redoMatchesWorn: redo2 === worn, worn, redo2 };
}

// ---------------------------------------------------------------------------
// 13. Plate callouts: numbered labels with ruled leaders into the dissection
// ---------------------------------------------------------------------------

/** A point drawn in the level anatomy frame, after the group was rotated onto the body. */
export function anat(dx: number, dy: number): Pt {
  const f = windowFrame();
  const th = ((f.angle - 180) * Math.PI) / 180;
  const C = { x: Math.round(f.c.x), y: Math.round(f.c.y) };
  return { x: C.x + dx * Math.cos(th) - dy * Math.sin(th), y: C.y + dx * Math.sin(th) + dy * Math.cos(th) };
}

export const CALLOUTS: Array<{ label: string; name: string; target: [number, number] }> = [
  { label: 'I.  Costae, the ribs', name: 'Callout I', target: [104, -27] },
  { label: 'II.  Vertebrae', name: 'Callout II', target: [32, 0] },
  { label: 'III.  Aorta dorsalis', name: 'Callout III', target: [-48, 15] },
  { label: 'IV.  Vena cava', name: 'Callout IV', target: [-118, -21] },
];
export const CALLOUT_X = 120;
export const CALLOUT_Y0 = 806;
export const CALLOUT_STEP = 38;

export async function s13(page: Page): Promise<unknown> {
  await selectLayer(page, 'Title Ink');
  const ends: Array<{ x1: number; y: number }> = [];
  for (let i = 0; i < CALLOUTS.length; i++) {
    const c = CALLOUTS[i]!;
    await blockText(page, { lines: [c.label], font: 'IM Fell English', size: 24, hex: SEPIA, at: { x: CALLOUT_X, y: CALLOUT_Y0 + i * CALLOUT_STEP }, align: 'left', name: c.name, tracking: 0 });
    const b = (await contentBounds(page, c.name))!;
    ends.push({ x1: b.x1, y: Math.round((b.y0 + b.y1) / 2) });
  }
  await shot(page, '13a-callout-labels');
  await newLayer(page, 'Leaders');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 2);
  await setFg(page, SEPIA);
  // Elbow leaders: along from each label to a common column, then down to the part.
  const col = Math.max(...ends.map((e) => e.x1)) + 16;
  for (let i = 0; i < CALLOUTS.length; i++) {
    const t = anat(...CALLOUTS[i]!.target);
    await polyline(page, [{ x: ends[i]!.x1 + 10, y: ends[i]!.y }, { x: col, y: ends[i]!.y }, t]);
  }
  await brushSetup(page, 7, 100, 100);
  await setFg(page, INK);
  for (const c of CALLOUTS) {
    const t = anat(...c.target);
    await clickDoc(page, t.x, t.y);
  }
  await shot(page, '13b-leaders');
  // Group the callouts and collapse them.
  await selectLayer(page, 'Callout I');
  await selectLayer(page, 'Leaders', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Callouts');
  await collapseGroup(page, 'Callouts');
  await shot(page, '13-callouts');
  return ends;
}

// ---------------------------------------------------------------------------
// 14. Figure captions: a rotated caption along the body, and one under the plate
// ---------------------------------------------------------------------------

export async function s14(page: Page): Promise<unknown> {
  // Fig. 1 sits flat and centred under the subtitle, clear of the tail.
  const sub = (await contentBounds(page, 'Subtitle'))!;
  await selectLayer(page, 'Callouts');
  await blockText(page, { lines: ['Fig. 1.  Vipera berus, Linn., the common Adder; dorsal aspect'], font: 'IM Fell English', italic: true, size: 21, hex: SEPIA, at: { x: CX, y: FREE_Y }, align: 'center', name: 'Fig 1 Caption', tracking: 0 });
  await shot(page, '14a-fig1-typed');
  const f1 = await seat(page, 'Fig 1 Caption', CX, sub.y1 + 24);
  await shot(page, '14b-fig1-placed');
  // Fig. 2 goes under the medallion (re-seated after the plate moves).
  await selectLayer(page, 'Callouts');
  await blockText(page, { lines: ['Fig. 2.  Head of the Adder:  a, venom gland;  b, fang'], font: 'IM Fell English', italic: true, size: 20, hex: SEPIA, at: { x: MED.x, y: FREE_Y }, align: 'center', name: 'Fig 2 Caption', tracking: 0 });
  const f2 = await seat(page, 'Fig 2 Caption', MED.x, MED.y + MED.r + 40);
  await shot(page, '14-captions');
  return { f1, f2 };
}

// ---------------------------------------------------------------------------
// 15. Footer imprint; group the plate and nudge it on the grid
// ---------------------------------------------------------------------------

export const SCALE = { x: 110, y: 1528, seg: 40 };

export async function s15(page: Page): Promise<unknown> {
  await selectLayer(page, 'Fig 2 Caption');
  await newLayer(page, 'Footer Rule');
  await titleRule(page, 1584, 380);
  await blockText(page, { lines: ['BY EDMUND V. SALTMARSH, F.L.S.'], font: 'IM Fell English SC', size: 30, hex: INK, at: { x: CX, y: FREE_Y + 60 }, align: 'center', name: 'Author', tracking: 4 });
  const au = await seat(page, 'Author', CX, 1610);
  await blockText(page, { lines: ['LONDON:  HOLLOWAY & STRAND,  MDCCCXCI'], font: 'IM Fell English SC', size: 20, hex: SEPIA, at: { x: CX, y: FREE_Y }, align: 'center', name: 'Imprint', tracking: 4 });
  const im = await seat(page, 'Imprint', CX, au.y1 + 22);
  await selectLayer(page, 'Footer Rule');
  await selectLayer(page, 'Author', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Footer');
  await collapseGroup(page, 'Footer');
  await shot(page, '15a-footer');
  // The specimen plate as one group.
  await selectLayer(page, 'Medallion Mat');
  await selectLayer(page, 'Key b', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Specimen Plate');
  await collapseGroup(page, 'Specimen Plate');
  // Grid on, then drag the whole group; snapping lands it on the grid.
  await pressKey(page, "Control+'");
  await shot(page, '15b-grid-on');
  const before = { mat: await contentBounds(page, 'Medallion Mat'), photo: await layerHash(page, 'Adder Photo') };
  await tool(page, 'move');
  await moveBy(page, { x: MED.x, y: MED.y }, 16, 12);
  await shot(page, '15c-plate-moved');
  const moved = await contentBounds(page, 'Medallion Mat');
  await pressKey(page, 'Control+z');
  const undone = await contentBounds(page, 'Medallion Mat');
  await pressKey(page, 'Control+Shift+z');
  const redone = await contentBounds(page, 'Medallion Mat');
  await pressKey(page, "Control+'");
  // Re-centre the Fig. 2 caption under the plate where it landed.
  const mat = redone!;
  await seat(page, 'Fig 2 Caption', Math.round((mat.x0 + mat.x1) / 2), mat.y1 + 24);
  // A scale bar in the empty lower-left corner, as on a real plate.
  await selectLayer(page, 'Footer');
  await newLayer(page, 'Scale Bar');
  await deselect(page);
  await tool(page, 'marquee-rect');
  for (let i = 0; i < 4; i++) {
    await dragDoc(page, [{ x: SCALE.x + i * SCALE.seg, y: SCALE.y }, { x: SCALE.x + (i + 1) * SCALE.seg, y: SCALE.y + 7 }], { steps: 3, modifiers: i === 0 ? [] : ['Shift'] });
  }
  await setFg(page, VELLUM);
  await fill(page);
  await deselect(page);
  await tool(page, 'marquee-rect');
  for (let i = 0; i < 4; i += 2) {
    await dragDoc(page, [{ x: SCALE.x + i * SCALE.seg, y: SCALE.y }, { x: SCALE.x + (i + 1) * SCALE.seg, y: SCALE.y + 7 }], { steps: 3, modifiers: i === 0 ? [] : ['Shift'] });
  }
  await shot(page, '15d-scale-bar-marquees');
  await setFg(page, INK);
  await fill(page);
  await deselect(page);
  await effect(page, 'Stroke', { Width: 1 }, { label: 'Stroke color', hex: '#2a1e14' });
  await closeEffects(page);
  await blockText(page, { lines: ['Scale of inches'], font: 'IM Fell English', italic: true, size: 18, hex: SEPIA, at: { x: SCALE.x, y: FREE_Y }, align: 'center', name: 'Scale Label', tracking: 0 });
  await seat(page, 'Scale Label', SCALE.x + 2 * SCALE.seg, SCALE.y + 16);
  await shot(page, '15-scale-bar');
  return { au, im, before, moved, undone, redone, photoAfter: await layerHash(page, 'Adder Photo') };
}

// ---------------------------------------------------------------------------
// 16. Paper fibres over everything, cleaned off the plate with the Eraser
// ---------------------------------------------------------------------------

export async function s16(page: Page): Promise<void> {
  // Paper fibres belong to the paper, so they go under all the ink.
  await selectLayer(page, 'Edge Burn');
  await newLayer(page, 'Paper Fibres');
  await setFg(page, '#FFFFFF');
  await fill(page);
  await filter(page, 'Fibers...', { Variance: 20, Strength: 12 });
  await shot(page, '16a-fibers');
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 14);
  // Clean the foxing out from behind the title with a big soft Eraser.
  await selectLayer(page, 'Foxing');
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 260);
  await dragDoc(page, [{ x: 200, y: 200 }, { x: 1000, y: 200 }, { x: 1000, y: 360 }, { x: 200, y: 360 }, { x: 200, y: 470 }, { x: 1000, y: 470 }], { steps: 8 });
  await shot(page, '16-fibres');
}

export async function download(page: Page, top: string, item: string, path: string): Promise<void> {
  const dl = page.waitForEvent('download', { timeout: 180000 });
  await menu(page, top, item);
  const d = await dl;
  await d.saveAs(path);
}

export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await tool(page, 'move');
  await shot(page, '99-final-editor');
  const out = process.env.VS_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Venomous Serpents.png`);
  await download(page, 'File', 'Save Project', `${out}/Venomous Serpents.lopsy`);
  await menu(page, 'View', 'Show Guides');
}



/** Reopen the saved project through the New Document dialog's Open File… and re-export it. */
export async function reopenCheck(page: Page): Promise<void> {
  const out = process.env.VS_OUT_DIR ?? 'e2e/screenshots';
  await page.goto(process.env.VS_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  const fc = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Open File/ }).click();
  const chooser = await fc;
  await chooser.setFiles(`${out}/Venomous Serpents.lopsy`, { timeout: 180000 });
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 6000);
  await shot(page, '98-reopened');
  await download(page, 'File', 'Quick Export PNG', `${out}/Venomous Serpents reopened.png`);
}
