/**
 * The editor as a hand for scripts: strokes go to its canvas as pointer events,
 * so its own stroke code and engine draw them, and the painted layer is read
 * back. The clock the editor reads is the strokes' own and chance is seeded.
 *
 * `brush-sheets.mjs` and `preset-strokes.mjs` draw with it.
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const app = fileURLToPath(new URL('..', import.meta.url));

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

/** The dev server and a browser, on the machine's GPU unless LOPSY_GPU=software. The server ends with the process. */
export async function openEditor(port) {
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
  return { browser, url: `http://localhost:${port}/` };
}

/** A page with the editor on a transparent document and every built-in preset loaded. */
export async function openDocument({ browser, url }, width, height) {
  // Room for the document at 100 %, so that a pointer's place is a pixel's.
  const context = await browser.newContext({ viewport: { width: width + 700, height: height + 300 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error(`  page: ${error.message}`));
  await page.addInitScript(takeTheClock);
  await page.goto(url);
  await page.waitForFunction(() => window.__editorStore && window.__toolSettingsStore);
  await page.evaluate(([w, h]) => window.__editorStore.getState().createDocument(w, h, true), [width, height]);
  // The editor fetches them when the Brushes dialog is first opened.
  await page.evaluate(async () => (await import('/src/tools/brush/builtin-brushes.ts')).loadMediaBrushes());
  return page;
}

export async function choosePreset(page, id) {
  await page.evaluate((id) => {
    window.__uiStore.getState().setActiveTool('brush');
    window.__toolSettingsStore.getState().setActivePreset(id);
    window.__editorStore.getState().setZoom(1);
  }, id);
  await page.waitForTimeout(500);
}

/** The painted layer once `strokes` are on it: straight RGBA, the document's size. */
export async function paint(page, strokes, { side = 1, isMouse = false } = {}) {
  const BATCH = 12;
  let start = 1e7;
  for (let first = 0; first < strokes.length; first += BATCH) {
    start = await page.evaluate(drawStrokes, { strokes: strokes.slice(first, first + BATCH), first, start, side, isMouse });
    // A frame, in which the editor puts the texture and tip it is told of on the GPU.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__editorStore.getState().pushHistory('Strokes'));
  return Buffer.from(await page.evaluate(readLayer), 'base64');
}
