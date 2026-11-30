import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from './test';
import { HOLD_WORKING_IMAGE, harnessSteps, imageStats, jpegSize, openGeneratedImage, openHarness, waitForPreview, waitForReady } from './harness';
import { isHardwareGpu, suiteRenderer } from './gpu-args';
import { framesPass, holdPictures, isScreenCurrent, renderCount, screenRenders, shown } from './screen-pictures';

/**
 * Lens corrections (the Edit panel's Lens section; `src/engine/lens.ts`,
 * `develop-engine.ts` `applyAngle`): the photo's layer is resampled once,
 * before anything is composited, through the engine's lens pass, which
 * straightens it too. A photo whose file carries lens data opens with it
 * in use; Distortion, Vignetting and Color fringes work on any photo; with
 * nothing in use the layer is made as it was before lens corrections
 * existed.
 *
 * The real-file tests open the Leica Q2 DNG (its OpcodeList3 is one
 * WarpRectilinear with a plane each for R, G and B) from
 * LOPSY_DNG_CAMERA_SAMPLES and skip without it. The Q2 is 8368 pixels
 * wide, more than SwiftShader's textures (8192): the suite's GPU holds it
 * below its own size, as edit-oversize.spec.ts says, so the detail's
 * comparison with a whole render of it runs only on a GPU that holds it.
 *
 * The RAF tests open two RAFs from LOPSY_RAF_SAMPLES (their lens data is
 * radial curves, the camera's tables) and skip without it: DSCF8078.RAF,
 * from a body with a 23 mm prime, whose file corrects distortion, colour
 * fringes and light fall-off, and DSCF6952.RAF, from a fixed-lens body,
 * which corrects fringes and fall-off only. The prime's 7728 pixels fit
 * SwiftShader's textures, so its detail is compared with a whole render on
 * any GPU. That the switch turned off renders a RAF exactly as before RAFs
 * had lens corrections is raw-parity.spec.ts's (its lens-off records).
 *
 * The gain-map test opens a DNG whose lens data includes a gain map (lens
 * shading, as phones and drones write it) from LOPSY_DNG_LENS_SAMPLES and
 * skips without it: it reads the folder for DNG files and takes the first
 * whose Lens note says it corrects light fall-off.
 *
 * Renders are compared exactly by a hash of the screen engine's read
 * (`readRendered`, as raw-parity.spec.ts and edit-dng.spec.ts do); tiled
 * exports and the detail as export-tiles.spec.ts and edit-detail.spec.ts
 * compare them.
 *
 * The last test measures, on the machine's GPU only (PHOTONAMOUS_GPU=hardware,
 * as edit-speed.spec.ts), what a lens resample costs.
 */

const dir = process.env.LOPSY_DNG_CAMERA_SAMPLES;
const q2 = dir && existsSync(join(dir, 'Leica-Q2.dng')) ? join(dir, 'Leica-Q2.dng') : null;
const Q2_SKIP = 'Set LOPSY_DNG_CAMERA_SAMPLES to the folder with Leica-Q2.dng to run this test';
const Q2_OWN = { width: 8368, height: 5584 };
const Q2_NOTE = 'Corrects distortion and colour fringes.';
const NO_LENS_NOTE = 'This photo carries no lens data.';

type RecipePatch = Record<string, unknown>;

/**
 * The query that keeps an opened photo on its working image (harness.ts
 * `HOLD_WORKING_IMAGE`): the Edit view would otherwise swap in the full
 * size by itself a moment after the photo is ready, and a render compared
 * across steps would change size, or pixels, between them.
 */
const HELD = `?${HOLD_WORKING_IMAGE}`;

// ---- the page ----------------------------------------------------------------

interface ScreenHook {
  readRendered: () => Promise<{ kind: string; width: number; height: number; pixels: Float32Array } | null>;
  textureLimit: () => number;
  documentSize: () => { width: number; height: number };
  isSettled: () => boolean;
  setView: (ownZoom: number, panX: number, panY: number) => void;
}

async function openFile(page: Page, file: { name: string; mimeType: string; buffer: Buffer } | string, query = ''): Promise<void> {
  await page.goto(`/edit-harness.html${query}`);
  await expect(page.getByTestId('harness-file')).toBeAttached();
  await page.getByTestId('harness-file').setInputFiles(file);
  await waitForReady(page, 240_000);
}

function edits(page: Page) {
  return page.getByRole('complementary', { name: 'Edits' });
}

/** Opens one section of the Edit panel (one is open at a time). */
async function openSection(page: Page, title: string): Promise<void> {
  const button = edits(page).getByRole('button', { name: title, exact: true });
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
}

function lensSwitch(page: Page) {
  return edits(page).getByRole('checkbox', { name: 'Use the photo’s lens data' });
}

async function setValue(page: Page, label: string, value: string): Promise<void> {
  const readout = edits(page).getByLabel(`${label} value`, { exact: true }).first();
  await readout.fill(value);
  await readout.press('Enter');
}

/** A hash of the exact render (the screen engine's read, linear floats before the output step) and its size. */
async function renderHash(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const read = await hook?.readRendered();
    if (!read || read.kind !== 'linear-f32') throw new Error('no linear render to read');
    const words = new Uint32Array(read.pixels.buffer, read.pixels.byteOffset, read.pixels.length);
    let h = 0x811c9dc5;
    let k = 0x9747b28c;
    for (let i = 0; i < words.length; i++) {
      const w = words[i] ?? 0;
      h = Math.imul(h ^ w, 0x01000193) ^ (h >>> 15);
      k = Math.imul(k ^ (w >>> 7), 0x85ebca6b) + i;
    }
    return `${read.width}x${read.height}:${(h >>> 0).toString(16)}${(k >>> 0).toString(16)}`;
  });
}

/** The render once it is no longer `previous` (an edit reaches the engine on the Edit view's next effect). */
async function changedHash(page: Page, previous: string): Promise<string> {
  await expect.poll(() => renderHash(page), { timeout: 60_000 }).not.toBe(previous);
  return settledHash(page);
}

/** Reads until two reads agree. */
async function settledHash(page: Page): Promise<string> {
  let last = await renderHash(page);
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(150);
    const next = await renderHash(page);
    if (next === last) return next;
    last = next;
  }
  throw new Error(`the render did not settle (${last})`);
}

async function expectHash(page: Page, expected: string): Promise<void> {
  await expect.poll(() => renderHash(page), { timeout: 60_000 }).toBe(expected);
}

/** Keeps the current render in the page, under `name`, to compare a later one with. */
async function keepRender(page: Page, name: string): Promise<{ width: number; height: number }> {
  return page.evaluate(async (name) => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const read = await hook?.readRendered();
    if (!read || read.kind !== 'linear-f32') throw new Error('no linear render to read');
    const kept = ((window as unknown as { __lensKept?: Record<string, unknown> }).__lensKept ??= {});
    kept[name] = { width: read.width, height: read.height, pixels: read.pixels.slice() };
    return { width: read.width, height: read.height };
  }, name);
}

/**
 * The current render against the kept one moved as `move` says: 'rotate'
 * (a quarter turn clockwise), 'flip' (mirrored) or 'none'. Answers the
 * largest and the mean difference of R, G and B, in linear values.
 */
async function differenceFromMoved(page: Page, name: string, move: 'rotate' | 'flip' | 'none'): Promise<{ max: number; mean: number; size: string }> {
  return page.evaluate(
    async ({ name, move }) => {
      const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
      const read = await hook?.readRendered();
      const kept = (window as unknown as { __lensKept?: Record<string, { width: number; height: number; pixels: Float32Array }> }).__lensKept?.[name];
      if (!read || !kept) throw new Error('nothing to compare');
      const w = read.width;
      const h = read.height;
      const expectW = move === 'rotate' ? kept.height : kept.width;
      const expectH = move === 'rotate' ? kept.width : kept.height;
      if (w !== expectW || h !== expectH) return { max: Number.POSITIVE_INFINITY, mean: Number.POSITIVE_INFINITY, size: `${w}x${h}` };
      let max = 0;
      let sum = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          // A quarter turn clockwise: the new (x, y) is the old (y, H − 1 − x); a mirror: (W − 1 − x, y).
          const sx = move === 'rotate' ? y : move === 'flip' ? kept.width - 1 - x : x;
          const sy = move === 'rotate' ? kept.height - 1 - x : y;
          for (let c = 0; c < 3; c++) {
            const d = Math.abs((read.pixels[(y * w + x) * 4 + c] ?? 0) - (kept.pixels[(sy * kept.width + sx) * 4 + c] ?? 0));
            sum += d;
            if (d > max) max = d;
          }
        }
      }
      return { max, mean: sum / (w * h * 3), size: `${w}x${h}` };
    },
    { name, move },
  );
}

/** How many of the pixels in each 8 × 8 corner of the render are exactly black: the picture's edge showing. */
async function blackCorners(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const read = await hook?.readRendered();
    if (!read) throw new Error('no render');
    const { width: w, height: h, pixels } = read;
    const corner = (x0: number, y0: number) => {
      let n = 0;
      for (let y = y0; y < y0 + 8; y++) {
        for (let x = x0; x < x0 + 8; x++) {
          const p = (y * w + x) * 4;
          if ((pixels[p] ?? 0) === 0 && (pixels[p + 1] ?? 0) === 0 && (pixels[p + 2] ?? 0) === 0) n++;
        }
      }
      return n;
    };
    return [corner(0, 0), corner(w - 8, 0), corner(0, h - 8), corner(w - 8, h - 8)];
  });
}

/** The open version's recipe changed by `patch` (deep-merged in the page), as one step. */
async function step(page: Page, patch: RecipePatch): Promise<void> {
  await page.evaluate((patch) => {
    const merge = (a: unknown, b: unknown): unknown => {
      if (typeof a !== 'object' || a === null || Array.isArray(a) || typeof b !== 'object' || b === null || Array.isArray(b)) return b;
      const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
      for (const [k, v] of Object.entries(b as Record<string, unknown>)) out[k] = merge(out[k], v);
      return out;
    };
    const w = window as unknown as { __photosHarness?: { recipe: unknown }; __photosHarnessStep?: (recipe: unknown) => void };
    w.__photosHarnessStep?.(merge(w.__photosHarness?.recipe, patch));
  }, patch);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForTimeout(300);
}

/** The open photo through the export renderer (the app's export path), with the recipe changed by `patch`, as bytes. */
async function exportBytes(page: Page, settings: Record<string, unknown>, patch: RecipePatch): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ settings, patch }) => {
      const merge = (a: unknown, b: unknown): unknown => {
        if (typeof a !== 'object' || a === null || Array.isArray(a) || typeof b !== 'object' || b === null || Array.isArray(b)) return b;
        const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
        for (const [k, v] of Object.entries(b as Record<string, unknown>)) out[k] = merge(out[k], v);
        return out;
      };
      const w = window as unknown as {
        __photosHarness?: { recipe: unknown };
        __photosHarnessExport?: (settings: Record<string, unknown>, recipe?: unknown) => Promise<Blob>;
      };
      const run = w.__photosHarnessExport;
      if (!run) throw new Error('no export hook');
      const blob = await run(settings, merge(w.__photosHarness?.recipe, patch));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    },
    { settings, patch },
  );
  return Buffer.from(base64, 'base64');
}

interface TilePlan {
  columns: number;
  rows: number;
  apron: number;
  tiles: readonly { kept: { x: number; y: number; width: number; height: number } }[];
}

async function tileRun(page: Page): Promise<{ plan: TilePlan | null; finished: boolean }> {
  return page.evaluate(() => {
    const t = (window as unknown as { __photonamousTiles?: { plan: TilePlan | null; finished: boolean } }).__photonamousTiles;
    return { plan: t?.plan ?? null, finished: t?.finished ?? false };
  });
}

// ---- the screen's pictures (screen-pictures.ts, as edit-slow-picture.spec.ts) --------------

/** The engine's lens resamples of the photo's layer so far (render-counts.ts); null on a build that does not count them. */
const lensResamples = (page: Page): Promise<number | null> => renderCount(page, 'lensResamples');

/** The slider named `name` in `section`, scrolled into view, and a point on its track at a share of its width. */
async function sliderTrack(page: Page, section: string, name: string): Promise<{ at: (share: number) => { x: number; y: number }; slider: ReturnType<typeof edits> }> {
  await openSection(page, section);
  const slider = edits(page).getByRole('slider', { name, exact: true });
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  if (!box) throw new Error(`no ${name} slider`);
  return { at: (share) => ({ x: box.x + box.width * share, y: box.y + box.height / 2 }), slider };
}

// ---- comparing files (as export-tiles.spec.ts does) ----------------------------

interface Decoded {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly data: Uint16Array;
}

/** A PNG's pixels (8 or 16 bits, RGB or RGBA): the files the app wrote. */
function decodePng(bytes: Buffer): Decoded {
  let at = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colorType = 0;
  const idat: Buffer[] = [];
  while (at + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.subarray(at + 4, at + 8).toString('latin1');
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8] ?? 0;
      colorType = data[9] ?? 0;
    } else if (type === 'IDAT') idat.push(data);
    at += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3;
  const bytesPer = depth / 8;
  const bpp = channels * bytesPer;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const out = new Uint16Array(width * height * channels);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(stride);
    const filter = raw[y * (stride + 1)] ?? 0;
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x] ?? 0;
      const a = x >= bpp ? (row[x - bpp] ?? 0) : 0;
      const b = prev[x] ?? 0;
      const c = x >= bpp ? (prev[x - bpp] ?? 0) : 0;
      let value = v;
      if (filter === 1) value = v + a;
      else if (filter === 2) value = v + b;
      else if (filter === 3) value = v + ((a + b) >> 1);
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      row[x] = value & 0xff;
    }
    for (let i = 0; i < width * channels; i++) out[y * width * channels + i] = bytesPer === 2 ? row.readUInt16BE(i * 2) : (row[i] ?? 0);
    prev = row;
  }
  return { width, height, channels, data: out };
}

interface Difference {
  readonly max: number;
  readonly mean: number;
  readonly seamMax: number;
  readonly elsewhereMax: number;
  readonly seamRate: number;
  readonly elsewhereRate: number;
}

/** Two pictures' difference, along the tiles' kept edges (within 2 pixels) and elsewhere. */
function difference(a: Decoded, b: Decoded, plan: TilePlan | null): Difference {
  expect([a.width, a.height], 'the two files are the same size').toEqual([b.width, b.height]);
  const edgesX = new Set<number>();
  const edgesY = new Set<number>();
  for (const { kept } of plan?.tiles ?? []) {
    if (kept.x > 0) edgesX.add(kept.x);
    if (kept.y > 0) edgesY.add(kept.y);
  }
  const nearEdge = (v: number, edges: Set<number>) => [...edges].some((e) => Math.abs(v + 0.5 - e) <= 2);
  let max = 0;
  let sum = 0;
  let seamMax = 0;
  let elsewhereMax = 0;
  let seamValues = 0;
  let seamDiffering = 0;
  let elsewhereValues = 0;
  let elsewhereDiffering = 0;
  for (let y = 0; y < a.height; y++) {
    const isEdgeRow = nearEdge(y, edgesY);
    for (let x = 0; x < a.width; x++) {
      const isSeam = isEdgeRow || nearEdge(x, edgesX);
      for (let ch = 0; ch < 3; ch++) {
        const i = (y * a.width + x) * a.channels + ch;
        const d = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
        sum += d;
        if (isSeam) seamValues++;
        else elsewhereValues++;
        if (d === 0) continue;
        max = Math.max(max, d);
        if (isSeam) {
          seamDiffering++;
          seamMax = Math.max(seamMax, d);
        } else {
          elsewhereDiffering++;
          elsewhereMax = Math.max(elsewhereMax, d);
        }
      }
    }
  }
  return {
    max,
    mean: sum / (a.width * a.height * 3),
    seamMax,
    elsewhereMax,
    seamRate: seamValues === 0 ? 0 : seamDiffering / seamValues,
    elsewhereRate: elsewhereValues === 0 ? 0 : elsewhereDiffering / elsewhereValues,
  };
}

/**
 * SwiftShader's leaks in 16 bits, as export-tiles.spec.ts measured them
 * (its SIXTEEN). The lens pass reads its texels by `textureLoad` at
 * positions computed in the whole picture's pixels, so it adds none of its
 * own, straightened or not: a tile of it is the whole's. On the machine's
 * GPU the files must be the same bytes.
 */
const SIXTEEN = { max: 2048, mean: 0.1, seam: 32 };

/**
 * `isRawLens`: a lens resample of a RAW photo's linear data, at its own
 * size. On SwiftShader its tiles differ from the whole by the GPU's
 * rounding at a few per cent of the values, and more often within the two
 * pixels of a tile's edge than elsewhere (a RAF's corner, 1 × 2 tiles:
 * 11.8 % there against 4.2 % elsewhere, at most 6 of 65535 there against
 * 48 elsewhere; the same with only a manual slider and the file's lens
 * off), while on the machine's GPU, WebGPU and WebGL, every such file is
 * the whole's bytes (measured 2026-11-30). So there the share along the
 * edges is not held to the share elsewhere; how large the differences
 * along the edges are still is, and the machine's GPU's bytes.
 */
function expectNearlyWhole(name: string, whole: Buffer, tiled: Buffer, plan: TilePlan | null, isRawLens = false): void {
  if (whole.equals(tiled)) {
    console.log(`${name}: the same bytes`);
    return;
  }
  if (isHardwareGpu) expect.soft(false, `${name}: on the machine's GPU the tiles are the whole's bytes`).toBe(true);
  const d = difference(decodePng(whole), decodePng(tiled), plan);
  console.log(`${name}: ${JSON.stringify(d)}`);
  expect.soft(d.max, `${name}: the largest difference`).toBeLessThanOrEqual(SIXTEEN.max);
  expect.soft(d.mean, `${name}: the mean difference`).toBeLessThan(SIXTEEN.mean);
  expect.soft(d.seamMax, `${name}: along the tiles' edges, against elsewhere`).toBeLessThanOrEqual(Math.max(d.elsewhereMax, 1) + SIXTEEN.seam);
  if (!isRawLens) expect.soft(d.seamRate, `${name}: the share that differs along the tiles' edges`).toBeLessThanOrEqual(2 * d.elsewhereRate + 0.001);
}

const PNG16 = { format: 'png', pngDepth: 16, maxLongEdge: null, metadata: 'none', quality: 1 };

/** The open file exported whole (no override) and in tiles (`?texture-limit=`), each format, the same edit. */
async function exportWholeAndTiled(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer } | string,
  limit: number,
  patch: RecipePatch,
): Promise<{ whole: Buffer; tiled: Buffer; plan: TilePlan | null }> {
  await openFile(page, file, HELD);
  const whole = await exportBytes(page, PNG16, patch);
  await openFile(page, file, `?texture-limit=${limit}&${HOLD_WORKING_IMAGE}`);
  const tiled = await exportBytes(page, PNG16, patch);
  const run = await tileRun(page);
  expect(run.finished, 'the export was made in tiles').toBe(true);
  console.log(`tiles on ${suiteRenderer}: ${run.plan?.columns} × ${run.plan?.rows}, apron ${run.plan?.apron}`);
  expect(run.plan?.tiles.length ?? 0).toBeGreaterThan(1);
  return { whole, tiled, plan: run.plan };
}

/** A picture with hard edges, lines and text, for a resample to show on (as the tile specs draw). */
async function picture(page: Page, width: number, height: number): Promise<Buffer> {
  await page.goto('/edit-harness.html');
  const bytes = await page.evaluate(
    async ({ width, height }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      const g = ctx.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, '#1b2a3f');
      g.addColorStop(0.5, '#8a6a4a');
      g.addColorStop(1, '#e8e0c8');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
      let seed = 777;
      const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      for (let i = 0; i < 400; i++) {
        ctx.fillStyle = `hsl(${Math.floor(random() * 360)} ${40 + Math.floor(random() * 50)}% ${15 + Math.floor(random() * 70)}%)`;
        ctx.fillRect(random() * width, random() * height, 6 + random() * width * 0.05, 6 + random() * height * 0.05);
      }
      ctx.strokeStyle = '#ffffff';
      for (let x = 0; x < width; x += width / 16) {
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      ctx.font = `${Math.round(height / 24)}px sans-serif`;
      ctx.fillStyle = '#101010';
      for (let y = 0; y < height; y += height / 10) ctx.fillText('Photonamous lens 0123456789', width * 0.04, y + height / 16);
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { width, height },
  );
  return Buffer.from(bytes);
}

/** Every manual correction at once. */
const MANUAL: RecipePatch = { lens: { distortion: 40, vignetting: -30, fringes: 60 } };

// ---- an ordinary photo -----------------------------------------------------------

test.describe('lens corrections on a photo without lens data', () => {
  test.setTimeout(5 * 60_000);

  test('the switch is unavailable and says why; a manual slider changes the render, and at 0 it is the render from before', async ({ page }) => {
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 900, 600);
    await waitForReady(page);
    const before = await settledHash(page);

    await openSection(page, 'Lens');
    const toggle = lensSwitch(page);
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveAttribute('aria-disabled', 'true');
    await expect(toggle).toHaveAccessibleDescription(NO_LENS_NOTE);
    await expect(edits(page).getByText(NO_LENS_NOTE, { exact: true })).toBeVisible();
    // A press changes nothing: no step, the same render.
    await toggle.click({ force: true });
    await expect(toggle).not.toBeChecked();
    expect(await harnessSteps(page)).toEqual([]);
    await expectHash(page, before);

    for (const [label, value] of [
      ['Distortion', '35'],
      ['Vignetting', '-40'],
      ['Color fringes', '70'],
    ] as const) {
      await setValue(page, label, value);
      await changedHash(page, before);
      await setValue(page, label, '0');
      await expectHash(page, before);
    }
    expect(await harnessSteps(page)).toEqual(['Distortion +35', 'Distortion 0', 'Lens vignetting −40', 'Lens vignetting 0', 'Color fringes +70', 'Color fringes 0']);
    // With everything back at 0 the section is not in use, and the render is the one from before it was touched.
    await expect(edits(page).getByRole('region', { name: 'Lens', exact: true })).toHaveAttribute('data-in-use', 'false');
    await expectHash(page, before);
  });

  test('a lens correction with Straighten, Rotate and Flip, and back to none, leaves the render as it was', async ({ page }) => {
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 900, 600);
    await waitForReady(page);
    const before = await settledHash(page);
    await openSection(page, 'Lens');
    await setValue(page, 'Distortion', '50');
    const corrected = await changedHash(page, before);
    await openSection(page, 'Straighten');
    await setValue(page, 'Angle', '6');
    const turned = await changedHash(page, corrected);
    expect((await blackCorners(page)).every((n) => n < 32), 'the straightened crop stays inside the picture').toBe(true);
    await page.getByRole('button', { name: 'Rotate right' }).click();
    await changedHash(page, turned);
    await page.getByRole('button', { name: 'Flip', exact: true }).click();
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    await expectHash(page, turned);
    await setValue(page, 'Angle', '0');
    await expectHash(page, corrected);
    await openSection(page, 'Lens');
    await setValue(page, 'Distortion', '0');
    await expectHash(page, before);
  });

  test('while the GPU is busy a lens slider’s steps wait: one resample for the last of them, and a read brings the layer up to date first', async ({ page }) => {
    // As edit-slow-picture.spec.ts: the development handle holds the GPU, so the test needs no timing.
    await openHarness(page, { fullSize: 'held' });
    await openGeneratedImage(page, 3000, 2000);
    await waitForReady(page);
    await openSection(page, 'Lens');
    await setValue(page, 'Distortion', '10');
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const track = await sliderTrack(page, 'Lens', 'Distortion');
    let at = 0.55;
    const step = async () => {
      at += 0.03;
      const to = track.at(at);
      await page.mouse.move(to.x, to.y);
      return edits(page).getByLabel('Distortion value', { exact: true }).inputValue();
    };
    const pressed = track.at(at);
    await page.mouse.move(pressed.x, pressed.y);
    await page.mouse.down();
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const resamples = (await lensResamples(page)) ?? 0;
    const renders = await screenRenders(page);
    await holdPictures(page, true);

    // The first step is drawn, its resample with it; the GPU then never finishes that picture.
    const values = [await step()];
    await expect.poll(() => screenRenders(page)).toBe(renders + 1);
    expect(await lensResamples(page)).toBe(resamples + 1);
    // Five more: the slider shows each, and none is resampled or drawn while the GPU is busy.
    for (let i = 0; i < 5; i++) values.push(await step());
    expect(new Set(values).size, `the slider moved with every step: ${values.join(', ')}`).toBe(values.length);
    await framesPass(page);
    expect(await screenRenders(page)).toBe(renders + 1);
    expect(await lensResamples(page), 'no resample waits behind the picture in flight').toBe(resamples + 1);
    expect(await isScreenCurrent(page)).toBe(false);

    // A read that needs the picture now brings the layer up to the last value first: one resample.
    const read = await renderHash(page);
    expect(await lensResamples(page)).toBe(resamples + 2);

    // The GPU is done: the last value is on the screen, and nothing more is resampled for it.
    await holdPictures(page, false);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await framesPass(page);
    expect(await lensResamples(page)).toBe(resamples + 2);
    await page.mouse.up();
    await expect.poll(() => harnessSteps(page)).toEqual(['Distortion +10', `Distortion ${values.at(-1) ?? ''}`]);
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    const dragged = await shown(page);
    expect(await renderHash(page), 'the read was of the last value').toBe(read);
    // The same value typed afresh, with nothing held, is the same picture on the screen.
    await setValue(page, 'Distortion', '0');
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    await setValue(page, 'Distortion', (values.at(-1) ?? '').replace('+', ''));
    await expect.poll(() => isScreenCurrent(page)).toBe(true);
    expect((await shown(page)).equals(dragged), 'the screen showed the last value’s picture').toBe(true);
  });

  test('tiled exports with a manual correction, and with Straighten too, are the whole photo’s', async ({ page }) => {
    const file = { name: 'lens.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1800, 1200) };
    const corrected = await exportWholeAndTiled(page, file, 1024, MANUAL);
    expectNearlyWhole('manual lens, 16-bit PNG', corrected.whole, corrected.tiled, corrected.plan);
    const straightened = await exportWholeAndTiled(page, file, 1024, { ...MANUAL, framing: { angle: 7 } });
    expectNearlyWhole('manual lens and Straighten, 16-bit PNG', straightened.whole, straightened.tiled, straightened.plan);
  });

  test('the detail at 100 % with a manual correction is the whole render', async ({ page }) => {
    const file = { name: 'lens.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 2600, 1700) };
    const { whole, tiled } = await compareDetail(page, file, 2048, MANUAL);
    expectDetailNearlyWhole('manual lens', whole, tiled);
  });
});

// ---- the detail (as edit-detail.spec.ts) -------------------------------------------

interface Shot {
  readonly width: number;
  readonly height: number;
  readonly data: Buffer;
}

function decodeShot(bytes: Buffer): Shot {
  const png = decodePng(bytes);
  const out = Buffer.alloc(png.width * png.height * 4);
  for (let i = 0; i < png.width * png.height; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = c < png.channels ? (png.data[i * png.channels + c] ?? 0) : 255;
  return { width: png.width, height: png.height, data: out };
}

async function canvasShot(page: Page): Promise<Shot> {
  return decodeShot(await page.getByTestId('edit-view').locator('canvas').first().screenshot({ animations: 'disabled' }));
}

async function setViewWhenFull(page: Page, ownZoom: number, panX: number, panY: number): Promise<void> {
  const set = () =>
    page.evaluate(({ ownZoom, panX, panY }) => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.setView(ownZoom, panX, panY), {
      ownZoom,
      panX,
      panY,
    });
  await set();
  await page.waitForFunction(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.isSettled(), undefined, { timeout: 240_000 });
  await set();
}

async function settledView(page: Page, isDetail: boolean): Promise<void> {
  await page.waitForFunction(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.isSettled(), undefined, { timeout: 240_000 });
  await expect(page.getByTestId('loading-badge')).toHaveCount(0, { timeout: 240_000 });
  // Nothing is left to draw or to show (a picture the GPU is slow over reaches the screen frames after its render), with
  // the detail shown: a preview read sets it aside and the screen can show the held image until it is back.
  await page.waitForFunction(
    (isDetail) => {
      const w = window as unknown as { __photonamousScreenEngine?: ScreenHook & { isScreenCurrent: () => boolean }; __photonamousDetail?: { shown: unknown } };
      return w.__photonamousScreenEngine?.isScreenCurrent() === true && (!isDetail || w.__photonamousDetail?.shown != null);
    },
    isDetail,
    { timeout: 240_000 },
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForTimeout(300);
}

async function openForDetail(page: Page, file: { name: string; mimeType: string; buffer: Buffer } | string, query: string): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/edit-harness.html${query}`);
  await page.addStyleTag({ content: '[data-testid="size-note"] { display: none !important; }' });
  await expect(page.getByTestId('harness-file')).toBeAttached();
  await page.getByTestId('harness-file').setInputFiles(file);
  await waitForReady(page, 240_000);
}

const VIEW = { zoom: 1, panX: 260, panY: -160 };

/** The canvas at 100 % with `patch`, once the photo fits (the whole render) and once with `?texture-limit=` (the detail). */
async function compareDetail(page: Page, file: { name: string; mimeType: string; buffer: Buffer } | string, limit: number | null, patch: RecipePatch): Promise<{ whole: Shot; tiled: Shot }> {
  await openForDetail(page, file, '');
  await step(page, patch);
  await setViewWhenFull(page, VIEW.zoom, VIEW.panX, VIEW.panY);
  await settledView(page, false);
  const whole = await canvasShot(page);
  await openForDetail(page, file, limit === null ? '' : `?texture-limit=${limit}`);
  await step(page, patch);
  await setViewWhenFull(page, VIEW.zoom, VIEW.panX, VIEW.panY);
  await settledView(page, true);
  return { whole, tiled: await canvasShot(page) };
}

/** As edit-detail.spec.ts: SwiftShader's rounding, 8-bit; none on the machine's GPU. */
function expectDetailNearlyWhole(name: string, a: Shot, b: Shot): void {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let count = 0;
  let max = 0;
  let sum = 0;
  for (let i = 0; i < a.data.length; i++) {
    if (i % 4 === 3) continue;
    const d = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
    sum += d;
    if (d === 0) continue;
    count++;
    max = Math.max(max, d);
  }
  const mean = sum / ((a.data.length / 4) * 3);
  console.log(`${name}: ${JSON.stringify({ count, max, mean })}`);
  if (isHardwareGpu) expect.soft(count, `${name}: on the machine's GPU the detail is the whole render's pixels`).toBe(0);
  expect.soft(max, `${name}: the largest difference`).toBeLessThanOrEqual(8);
  expect.soft(mean, `${name}: the mean difference`).toBeLessThan(0.05);
}

// ---- a camera file's own lens data (the Leica Q2 and a Fujifilm RAF) --------------------

/**
 * Opens `file` on its working image: the Lens switch is on, available and
 * says `note`; off changes the render, on again restores it exactly, and
 * the section's eye shows the photo without its lens corrections.
 */
async function expectSwitchRestores(page: Page, file: string, note: string): Promise<void> {
  await openFile(page, file, HELD);
  await openSection(page, 'Lens');
  const toggle = lensSwitch(page);
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAccessibleDescription(note);
  const on = await settledHash(page);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  const off = await changedHash(page, on);
  expect(off).not.toBe(on);
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expectHash(page, on);
  expect(await harnessSteps(page)).toEqual(['Lens data off', 'Lens data on']);
  // The section's eye shows the photo without its lens corrections, the file's included.
  await edits(page).getByRole('button', { name: 'Hide Lens', exact: true }).click();
  await expectHash(page, off);
  await edits(page).getByRole('button', { name: 'Hide Lens', exact: true }).click();
  await expectHash(page, on);
}

/** Opens `file` on its working image and exports it with the Export button: the file is the screen's preview, half by half. */
async function expectExportIsScreen(page: Page, file: string): Promise<void> {
  await openFile(page, file, HELD);
  await waitForPreview(page, 0, 120_000);
  const download = page.waitForEvent('download', { timeout: 6 * 60_000 });
  await page.getByRole('button', { name: 'Export' }).click();
  await download;
  // As edit-oversize.spec.ts: the screen preview against the export, half by half.
  for (const half of ['top', 'bottom'] as const) {
    const [preview, exported] = await Promise.all([imageStats(page, { kind: 'preview', index: 0, which: 'screen', half }), imageStats(page, { kind: 'export', index: 0, half })]);
    expect(Math.abs(exported.mean - preview.mean), `${half} half: mean ${exported.mean} against ${preview.mean}`).toBeLessThan(3);
    expect(Math.abs(exported.spread - preview.spread), `${half} half: spread ${exported.spread} against ${preview.spread}`).toBeLessThan(3);
  }
}

/** A corner of the frame, where the file's warp moves pixels most, small enough to hand the files back. */
const CORNER = { x: 0.02, y: 0.03, width: 0.3, height: 0.3 };

/** `file`'s corner exported whole and in tiles at a limit of 2048 with the file's lens on, alike; and unlike the export with it off. */
async function expectTiledLensWhole(page: Page, file: string): Promise<void> {
  const corrected = await exportWholeAndTiled(page, file, 2048, { framing: { crop: CORNER } });
  expectNearlyWhole('the file’s lens, 16-bit PNG', corrected.whole, corrected.tiled, corrected.plan, true);
  // The export renderer corrects the lens: without it the file is another picture.
  const uncorrected = await exportBytes(page, PNG16, { framing: { crop: CORNER }, lens: { profile: false } });
  expect(uncorrected.equals(corrected.tiled), 'the export with the lens off differs').toBe(false);
}

/** The detail of `file` at 100 % against its whole render, where this GPU holds the photo's own `width`. */
async function expectDetailIsWhole(page: Page, file: string, width: number): Promise<void> {
  await openFile(page, file, HELD);
  const limit = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.textureLimit() ?? 0);
  test.skip(limit - 2 < width, `this GPU holds ${limit} pixels on a side, so the photo has no whole render at its own size to compare with`);
  const { whole, tiled } = await compareDetail(page, file, 4096, {});
  expectDetailNearlyWhole('the file’s lens', whole, tiled);
}

test.describe('lens corrections from the file’s own data', () => {
  test.setTimeout(12 * 60_000);

  test('the switch is on with what it corrects; off changes the render, on again restores it exactly', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await expectSwitchRestores(page, q2 ?? '', Q2_NOTE);
  });

  test('each manual slider changes the render and Reset restores it; History has the steps', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await openFile(page, q2 ?? '', HELD);
    await openSection(page, 'Lens');
    const base = await settledHash(page);
    const seen = new Set([base]);
    for (const [label, value] of [
      ['Distortion', '30'],
      ['Vignetting', '25'],
      ['Color fringes', '-50'],
    ] as const) {
      const before = await settledHash(page);
      await setValue(page, label, value);
      seen.add(await changedHash(page, before));
    }
    // Every slider moved the render somewhere new.
    expect(seen.size).toBe(4);
    await edits(page).getByRole('button', { name: 'Reset Lens' }).click();
    await expectHash(page, base);
    expect(await harnessSteps(page)).toEqual(['Distortion +30', 'Lens vignetting +25', 'Color fringes −50', 'Reset Lens']);
  });

  test('Straighten with the lens on renders, the crop inside the picture; Rotate and Flip move the corrected render', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await openFile(page, q2 ?? '', HELD);
    const corrected = await settledHash(page);
    const size = await keepRender(page, 'corrected');

    /**
     * A quarter turn clockwise, then a mirror: the corrected picture moved,
     * not corrected anew in another place. Not exactly: the lens pass's
     * positions in another frame round differently by a hair in f32, and
     * on the suite's software GPU a Rotate and its undo do not give the
     * RAW working image's texels back exactly even with the lens off
     * (measured: a half float's step here and there; on the machine's GPU
     * the undo is exact). The lens moves pixels by whole pixels and more,
     * which these bounds would not let through.
     */
    const near = async (move: 'rotate' | 'flip' | 'none', what: string) => {
      const d = await differenceFromMoved(page, 'corrected', move);
      console.log(`${what} against the corrected render: ${JSON.stringify(d)}`);
      expect(d.max, what).toBeLessThan(0.02);
      expect(d.mean, what).toBeLessThan(1e-4);
      return d;
    };
    await page.getByRole('button', { name: 'Rotate right' }).click();
    await changedHash(page, corrected);
    expect((await near('rotate', 'Rotate right')).size).toBe(`${size.height}x${size.width}`);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(async () => (await differenceFromMoved(page, 'corrected', 'none')).size).toBe(`${size.width}x${size.height}`);
    await near('none', 'Rotate right undone');
    const unrotated = await settledHash(page);
    await page.getByRole('button', { name: 'Flip', exact: true }).click();
    await changedHash(page, unrotated);
    await near('flip', 'Flip');
    await page.keyboard.press('ControlOrMeta+z');
    await expectHash(page, unrotated);

    // Straighten: one resample, which turns the corrected picture; the crop is inside it.
    await openSection(page, 'Straighten');
    await setValue(page, 'Angle', '-8');
    await changedHash(page, unrotated);
    const straightened = await page.evaluate(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.documentSize());
    expect(straightened?.width ?? 0).toBeLessThan(size.width);
    expect((await blackCorners(page)).every((n) => n < 32), 'no corner shows the picture’s edge').toBe(true);
    await setValue(page, 'Angle', '0');
    await expectHash(page, unrotated);
  });

  test('the export is the picture on screen', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await expectExportIsScreen(page, q2 ?? '');
  });

  test('tiled exports with the lens on, and straightened too, are the whole photo’s', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    // The suite's GPU holds the Q2 below its own size, so there "whole" is the export renderer's one tile of the crop.
    await expectTiledLensWhole(page, q2 ?? '');
    const straightened = await exportWholeAndTiled(page, q2 ?? '', 2048, { framing: { crop: { x: 0.25, y: 0.25, width: 0.3, height: 0.3 }, angle: 5 } });
    expectNearlyWhole('the file’s lens and Straighten, 16-bit PNG', straightened.whole, straightened.tiled, straightened.plan);
  });

  test('the detail at 100 % is the whole render', async ({ page }) => {
    test.skip(!q2, Q2_SKIP);
    await expectDetailIsWhole(page, q2 ?? '', Q2_OWN.width);
  });
});

// ---- a Fujifilm RAF's own lens tables ---------------------------------------------

const rafDir = process.env.LOPSY_RAF_SAMPLES;
const rafSample = (name: string): string | null => (rafDir && existsSync(join(rafDir, name)) ? join(rafDir, name) : null);
/** From a 40 MP body with a 23 mm prime: its file corrects distortion, colour fringes and light fall-off. */
const RAF_PRIME = rafSample('DSCF8078.RAF');
/** From a fixed-lens body: its file corrects colour fringes and light fall-off, not distortion. */
const RAF_FIXED = rafSample('DSCF6952.RAF');
const RAF_SKIP = 'Set LOPSY_RAF_SAMPLES to the sample-raf-images folder to run this test';
/** The prime's frame: within SwiftShader's 8192-pixel textures, so the suite's GPU holds it whole. */
const RAF_PRIME_OWN = { width: 7728, height: 5152 };

test.describe('lens corrections from a RAF’s own tables', () => {
  test.setTimeout(12 * 60_000);

  test('the switch is on with what it corrects; off changes the render, on again restores it exactly', async ({ page }) => {
    test.skip(!RAF_PRIME || !RAF_FIXED, RAF_SKIP);
    await expectSwitchRestores(page, RAF_PRIME ?? '', 'Corrects distortion, colour fringes and light fall-off.');
    await expectSwitchRestores(page, RAF_FIXED ?? '', 'Corrects colour fringes and light fall-off.');
  });

  test('a manual slider on top of the file’s corrections changes the render, and Reset restores it', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await openFile(page, RAF_PRIME ?? '', HELD);
    await openSection(page, 'Lens');
    await expect(lensSwitch(page)).toBeChecked();
    const base = await settledHash(page);
    await setValue(page, 'Distortion', '30');
    await changedHash(page, base);
    await edits(page).getByRole('button', { name: 'Reset Lens' }).click();
    await expectHash(page, base);
    await expect(lensSwitch(page)).toBeChecked();
    expect(await harnessSteps(page)).toEqual(['Distortion +30', 'Reset Lens']);
  });

  test('the export is the picture on screen', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await expectExportIsScreen(page, RAF_PRIME ?? '');
  });

  test('tiled exports with the lens on are the whole photo’s', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await expectTiledLensWhole(page, RAF_PRIME ?? '');
  });

  test('the detail at 100 % is the whole render', async ({ page }) => {
    test.skip(!RAF_PRIME, RAF_SKIP);
    await expectDetailIsWhole(page, RAF_PRIME ?? '', RAF_PRIME_OWN.width);
  });
});

// ---- a file whose lens data is a gain map --------------------------------------------

const lensSamples = process.env.LOPSY_DNG_LENS_SAMPLES;
const LENS_SAMPLES_SKIP = 'Set LOPSY_DNG_LENS_SAMPLES to a folder with a DNG whose lens data includes a gain map to run this test';
const FALLOFF = 'light fall-off';

/** The DNG files in `dir`, by name. */
function dngFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name: string) => /\.dng$/i.test(name))
    .sort()
    .map((name: string) => join(dir, name));
}

/** The Lens switch's note (its accessible description), once the photo's lens data is known. */
async function lensNote(page: Page): Promise<string> {
  const read = () =>
    lensSwitch(page).evaluate((el) => {
      const id = el.getAttribute('aria-describedby');
      return id ? (document.getElementById(id)?.textContent ?? '') : '';
    });
  await expect.poll(read, { timeout: 30_000 }).not.toBe('');
  return read();
}

/** Opens the first DNG in the folder whose lens data corrects light fall-off, with the Lens section open; null when none does. */
async function openFalloffFile(page: Page, dir: string): Promise<string | null> {
  for (const file of dngFiles(dir)) {
    try {
      await openFile(page, file, HELD);
    } catch (err) {
      console.log(`a DNG in LOPSY_DNG_LENS_SAMPLES did not open: ${String(err).split('\n')[0]}`);
      continue;
    }
    await openSection(page, 'Lens');
    if ((await lensNote(page)).includes(FALLOFF)) return file;
  }
  return null;
}

/**
 * The mean of the four corners' boxes (an eighth of each side) over the
 * centre's box, of R, G and B in the screen engine's linear read: how much
 * darker the corners are than the middle.
 */
async function cornerToCentre(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const read = await hook?.readRendered();
    if (!read || read.kind !== 'linear-f32') throw new Error('no linear render to read');
    const { width: w, height: h, pixels } = read;
    const bw = Math.max(1, Math.floor(w / 8));
    const bh = Math.max(1, Math.floor(h / 8));
    const mean = (x0: number, y0: number) => {
      let sum = 0;
      for (let y = y0; y < y0 + bh; y++) {
        for (let x = x0; x < x0 + bw; x++) {
          const p = (y * w + x) * 4;
          sum += (pixels[p] ?? 0) + (pixels[p + 1] ?? 0) + (pixels[p + 2] ?? 0);
        }
      }
      return sum / (bw * bh * 3);
    };
    const corners = (mean(0, 0) + mean(w - bw, 0) + mean(0, h - bh) + mean(w - bw, h - bh)) / 4;
    return corners / mean(Math.floor((w - bw) / 2), Math.floor((h - bh) / 2));
  });
}

test.describe('lens corrections from a gain map', () => {
  test.setTimeout(20 * 60_000);

  test('the switch says it corrects light fall-off; off darkens the corners against the centre, on restores the render exactly; tiles are the whole’s', async ({ page }) => {
    test.skip(!lensSamples, LENS_SAMPLES_SKIP);
    const file = await openFalloffFile(page, lensSamples ?? '');
    test.skip(file === null, `no DNG in LOPSY_DNG_LENS_SAMPLES corrects ${FALLOFF}`);
    const toggle = lensSwitch(page);
    await expect(toggle).toBeChecked();
    await expect(toggle).toBeEnabled();
    expect(await lensNote(page)).toContain(FALLOFF);

    const on = await settledHash(page);
    const ratioOn = await cornerToCentre(page);
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    const off = await changedHash(page, on);
    expect(off).not.toBe(on);
    const ratioOff = await cornerToCentre(page);
    console.log(`corners over centre: ${ratioOn.toFixed(4)} with the lens data, ${ratioOff.toFixed(4)} without (× ${(ratioOn / ratioOff).toFixed(4)})`);
    expect(ratioOn, 'the corners are brighter against the centre with the gain map').toBeGreaterThan(ratioOff);
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expectHash(page, on);
    expect(await harnessSteps(page)).toEqual(['Lens data off', 'Lens data on']);

    // A corner of the frame, where the shading is strongest, large enough to need tiles at a limit of 1024.
    const crop = { x: 0.02, y: 0.03, width: 0.4, height: 0.4 };
    const tiled = await exportWholeAndTiled(page, file ?? '', 1024, { framing: { crop } });
    expectNearlyWhole('the file’s gain map, 16-bit PNG', tiled.whole, tiled.tiled, tiled.plan);
    const uncorrected = await exportBytes(page, PNG16, { framing: { crop }, lens: { profile: false } });
    expect(uncorrected.equals(tiled.tiled), 'the export with the lens off differs').toBe(false);
  });
});

// ---- what it costs (the machine's GPU only) ------------------------------------------

/**
 * Notes each pointer move and the queues each WebGPU submit goes to, before
 * the app, as edit-speed.spec.ts does (its `instrument`, cut to what this
 * file reads).
 */
async function instrument(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const speed = { lastMove: 0, queues: new Set<{ onSubmittedWorkDone: () => Promise<void> }>(), onScreen: null as ((at: number) => void) | null };
    (window as unknown as { __speed: typeof speed }).__speed = speed;
    addEventListener('pointermove', (event) => (speed.lastMove = event.timeStamp), { capture: true });
    const queue = (globalThis as unknown as { GPUQueue?: { prototype: { submit: (...args: unknown[]) => unknown } } }).GPUQueue;
    if (queue) {
      const submit = queue.prototype.submit;
      queue.prototype.submit = function (this: { onSubmittedWorkDone: () => Promise<void> }, ...args: unknown[]) {
        speed.queues.add(this);
        return submit.apply(this, args);
      };
    }
  });
}

/** Wraps the render counts' `screen` (render-counts.ts) so the page knows when each live-view render starts. */
async function hookScreenRenders(page: Page): Promise<void> {
  await page.evaluate(() => {
    const speed = (window as unknown as { __speed: { onScreen: ((at: number) => void) | null; hooked?: boolean } }).__speed;
    if (speed.hooked) return;
    const counts = (window as unknown as { __lopsyRenderCounts?: Record<string, number> }).__lopsyRenderCounts;
    if (!counts) throw new Error('render counts are not on the window (a development build is needed)');
    let screen = counts.screen ?? 0;
    Object.defineProperty(counts, 'screen', {
      configurable: true,
      enumerable: true,
      get: () => screen,
      set: (value: number) => {
        screen = value;
        speed.onScreen?.(performance.now());
      },
    });
    speed.hooked = true;
  });
}

const round = (n: number): number => Math.round(n * 10) / 10;

function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return Number.NaN;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))] ?? Number.NaN;
}

const gaps = (times: readonly number[]): number[] => times.slice(1).map((t, i) => t - (times[i] ?? t));
const spread = (values: readonly number[]) => ({ median: round(quantile(values, 0.5)), p90: round(quantile(values, 0.9)) });

/** Waits until nothing renders for `quietMs`: the edit has settled. */
async function settle(page: Page, quietMs = 1500): Promise<void> {
  let last = '';
  let since = Date.now();
  const started = Date.now();
  while (Date.now() - started < 120_000) {
    const counts = await page.evaluate(() => JSON.stringify((window as unknown as { __lopsyRenderCounts?: unknown }).__lopsyRenderCounts ?? {}));
    if (counts !== last) {
      last = counts;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) {
      return;
    }
    await page.waitForTimeout(200);
  }
  throw new Error('the Edit view did not settle');
}

/** One step of a slider, as one pointer move: from the move to the GPU done with the frame it caused, ms (WebGPU: every queue; WebGL: a one-pixel read). */
async function timeFrame(page: Page, act: () => Promise<void>): Promise<number | null> {
  await page.evaluate((renderer) => {
    type Speed = { lastMove: number; queues: Set<{ onSubmittedWorkDone: () => Promise<void> }>; onScreen: ((at: number) => void) | null; frame: Promise<number | null> };
    const speed = (window as unknown as { __speed: Speed }).__speed;
    speed.frame = new Promise((resolve) => {
      const timer = setTimeout(() => {
        speed.onScreen = null;
        resolve(null);
      }, 5000);
      speed.onScreen = () => {
        speed.onScreen = null;
        clearTimeout(timer);
        speed.queues.clear();
        void Promise.resolve().then(async () => {
          if (renderer === 'wgpu') {
            await Promise.all([...speed.queues].map((q) => q.onSubmittedWorkDone()));
          } else {
            const canvas = document.querySelector('[data-testid="edit-canvas"]');
            const gl = canvas instanceof HTMLCanvasElement ? canvas.getContext('webgl2') : null;
            if (!gl) throw new Error('no WebGL context on the Edit view canvas');
            const type = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) as number;
            const format = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_FORMAT) as number;
            const pixel = type === gl.FLOAT ? new Float32Array(4) : type === gl.HALF_FLOAT ? new Uint16Array(4) : new Uint8Array(4);
            gl.readPixels(0, 0, 1, 1, format, type, pixel);
          }
          resolve(performance.now() - speed.lastMove);
        });
      };
    });
  }, suiteRenderer);
  await act();
  return page.evaluate(() => (window as unknown as { __speed: { frame: Promise<number | null> } }).__speed.frame);
}

/** Steps of a slider one at a time, each waited for: the median and 90th percentile of a step's time to its frame done. */
async function stepFrames(page: Page, section: string, name: string, count = 20): Promise<{ median: number; p90: number; frames: number }> {
  await hookScreenRenders(page);
  const track = await sliderTrack(page, section, name);
  const a = track.at(0.55);
  const b = track.at(0.6);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await settle(page, 800);
  const frames: number[] = [];
  for (let i = 0; i < count; i++) {
    const to = i % 2 === 0 ? a : b;
    const frame = await timeFrame(page, () => page.mouse.move(to.x, to.y));
    if (frame !== null) frames.push(frame);
    // The picture shown and the GPU free before the next step.
    await settle(page, 300);
  }
  await page.mouse.up();
  await settle(page);
  return { ...spread(frames), frames: frames.length };
}

interface TraceEvent {
  readonly name: string;
  readonly ph: string;
  readonly ts: number;
  readonly cat?: string;
  readonly id?: string;
  readonly id2?: { local?: string; global?: string };
  readonly args?: Record<string, unknown>;
}

/** The frames Chromium presented between the drag's two marks, from a trace (as edit-speed.spec.ts `presentedFrames`), ms from the first. */
function presentedFrames(trace: Buffer): number[] | null {
  const events = (JSON.parse(trace.toString()) as { traceEvents: TraceEvent[] }).traceEvents;
  const mark = (name: string) => events.find((e) => e.name === name && (e.cat ?? '').includes('blink.user_timing'))?.ts;
  const from = mark('lens-drag-start');
  const to = mark('lens-drag-end');
  if (from === undefined || to === undefined) return null;
  const states = new Map<string, string>();
  const times: number[] = [];
  for (const event of events) {
    if (event.name !== 'PipelineReporter') continue;
    const id = event.id ?? event.id2?.local ?? event.id2?.global ?? '';
    const reporter = (event.args?.frame_reporter ?? event.args?.chrome_frame_reporter) as { state?: string } | undefined;
    if (event.ph === 'b' && reporter?.state) states.set(id, reporter.state);
    if (event.ph !== 'e' || event.ts < from || event.ts > to) continue;
    if ((states.get(id) ?? reporter?.state ?? '') === 'STATE_PRESENTED_ALL') times.push((event.ts - from) / 1000);
  }
  return times.sort((a, b) => a - b);
}

const DRAG_MOVES = Number(process.env.LENS_DRAG_MOVES ?? 360);
const DRAG_MOVE_MS = 8;

/**
 * One continuous drag, as edit-speed.spec.ts `dragSeries` makes it: a
 * pointer move every 8 ms, back and forth along the track, sent without
 * waiting for the page. Answers the frames Chromium presented (a trace),
 * the screen's renders (the pictures) a second, each one's time on the GPU,
 * the most on the GPU at once, and the lens resamples and the plain
 * turns (Straighten with no lens correction) the drag caused. Without
 * `isTraced` no trace is taken and the frames presented are not known:
 * the page's animation frames say whether it kept the display's rate.
 */
async function dragSeries(page: Page, section: string, name: string, isTraced = true): Promise<Record<string, unknown>> {
  await hookScreenRenders(page);
  const track = await sliderTrack(page, section, name);
  await settle(page);
  const xAt = (i: number) => {
    const phase = (i % 120) / 60;
    return track.at(0.35 + 0.4 * (phase <= 1 ? phase : 2 - phase));
  };
  const browser = page.context().browser();
  if (!browser) throw new Error('no browser');
  if (isTraced) await browser.startTracing(page, { categories: ['benchmark', 'cc', 'viz', 'gpu', 'input', 'blink.user_timing', 'disabled-by-default-devtools.timeline.frame'] });
  const cdp = await page.context().newCDPSession(page);
  await page.mouse.move(xAt(0).x, xAt(0).y);
  await page.mouse.down();
  await page.mouse.move(xAt(1).x, xAt(1).y);
  await page.waitForTimeout(400);
  const resamplesBefore = await lensResamples(page);
  const turnsBefore = await renderCount(page, 'turns');
  await page.evaluate((renderer) => {
    type Render = { start: number; done: number };
    const speed = (window as unknown as { __speed: { queues: Set<{ onSubmittedWorkDone: () => Promise<void> }>; onScreen: ((at: number) => void) | null; renders: Render[]; start: number; frames: number; isDragging: boolean } }).__speed;
    speed.renders = [];
    speed.start = performance.now();
    // The page's own animation frames: the display's rate, or less when something holds them.
    speed.frames = 0;
    speed.isDragging = true;
    const frame = () => {
      if (!speed.isDragging) return;
      speed.frames += 1;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const gl = renderer === 'webgl' ? ((document.querySelector('[data-testid="edit-canvas"]') as HTMLCanvasElement | null)?.getContext('webgl2') ?? null) : null;
    speed.onScreen = (start: number) => {
      const render = { start, done: 0 };
      speed.renders.push(render);
      speed.queues.clear();
      void Promise.resolve().then(async () => {
        if (renderer === 'wgpu') {
          await Promise.all([...speed.queues].map((q) => q.onSubmittedWorkDone()));
          render.done = performance.now();
        } else if (gl) {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          if (!sync) return;
          const poll = () => {
            if (gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
              render.done = performance.now();
              gl.deleteSync(sync);
            } else setTimeout(poll, 1);
          };
          poll();
        }
      });
    };
    performance.mark('lens-drag-start');
  }, suiteRenderer);
  const sent: Promise<unknown>[] = [];
  const started = Date.now();
  for (let i = 2; i < DRAG_MOVES + 2; i++) {
    const at = xAt(i);
    sent.push(cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y, button: 'left', buttons: 1 }));
    const wait = started + (i - 1) * DRAG_MOVE_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }
  await Promise.all(sent);
  const watch = await page.evaluate(() => {
    const speed = (window as unknown as { __speed: { onScreen: unknown; renders: { start: number; done: number }[]; start: number; frames: number; isDragging: boolean } }).__speed;
    speed.onScreen = null;
    speed.isDragging = false;
    performance.mark('lens-drag-end');
    return { renders: speed.renders, frames: speed.frames, seconds: (performance.now() - speed.start) / 1000 };
  });
  const resamplesDuring = await lensResamples(page);
  const turnsDuring = await renderCount(page, 'turns');
  const last = xAt(DRAG_MOVES + 1);
  await page.mouse.move(last.x, last.y);
  const shown = await track.slider.inputValue();
  await page.mouse.up();
  await cdp.detach();
  const trace = isTraced ? await browser.stopTracing() : null;
  await settle(page);
  const kept = await track.slider.inputValue();
  expect(kept, 'the value let go of is the value kept').toBe(shown);
  const presented = trace ? presentedFrames(trace) : null;
  const gpu = watch.renders.filter((r) => r.done > 0).map((r) => r.done - r.start);
  const inFlight = Math.max(0, ...watch.renders.map((r) => watch.renders.filter((o) => o.start <= r.start && (o.done === 0 || o.done > r.start)).length));
  return {
    seconds: round(watch.seconds),
    animationFramesPerSecond: round(watch.frames / watch.seconds),
    presentedFrames: presented?.length ?? null,
    presentedPerSecond: presented ? round(presented.length / watch.seconds) : null,
    presentedGap: presented ? spread(gaps(presented)) : null,
    picturesPerSecond: round(watch.renders.length / watch.seconds),
    gpuPerPicture: spread(gpu),
    picturesOnGpuMax: inFlight,
    // The document the series ended on: after an Angle drag on the working image it is the full size.
    document: await screenSize(page),
    lensResamples: resamplesBefore === null || resamplesDuring === null ? null : resamplesDuring - resamplesBefore,
    turns: turnsBefore === null || turnsDuring === null ? null : turnsDuring - turnsBefore,
  };
}

/** A full-size JPEG through the export renderer with `patch`: how long it took, ms, and its size. */
async function timedExport(page: Page, patch: RecipePatch): Promise<{ ms: number; size: string }> {
  const started = Date.now();
  const bytes = await exportBytes(page, { format: 'jpeg', quality: 0.9, maxLongEdge: null, metadata: 'none' }, patch);
  const ms = Date.now() - started;
  const size = jpegSize(new Uint8Array(bytes));
  return { ms, size: size ? `${size.width}x${size.height}` : '?' };
}

/** The screen engine's document and whether the full size is in. */
async function screenSize(page: Page): Promise<string> {
  return page.evaluate(() => {
    const hook = (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine;
    const size = hook?.documentSize();
    return `${size?.width ?? 0}x${size?.height ?? 0}`;
  });
}

/**
 * Opens `file` held on its working image ('working') or at its full size
 * ('full': the load the Edit view starts by itself, waited for), in a
 * window the size edit-speed.spec.ts measures in.
 */
async function openToMeasure(page: Page, file: string, size: 'working' | 'full'): Promise<void> {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openFile(page, file, size === 'working' ? HELD : '');
  if (size === 'full') await page.waitForFunction(() => (window as unknown as { __photonamousScreenEngine?: ScreenHook }).__photonamousScreenEngine?.isSettled() === true, undefined, { timeout: 5 * 60_000 });
  await settle(page);
}

/**
 * The drags measured on one photo at one size: an Exposure drag (the
 * picture alone, the baseline), a Distortion drag (a lens resample and
 * the picture), and Straighten's Angle with the lens on and off (with it
 * the lens pass turns the photo; without it the affine transform, as
 * before lens corrections). Each also once a step at a time, for the GPU
 * time of one step's work.
 */
async function measureDrags(page: Page, label: string, file: string, size: 'working' | 'full'): Promise<void> {
  await openToMeasure(page, file, size);
  const document = await screenSize(page);
  const print = (what: string, result: unknown) => console.log(`LENS SPEED ${JSON.stringify({ renderer: suiteRenderer, photo: label, size, document, what, ...(result as object) })}`);
  print('step Exposure', await stepFrames(page, 'Tone', 'Exposure'));
  print('step Distortion', await stepFrames(page, 'Lens', 'Distortion'));
  print('drag Exposure', await dragSeries(page, 'Tone', 'Exposure'));
  print('drag Distortion', await dragSeries(page, 'Lens', 'Distortion'));
  print('drag Angle, lens on', await dragSeries(page, 'Straighten', 'Angle'));
  await openSection(page, 'Lens');
  await lensSwitch(page).click();
  await setValue(page, 'Distortion', '0');
  print('drag Angle, lens off', await dragSeries(page, 'Straighten', 'Angle'));
}

/**
 * Straighten alone (no lens correction: the plain turn), with no trace
 * taken, on one photo at one size: the page's animation frames say whether
 * it kept the display's rate. Once an Angle drag on the working image is
 * let go the photo goes to its full size (the preview is made, and the
 * straightened crop leaves the working image smaller than the preview),
 * so every series prints the document it ended on, and the working size
 * is measured here, by the first Angle drag on a photo just opened.
 */
async function measureStraightenAlone(page: Page, label: string, file: string, size: 'working' | 'full'): Promise<void> {
  await openToMeasure(page, file, size);
  await openSection(page, 'Lens');
  await lensSwitch(page).click();
  const print = (what: string, result: unknown) => console.log(`LENS SPEED ${JSON.stringify({ renderer: suiteRenderer, photo: label, size, what, ...(result as object) })}`);
  print('drag Exposure, lens off, no trace', await dragSeries(page, 'Tone', 'Exposure', false));
  print('drag Angle, lens off, no trace', await dragSeries(page, 'Straighten', 'Angle', false));
}

test.describe('what a lens resample costs', () => {
  test.setTimeout(40 * 60_000);

  test('drags at the working size and at full size, the Leica Q2', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!q2, Q2_SKIP);
    await instrument(page);
    await measureDrags(page, 'Leica Q2', q2 ?? '', 'working');
    await measureDrags(page, 'Leica Q2', q2 ?? '', 'full');
  });

  test('Straighten alone, untraced, at the working size and at full size, the Leica Q2', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!q2, Q2_SKIP);
    await instrument(page);
    await measureStraightenAlone(page, 'Leica Q2', q2 ?? '', 'working');
    await measureStraightenAlone(page, 'Leica Q2', q2 ?? '', 'full');
  });

  test('a full-size export with the lens on and off, the Leica Q2', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!q2, Q2_SKIP);
    await openFile(page, q2 ?? '', HELD);
    // The first export loads the photo at its own size in the export renderer; the rest are timed in turn.
    const off = { lens: { profile: false, distortion: 0, vignetting: 0, fringes: 0 } };
    const warm = await timedExport(page, off);
    const exports: Record<string, { ms: number; size: string }[]> = { lensOff: [], lensOn: [] };
    for (let i = 0; i < 3; i++) {
      exports.lensOff?.push(await timedExport(page, off));
      exports.lensOn?.push(await timedExport(page, {}));
    }
    console.log(`LENS SPEED ${JSON.stringify({ renderer: suiteRenderer, photo: 'Leica Q2', what: 'full-size JPEG export', firstExport: warm, ...exports })}`);
    for (const e of [...(exports.lensOff ?? []), ...(exports.lensOn ?? [])]) expect(e.size).toBe(`${Q2_OWN.width}x${Q2_OWN.height}`);
  });

  test('drags on each file with a gain map, at the working size and at full size', async ({ page }) => {
    test.skip(!isHardwareGpu, 'Measures on the machine’s GPU: run with PHOTONAMOUS_GPU=hardware');
    test.skip(!lensSamples, LENS_SAMPLES_SKIP);
    // Every DNG in the folder whose lens data corrects light fall-off (a phone's, a drone's).
    const files: string[] = [];
    for (const file of dngFiles(lensSamples ?? '')) {
      try {
        await openFile(page, file, HELD);
      } catch (err) {
        console.log(`a DNG in LOPSY_DNG_LENS_SAMPLES did not open: ${String(err).split('\n')[0]}`);
        continue;
      }
      await openSection(page, 'Lens');
      const note = await lensNote(page);
      console.log(`${file.split('/').at(-1) ?? ''}: ${note}`);
      if (note.includes(FALLOFF)) files.push(file);
    }
    test.skip(files.length === 0, `no DNG in LOPSY_DNG_LENS_SAMPLES corrects ${FALLOFF}`);
    await instrument(page);
    for (const file of files) {
      const label = file.split('/').at(-1) ?? '';
      await measureDrags(page, label, file, 'working');
      await measureDrags(page, label, file, 'full');
    }
  });
});
