import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer, filter,
  blendMode, closeEffects, layerOpacity, toolOption, polyline, pressKey, vGuide, hGuide, clickDoc,
  contentBounds, effect, dragDoc, rectSelect, ellipseSelect, lassoSelect, selectAlpha,
  layerBounds, shapeSetup, shapeAt, blockText, seat, collapseGroup, rotateByHandle, layerHash,
  download, setGradient, gradientDrag, radialSymmetry, symmetryOff,
  fillPoly, docToScreen, rotateSelection, scaleSelection, pasteEffectsFrom, type Pt,
} from './composition-out-of-oxygen.steps.ts';

// Palette: gunmetal panel, ivory dial, alarm red, amber lamp, hazard yellow.
export const PANEL = '#3C4247';
export const PANEL_DK = '#1D2024';
export const STEEL = '#8E979F';
export const STEEL_LT = '#C9D0D6';
export const IVORY = '#E9E2CD';
export const INK = '#16181B';
export const ALERT = '#D8261C';
export const AMBER = '#FFB01F';
export const HAZARD = '#F2C230';

export const M = 70;
export const G: Pt = { x: 800, y: 1255 };
export const BEZEL_R = 480;
export const DIAL_R = 405;
export const SEAM_Y = [1830, 2290];

// ---------------------------------------------------------------------------
// 1. Brushed gunmetal: noise pulled sideways by Motion Blur, then a light pool
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.OO_URL ?? 'http://localhost:5291/');
  await page.getByText('New Document').waitFor();
  await page.locator('label:has-text("Width")').locator('..').locator('input').fill(String(DOC_W));
  await page.locator('label:has-text("Height")').locator('..').locator('input').fill(String(DOC_H));
  await page.getByRole('button', { name: 'Create' }).click();
  await page.locator('[data-testid="canvas-container"]').waitFor();
  await pause(page, 800);
  await selectLayer(page, 'Background');
  await setFg(page, PANEL);
  await fill(page);
  await filter(page, 'Add Noise...', { Amount: 70 }, ['Mono', 'Gaussian']);
  await shot(page, '01a-noise');
  await filter(page, 'Motion Blur...', { Angle: 0, Distance: 90 });
  await shot(page, '01b-brushed');
  for (const x of [M, G.x, DOC_W - M]) await vGuide(page, x);
  for (const y of [G.y, ...SEAM_Y]) await hGuide(page, y);
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Lighting');
  await setGradient(page, 'radial', [{ pos: 0, hex: '#FFFFFF', a: 0.3 }, { pos: 1, hex: '#000000', a: 0.75 }]);
  await gradientDrag(page, { x: G.x, y: 800 }, { x: G.x + 1500, y: 800 });
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await shot(page, '01-panel');
}

// ---------------------------------------------------------------------------
// 2. Engraved seams and a rivet, Alt-dragged into every corner
// ---------------------------------------------------------------------------

export const RIVET_D = 34;
export const RIVETS: Pt[] = [
  { x: 110, y: 110 }, { x: 1490, y: 110 }, { x: 1490, y: 1790 }, { x: 110, y: 1790 },
];

export async function s02(page: Page): Promise<unknown> {
  await newLayer(page, 'Seams');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 4);
  await setFg(page, PANEL_DK);
  for (const y of SEAM_Y) await polyline(page, [{ x: -10, y }, { x: DOC_W + 10, y }]);
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 3, Blur: 0, Spread: 0, Opacity: 28 }, { label: 'Shadow color', hex: '#ffffff' });
  await closeEffects(page);
  await shot(page, '02a-seams');

  await newLayer(page, 'Rivets');
  const r0 = RIVETS[0]!;
  await shapeSetup(page, { mode: 'ellipse', fill: '#7D858C', stroke: null });
  await shapeAt(page, r0.x, r0.y, RIVET_D, RIVET_D);
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 5);
  await setFg(page, PANEL_DK);
  await polyline(page, [{ x: r0.x - 11, y: r0.y - 6 }, { x: r0.x + 11, y: r0.y + 6 }]);
  await effect(page, 'Inner Glow', { Size: 8, Opacity: 55 }, { label: 'Glow color', hex: '#15181b' });
  await effect(page, 'Drop Shadow', { 'Offset X': 3, 'Offset Y': 5, Blur: 6, Spread: 0, Opacity: 70 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await shot(page, '02b-rivet');

  // Marquee the rivet and Alt-drag a copy to each of the other corners.
  const h = RIVET_D / 2 + 8;
  await rectSelect(page, r0.x - h, r0.y - h, 2 * h, 2 * h);
  await tool(page, 'move');
  let at = r0;
  for (const p of RIVETS.slice(1)) {
    await dragDoc(page, [at, { x: (at.x + p.x) / 2, y: (at.y + p.y) / 2 }, p], { steps: 8, modifiers: ['Alt'] });
    at = p;
  }
  await shot(page, '02c-rivet-copies');
  const done = await layerHash(page, 'Rivets');
  await pressKey(page, 'Control+z');
  await pressKey(page, 'Control+z');
  const undone = await layerHash(page, 'Rivets');
  await shot(page, '02d-undo-two');
  await pressKey(page, 'Control+Shift+z');
  await pressKey(page, 'Control+Shift+z');
  const redone = await layerHash(page, 'Rivets');
  await shot(page, '02e-redo-two');
  // Turn the last screw so the slots don't all line up.
  for (const [i, deg] of [[3, 70], [1, -38]] as const) {
    const sc = RIVETS[i]!;
    await rectSelect(page, sc.x - h, sc.y - h, 2 * h, 2 * h);
    await rotateSelection(page, { x0: sc.x - h, y0: sc.y - h, x1: sc.x + h, y1: sc.y + h }, deg, i === 3 ? '02f-rotate-screw' : undefined);
    await pressKey(page, 'Enter');
  }
  await deselect(page);
  await shot(page, '02-rivets');
  return { done, undone, redone };
}

// ---------------------------------------------------------------------------
// 3. The porthole: Earth photo scaled in and masked to the glass, a bevelled
//    frame, eight bolts from radial symmetry, and a fogged glass layer
// ---------------------------------------------------------------------------

export const P: Pt = { x: 430, y: 575 };
export const GLASS_R = 215;
export const FRAME_R = 300;
const FIXTURES = 'e2e/fixtures/out-of-oxygen';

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

export async function s03(page: Page): Promise<unknown> {
  // Deep space behind the glass: a black disc with a scatter of pencil-dot stars.
  await selectLayer(page, 'Lighting');
  await newLayer(page, 'Space');
  await setFg(page, '#04060A');
  await ellipseSelect(page, P.x, P.y, GLASS_R + 10, GLASS_R + 10);
  await fill(page);
  await deselect(page);
  await tool(page, 'pencil');
  await setFg(page, '#E8EEF8');
  let seed = 11;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * GLASS_R;
    await toolOption(page, 'Size', rnd() < 0.2 ? 4 : 2);
    await clickDoc(page, Math.round(P.x + Math.cos(a) * rr), Math.round(P.y + Math.sin(a) * rr));
  }
  await shot(page, '03a-space');
  await dropPhoto(page, 'apollo17-earth.jpg');
  await renameActive(page, 'Earth');
  await shot(page, '03b-earth-dropped');
  // Scale the photo down from its bottom-right corner (Ctrl keeps it in proportion), then drag it into the porthole.
  // A dropped image lands at the canvas origin at its own size (the photo is 1200 px square).
  const before = { x: 0, y: 0, width: 1200, height: 1200 };
  const corner = { x: before.x + before.width, y: before.y + before.height };
  const k = 0.7;
  await scaleSelection(page, corner, -before.width * (1 - k), -before.height * (1 - k), true, '03c-earth-scaling');
  const c0 = { x: before.x + before.width * k * 0.5, y: before.y + before.height * k * 0.5 };
  const disc = { x: before.x + 597 * k, y: before.y + 619 * k };
  const to = { x: P.x + 235, y: P.y + 290 };
  await dragDoc(page, [c0, { x: c0.x + (to.x - disc.x) / 2, y: c0.y + (to.y - disc.y) / 2 }, { x: c0.x + to.x - disc.x, y: c0.y + to.y - disc.y }], { steps: 10 });
  await shot(page, '03d-earth-placed');
  await pressKey(page, 'Enter');
  await deselect(page);
  await ellipseSelect(page, P.x, P.y, GLASS_R + 8, GLASS_R + 8);
  await shot(page, '03e-glass-selection');
  await page.locator('[aria-label="Add Mask"]').click();
  await pause(page, 400);
  await selectLayer(page, 'Earth');
  await deselect(page);
  await shot(page, '03f-earth-masked');

  // Frame: a chrome disc with the glass hole knocked out.
  await newLayer(page, 'Porthole Frame');
  await ellipseSelect(page, P.x, P.y, FRAME_R, FRAME_R);
  await setGradient(page, 'linear', [{ pos: 0, hex: '#EEF2F5' }, { pos: 0.45, hex: '#7D868E' }, { pos: 0.6, hex: '#3B4147' }, { pos: 1, hex: '#B9C1C8' }]);
  await gradientDrag(page, { x: P.x - FRAME_R, y: P.y - FRAME_R }, { x: P.x + FRAME_R, y: P.y + FRAME_R });
  await ellipseSelect(page, P.x, P.y, GLASS_R + 30, GLASS_R + 30);
  await pressKey(page, 'Delete');
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 22, Blur: 40, Spread: 0, Opacity: 75 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await shot(page, '03g-frame');

  // Inner lip: a ring made by subtracting a smaller ellipse, shaded the opposite way so it reads as a step down.
  await newLayer(page, 'Porthole Lip');
  await ellipseSelect(page, P.x, P.y, GLASS_R + 30, GLASS_R + 30);
  await dragDoc(page, [{ x: P.x - GLASS_R, y: P.y - GLASS_R }, { x: P.x + GLASS_R, y: P.y + GLASS_R }], { steps: 6, modifiers: ['Alt'] });
  await shot(page, '03h-lip-ring-selection');
  await setGradient(page, 'linear', [{ pos: 0, hex: '#4A5158' }, { pos: 1, hex: '#D6DCE1' }]);
  await gradientDrag(page, { x: P.x - GLASS_R, y: P.y - GLASS_R }, { x: P.x + GLASS_R, y: P.y + GLASS_R });
  await deselect(page);
  await shot(page, '03i-lip');

  // Eight bolts: one brush dab with 8-way radial symmetry around the porthole centre.
  await newLayer(page, 'Bolts');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 30);
  await toolOption(page, 'Hardness', 100);
  await toolOption(page, 'Opacity', 100);
  await setFg(page, STEEL_LT);
  await radialSymmetry(page, 8, P);
  const br = (FRAME_R + GLASS_R + 30) / 2;
  await clickDoc(page, P.x, P.y - br);
  await symmetryOff(page);
  await effect(page, 'Inner Glow', { Size: 10, Opacity: 80 }, { label: 'Glow color', hex: '#1b1f23' });
  await effect(page, 'Drop Shadow', { 'Offset X': 3, 'Offset Y': 5, Blur: 5, Spread: 0, Opacity: 75 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await shot(page, '03j-bolts');

  // Glass: smoke inside the glass for condensation, screened on top, plus a crescent highlight.
  await newLayer(page, 'Glass Fog');
  await ellipseSelect(page, P.x, P.y, GLASS_R + 2, GLASS_R + 2);
  await filter(page, 'Smoke...', { Scale: 6, Turbulence: 60 });
  await blendMode(page, 'screen');
  await closeEffects(page);
  await layerOpacity(page, 22);
  await newLayer(page, 'Glass Shine');
  await ellipseSelect(page, P.x, P.y, GLASS_R - 14, GLASS_R - 14);
  await tool(page, 'marquee-ellipse');
  await dragDoc(page, [{ x: P.x - GLASS_R + 40, y: P.y - GLASS_R + 60 }, { x: P.x + GLASS_R + 60, y: P.y + GLASS_R + 80 }], { steps: 6, modifiers: ['Alt'] });
  await shot(page, '03k-crescent-selection');
  await setGradient(page, 'linear', [{ pos: 0, hex: '#FFFFFF', a: 0.22 }, { pos: 1, hex: '#FFFFFF', a: 0 }]);
  await gradientDrag(page, { x: P.x - GLASS_R, y: P.y - GLASS_R }, { x: P.x, y: P.y });
  await deselect(page);
  await shot(page, '03-porthole');
  return layerBounds(page, 'Earth');
}

// ---------------------------------------------------------------------------
// 4. Warning lamp and a guarded purge switch (Perspective on the flip cover)
// ---------------------------------------------------------------------------

export const L: Pt = { x: 1130, y: 290 };
export const SW: Pt = { x: 1130, y: 700 };

export async function transformMode(page: Page, mode: 'Free' | 'Skew' | 'Distort' | 'Perspective'): Promise<void> {
  await page.locator(`[aria-label="Transform mode: ${mode}"]`).first().click();
  await pause(page, 250);
}

export async function s04(page: Page): Promise<unknown> {
  await selectLayer(page, 'Glass Shine');
  await newLayer(page, 'Lamp Bezel');
  await shapeSetup(page, { mode: 'ellipse', fill: '#202428', stroke: STEEL, width: 12 });
  await shapeAt(page, L.x, L.y, 184, 184);
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 14, Blur: 24, Spread: 0, Opacity: 70 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);

  await newLayer(page, 'Lamp Lens');
  await ellipseSelect(page, L.x, L.y, 68, 68);
  await setGradient(page, 'radial', [{ pos: 0, hex: '#FFE2A0' }, { pos: 0.3, hex: '#FFB020' }, { pos: 0.78, hex: '#E07000' }, { pos: 1, hex: '#8A3A00' }]);
  await gradientDrag(page, { x: L.x - 22, y: L.y - 26 }, { x: L.x + 70, y: L.y + 52 });
  await deselect(page);
  await effect(page, 'Outer Glow', { Size: 60, Opacity: 60 }, { label: 'Glow color', hex: '#ff7a00' });
  await effect(page, 'Inner Glow', { Size: 16, Opacity: 65 }, { label: 'Glow color', hex: '#6e3000' });
  await closeEffects(page);
  await shot(page, '04a-lamp');

  await newLayer(page, 'Lamp Label');
  await shapeSetup(page, { mode: 'rectangle', fill: '#0E1012', stroke: null, radius: 6 });
  await shapeAt(page, L.x, L.y + 140, 236, 56);
  await blockText(page, { lines: ['O₂ LOW'], font: 'Michroma', size: 26, hex: '#F1F1EC', at: L, align: 'center', name: 'O2 LOW', tracking: 4, safe: true });
  await seat(page, 'O2 LOW', L.x, L.y + 140);
  await shot(page, '04b-lamp-label');

  // Switch plate, collar and lever.
  await selectLayer(page, 'Lamp Label');
  await newLayer(page, 'Switch Plate');
  await shapeSetup(page, { mode: 'rectangle', fill: '#2A2F34', stroke: '#5C646C', width: 4, radius: 16 });
  await shapeAt(page, SW.x, SW.y, 240, 250);
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 10, Blur: 18, Spread: 0, Opacity: 70 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await newLayer(page, 'Switch Lever');
  await shapeSetup(page, { mode: 'ellipse', fill: '#6F7880', stroke: '#1F2327', width: 4 });
  await shapeAt(page, SW.x, SW.y + 20, 82, 82);
  await lassoSelect(page, [{ x: SW.x - 11, y: SW.y + 20 }, { x: SW.x - 16, y: SW.y - 80 }, { x: SW.x + 16, y: SW.y - 80 }, { x: SW.x + 11, y: SW.y + 20 }]);
  await setGradient(page, 'linear', [{ pos: 0, hex: '#8B949C' }, { pos: 0.4, hex: '#F3F6F8' }, { pos: 1, hex: '#59626A' }]);
  await gradientDrag(page, { x: SW.x - 16, y: SW.y - 30 }, { x: SW.x + 16, y: SW.y - 30 });
  await ellipseSelect(page, SW.x, SW.y - 84, 21, 21);
  await setGradient(page, 'radial', [{ pos: 0, hex: '#FFFFFF' }, { pos: 1, hex: '#6B747C' }]);
  await gradientDrag(page, { x: SW.x - 7, y: SW.y - 92 }, { x: SW.x + 20, y: SW.y - 70 });
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 8, 'Offset Y': 12, Blur: 8, Spread: 0, Opacity: 60 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await shot(page, '04c-switch');

  // Red flip guard: a lid hinged on the housing's top edge. Draw it flat, then Perspective narrows
  // the far end so it reads as tipped back, open.
  await newLayer(page, 'Guard');
  const hingeY = SW.y - 125;
  await shapeSetup(page, { mode: 'rectangle', fill: ALERT, stroke: null, radius: 10 });
  await shapeAt(page, SW.x, hingeY - 60, 160, 120);
  await selectAlpha(page, 'Guard');
  await tool(page, 'move');
  await transformMode(page, 'Perspective');
  const gb = (await contentBounds(page, 'Guard'))!;
  await dragDoc(page, [{ x: gb.x0, y: gb.y0 }, { x: gb.x0 + 14, y: gb.y0 + 18 }, { x: gb.x0 + 28, y: gb.y0 + 36 }], { steps: 8 });
  await shot(page, '04d-guard-perspective');
  await pressKey(page, 'Enter');
  await transformMode(page, 'Free');
  await deselect(page);
  // Hinge barrel across the housing's top edge.
  await shapeSetup(page, { mode: 'rectangle', fill: '#8E1812', stroke: null, radius: 9 });
  await shapeAt(page, SW.x, hingeY, 176, 18);
  await effect(page, 'Stroke', { Width: 4 }, { label: 'Stroke color', hex: '#7a1010' });
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 12, Blur: 14, Spread: 0, Opacity: 55 }, { label: 'Shadow color', hex: '#2a0000' });
  await closeEffects(page);
  await layerOpacity(page, 88);
  // The label gets its own engraved plate under the housing.
  await selectLayer(page, 'Switch Lever');
  await newLayer(page, 'Purge Label');
  await shapeSetup(page, { mode: 'rectangle', fill: '#0E1012', stroke: null, radius: 6 });
  await shapeAt(page, SW.x, SW.y + 162, 270, 46);
  await blockText(page, { lines: ['MANUAL PURGE'], font: 'Michroma', size: 16, hex: '#D8D8D8', at: SW, align: 'center', name: 'MANUAL PURGE', tracking: 4, safe: true });
  await seat(page, 'MANUAL PURGE', SW.x, SW.y + 162);
  await shot(page, '04-lamp-switch');
  return contentBounds(page, 'Guard');
}

// ---------------------------------------------------------------------------
// 5. The O2 gauge: chrome bezel, ivory dial, red/amber zones from combined
//    selections, ticks from radial symmetry, numerals, a rotated needle
// ---------------------------------------------------------------------------

/** Dial angle (degrees clockwise from straight up) for a value 0-100 on a 300 degree sweep. */
export function dialAngle(v: number): number { return -150 + 3 * v; }
export function onDial(v: number, r: number): Pt {
  const t = (dialAngle(v) * Math.PI) / 180;
  return { x: G.x + r * Math.sin(t), y: G.y - r * Math.cos(t) };
}
function wedge(v0: number, v1: number, r: number): Pt[] {
  const pts: Pt[] = [G];
  for (let i = 0; i <= 12; i++) pts.push(onDial(v0 + ((v1 - v0) * i) / 12, r));
  return pts;
}

export const NEEDLE_V = 7;
export const BEZEL_TEXT_R = 447;

/** A clockwise Pen arc round c from -deg to +deg (three smooth anchors), left open. */
export async function penArc(page: Page, c: Pt, r: number, deg: number): Promise<void> {
  await tool(page, 'path');
  const half = (deg * Math.PI) / 180;
  const k = (4 / 3) * Math.tan(half / 4) * r;
  for (const t of [-half, 0, half]) {
    const at = { x: c.x + r * Math.sin(t), y: c.y - r * Math.cos(t) };
    const out = { x: at.x + k * Math.cos(t), y: at.y + k * Math.sin(t) };
    const s0 = await docToScreen(page, at.x, at.y);
    const s1 = await docToScreen(page, out.x, out.y);
    await page.mouse.move(s0.x, s0.y);
    await page.mouse.down();
    await page.mouse.move(s1.x, s1.y, { steps: 6 });
    await page.mouse.up();
    await pause(page, 100);
  }
  await shot(page, '06g2-pen-arc');
  // Enter would stroke the path onto the layer; the check button keeps it as a path only.
  await page.locator('role=toolbar >> [aria-label="Commit path"]').click();
  await pause(page, 200);
}

export async function s05(page: Page): Promise<unknown> {
  await selectLayer(page, 'Lighting');
  await newLayer(page, 'Bezel');
  await ellipseSelect(page, G.x, G.y, BEZEL_R, BEZEL_R);
  await setGradient(page, 'linear', [{ pos: 0, hex: '#F6F8FA' }, { pos: 0.3, hex: '#C3CAD0' }, { pos: 0.62, hex: '#727A82' }, { pos: 1, hex: '#3A4046' }]);
  await gradientDrag(page, { x: G.x - BEZEL_R * 0.7, y: G.y - BEZEL_R * 0.7 }, { x: G.x + BEZEL_R * 0.7, y: G.y + BEZEL_R * 0.7 });
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 30, Blur: 60, Spread: 0, Opacity: 80 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await newLayer(page, 'Bezel Step');
  await ellipseSelect(page, G.x, G.y, DIAL_R + 28, DIAL_R + 28);
  await setGradient(page, 'linear', [{ pos: 0, hex: '#2A2F34' }, { pos: 0.5, hex: '#6D767E' }, { pos: 1, hex: '#E3E8EC' }]);
  await gradientDrag(page, { x: G.x - DIAL_R * 0.7, y: G.y - DIAL_R * 0.7 }, { x: G.x + DIAL_R * 0.7, y: G.y + DIAL_R * 0.7 });
  await deselect(page);
  await shot(page, '05a-bezel');

  await newLayer(page, 'Dial');
  await setFg(page, IVORY);
  await ellipseSelect(page, G.x, G.y, DIAL_R, DIAL_R);
  await fill(page);
  await filter(page, 'Add Noise...', { Amount: 6 }, ['Mono', 'Gaussian']);
  await deselect(page);
  await effect(page, 'Inner Glow', { Size: 70, Opacity: 60 }, { label: 'Glow color', hex: '#4a4232' });
  await closeEffects(page);
  await shot(page, '05b-dial');

  // Zones: ring = ellipse minus smaller ellipse (Alt), then intersect (Shift+Alt) with a lasso wedge.
  await newLayer(page, 'Zones');
  for (const [v0, v1, hex] of [[0, 20, ALERT], [20, 30, AMBER]] as const) {
    await ellipseSelect(page, G.x, G.y, 398, 398);
    await dragDoc(page, [{ x: G.x - 352, y: G.y - 352 }, { x: G.x + 352, y: G.y + 352 }], { steps: 6, modifiers: ['Alt'] });
    await tool(page, 'lasso');
    const w = wedge(v0, v1, 460);
    await dragDoc(page, [...w, w[0]!], { modifiers: ['Shift', 'Alt'] });
    await pause(page, 200);
    await shot(page, `05c-zone-${v0}-selection`);
    await setFg(page, hex);
    await fill(page);
  }
  await deselect(page);
  await shot(page, '05d-zones');

  // Ticks: one stroke, repeated all round the dial by radial symmetry; then clear the gap at the bottom.
  await newLayer(page, 'Ticks');
  await tool(page, 'brush');
  await toolOption(page, 'Hardness', 100);
  await toolOption(page, 'Opacity', 100);
  await setFg(page, INK);
  await toolOption(page, 'Size', 5);
  await radialSymmetry(page, 60, G);
  await dragDoc(page, [{ x: G.x, y: G.y - 396 }, { x: G.x, y: G.y - 374 }], { steps: 4 });
  await toolOption(page, 'Size', 11);
  await radialSymmetry(page, 12, G);
  await dragDoc(page, [{ x: G.x, y: G.y - 396 }, { x: G.x, y: G.y - 346 }], { steps: 6 });
  await symmetryOff(page);
  await shot(page, '05e-ticks-all-round');
  await lassoSelect(page, wedge(101, 119, 470));
  await shot(page, '05f-gap-selection');
  await pressKey(page, 'Delete');
  await deselect(page);
  await shot(page, '05g-ticks');

  for (let v = 0; v <= 100; v += 20) {
    const at = onDial(v, 300);
    await blockText(page, { lines: [String(v)], font: 'Barlow Condensed', weight: '600', size: 64, hex: INK, at, align: 'center', name: `n${v}`, tracking: 0, safe: true });
    await seat(page, `n${v}`, at.x, at.y);
  }
  await blockText(page, { lines: ['O₂'], font: 'Michroma', size: 74, hex: INK, at: G, align: 'center', name: 'O2 mark', tracking: 2, safe: true });
  await seat(page, 'O2 mark', G.x, G.y - 175);
  await blockText(page, { lines: ['CABIN SUPPLY %'], font: 'Barlow Condensed', weight: '600', size: 27, hex: '#2E2B25', at: G, align: 'center', name: 'Supply caption', tracking: 4, safe: true });
  await seat(page, 'Supply caption', G.x, G.y - 108);
  await shot(page, '05h-numerals');
  return layerBounds(page, 'Dial');
}

// ---------------------------------------------------------------------------
// 6. Needle (drawn upright, rotated into the red, moved back onto the pivot),
//    hub, glass glare and engraved type running round the bezel on a path
// ---------------------------------------------------------------------------

export async function s06(page: Page): Promise<unknown> {
  await selectLayer(page, 'Supply caption');
  await newLayer(page, 'Needle');
  const n = (pts: Array<[number, number]>): Pt[] => pts.map(([x, y]) => ({ x: G.x + x, y: G.y + y }));
  await fillPoly(page, n([[0, -372], [6, -320], [13, 0], [10, 84], [-10, 84], [-13, 0], [-6, -320]]), ALERT);
  await setFg(page, ALERT);
  await ellipseSelect(page, G.x, G.y + 90, 25, 25);
  await fill(page);
  const box = { x0: G.x - 40, y0: G.y - 385, x1: G.x + 40, y1: G.y + 125 };
  await rectSelect(page, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  await shot(page, '06a-needle-upright');
  const deg = dialAngle(NEEDLE_V);
  await rotateSelection(page, box, deg, '06b-needle-rotating');
  // Rotation turns about the box centre, so slide the needle until its pivot is back on the dial centre.
  const c = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
  const t = (deg * Math.PI) / 180;
  const v = { x: G.x - c.x, y: G.y - c.y };
  const pivot = { x: c.x + v.x * Math.cos(t) - v.y * Math.sin(t), y: c.y + v.x * Math.sin(t) + v.y * Math.cos(t) };
  const grab = onDial(NEEDLE_V, 200);
  await dragDoc(page, [grab, { x: grab.x + (G.x - pivot.x) / 2, y: grab.y + (G.y - pivot.y) / 2 }, { x: grab.x + G.x - pivot.x, y: grab.y + G.y - pivot.y }], { steps: 8 });
  await shot(page, '06c-needle-on-pivot');
  await pressKey(page, 'Enter');
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 16, 'Offset Y': 20, Blur: 10, Spread: 0, Opacity: 40 }, { label: 'Shadow color', hex: '#2b2415' });
  await closeEffects(page);

  await newLayer(page, 'Hub');
  await ellipseSelect(page, G.x, G.y, 46, 46);
  await setGradient(page, 'radial', [{ pos: 0, hex: '#FFFFFF' }, { pos: 0.5, hex: '#9AA3AB' }, { pos: 1, hex: '#30363C' }]);
  await gradientDrag(page, { x: G.x - 16, y: G.y - 18 }, { x: G.x + 46, y: G.y + 40 });
  await setFg(page, '#1B1F23');
  await ellipseSelect(page, G.x, G.y, 10, 10);
  await fill(page);
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 8, 'Offset Y': 10, Blur: 10, Spread: 0, Opacity: 55 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await shot(page, '06d-hub');

  // Glass glare: a crescent (dial ellipse minus an offset ellipse) with a fading white gradient, screened.
  await newLayer(page, 'Dial Glass');
  await ellipseSelect(page, G.x, G.y, DIAL_R, DIAL_R);
  await tool(page, 'marquee-ellipse');
  await dragDoc(page, [{ x: G.x - DIAL_R + 80, y: G.y - DIAL_R + 110 }, { x: G.x + DIAL_R + 150, y: G.y + DIAL_R + 180 }], { steps: 6, modifiers: ['Alt'] });
  await shot(page, '06e-glare-selection');
  await setGradient(page, 'linear', [{ pos: 0, hex: '#FFFFFF', a: 0.55 }, { pos: 1, hex: '#FFFFFF', a: 0 }]);
  await gradientDrag(page, { x: G.x - DIAL_R * 0.75, y: G.y - DIAL_R * 0.75 }, { x: G.x + 40, y: G.y + 40 });
  await deselect(page);
  // A small specular glint, filled then rotated to follow the curve of the glass, then softened.
  await setFg(page, '#FFFFFF');
  const sp = { x: G.x - 225, y: G.y - 240 };
  await ellipseSelect(page, sp.x, sp.y, 46, 14);
  await fill(page);
  await rotateSelection(page, { x0: sp.x - 46, y0: sp.y - 14, x1: sp.x + 46, y1: sp.y + 14 }, -42, '06f-glint-rotating');
  await pressKey(page, 'Enter');
  await deselect(page);
  await filter(page, 'Gaussian Blur...', { Radius: 6 });
  await blendMode(page, 'screen');
  await closeEffects(page);
  await shot(page, '06g-glass');

  // Engraved lettering round the bezel: a Pen arc over the top of the ring, then a text layer bound to it.
  await selectLayer(page, 'Bezel Step');
  await penArc(page, G, BEZEL_TEXT_R, 76);
  await blockText(page, { lines: ['LIFE SUPPORT  •  PRIMARY O2 LOOP  •  DO NOT ISOLATE'], font: 'Barlow Condensed', weight: '600', size: 25, hex: '#1C2024', at: G, align: 'center', name: 'Bezel text', tracking: 5, safe: true });
  await tool(page, 'text');
  const sel = page.locator('[aria-label="Text path"]');
  const opts = await sel.locator('option').allTextContents();
  await sel.selectOption({ index: opts.length - 1 });
  await pause(page, 1200);
  await shot(page, '06h-bezel-text-on-path');
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 2, Blur: 0, Spread: 0, Opacity: 55 }, { label: 'Shadow color', hex: '#ffffff' });
  await closeEffects(page);
  await shot(page, '06-gauge');
  return { opts, needle: await contentBounds(page, 'Needle') };
}

// ---------------------------------------------------------------------------
// 7. Title plate: brushed steel plate, screws pasted from the rivet, and the
//    title engraved in stencil caps
// ---------------------------------------------------------------------------

export const TP: Pt = { x: 800, y: 1975 };
export const TP_W = 1380;
export const TP_H = 240;

export async function s07(page: Page): Promise<unknown> {
  await selectLayer(page, 'Seams');
  await newLayer(page, 'Title Plate');
  await shapeSetup(page, { mode: 'rectangle', fill: '#AAB2B9', stroke: null, radius: 14 });
  await shapeAt(page, TP.x, TP.y, TP_W, TP_H);
  await selectAlpha(page, 'Title Plate');
  await filter(page, 'Add Noise...', { Amount: 30 }, ['Mono', 'Gaussian']);
  await filter(page, 'Motion Blur...', { Angle: 0, Distance: 70 });
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 12, Blur: 22, Spread: 0, Opacity: 75 }, { label: 'Shadow color', hex: '#000000' });
  await effect(page, 'Inner Glow', { Size: 6, Opacity: 80 }, { label: 'Glow color', hex: '#f4f7f9' });
  await effect(page, 'Stroke', { Width: 2 }, { label: 'Stroke color', hex: '#3e454c' });
  await closeEffects(page);
  await shot(page, '07a-plate');

  // Copy one corner rivet, paste it in place as its own layer, move it onto the plate and Alt-drag three more.
  await selectLayer(page, 'Rivets');
  const r0 = RIVETS[0]!;
  const h = RIVET_D / 2 + 8;
  await rectSelect(page, r0.x - h, r0.y - h, 2 * h, 2 * h);
  await pressKey(page, 'Control+c');
  await pressKey(page, 'Control+v');
  await pause(page, 600);
  await renameActive(page, 'Plate Screws');
  const sx = TP_W / 2 - 36, sy = TP_H / 2 - 34;
  const spots: Pt[] = [{ x: TP.x - sx, y: TP.y - sy }, { x: TP.x + sx, y: TP.y - sy }, { x: TP.x + sx, y: TP.y + sy }, { x: TP.x - sx, y: TP.y + sy }];
  await dragDoc(page, [r0, { x: (r0.x + spots[0]!.x) / 2, y: (r0.y + spots[0]!.y) / 2 }, spots[0]!], { steps: 10 });
  await shot(page, '07b-screw-pasted');
  let at = spots[0]!;
  for (const p of spots.slice(1)) {
    await dragDoc(page, [at, { x: (at.x + p.x) / 2, y: (at.y + p.y) / 2 }, p], { steps: 8, modifiers: ['Alt'] });
    at = p;
  }
  await pressKey(page, 'Enter');
  await deselect(page);
  await pasteEffectsFrom(page, 'Rivets', 'Plate Screws');
  // Handling wear: burn a soft darker patch around each screw on the plate.
  await selectLayer(page, 'Title Plate');
  await tool(page, 'dodge');
  await page.locator('role=toolbar >> [aria-labelledby="dodge-mode-label"]').selectOption('burn');
  await toolOption(page, 'Exposure', 14);
  await toolOption(page, 'Size', 90);
  for (const p of spots) await dragDoc(page, [p, { x: p.x + 4, y: p.y + 3 }, { x: p.x - 3, y: p.y + 5 }], { steps: 3 });
  await shot(page, '07c-screws');

  await blockText(page, { lines: ['OUT OF OXYGEN'], font: 'Stardos Stencil', weight: '700', size: 134, hex: '#262B30', at: TP, align: 'center', name: 'Title', tracking: 8, safe: true });
  await seat(page, 'Title', TP.x, TP.y);
  await effect(page, 'Inner Glow', { Size: 7, Opacity: 85 }, { label: 'Glow color', hex: '#000000' });
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 3, Blur: 0, Spread: 0, Opacity: 70 }, { label: 'Shadow color', hex: '#f2f5f7' });
  await closeEffects(page);
  await shot(page, '07-title');
  return contentBounds(page, 'Title');
}

// ---------------------------------------------------------------------------
// 8. Dymo-tape tagline, grouped and knocked slightly crooked
// ---------------------------------------------------------------------------

export const TAG: Pt = { x: 800, y: 120 };

export async function groupSelected(page: Page, name: string): Promise<void> {
  await pressKey(page, 'Control+g');
  await pause(page, 300);
  await renameActive(page, name);
}

export async function s08(page: Page): Promise<unknown> {
  await selectLayer(page, 'Rivets');
  await newLayer(page, 'Tape');
  await shapeSetup(page, { mode: 'rectangle', fill: '#B3121B', stroke: null, radius: 12 });
  await shapeAt(page, TAG.x, TAG.y, 880, 64);
  await selectAlpha(page, 'Tape');
  await filter(page, 'Add Noise...', { Amount: 8 }, ['Mono', 'Gaussian']);
  await deselect(page);
  await effect(page, 'Drop Shadow', { 'Offset X': 2, 'Offset Y': 5, Blur: 5, Spread: 0, Opacity: 65 }, { label: 'Shadow color', hex: '#000000' });
  await closeEffects(page);
  await blockText(page, { lines: ['IN SPACE, EVERY BREATH IS COUNTED.'], font: 'Share Tech Mono', size: 36, hex: '#F6F2EA', at: TAG, align: 'center', name: 'Tagline', tracking: 3, safe: true });
  await seat(page, 'Tagline', TAG.x, TAG.y);
  await effect(page, 'Drop Shadow', { 'Offset X': 0, 'Offset Y': 2, Blur: 0, Spread: 0, Opacity: 60 }, { label: 'Shadow color', hex: '#4a0000' });
  await closeEffects(page);
  await selectLayer(page, 'Tape', ['ControlOrMeta']);
  await groupSelected(page, 'Tagline Label');
  await shot(page, '08a-tagline-group');
  const b = (await contentBounds(page, 'Tape'))!;
  await rotateByHandle(page, { x: b.x1 + 14, y: b.y0 - 14 }, { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, -1.5, '08b-tagline-rotating');
  await pressKey(page, 'Enter');
  await shot(page, '08-tagline');
  return contentBounds(page, 'Tape');
}

// ---------------------------------------------------------------------------
// 9. Billing block, and a hazard band: grid-snapped stripes, skewed, clipped
//    to the band and scuffed back with the Eraser
// ---------------------------------------------------------------------------

export const BAND_Y = 2300;

export async function s09(page: Page): Promise<unknown> {
  await selectLayer(page, 'Title');
  await blockText(page, {
    lines: [
      'HALCYON PICTURES PRESENTS   A MARA OKONJO FILM   ISA REN   DEV PATIL-OWENS   JUNE ASHBY',
      'MUSIC BY KOFI LAMBERT   EDITED BY RUTH ADEYEMI   DIRECTOR OF PHOTOGRAPHY LIN HAUGE',
      'WRITTEN BY TEODOR VALE   PRODUCED BY SAM OKAFOR   DIRECTED BY MARA OKONJO',
    ],
    font: 'Barlow Condensed', weight: '500', size: 25, hex: '#A3ABB2', at: TP, align: 'center', name: 'Credits', tracking: 2, lineHeight: 1.3, safe: true,
  });
  await seat(page, 'Credits', DOC_W / 2, TP.y + TP_H / 2 + 62);
  await blockText(page, { lines: ['MARCH 27  •  ONLY IN CINEMAS'], font: 'Michroma', size: 22, hex: '#D4D8DB', at: TP, align: 'center', name: 'Release', tracking: 6, safe: true });
  await seat(page, 'Release', DOC_W / 2, SEAM_Y[1]! - 48);
  await shot(page, '09a-credits');

  await selectLayer(page, 'Seams');
  await newLayer(page, 'Hazard');
  await setFg(page, HAZARD);
  await rectSelect(page, -20, BAND_Y, DOC_W + 40, DOC_H - BAND_Y + 20);
  await fill(page);
  await deselect(page);
  await newLayer(page, 'Stripes');
  await menu(page, 'View', 'Show Grid');
  await menu(page, 'View', 'Snap to Grid');
  await tool(page, 'marquee-rect');
  await deselect(page);
  await menu(page, 'View', 'Snap to Guides');
  // 64 px stripes every 160 px, starting at the left edge. The 96 px yellow gap is what lets the
  // skew below lean them 45 degrees without leaving a hole at the bottom-left corner.
  let first = true;
  for (let x = 0; x < DOC_W; x += 160) {
    await dragDoc(page, [{ x: x + 3, y: BAND_Y - 14 }, { x: x + 62, y: DOC_H + 14 }], { steps: 4, modifiers: first ? [] : ['Shift'] });
    first = false;
  }
  await menu(page, 'View', 'Snap to Guides');
  await shot(page, '09b-stripe-marquees');
  await setFg(page, INK);
  await fill(page);
  await menu(page, 'View', 'Snap to Grid');
  await menu(page, 'View', 'Show Grid');
  // Select the stripes' area and skew it: the Skew mode's top handle slides the top edge sideways.
  await rectSelect(page, -200, BAND_Y - 30, DOC_W + 400, DOC_H - BAND_Y + 60);
  await tool(page, 'move');
  await transformMode(page, 'Skew');
  const topMid = { x: DOC_W / 2, y: BAND_Y - 30 };
  await dragDoc(page, [topMid, { x: topMid.x + 60, y: topMid.y }, { x: topMid.x + 124, y: topMid.y }], { steps: 8 });
  await shot(page, '09c-stripes-skewing');
  await pressKey(page, 'Enter');
  await transformMode(page, 'Free');
  await deselect(page);
  // Clip to the band: select the band, invert, delete.
  await rectSelect(page, -20, BAND_Y, DOC_W + 40, DOC_H - BAND_Y + 20);
  await pressKey(page, 'Control+Shift+i');
  await pressKey(page, 'Delete');
  await deselect(page);
  await shot(page, '09d-stripes-clipped');
  // Worn paint: small eraser chips along the stripes' edges, where boots and trolleys catch them.
  await tool(page, 'eraser');
  await toolOption(page, 'Size', 14);
  await toolOption(page, 'Opacity', 70);
  await selectLayer(page, 'Stripes');
  for (const [k, y, dx] of [[1, 2318, 14], [2, 2372, -12], [4, 2340, 16], [5, 2390, -10], [6, 2326, 12], [8, 2360, -14], [9, 2312, 10]] as const) {
    const edge = 160 * k + (dx > 0 ? 64 : 0) + (124 * (DOC_H - y)) / 130;
    await dragDoc(page, [{ x: edge, y }, { x: edge + dx * 0.5, y: y + 4 }, { x: edge + dx, y: y + 2 }], { steps: 3 });
  }
  await selectLayer(page, 'Hazard');
  await effect(page, 'Inner Glow', { Size: 16, Opacity: 70 }, { label: 'Glow color', hex: '#000000' });
  await closeEffects(page);
  await shot(page, '09-hazard');
  return contentBounds(page, 'Stripes');
}

// ---------------------------------------------------------------------------
// 10. Wear and tear: burn the panel edges, sprayed grime on Multiply, fine
//     scratches on Screen, Bloom on the lamp, and a vignette on the project
// ---------------------------------------------------------------------------

export async function s10(page: Page): Promise<unknown> {
  await selectLayer(page, 'Stripes');
  await newLayer(page, 'Grime');
  await tool(page, 'spray');
  await toolOption(page, 'Size', 240);
  await toolOption(page, 'Density', 18);
  await toolOption(page, 'Opacity', 55);
  await setFg(page, '#2A1E12');
  const edge: Pt[] = [
    { x: 30, y: 40 }, { x: 800, y: 20 }, { x: 1570, y: 40 }, { x: 1580, y: 1200 }, { x: 1570, y: 2370 },
    { x: 800, y: 2390 }, { x: 30, y: 2370 }, { x: 20, y: 1200 }, { x: 30, y: 40 },
  ];
  await dragDoc(page, edge, { steps: 12 });
  await toolOption(page, 'Size', 120);
  for (const p of [P, { x: TP.x - TP_W / 2, y: TP.y + TP_H / 2 }, { x: TP.x + TP_W / 2, y: TP.y + TP_H / 2 }]) {
    await dragDoc(page, [{ x: p.x - 90, y: p.y + 170 }, { x: p.x + 40, y: p.y + 190 }, { x: p.x + 120, y: p.y + 160 }], { steps: 6 });
  }
  await blendMode(page, 'multiply');
  await closeEffects(page);
  await layerOpacity(page, 70);
  await shot(page, '10b-grime');

  // Scratches belong on the panel metal only, under every fixture and glass.
  await selectLayer(page, 'Lighting');
  await newLayer(page, 'Scratches');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 2);
  await toolOption(page, 'Hardness', 100);
  await toolOption(page, 'Opacity', 80);
  await setFg(page, '#E6EBEF');
  let s = 5;
  const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 20; i++) {
    const x = 60 + rnd() * (DOC_W - 120), y = 60 + rnd() * (DOC_H - 160);
    const len = 30 + rnd() * 120, a = -0.5 + rnd() * 0.5;
    await dragDoc(page, [{ x, y }, { x: x + Math.cos(a) * len * 0.5, y: y + Math.sin(a) * len * 0.5 + 2 }, { x: x + Math.cos(a) * len, y: y + Math.sin(a) * len }], { steps: 3 });
  }
  await blendMode(page, 'screen');
  await closeEffects(page);
  await layerOpacity(page, 35);
  await shot(page, '10c-scratches');

  await selectLayer(page, 'Lamp Lens');
  await filter(page, 'Bloom...', { Threshold: 75, 'Soft Knee': 40, Radius: 24, Intensity: 45 });
  await shot(page, '10d-bloom');

  // Vignette on the whole project: the root group's adjustment stack, in the effects drawer.
  await selectLayer(page, 'Project');
  const id = await page.evaluate(() => (window as unknown as { __editorStore: { getState: () => { document: { activeLayerId: string } } } }).__editorStore.getState().document.activeLayerId);
  await page.locator(`[data-layer-id="${id}"]`).locator('button[aria-label*="effects"], button[aria-label*="djustment"]').first().click();
  await pause(page, 300);
  const drawer = page.getByTestId('effects-drawer');
  await drawer.getByRole('button', { name: 'Add Adjustment' }).click();
  await page.locator('[role="menu"][aria-label="Adjustment types"]').getByRole('menuitem', { name: /^Vignette/ }).click();
  await pause(page, 300);
  await shot(page, '10e-vignette-added');
  const inputs = drawer.locator('input[aria-label$=" value"]');
  const labels = await inputs.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const vig = drawer.locator('input[aria-label^="Vignette"], input[aria-label^="Amount"]').last();
  await vig.fill('40');
  await vig.press('Enter');
  await pause(page, 300);
  await closeEffects(page);
  await shot(page, '10-finish');
  return labels;
}

// ---------------------------------------------------------------------------
// 11. Tidy the stack into groups; move the whole gauge group, undo, redo
// ---------------------------------------------------------------------------

export async function groupLayers(page: Page, names: string[], group: string): Promise<void> {
  await selectLayer(page, names[0]!);
  for (const n of names.slice(1)) await selectLayer(page, n, ['ControlOrMeta']);
  await groupSelected(page, group);
  await collapseGroup(page, group);
}

export const GAUGE_LAYERS = ['Bezel', 'Bezel Step', 'Bezel text', 'Dial', 'Zones', 'Ticks', 'n0', 'n20', 'n40', 'n60', 'n80', 'n100', 'O2 mark', 'Supply caption', 'Needle', 'Hub', 'Dial Glass'];

export async function s11(page: Page): Promise<unknown> {
  // A box transform can't carry text that's laid on a path, so bake the bezel lettering to pixels first.
  await selectLayer(page, 'Bezel text');
  await page.locator('[aria-label="Rasterize Layer"]').click();
  await pause(page, 500);
  await groupLayers(page, ['Space', 'Earth', 'Porthole Frame', 'Porthole Lip', 'Bolts', 'Glass Fog', 'Glass Shine'], 'Porthole');
  await groupLayers(page, GAUGE_LAYERS, 'O2 Gauge');
  await groupLayers(page, ['Lamp Bezel', 'Lamp Lens', 'Lamp Label', 'O2 LOW', 'Switch Plate', 'Switch Lever', 'Purge Label', 'MANUAL PURGE', 'Guard'], 'Controls');
  await groupLayers(page, ['Title Plate', 'Plate Screws', 'Title', 'Credits', 'Release'], 'Title Block');
  await shot(page, '11a-grouped');
  // The gauge is a little big for the page: scale the whole group to 90 % from its corner handle
  // (Ctrl keeps it in proportion), then drag it down so it centres between the controls and the plate.
  await selectLayer(page, 'O2 Gauge');
  await tool(page, 'move');
  const before = { dial: await contentBounds(page, 'Dial'), needle: await contentBounds(page, 'Needle') };
  const bz = (await contentBounds(page, 'Bezel'))!;
  const corner = await findCursor(page, { x: bz.x1, y: bz.y1 }, ['nwse-resize']);
  await shot(page, '11b-gauge-group-selected');
  const k = GAUGE_SCALE;
  const span = corner.x - bz.x0;
  const s0 = await docToScreen(page, corner.x, corner.y);
  const s1 = await docToScreen(page, corner.x - span * (1 - k), corner.y - span * (1 - k));
  await page.mouse.move(s0.x, s0.y);
  await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(s1.x, s1.y, { steps: 10 });
  await shot(page, '11c-gauge-group-scaling');
  await page.mouse.up();
  await page.keyboard.up('Control');
  await pause(page, 400);
  const d1 = (await contentBounds(page, 'Dial'))!;
  const c1 = { x: (d1.x0 + d1.x1) / 2, y: (d1.y0 + d1.y1) / 2 };
  await dragDoc(page, [c1, { x: (c1.x + G_FINAL.x) / 2, y: (c1.y + G_FINAL.y) / 2 }, G_FINAL], { steps: 10 });
  await shot(page, '11d-gauge-group-moved');
  await pressKey(page, 'Enter');
  await pause(page, 600);
  const after = { dial: await contentBounds(page, 'Dial'), needle: await contentBounds(page, 'Needle') };
  await pressKey(page, 'Control+z');
  const undone = { dial: await contentBounds(page, 'Dial'), needle: await contentBounds(page, 'Needle') };
  await shot(page, '11e-gauge-transform-undone');
  await pressKey(page, 'Control+Shift+z');
  const redone = { dial: await contentBounds(page, 'Dial'), needle: await contentBounds(page, 'Needle') };
  await deselect(page);
  await shot(page, '11-groups');
  return { before, after, undone, redone };
}

/** Hover in a growing square around `near` until the cursor is one of `cursors`. */
export async function findCursor(page: Page, near: Pt, cursors: string[]): Promise<Pt> {
  const z = await page.evaluate(() => (window as unknown as { __editorStore: { getState: () => { viewport: { zoom: number } } } }).__editorStore.getState().viewport.zoom);
  const stepDoc = 3 / z;
  for (let r = 0; r <= 20; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const p = { x: near.x + dx * stepDoc, y: near.y + dy * stepDoc };
      const sp = await docToScreen(page, p.x, p.y);
      await page.mouse.move(sp.x, sp.y);
      const cur = await page.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); return el ? getComputedStyle(el).cursor : ''; }, sp);
      if (cursors.includes(cur)) return p;
    }
  }
  throw new Error('no ' + cursors.join('/') + ' cursor near ' + JSON.stringify(near));
}

export const GAUGE_SCALE = 0.9;
export const G_FINAL: Pt = { x: 800, y: 1300 };


export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await cleanEditorView(page);
  await shot(page, '99-final-editor');
  const out = process.env.OO_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Out of Oxygen.png`);
  await download(page, 'File', 'Save Project', `${out}/Out of Oxygen.lopsy`);
  await menu(page, 'View', 'Show Guides');
}

/** Fit the view, park the pointer, and clear handles and path outlines for a clean editor screenshot. */
export async function cleanEditorView(page: Page): Promise<void> {
  const paths = page.locator('[role="listbox"][aria-label="Paths"]');
  if (!(await paths.isVisible().catch(() => false))) {
    await page.locator('[role="toolbar"][aria-label="Panel visibility"] button[aria-label="Paths"]').click();
    await pause(page, 300);
  }
  const row = paths.locator('[role="option"][aria-selected="true"]');
  if (await row.count()) await row.first().click();
  await pause(page, 200);
  await page.locator('[role="toolbar"][aria-label="Panel visibility"] button[aria-label="Paths"]').click();
  await pause(page, 300);
  if (!(await page.getByText('LAYERS', { exact: true }).isVisible().catch(() => false))) {
    await page.locator('[role="toolbar"][aria-label="Panel visibility"] button[aria-label="Layers"]').click();
    await pause(page, 300);
  }
  await selectLayer(page, 'Background');
  await tool(page, 'brush');
  await pressKey(page, 'Control+0');
  await page.mouse.move(1400, 960);
  await pause(page, 300);
}
