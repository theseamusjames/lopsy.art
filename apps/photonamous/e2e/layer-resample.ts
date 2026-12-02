import { HOLD_WORKING_IMAGE, waitForReady } from './harness';
import { decodePng, type Decoded } from './export-photo';
import { isHardwareGpu, suiteRenderer } from './gpu-args';
import { expect, type Page } from './test';

/**
 * Helpers for the specs of the photo's layer resample through the engine's
 * lens pass (src/engine/lens.ts, develop-engine.ts `applyAngle`): the lens
 * corrections (edit-lens.spec.ts) and perspective (edit-perspective.spec.ts).
 * Renders are compared exactly by a hash of the screen engine's read
 * (`readRendered`, as raw-parity.spec.ts does); tiled exports and the
 * detail at 100 % as export-tiles.spec.ts and edit-detail.spec.ts compare
 * them. A development build is needed.
 */

export type RecipePatch = Record<string, unknown>;

/**
 * The query that keeps an opened photo on its working image (harness.ts
 * `HOLD_WORKING_IMAGE`): the Edit view would otherwise swap in the full
 * size by itself a moment after the photo is ready, and a render compared
 * across steps would change size, or pixels, between them.
 */
export const HELD = `?${HOLD_WORKING_IMAGE}`;

export interface ScreenHook {
  readRendered: () => Promise<{ kind: string; width: number; height: number; pixels: Float32Array } | null>;
  textureLimit: () => number;
  documentSize: () => { width: number; height: number };
  isSettled: () => boolean;
  setView: (ownZoom: number, panX: number, panY: number) => void;
}

/** Opens `file` in the Edit harness, with `query` for the page (an override), and waits for it. */
export async function openFile(page: Page, file: { name: string; mimeType: string; buffer: Buffer } | string, query = ''): Promise<void> {
  await page.goto(`/edit-harness.html${query}`);
  await expect(page.getByTestId('harness-file')).toBeAttached();
  await page.getByTestId('harness-file').setInputFiles(file);
  await waitForReady(page, 240_000);
}

/** A hash of the exact render (the screen engine's read, linear floats before the output step) and its size. */
export async function renderHash(page: Page): Promise<string> {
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

/** Reads until two reads agree. */
export async function settledHash(page: Page): Promise<string> {
  let last = await renderHash(page);
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(150);
    const next = await renderHash(page);
    if (next === last) return next;
    last = next;
  }
  throw new Error(`the render did not settle (${last})`);
}

/** The render once it is no longer `previous` (an edit reaches the engine on the Edit view's next effect). */
export async function changedHash(page: Page, previous: string): Promise<string> {
  await expect.poll(() => renderHash(page), { timeout: 60_000 }).not.toBe(previous);
  return settledHash(page);
}

export async function expectHash(page: Page, expected: string): Promise<void> {
  await expect.poll(() => renderHash(page), { timeout: 60_000 }).toBe(expected);
}

/** The open version's recipe changed by `patch` (deep-merged in the page), as one step. */
export async function step(page: Page, patch: RecipePatch): Promise<void> {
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
export async function exportBytes(page: Page, settings: Record<string, unknown>, patch: RecipePatch): Promise<Buffer> {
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

// ---- tiled exports (as export-tiles.spec.ts compares them) ----------------------------

export interface TilePlan {
  columns: number;
  rows: number;
  apron: number;
  tiles: readonly { kept: { x: number; y: number; width: number; height: number } }[];
}

export async function tileRun(page: Page): Promise<{ plan: TilePlan | null; finished: boolean }> {
  return page.evaluate(() => {
    const t = (window as unknown as { __photonamousTiles?: { plan: TilePlan | null; finished: boolean } }).__photonamousTiles;
    return { plan: t?.plan ?? null, finished: t?.finished ?? false };
  });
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
/** The mean difference a RAW photo's lens resample is held to (`isRawLens`, below). */
const RAW_LENS_MEAN = 0.75;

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
 * along the edges are still is, and the machine's GPU's bytes. Such a
 * photo opens with its own sharpening and noise reduction, which pass over
 * the resampled layer and widen SwiftShader's rounding (a RAF's corner as
 * it opens: 0.163 on average, measured 2026-11-30; an A7 III ARW's with
 * its lens on, in tiles of 1024: 0.347, at 1.1 % of the values along the
 * tiles' edges and 1.0 % elsewhere, measured 2026-12-01, and the same
 * bytes as the whole on the machine's GPU on both renderers). The Bayer
 * demosaic (GBTF and MLRI) raised that ARW's to 0.525, the same on WebGPU
 * and WebGL (measured 2026-12-02): a sharper picture gives the resample
 * more fine detail to round differently. Its bands are still the whole
 * frame's bit for bit (core `arw_decode.rs`), and with the lens off the
 * tiles are within 0.001 of the whole, as before. With it on, 1.7 % of
 * the values along the tiles' edges and 1.5 % elsewhere differ (against
 * 1.1 % and 1.0 %), nearly all by 17 to 64 of 65535 (a half float's step
 * or two; at most 224, as before): spread over the frame, not gathered at
 * the edges (a mean of 0.61 within 2 pixels of one, 0.48 elsewhere), and
 * larger where the picture's gradient is (1.08 in the steepest third
 * against 0.02 on flat ground). So its mean is held to 0.75; the
 * machine's GPU's bytes still are held.
 */
export function expectNearlyWhole(name: string, whole: Buffer, tiled: Buffer, plan: TilePlan | null, isRawLens = false): void {
  if (whole.equals(tiled)) {
    console.log(`${name}: the same bytes`);
    return;
  }
  if (isHardwareGpu) expect.soft(false, `${name}: on the machine's GPU the tiles are the whole's bytes`).toBe(true);
  const d = difference(decodePng(whole), decodePng(tiled), plan);
  console.log(`${name}: ${JSON.stringify(d)}`);
  expect.soft(d.max, `${name}: the largest difference`).toBeLessThanOrEqual(SIXTEEN.max);
  expect.soft(d.mean, `${name}: the mean difference`).toBeLessThan(isRawLens ? RAW_LENS_MEAN : SIXTEEN.mean);
  expect.soft(d.seamMax, `${name}: along the tiles' edges, against elsewhere`).toBeLessThanOrEqual(Math.max(d.elsewhereMax, 1) + SIXTEEN.seam);
  if (!isRawLens) expect.soft(d.seamRate, `${name}: the share that differs along the tiles' edges`).toBeLessThanOrEqual(2 * d.elsewhereRate + 0.001);
}

export const PNG16 = { format: 'png', pngDepth: 16, maxLongEdge: null, metadata: 'none', quality: 1 };

/** The open file exported whole (no override) and in tiles (`?texture-limit=`), each format, the same edit. */
export async function exportWholeAndTiled(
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

// ---- the detail at 100 % (as edit-detail.spec.ts) -------------------------------------

export interface Shot {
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
export async function compareDetail(page: Page, file: { name: string; mimeType: string; buffer: Buffer } | string, limit: number | null, patch: RecipePatch): Promise<{ whole: Shot; tiled: Shot }> {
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
export function expectDetailNearlyWhole(name: string, a: Shot, b: Shot): void {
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
