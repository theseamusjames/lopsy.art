import type { Page } from '@playwright/test';
import { copyFileSync, readdirSync, rmSync } from 'node:fs';

import {
  DOC_W, DOC_H, shot, pause, menu, tool, setFg, fill, deselect, selectLayer, renameActive, newLayer,
  setGradient, gradientDrag, filter, blendMode, closeEffects, layerOpacity, toolOption, polyline, nudge,
  pressKey, vGuide, hGuide, setFont, clickDoc, activeLayerId, contentBounds, effect, docToScreen,
  selectModify, ellipseSelect, centerContentOn, moveBy, dragDoc, rectSelect, rotateSelection, scaleSelection, lassoSelect,
  layerIdByName, selectAlpha, pickColorIn, type Pt,
} from './composition-spoke-theory.steps.ts';

// Palette: workshop concrete and ink with two signal colours.
export const PAPER = '#EFEBE0';
export const INK = '#121212';
export const NIGHT = '#16191F';
export const RING = '#252A33';
export const CHART = '#C8F03C';
export const TANG = '#FF6B1A';
export const STEEL = '#8A9099';

export const M = 96;
export const NAV_H = 100;
export const HERO_B = 1240;
export const WHEEL: Pt = { x: 950, y: 664 };
export const TANG_DK = '#D9480F';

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

function polar(c: Pt, r: number, deg: number): Pt {
  const a = (deg * Math.PI) / 180;
  return { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r };
}

// ---------------------------------------------------------------------------
// 1. Page, guides, hero band
// ---------------------------------------------------------------------------

export async function s01(page: Page): Promise<void> {
  await page.goto(process.env.ST_URL ?? 'http://localhost:5291/');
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
  for (const y of [NAV_H, HERO_B]) await hGuide(page, y);
  await selectLayer(page, 'Layer 1');
  await renameActive(page, 'Hero');
  await setFg(page, NIGHT);
  await rectSelect(page, -20, NAV_H, DOC_W + 40, HERO_B - NAV_H);
  await shot(page, '01a-hero-marquee');
  await fill(page);
  await deselect(page);
  await shot(page, '01-hero-band');
}

// ---------------------------------------------------------------------------
// 2. Op-art rings behind the wheel: a radial gradient of alternating bands
// ---------------------------------------------------------------------------

export async function s02(page: Page): Promise<void> {
  await newLayer(page, 'Rings A');
  await shapeSetup(page, { mode: 'ellipse', fill: null, stroke: PAPER, width: 6 });
  for (let d = 120; d <= 2200; d += 64) await shapeAt(page, WHEEL.x, WHEEL.y, d, d);
  await shot(page, '02a-rings');
  // Keep the rings inside the hero: select the band, invert, delete the rest.
  await rectSelect(page, -20, NAV_H, DOC_W + 40, HERO_B - NAV_H);
  await pressKey(page, 'Control+Shift+i');
  await shot(page, '02b-rings-inverse');
  await pressKey(page, 'Delete');
  await deselect(page);
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 22);
  // A second set, nudged sideways, interferes with the first: moire.
  await duplicateLayer(page);
  await renameActive(page, 'Rings B');
  await tool(page, 'move');
  await nudge(page, 18, 0);
  await shot(page, '02-moire-rings');
}

// ---------------------------------------------------------------------------
// 3. Tyre, rim and hub with the Shape tool
// ---------------------------------------------------------------------------

export const TYRE_D = 760;
export const RIM_D = 676;

export async function s03(page: Page): Promise<void> {
  await newLayer(page, 'Tyre');
  await shapeSetup(page, { mode: 'ellipse', fill: null, stroke: CHART, width: 40 });
  await shapeAt(page, WHEEL.x, WHEEL.y, TYRE_D, TYRE_D);
  await shot(page, '03a-tyre');
  await newLayer(page, 'Rim');
  await shapeSetup(page, { mode: 'ellipse', fill: null, stroke: PAPER, width: 12 });
  await shapeAt(page, WHEEL.x, WHEEL.y, RIM_D, RIM_D);
  await newLayer(page, 'Hub');
  await shapeSetup(page, { mode: 'ellipse', fill: PAPER, stroke: null });
  await shapeAt(page, WHEEL.x, WHEEL.y, 110, 110);
  await shapeSetup(page, { mode: 'ellipse', fill: INK, stroke: null });
  await shapeAt(page, WHEEL.x, WHEEL.y, 40, 40);
  await shot(page, '03-tyre-rim-hub');
}

// ---------------------------------------------------------------------------
// 4. Spokes: two tangent-laced strokes under 16-way radial symmetry
// ---------------------------------------------------------------------------

export async function s04(page: Page): Promise<void> {
  await selectLayer(page, 'Rim');
  await newLayer(page, 'Spokes');
  await tool(page, 'brush');
  await toolOption(page, 'Size', 4);
  await toolOption(page, 'Hardness', 100);
  await setFg(page, PAPER);
  await radialSymmetry(page, 16, WHEEL);
  const rimR = RIM_D / 2 - 4;
  // Leading spokes leave the hub flange and meet the rim 40 degrees ahead...
  await polyline(page, [polar(WHEEL, 44, -90), polar(WHEEL, rimR, -50)]);
  await shot(page, '04a-leading-spokes');
  // ...trailing spokes start half a segment over and run the other way.
  await polyline(page, [polar(WHEEL, 44, -90 + 11.25), polar(WHEEL, rimR, -90 + 11.25 - 40)]);
  await symmetryOff(page);
  await shot(page, '04-laced-spokes');
}

// ---------------------------------------------------------------------------
// 5. Moiré: a rotated copy of the spokes in Difference, then group the wheel
// ---------------------------------------------------------------------------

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

export async function s05(page: Page): Promise<unknown> {
  await selectLayer(page, 'Spokes');
  await duplicateLayer(page);
  await renameActive(page, 'Spoke Ghost');
  await selectAlpha(page, 'Spoke Ghost');
  const b = (await contentBounds(page, 'Spoke Ghost'))!;
  await shot(page, '05a-ghost-selected');
  await rotateSelection(page, b, 5, '05b-rotating');
  await page.keyboard.press('Enter');
  await pause(page, 300);
  await deselect(page);
  await blendMode(page, 'difference');
  await closeEffects(page);
  await shot(page, '05c-moire');
  // Group the wheel parts so they move as one.
  await selectLayer(page, 'Tyre');
  await selectLayer(page, 'Hub', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Wheel');
  await shot(page, '05-wheel-group');
  return b;
}

// ---------------------------------------------------------------------------
// 6. Stroboscopic echoes: Copy Merged the wheel, paste, slide, fade, blur
// ---------------------------------------------------------------------------

export async function s06(page: Page): Promise<unknown> {
  for (const n of ['Background', 'Hero', 'Rings A', 'Rings B']) await toggleVisible(page, n);
  const R = TYRE_D / 2 + 24;
  await ellipseSelect(page, WHEEL.x, WHEEL.y, R, R);
  await shot(page, '06a-copy-merged-marquee');
  await pressKey(page, 'Control+Shift+c');
  for (const n of ['Background', 'Hero', 'Rings A', 'Rings B']) await toggleVisible(page, n);
  await selectLayer(page, 'Rings B');
  // The far echo first: each paste lands above the active layer, so the near one ends up on top.
  for (const [name, dx, op, dist] of [['Strobe 2', 150, 18, 30], ['Strobe 1', 75, 40, 20]] as const) {
    await pressKey(page, 'Control+v');
    await pause(page, 600);
    await renameActive(page, name);
    await deselect(page);
    await tool(page, 'move');
    await nudge(page, dx, 0);
    await layerOpacity(page, op);
    await filter(page, 'Motion Blur...', { Angle: 0, Distance: dist });
    await shot(page, `06${name === 'Strobe 2' ? 'b' : 'c'}-${name.toLowerCase().replace(' ', '-')}`);
  }
  await shot(page, '06-strobe-echoes');
  return null;
}

// ---------------------------------------------------------------------------
// 7. Move the wheel and its echoes together, on the grid; undo and redo
// ---------------------------------------------------------------------------

export const WHEEL_SHIFT = 30;

export async function s07(page: Page): Promise<unknown> {
  await collapseGroup(page, 'Wheel');
  await selectLayer(page, 'Wheel');
  await selectLayer(page, 'Strobe 2', ['Shift']);
  await pressKey(page, "Control+'");
  await shot(page, '07a-grid-multi-select');
  const before = await contentBounds(page, 'Strobe 1');
  const hubBefore = await contentBounds(page, 'Hub');
  await moveBy(page, { x: WHEEL.x - 200, y: WHEEL.y }, WHEEL_SHIFT, 0);
  await shot(page, '07b-moved');
  const after = await contentBounds(page, 'Strobe 1');
  const hubAfter = await contentBounds(page, 'Hub');
  await pressKey(page, 'Control+z');
  const undone = await contentBounds(page, 'Strobe 1');
  await shot(page, '07c-undone');
  await pressKey(page, 'Control+Shift+z');
  const redone = await contentBounds(page, 'Strobe 1');
  const hubRedone = await contentBounds(page, 'Hub');
  await pressKey(page, "Control+'");
  await shot(page, '07-wheel-moved');
  return { before, after, undone, redone, hubBefore, hubAfter, hubRedone };
}

// ---------------------------------------------------------------------------
// 8. The road: a ground line and speed dashes with the Pencil
// ---------------------------------------------------------------------------

export const ROAD_Y = 1124;

export async function s08(page: Page): Promise<void> {
  await selectLayer(page, 'Strobe 1');
  await newLayer(page, 'Road');
  await tool(page, 'pencil');
  await toolOption(page, 'Size', 3);
  await setFg(page, PAPER);
  await polyline(page, [{ x: M, y: ROAD_Y }, { x: DOC_W + 4, y: ROAD_Y }]);
  // Speed dashes trail behind the wheel: shorter and sparser as they fall back.
  await setFg(page, CHART);
  const dashes: Array<[number, number, number]> = [[1080, 1440, 1110], [1170, 1440, 1098], [1290, 1440, 1086]];
  for (const [x0, x1, y] of dashes) await polyline(page, [{ x: x0, y }, { x: x1 + 4, y }]);
  await shot(page, '08a-road-dashes');
  await filter(page, 'Motion Blur...', { Angle: 0, Distance: 10 });
  await shot(page, '08-road');
}

// ---------------------------------------------------------------------------
// 9. Headline with strobe echoes; colour one word
// ---------------------------------------------------------------------------

export async function s09(page: Page): Promise<unknown> {
  await selectLayer(page, 'Road');
  await blockText(page, { lines: ['BICYCLE TUNE-UPS  /  EST. 2014'], font: 'DM Mono', weight: '500', size: 22, hex: CHART, at: { x: M, y: 150 }, align: 'left', name: 'Kicker', tracking: 4 });
  await blockText(page, { lines: ['TUNED', 'TO', 'SPIN.'], font: 'Anton', size: 236, hex: PAPER, at: { x: M, y: 186 }, align: 'left', name: 'Headline', lineHeight: 0.9, tracking: 0 });
  await shot(page, '09a-headline');
  // Strobe echoes: two copies under the headline, tinted and stepped right.
  await duplicateLayer(page);
  await duplicateLayer(page);
  await selectLayer(page, 'Headline');
  await renameActive(page, 'Echo Lime');
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: CHART.toLowerCase() });
  await closeEffects(page);
  await tool(page, 'move');
  await nudge(page, 26, 0);
  await layerOpacity(page, 45);
  await selectLayer(page, 'Headline copy');
  await renameActive(page, 'Echo Orange');
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: TANG.toLowerCase() });
  await closeEffects(page);
  await tool(page, 'move');
  await nudge(page, 13, 0);
  await selectLayer(page, 'Headline copy copy');
  await renameActive(page, 'Headline');
  await shot(page, '09b-strobe-type');
  // Colour the last word: edit the text, select SPIN. with the keyboard, pick a colour.
  const head = (await contentBounds(page, 'Headline'))!;
  await tool(page, 'text');
  await clickDoc(page, head.x0 + 120, head.y1 - 60);
  await pause(page, 300);
  await page.keyboard.press('Control+End');
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft');
  await shot(page, '09c-range-selected');
  await setFg(page, CHART);
  await shot(page, '09d-range-coloured');
  await page.getByRole('button', { name: 'Commit text' }).first().click();
  await pause(page, 400);
  await shot(page, '09-headline');
  return { head, kicker: await contentBounds(page, 'Kicker') };
}

// ---------------------------------------------------------------------------
// 9b. A rotary badge: type set on a circular path beside the headline
// ---------------------------------------------------------------------------

export const BADGE: Pt = { x: 474, y: 506 };
export const BADGE_R = 84;

export async function s09b(page: Page): Promise<unknown> {
  await selectLayer(page, 'Kicker');
  await newLayer(page, 'Badge Disc');
  await shapeSetup(page, { mode: 'ellipse', fill: TANG, stroke: null });
  await shapeAt(page, BADGE.x, BADGE.y, 112, 112);
  await tool(page, 'brush');
  await toolOption(page, 'Size', 5);
  await setFg(page, INK);
  await radialSymmetry(page, 6, BADGE);
  await polyline(page, [polar(BADGE, 12, -90), polar(BADGE, 42, -60)]);
  await symmetryOff(page);
  // A circle drawn as a path, not pixels, for the type to ride on.
  await tool(page, 'shape');
  await page.locator('role=toolbar >> [aria-labelledby="shape-output-label"]').selectOption('path');
  await dragDoc(page, [BADGE, { x: BADGE.x + BADGE_R, y: BADGE.y + BADGE_R }], { steps: 8 });
  await page.locator('role=toolbar >> [aria-labelledby="shape-output-label"]').selectOption('pixels');
  await shot(page, '09e-badge-path');
  await selectLayer(page, 'Badge Disc');
  await leaveAndType(page);
  await shot(page, '09f-badge-text');
  return contentBounds(page, 'Badge Text');
}

async function leaveAndType(page: Page): Promise<void> {
  await tool(page, 'text');
  await setFont(page, 'DM Mono');
  await page.locator('role=toolbar >> [aria-label="Font weight"]').selectOption('500');
  await toolOption(page, 'Size', 21);
  await setFg(page, CHART);
  // Click in empty space below the road: a click inside the headline's box would edit the headline.
  await clickDoc(page, 760, 1180);
  await page.keyboard.type('SAME-WEEK \u25CF TURNAROUND \u25CF ', { delay: 20 });
  await pause(page, 300);
  await page.locator('role=toolbar >> [aria-label="Text path"]').selectOption({ index: 1 });
  await pause(page, 600);
  await page.keyboard.press('Tab');
  await pause(page, 600);
  await textPanelSetting(page, 'Letter spacing', 4);
  await renameActive(page, 'Badge Text');
}

// ---------------------------------------------------------------------------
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

export async function s10(page: Page): Promise<unknown> {
  await selectLayer(page, 'Headline');
  await blockText(page, { lines: ['Tune-ups, wheel truing and', 'full overhauls, back on the', 'road the same week.'], font: 'Space Grotesk', weight: '400', size: 30, hex: PAPER, at: { x: M, y: 856 }, align: 'left', name: 'Subhead', lineHeight: 1.35, tracking: 0 });
  await selectLayer(page, 'Subhead');
  await newLayer(page, 'Buttons');
  await shapeSetup(page, { mode: 'rectangle', fill: CHART, stroke: null, radius: 32 });
  await shapeAt(page, M + 160, BTN_Y, 320, 64);
  await shapeSetup(page, { mode: 'rectangle', fill: null, stroke: PAPER, width: 2, radius: 32 });
  await shapeAt(page, M + 320 + 24 + 110, BTN_Y, 220, 64);
  await shot(page, '10a-buttons');
  await blockText(page, { lines: ['Book a tune-up  \u2192'], font: 'Space Grotesk', weight: '600', size: 24, hex: INK, at: { x: M + 40, y: BTN_Y - 16 }, align: 'left', name: 'Btn Book' });
  await seat(page, 'Btn Book', M + 160, BTN_Y, 3);
  await blockText(page, { lines: ['See prices'], font: 'Space Grotesk', weight: '600', size: 24, hex: PAPER, at: { x: M + 400, y: BTN_Y - 16 }, align: 'left', name: 'Btn Prices' });
  await seat(page, 'Btn Prices', M + 320 + 24 + 110, BTN_Y, 0);
  await shot(page, '10-subhead-buttons');
  return { book: await contentBounds(page, 'Btn Book'), prices: await contentBounds(page, 'Btn Prices'), sub: await contentBounds(page, 'Subhead') };
}

// ---------------------------------------------------------------------------
// 11. Nav bar: a little wheel logo, links, a pill
// ---------------------------------------------------------------------------

export async function s11(page: Page): Promise<unknown> {
  await selectLayer(page, 'Btn Prices');
  await newLayer(page, 'Logo Mark');
  const c = { x: M + 22, y: NAV_H / 2 };
  await shapeSetup(page, { mode: 'ellipse', fill: null, stroke: INK, width: 5 });
  await shapeAt(page, c.x, c.y, 46, 46);
  await shapeSetup(page, { mode: 'ellipse', fill: TANG, stroke: null });
  await shapeAt(page, c.x, c.y, 12, 12);
  await tool(page, 'brush');
  await toolOption(page, 'Size', 3);
  await setFg(page, INK);
  await radialSymmetry(page, 8, c);
  await polyline(page, [polar(c, 7, -90), polar(c, 19, -60)]);
  await symmetryOff(page);
  await shot(page, '11a-logo-mark');
  await blockText(page, { lines: ['SPOKE THEORY'], font: 'Syne', weight: '800', size: 26, hex: INK, at: { x: M + 60, y: 35 }, align: 'left', name: 'Logo', tracking: 1 });
  await seat(page, 'Logo', M + 60 + 110, NAV_H / 2);
  const logo = (await contentBounds(page, 'Logo'))!;
  await nudge(page, M + 60 - logo.x0, 0);
  await blockText(page, { lines: ['SERVICES     WHEELS     FIT     VISIT'], font: 'DM Mono', weight: '500', size: 17, hex: INK, at: { x: 640, y: 40 }, align: 'left', name: 'Nav Links', tracking: 2 });
  await seat(page, 'Nav Links', 880, NAV_H / 2);
  await selectLayer(page, 'Nav Links');
  await newLayer(page, 'Nav Pill');
  await shapeSetup(page, { mode: 'rectangle', fill: INK, stroke: null, radius: 24 });
  await shapeAt(page, DOC_W - M - 95, NAV_H / 2, 190, 48);
  await blockText(page, { lines: ['BOOK NOW'], font: 'DM Mono', weight: '500', size: 17, hex: PAPER, at: { x: DOC_W - M - 150, y: 40 }, align: 'left', name: 'Nav Book', tracking: 2 });
  await seat(page, 'Nav Book', DOC_W - M - 95, NAV_H / 2);
  await shot(page, '11-nav');
  return { logo: await contentBounds(page, 'Logo'), links: await contentBounds(page, 'Nav Links'), book: await contentBounds(page, 'Nav Book') };
}

// ---------------------------------------------------------------------------
// 12. A tilted ticker band across the seam
// ---------------------------------------------------------------------------

export const TICK_Y = HERO_B - 40;
export const TICK_H = 84;

export async function s12(page: Page): Promise<unknown> {
  await selectLayer(page, 'Nav Book');
  await newLayer(page, 'Ticker Band');
  await rectSelect(page, -60, TICK_Y, DOC_W + 120, TICK_H);
  await setFg(page, TANG);
  await fill(page);
  await deselect(page);
  const words = 'TRUE  \u25CF  TENSION  \u25CF  TORQUE  \u25CF  TUNE-UP  \u25CF  ';
  await blockText(page, { lines: [words + words + 'TRUE'], font: 'Anton', size: 46, hex: INK, at: { x: -30, y: TICK_Y + 12 }, align: 'left', name: 'Ticker Text', tracking: 3 });
  const t = (await contentBounds(page, 'Ticker Text'))!;
  await nudge(page, 0, Math.round(TICK_Y + TICK_H / 2 - (t.y0 + t.y1) / 2));
  await shot(page, '12b-ticker-flat');
  await selectLayer(page, 'Ticker Band');
  await selectLayer(page, 'Ticker Text', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Ticker');
  await deselect(page);
  const band = (await contentBounds(page, 'Ticker Band'))!;
  const tt = (await contentBounds(page, 'Ticker Text'))!;
  const box = { x0: Math.min(band.x0, tt.x0), y0: Math.min(band.y0, tt.y0), x1: Math.max(band.x1, tt.x1), y1: Math.max(band.y1, tt.y1) };
  // The right-hand handles sit off screen under the panels, so turn it by the top-left one.
  await rotateByHandle(page, { x: box.x0 - 20, y: box.y0 - 20 }, { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, -3, '12c-ticker-rotating');
  await shot(page, '12-ticker');
  return { band: await contentBounds(page, 'Ticker Band'), text: await contentBounds(page, 'Ticker Text') };
}

// ---------------------------------------------------------------------------
// 13. Services: heading, three cards, wheel icons with rising strobe counts
// ---------------------------------------------------------------------------

export const CARD_TOP = 1566;
export const CARD_H = 480;
export const CARD_W = 389;
export const CARD_GAP = 40;
export const CARD_X = [M, M + CARD_W + CARD_GAP, M + 2 * (CARD_W + CARD_GAP)];
export const CARDS = [
  { tier: 'TUNE-UP 01', title: 'Quick Tune', lines: ['Gears and brakes dialled', 'Chain cleaned and lubed', 'Safety check, tyres pumped'], price: '$65', echoes: 0 },
  { tier: 'TUNE-UP 02', title: 'Full Tune', lines: ['Everything in Quick Tune', 'Wheels trued, hubs adjusted', 'New cables and housing'], price: '$140', echoes: 1 },
  { tier: 'TUNE-UP 03', title: 'Overhaul', lines: ['Stripped to the frame', 'Bearings cleaned, repacked', 'Drivetrain deep clean'], price: '$260', echoes: 2 },
];

/** Put a layer's ink so its left edge is at x and its vertical centre at cy. */
export async function placeLeft(page: Page, name: string, x: number, cy: number): Promise<void> {
  await selectLayer(page, name);
  await tool(page, 'move');
  const b = (await contentBounds(page, name))!;
  await nudge(page, Math.round(x - b.x0), Math.round(cy - (b.y0 + b.y1) / 2));
}

export async function s13(page: Page): Promise<unknown> {
  await selectLayer(page, 'Ticker');
  await collapseGroup(page, 'Ticker');
  await blockText(page, { lines: ['01  /  SERVICES'], font: 'DM Mono', weight: '500', size: 19, hex: TANG_DK, at: { x: M, y: 1384 }, align: 'left', safe: true, name: 'Section Label', tracking: 4 });
  await placeLeft(page, 'Section Label', M, 1394);
  await blockText(page, { lines: ['Pick your pace.'], font: 'Anton', size: 120, hex: INK, at: { x: M, y: 1414 }, align: 'left', safe: true, name: 'Services Heading', tracking: 0 });
  await placeLeft(page, 'Services Heading', M, 1474);
  const hd = (await contentBounds(page, 'Services Heading'))!;
  await blockText(page, { lines: ['Every tune-up starts with a free', 'ten-minute check on the stand.'], font: 'Space Grotesk', weight: '400', size: 24, hex: INK, at: { x: 900, y: 1450 }, align: 'left', safe: true, name: 'Services Note', lineHeight: 1.4 });
  // Top of the note on the heading's cap height.
  await selectLayer(page, 'Services Note');
  await tool(page, 'move');
  const nt = (await contentBounds(page, 'Services Note'))!;
  await nudge(page, 900 - nt.x0, hd.y0 + 6 - nt.y0);
  await selectLayer(page, 'Services Heading');
  await newLayer(page, 'Cards');
  for (let i = 0; i < 3; i++) {
    await shapeSetup(page, { mode: 'rectangle', fill: i === 1 ? CHART : '#F8F5EE', stroke: INK, width: 3, radius: 24 });
    await shapeAt(page, CARD_X[i]! + CARD_W / 2, CARD_TOP + CARD_H / 2, CARD_W, CARD_H);
  }
  await effect(page, 'Drop Shadow', { 'Offset X': 10, 'Offset Y': 10, Blur: 0, Opacity: 100 }, { label: 'Shadow color', hex: INK.toLowerCase() });
  await closeEffects(page);
  await shot(page, '13a-cards');
  // Icons: paste the copied wheel back in, shrink it, and park it on the first card.
  await pressKey(page, 'Control+v');
  await pause(page, 600);
  await renameActive(page, 'Icon 1');
  const p0 = (await contentBounds(page, 'Icon 1'))!;
  const size = ICON;
  const w0 = p0.x1 - p0.x0 + 1;
  await shot(page, '13b-pasted-wheel');
  await scaleSelection(page, { x: p0.x1 + 1, y: p0.y1 + 1 }, -(w0 - size), -(w0 - size), true, '13c-wheel-scaled');
  await deselect(page);
  const iconY = CARD_TOP + 34 + size / 2;
  await centerContentOn(page, 'Icon 1', CARD_X[0]! + 32 + size / 2, iconY);
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: INK.toLowerCase() });
  await closeEffects(page);
  for (const i of [1, 2]) {
    await duplicateLayer(page);
    await renameActive(page, `Icon ${i + 1}`);
    await centerContentOn(page, `Icon ${i + 1}`, CARD_X[i]! + 32 + size / 2, iconY);
  }
  // Faster tiers leave more echoes: copy the icon with a marquee and paste it back behind.
  for (const i of [1, 2]) {
    for (let e = 1; e <= CARDS[i]!.echoes; e++) {
      await selectLayer(page, `Icon ${i + 1}`);
      const b = (await contentBounds(page, `Icon ${i + 1}`))!;
      await rectSelect(page, b.x0 - 4, b.y0 - 4, b.x1 - b.x0 + 8, b.y1 - b.y0 + 8);
      if (e === 1 && i === 1) await shot(page, '13d-icon-marquee');
      await pressKey(page, 'Control+c');
      await selectLayer(page, 'Cards');
      await pressKey(page, 'Control+v');
      await pause(page, 500);
      await renameActive(page, `Icon ${i + 1} Echo ${e}`);
      await deselect(page);
      await tool(page, 'move');
      await nudge(page, 34 * e, 0);
      await pasteEffectsFrom(page, 'Icon 1', `Icon ${i + 1} Echo ${e}`);
      await layerOpacity(page, e === 1 ? 40 : 18);
    }
  }
  await shot(page, '13e-icons');
  for (let i = 0; i < 3; i++) await cardCopy(page, i);
  await shot(page, '13f-card-copy');
  // A tilted sticker centred on the popular card's top edge.
  await selectLayer(page, 'Book 3');
  await newLayer(page, 'Sticker');
  const st = { x: CARD_X[1]! + CARD_W / 2, y: CARD_TOP };
  await shapeSetup(page, { mode: 'rectangle', fill: TANG, stroke: INK, width: 3, radius: 22 });
  await shapeAt(page, st.x, st.y, 224, 52);
  await blockText(page, { lines: ['MOST POPULAR'], font: 'DM Mono', weight: '500', size: 20, hex: INK, at: { x: st.x - 70, y: st.y - 10 }, align: 'left', safe: true, name: 'Sticker Text', tracking: 2 });
  await seat(page, 'Sticker Text', st.x, st.y);
  await selectLayer(page, 'Sticker');
  await selectLayer(page, 'Sticker Text', ['Shift']);
  await pressKey(page, 'Control+g');
  await renameActive(page, 'Popular Sticker');
  await rotateByHandle(page, { x: st.x + 112 + 20, y: st.y - 26 - 20 }, st, -4, '13g-sticker-rotating');
  await shot(page, '13-services');
  return { icon1: await contentBounds(page, 'Icon 1'), title1: await contentBounds(page, 'Title 1'), price1: await contentBounds(page, 'Price 1'), book1: await contentBounds(page, 'Book 1'), list1: await contentBounds(page, 'List 1') };
}

export const ICON = 132;

async function cardCopy(page: Page, i: number): Promise<void> {
  const c = CARDS[i]!;
  const x = CARD_X[i]! + 32;
  const T = CARD_TOP;
  await selectLayer(page, 'Icon 3');
  await blockText(page, { lines: [c.tier], font: 'DM Mono', weight: '500', size: 17, hex: i === 1 ? INK : TANG_DK, at: { x, y: T + 186 }, align: 'left', safe: true, name: `Tier ${i + 1}`, tracking: 3 });
  await placeLeft(page, `Tier ${i + 1}`, x, T + 188);
  await blockText(page, { lines: [c.title], font: 'Anton', size: 58, hex: INK, at: { x, y: T + 210 }, align: 'left', safe: true, name: `Title ${i + 1}`, tracking: 0 });
  await placeLeft(page, `Title ${i + 1}`, x, T + 236);
  await blockText(page, { lines: c.lines, font: 'Space Grotesk', weight: '400', size: 20, hex: INK, at: { x, y: T + 280 }, align: 'left', safe: true, name: `List ${i + 1}`, lineHeight: 1.45 });
  await placeLeft(page, `List ${i + 1}`, x, T + 328);
  await blockText(page, { lines: [c.price], font: 'Anton', size: 64, hex: INK, at: { x, y: T + 380 }, align: 'left', safe: true, name: `Price ${i + 1}`, tracking: 0 });
  await placeLeft(page, `Price ${i + 1}`, x, T + CARD_H - 40 - 26);
  const pr = (await contentBounds(page, `Price ${i + 1}`))!;
  await blockText(page, { lines: ['BOOK \u2192'], font: 'DM Mono', weight: '500', size: 18, hex: INK, at: { x: x + 240, y: T + 400 }, align: 'left', safe: true, name: `Book ${i + 1}`, tracking: 3 });
  const bk = (await contentBounds(page, `Book ${i + 1}`))!;
  // BOOK shares the price's baseline (the dollar sign's tail hangs below it).
  await selectLayer(page, `Book ${i + 1}`);
  await tool(page, 'move');
  await nudge(page, Math.round(CARD_X[i]! + CARD_W - 32 - bk.x1), Math.round(pr.y1 - DOLLAR_TAIL - bk.y1));
}

export const DOLLAR_TAIL = 6;

// ---------------------------------------------------------------------------
// 14. Footer: an ink slab, a halftone dot field, contact lines
// ---------------------------------------------------------------------------

export const FOOT_Y = 2100;

export async function s14(page: Page): Promise<unknown> {
  await selectLayer(page, 'Popular Sticker');
  await collapseGroup(page, 'Popular Sticker');
  await newLayer(page, 'Footer');
  await rectSelect(page, -20, FOOT_Y, DOC_W + 40, DOC_H - FOOT_Y + 20);
  await setFg(page, INK);
  await fill(page);
  await newLayer(page, 'Dot Field');
  // A radial ramp from the bottom-right corner: the halftone dots shrink away from it with no hard edge.
  await setGradient(page, 'radial', [{ pos: 0, hex: '#000000' }, { pos: 1, hex: '#FFFFFF' }]);
  await gradientDrag(page, { x: DOC_W, y: DOC_H }, { x: DOC_W - 980, y: DOC_H });
  await shot(page, '14a-dot-gradient');
  await filter(page, 'Halftone...', { 'Dot Size': 22, Angle: 45, Softness: 0.4 });
  await deselect(page);
  await effect(page, 'Color Overlay', {}, { label: 'Overlay color', hex: CHART.toLowerCase() });
  await closeEffects(page);
  await layerOpacity(page, 50);
  await shot(page, '14b-halftone');
  await blockText(page, { lines: ['SPOKE THEORY'], font: 'Syne', weight: '800', size: 44, hex: PAPER, at: { x: M, y: FOOT_Y + 70 }, align: 'left', safe: true, name: 'Footer Logo', tracking: 1 });
  await placeLeft(page, 'Footer Logo', M, FOOT_Y + 96);
  await blockText(page, { lines: ['418 ALDER ST, EASTSIDE', 'TUE\u2013SAT  8:00\u201318:00', 'HELLO@SPOKETHEORY.BIKE'], font: 'DM Mono', weight: '400', size: 18, hex: PAPER, at: { x: M, y: FOOT_Y + 140 }, align: 'left', safe: true, name: 'Footer Info', lineHeight: 1.7, tracking: 2 });
  await placeLeft(page, 'Footer Info', M, FOOT_Y + 190);
  // The tagline sits on a solid ink plate so the dots can't eat it.
  await selectLayer(page, 'Dot Field');
  await newLayer(page, 'Tag Plate');
  await shapeSetup(page, { mode: 'rectangle', fill: INK, stroke: null, radius: 0 });
  await shapeAt(page, DOC_W - M - 190, FOOT_Y + 96, 420, 112);
  await blockText(page, { lines: ['ROLL IN TRUE.'], font: 'Anton', size: 64, hex: CHART, at: { x: 1000, y: FOOT_Y + 70 }, align: 'left', safe: true, name: 'Footer Tag', tracking: 2 });
  await seat(page, 'Footer Tag', DOC_W - M - 190, FOOT_Y + 96);
  await shot(page, '14-footer');
  return { logo: await contentBounds(page, 'Footer Logo'), info: await contentBounds(page, 'Footer Info'), tag: await contentBounds(page, 'Footer Tag') };
}

// ---------------------------------------------------------------------------
// 15. Grain: Texture on an Overlay layer; undo four steps and redo them
// ---------------------------------------------------------------------------

export async function s15(page: Page): Promise<unknown> {
  await selectTop(page);
  await newLayer(page, 'Grain');
  const before = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await setFg(page, '#808080');
  await fill(page);
  await filter(page, 'Texture...', { Amount: 30, Size: 1.5 });
  await blendMode(page, 'overlay');
  await closeEffects(page);
  await layerOpacity(page, 40);
  const done = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '15a-grain');
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+z');
  const undone = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '15b-undone-x4');
  for (let i = 0; i < 4; i++) await pressKey(page, 'Control+Shift+z');
  const redone = { grain: await layerHash(page, 'Grain'), props: await layerProps(page, 'Grain') };
  await shot(page, '15-grain-redone');
  return { before, done, undone, redone };
}

/** Copy a layer's effects with the drawer's Copy effects button and paste them onto another layer. */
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

export async function finish(page: Page): Promise<void> {
  await deselect(page);
  await menu(page, 'View', 'Show Guides');
  await tool(page, 'move');
  await pressKey(page, 'Control+0');
  await shot(page, '99-final-editor');
  const out = process.env.ST_OUT_DIR ?? 'e2e/screenshots';
  await download(page, 'File', 'Quick Export PNG', `${out}/Bicycle Tune-up.png`);
  await download(page, 'File', 'Save Project', `${out}/Bicycle Tune-up.lopsy`);
  await menu(page, 'View', 'Show Guides');
}
