#!/usr/bin/env node
/**
 * Draws the sample sheets of the built-in media brushes in the editor.
 *
 *   node apps/lopsy-web/scripts/brush-sheets.mjs graphite-pencil
 *   node apps/lopsy-web/scripts/brush-sheets.mjs all --out some/folder
 *   node apps/lopsy-web/scripts/brush-sheets.mjs graphite-pencil --mouse
 *
 * A hand's strokes (`packages/brush-media/sheet`) go to the canvas as pointer
 * events, so the editor's own stroke code draws them: a pen's, with its
 * pressure and lean, for a brush a pen changes, or with --mouse a mouse's, whose
 * sheets go to the folder's mouse/. The clock the editor
 * reads is the strokes' own and chance is seeded: speed counts as it would,
 * nothing waits, and a sheet is the same picture every time.
 *
 * It starts its own dev server (BRUSH_SHEETS_PORT, else 5183) and stops it,
 * and needs the engine built once (`npm run wasm:build`). It draws on the
 * machine's GPU; LOPSY_GPU=software uses none.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { brushes, compose, sheetOf } from '../../../packages/brush-media/sheet/sheet.mjs';

const app = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.BRUSH_SHEETS_PORT ?? 5183);
const args = process.argv.slice(2);
const mouseAt = args.indexOf('--mouse');
const isMouse = mouseAt >= 0 && args.splice(mouseAt, 1).length > 0;
const outAt = args.indexOf('--out');
const folder = resolve(outAt >= 0 ? args.splice(outAt, 2)[1] : join(app, 'test-results/brush-sheets'));
const out = isMouse ? join(folder, 'mouse') : folder;
const chosen = args.includes('all') ? brushes() : args;
if (chosen.length === 0) {
  console.error(`Say which brush, or "all": ${brushes().join(', ')}`);
  process.exit(1);
}

/** In the page, before its own scripts. */
function takeTheClock() {
  const real = performance.now.bind(performance);
  let [offset, held] = [0, null];
  performance.now = () => held ?? real() + offset;
  let state = 1;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // The engine turns a texture by the layer's id.
  let ids = 0;
  crypto.randomUUID = () => `00000000-0000-4000-8000-${String(ids++).padStart(12, '0')}`;
  window.__sheetClock = {
    hold(time) { held = time; },
    // Never back: what the page timed before would be in the future.
    letGo() { offset = Math.max(offset, held - real()); held = null; },
    seed(value) { state = value >>> 0; },
  };
}

/** In the page: draw `strokes`, the first of which is number `first`. */
function drawStrokes({ strokes, first, start: begun, side, isMouse }) {
  const canvas = document.querySelector('[data-testid="canvas-container"]');
  const rect = canvas.getBoundingClientRect();
  const { document: doc, viewport } = window.__editorStore.getState();
  const store = window.__toolSettingsStore;
  const own = store.getState().presets.find((p) => p.id === store.getState().activePresetId);
  const place = ([x, y]) => ({
    clientX: rect.left + rect.width / 2 + (x - doc.width / 2) * viewport.zoom + viewport.panX,
    clientY: rect.top + rect.height / 2 + (y - doc.height / 2) * viewport.zoom + viewport.panY,
  });
  const isPen = own.pen !== undefined && !isMouse;
  const hasSide = isPen && (own.pen?.flatSize ?? 100) > 100;
  const send = (type, point, buttons) => {
    const [, , , pressure, altitudeAngle, azimuthAngle] = point;
    const event = new PointerEvent(type, {
      ...place(point), bubbles: true, cancelable: true, pointerId: 1, isPrimary: true,
      button: type === 'pointermove' ? -1 : 0, buttons,
      ...(isPen ? { pointerType: 'pen', pressure, altitudeAngle, azimuthAngle } : { pointerType: 'mouse' }),
    });
    Object.defineProperty(event, 'timeStamp', { value: performance.now() });
    canvas.dispatchEvent(event);
  };
  let start = begun;
  strokes.forEach((stroke, i) => {
    const { color, points } = stroke;
    const [r, g, b] = color;
    store.getState().setForegroundColor({ r, g, b, a: 1 });
    // For a brush that a lean does not widen: who wants the side of a pencil
    // takes a larger one, and fainter, as the same graphite over a wider mark is.
    // With a mouse a person only takes a larger one.
    const wider = stroke.isOnSide && !hasSide ? side : 1;
    store.getState().setBrushSetting('size', Math.max(1, own.size * stroke.size * wider));
    store.getState().setBrushSetting('opacity', own.opacity / (isMouse ? 1 : Math.sqrt(wider)));
    start += stroke.rest;
    window.__sheetClock.seed(first + i + 1);
    window.__sheetClock.hold(start);
    send('pointerdown', points[0], 1);
    for (const point of points.slice(1)) {
      window.__sheetClock.hold(start + point[2]);
      send('pointermove', point, 1);
    }
    send('pointerup', points[points.length - 1], 0);
    start += points[points.length - 1][2];
  });
  window.__sheetClock.letGo();
  return start;
}

/** In the page: the painted layer as straight RGBA in a document's size, base64. */
async function readLayer() {
  const { document: doc } = window.__editorStore.getState();
  const layer = doc.layers.find((l) => l.id === doc.activeLayerId);
  const read = await window.__readLayerPixels(layer.id);
  const all = new Uint8Array(doc.width * doc.height * 4);
  for (let y = 0; y < read.height; y++) {
    for (let x = 0; x < read.width; x++) {
      const [dx, dy] = [x + layer.x, y + layer.y];
      if (dx < 0 || dy < 0 || dx >= doc.width || dy >= doc.height) continue;
      for (let k = 0; k < 4; k++) all[(dy * doc.width + dx) * 4 + k] = read.pixels[(y * read.width + x) * 4 + k];
    }
  }
  let text = '';
  for (let i = 0; i < all.length; i += 0x8000) text += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(text);
}

async function draw(browser, brush) {
  const sheet = sheetOf(brush);
  // Room for the page at 100 %, so that a pointer's place is a pixel's.
  const context = await browser.newContext({ viewport: { width: sheet.width + 700, height: sheet.height + 300 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error(`  page: ${error.message}`));
  await page.addInitScript(takeTheClock);
  await page.goto(`http://localhost:${port}/`);
  await page.waitForFunction(() => window.__editorStore && window.__toolSettingsStore);
  await page.evaluate(([w, h]) => window.__editorStore.getState().createDocument(w, h, true), [sheet.width, sheet.height]);
  const id = `builtin-${brush}`;
  // The editor fetches them when the Brushes dialog is first opened.
  await page.evaluate(async () => (await import('/src/tools/brush/builtin-brushes.ts')).loadMediaBrushes());
  await page.waitForFunction((id) => window.__toolSettingsStore.getState().presets.some((p) => p.id === id), id, { timeout: 30_000 })
    .catch(() => { throw new Error(`The editor has no brush ${id}: is there a src/tools/brush/media/${brush}.ts, and do its pictures exist?`); });
  await page.evaluate((id) => {
    window.__uiStore.getState().setActiveTool('brush');
    window.__toolSettingsStore.getState().setActivePreset(id);
    window.__editorStore.getState().setZoom(1);
  }, id);
  await page.waitForTimeout(500);
  const BATCH = 12;
  let start = 1e7;
  for (let first = 0; first < sheet.strokes.length; first += BATCH) {
    start = await page.evaluate(drawStrokes, { strokes: sheet.strokes.slice(first, first + BATCH), first, start, side: sheet.side, isMouse });
    // A frame, in which the editor puts the texture and tip it is told of on the GPU.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__editorStore.getState().pushHistory('Sheet'));
  const layer = Buffer.from(await page.evaluate(readLayer), 'base64');
  await context.close();
  return compose(sheet, layer);
}

const server = spawn('pnpm', ['exec', 'vite', '--port', String(port), '--strictPort'], { cwd: app, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
const stop = () => { try { process.kill(-server.pid); } catch { /* it has gone */ } };
process.on('exit', stop);
process.on('SIGINT', () => process.exit(130));
await new Promise((ready, failed) => {
  let said = '';
  const hear = (data) => { said += data; if (said.includes('ready in')) ready(); };
  server.stdout.on('data', hear);
  server.stderr.on('data', hear);
  server.on('exit', () => failed(new Error(`The dev server did not start:\n${said}`)));
});

const isHardware = process.env.LOPSY_GPU !== 'software';
const browser = await chromium.launch(isHardware
  ? { channel: 'chromium', args: ['--ignore-gpu-blocklist', '--enable-gpu'] }
  : { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
mkdirSync(out, { recursive: true });
let failures = 0;
for (const brush of chosen) {
  const started = performance.now();
  try {
    const file = join(out, `${brush}.png`);
    writeFileSync(file, await draw(browser, brush));
    console.log(`${file}  ${((performance.now() - started) / 1000).toFixed(1)} s`);
  } catch (error) {
    failures += 1;
    console.error(`${brush}: ${error.message}`);
  }
}
await browser.close();
process.exit(failures > 0 ? 1 : 0);
