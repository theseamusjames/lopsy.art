import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from './test';
import { HOLD_WORKING_IMAGE, waitForReady } from './harness';
import { isHardwareGpu } from './gpu-args';
import { decodeInPage, decodePng, decodeTiff, markedByBrowser, regionDifference, type Decoded, type Rect } from './export-photo';

/**
 * Tiles (plan section 10): a photo larger than the GPU's textures is
 * exported at its own size one rectangle at a time and the rectangles put
 * together. Here the photo is ordinary and the GPU is taken to be smaller
 * than it, with a development build's `?texture-limit=N`
 * (develop-override.ts): the same photo with the same edit is exported
 * whole (no override) and in tiles (the override), through the export
 * renderer, the app's export path (the Edit harness's
 * `__photosHarnessExport`), and the files are compared.
 *
 * The 16-bit PNG, the TIFF and the HDR PNG are encoded from a whole picture
 * the engine assembles from the tiles' reads, and the JPEG and 8-bit PNG
 * from a canvas the tiles are drawn into, each tile's dither seeded by its
 * place in the whole. On a GPU whose interpolation and sampling land each
 * pixel exactly on its texel (Metal, `engine/tests/tiles.rs`) the files
 * are the whole's byte for byte. The suite's software GPU (SwiftShader)
 * does not: a full-screen pass reads its source at an interpolated
 * coordinate, which the rasterizer rounds differently for a tile's
 * viewport than for the whole's, and its sampler then gives the
 * neighbouring texel a weight of 1/256 now and then, in the whole render
 * as in a tile. So each file is compared with the whole's pixel by pixel,
 * held to those leaks (measured: under a quarter of an 8-bit step in 16
 * bits, one step in 8), and the difference along the tiles' edges must be
 * no larger than elsewhere: no seam. A straightened photo's tiles are
 * turned from windows of the framed image, and the affine transform's
 * bilinear read rounds differently again; it is held to a few 8-bit steps.
 *
 * The RAW cases read a real camera file from LOPSY_RAF_SAMPLES and are
 * skipped without it: one as it opens (the sharpening and noise reduction a
 * RAW opens with), one with every stage and the noise reduction raised.
 */

declare global {
  interface Window {
    __photonamousTiles?: {
      plan: { columns: number; rows: number; apron: number; tiles: readonly { kept: Rect; rect: Rect }[] } | null;
      done: number;
      finished: boolean;
      failAt: number | null;
    };
    __photosHarnessAbort?: { aborted: boolean };
    __photonamousEngine?: { rendererName: () => string };
  }
}

type Plan = NonNullable<NonNullable<Window['__photonamousTiles']>['plan']>;

/** A picture with something for every stage: gradients, hard edges, fine texture, noise and highlights. */
async function picture(page: Page, width: number, height: number, type: 'image/jpeg' | 'image/png' = 'image/jpeg'): Promise<Buffer> {
  const bytes = await page.evaluate(
    async ({ width, height, type }) => {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      const g = ctx.createLinearGradient(0, 0, width, height);
      g.addColorStop(0, '#1b2a3f');
      g.addColorStop(0.5, '#8a6a4a');
      g.addColorStop(1, '#e8e0c8');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
      let seed = 12345;
      const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      for (let i = 0; i < 400; i++) {
        ctx.fillStyle = `hsl(${Math.floor(random() * 360)} ${40 + Math.floor(random() * 50)}% ${15 + Math.floor(random() * 70)}%)`;
        const w = 10 + random() * width * 0.08;
        const h = 10 + random() * height * 0.08;
        ctx.fillRect(random() * width, random() * height, w, h);
      }
      ctx.strokeStyle = '#ffffff';
      for (let i = 0; i < 60; i++) {
        ctx.lineWidth = 1 + random() * 3;
        ctx.beginPath();
        ctx.moveTo(random() * width, random() * height);
        ctx.lineTo(random() * width, random() * height);
        ctx.stroke();
      }
      ctx.font = `${Math.round(height / 20)}px sans-serif`;
      ctx.fillStyle = '#101010';
      for (let y = 0; y < height; y += height / 8) ctx.fillText('Photonamous tiles 0123456789', width * 0.05, y + height / 12);
      // Fine noise, a pixel at a time, so neighbourhood stages have texture to work on.
      const noise = ctx.createImageData(width, Math.min(height, 256));
      for (let i = 0; i < noise.data.length; i += 4) {
        const v = Math.floor(random() * 255);
        noise.data[i] = v;
        noise.data[i + 1] = 255 - v;
        noise.data[i + 2] = (v * 7) % 255;
        noise.data[i + 3] = 40;
      }
      const tile = await createImageBitmap(noise);
      for (let y = 0; y < height; y += 256) ctx.drawImage(tile, 0, y);
      const blob = await canvas.convertToBlob({ type, quality: 0.95 });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    { width, height, type },
  );
  return Buffer.from(bytes);
}

/**
 * Opens `file` in the Edit harness, with the query (the override) for the page, and waits for it. The Edit view
 * keeps its working image: these exports are the export renderer's, and its engine is the one at work.
 */
async function open(page: Page, file: { name: string; mimeType: string; buffer: Buffer } | string, query: string): Promise<void> {
  await page.goto(`/edit-harness.html${query}${query ? '&' : '?'}${HOLD_WORKING_IMAGE}`);
  await expect(page.getByTestId('harness-file')).toBeAttached();
  await page.getByTestId('harness-file').setInputFiles(file);
  await waitForReady(page, 240_000);
}

/** An edit, as changes to the open version's recipe (deep-merged in the page). */
type RecipePatch = Record<string, unknown>;

/** The open photo exported through the export renderer with `settings` and the recipe changed by `patch`. */
async function exportBytes(page: Page, settings: Record<string, unknown>, patch: RecipePatch, abort = false): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ settings, patch, abort }) => {
      const merge = (a: unknown, b: unknown): unknown => {
        if (typeof a !== 'object' || a === null || Array.isArray(a) || typeof b !== 'object' || b === null || Array.isArray(b)) return b;
        const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
        for (const [k, v] of Object.entries(b as Record<string, unknown>)) out[k] = merge(out[k], v);
        return out;
      };
      const base = (window as unknown as { __photosHarness?: { recipe: unknown } }).__photosHarness?.recipe;
      // An area's own effects are a whole recipe: the version's, with what the patch gives it.
      const withAreas = merge(base, patch) as Record<string, unknown>;
      const areas = (withAreas.areas ?? {}) as Record<string, Record<string, unknown>>;
      for (const area of Object.values(areas)) area.effects = merge({ ...(base as Record<string, unknown>), areas: {} }, area.effects ?? {});
      const run = window.__photosHarnessExport;
      if (!run) throw new Error('no export hook');
      const signal = { aborted: false };
      window.__photosHarnessAbort = signal;
      const blob = await run(settings, withAreas, abort ? signal : undefined);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(binary);
    },
    { settings, patch, abort },
  );
  return Buffer.from(base64, 'base64');
}

async function lastPlan(page: Page): Promise<Plan> {
  const plan = await page.evaluate(() => window.__photonamousTiles?.plan ?? null);
  if (!plan) throw new Error('no tiled export ran');
  return plan;
}

interface Difference {
  /** Values that differ, of all of R, G and B. */
  readonly count: number;
  readonly max: number;
  readonly mean: number;
  /** The largest difference within 2 pixels of a kept part's edge inside the picture, and elsewhere. */
  readonly seamMax: number;
  readonly elsewhereMax: number;
  /** The share of values that differ there, and elsewhere: a seam differs all along the edge, a leak here and there. */
  readonly seamRate: number;
  readonly elsewhereRate: number;
}

function difference(a: Decoded, b: Decoded, plan: Plan | null): Difference {
  expect([a.width, a.height], 'the two files are the same size').toEqual([b.width, b.height]);
  const edgesX = new Set<number>();
  const edgesY = new Set<number>();
  for (const { kept } of plan?.tiles ?? []) {
    if (kept.x > 0) edgesX.add(kept.x);
    if (kept.y > 0) edgesY.add(kept.y);
  }
  const nearEdge = (v: number, edges: Set<number>) => [...edges].some((e) => Math.abs(v + 0.5 - e) <= 2);
  let count = 0;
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
        count++;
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
  const seamRate = seamValues === 0 ? 0 : seamDiffering / seamValues;
  const elsewhereRate = elsewhereValues === 0 ? 0 : elsewhereDiffering / elsewhereValues;
  return { count, max, mean: sum / (a.width * a.height * 3), seamMax, elsewhereMax, seamRate, elsewhereRate };
}

// ---- the edits -------------------------------------------------------------

/**
 * A mask made of components, which the engine builds into a texture: two
 * brush strokes across the whole photo (so across every tile's edge) and an
 * erase dot where they cross, kept to the middle brightnesses, less a
 * gradient. Points are 20000 to the source's width and height (STROKE_UNIT).
 */
const COMPOSED_AREA = {
  id: 'area-c',
  invert: false,
  amount: 100,
  name: 'Composed',
  components: [
    {
      id: 'base',
      op: 'add',
      kind: 'brush',
      strokes: [
        { id: 's1', p: [1000, 9000, 10000, 10500, 19000, 9500], s: 0.05, f: 40, w: 100, e: false },
        { id: 's2', p: [10500, 1000, 9500, 19000], s: 0.04, f: 60, w: 80, e: false },
        { id: 's3', p: [10000, 10000], s: 0.02, f: 50, w: 100, e: true },
      ],
    },
    { id: 'p1', op: 'intersect', kind: 'brightness', range: { lo: 25, hi: 85, soft: 15 } },
    { id: 'p2', op: 'subtract', kind: 'linear', geometry: { x0: 0.75, y0: 0.2, x1: 0.95, y1: 0.4 } },
  ],
  adjustments: { exposure: -0.6, contrast: 0, highlights: 0, shadows: 0, temperature: 20, tint: 0, saturation: -30, localContrast: 0 },
  effects: {},
};

/** Every neighbourhood stage, the areas (one with layer effects of its own), Finish and a crop. */
const EVERYTHING: RecipePatch = {
  tone: { exposure: 0.3, contrast: 20, highlights: -30, shadows: 25, whites: 10, blacks: -5 },
  color: { vibrance: 15, saturation: 5 },
  localContrast: { large: 40, small: 30, haze: 25 },
  sharpness: { amount: 60, radius: 1.5, edges: 20 },
  noise: { luminance: 40, color: 30, detail: 50 },
  finish: { vignette: 30, vignetteSize: 50, vignetteRoundness: 10, vignetteFeather: 50, grain: { amount: 25, size: 25, roughness: 50 } },
  framing: { crop: { x: 0.05, y: 0.04, width: 0.9, height: 0.92 } },
  areas: {
    'area-c': COMPOSED_AREA,
    'area-a': {
      id: 'area-a',
      invert: false,
      amount: 100,
      name: 'Radial',
      components: [{ id: 'base', op: 'add', kind: 'radial', geometry: { cx: 0.6, cy: 0.45, rx: 0.25, ry: 0.2, angle: 20, feather: 50 } }],
      adjustments: { exposure: 0.4, contrast: 10, highlights: 0, shadows: 15, temperature: 10, tint: 0, saturation: 10, localContrast: 0 },
      effects: { sharpness: { amount: 40, radius: 1, edges: 0 }, noise: { luminance: 30, color: 0, detail: 50 } },
    },
    'area-b': {
      id: 'area-b',
      invert: false,
      amount: 80,
      name: 'Linear',
      components: [{ id: 'base', op: 'add', kind: 'linear', geometry: { x0: 0.1, y0: 0.1, x1: 0.4, y1: 0.6 } }],
      adjustments: { exposure: -0.3, contrast: 0, highlights: -20, shadows: 0, temperature: -15, tint: 5, saturation: 0, localContrast: 20 },
      effects: {},
    },
  },
};

/** Per pixel and by position only: no apron. */
const PER_PIXEL: RecipePatch = {
  tone: { exposure: 0.2, contrast: 15, highlights: -20, shadows: 20, whites: 0, blacks: 0 },
  color: { vibrance: 10, saturation: 0 },
  finish: { vignette: 40, vignetteSize: 50, vignetteRoundness: 0, vignetteFeather: 50, grain: { amount: 30, size: 25, roughness: 50 } },
  framing: { crop: { x: 0.02, y: 0.03, width: 0.95, height: 0.94 } },
  areas: {
    'area-c': COMPOSED_AREA,
    'area-a': {
      id: 'area-a',
      invert: true,
      amount: 100,
      name: 'Radial',
      components: [{ id: 'base', op: 'add', kind: 'radial', geometry: { cx: 0.4, cy: 0.5, rx: 0.3, ry: 0.25, angle: -15, feather: 60 } }],
      adjustments: { exposure: -0.5, contrast: 0, highlights: 0, shadows: 0, temperature: 15, tint: 0, saturation: -20, localContrast: 0 },
      effects: {},
    },
  },
};

/** A small neighbourhood (noise reduction and sharpening) and the composed mask, with Rotate and Flip. */
const TURNED_QUARTER: RecipePatch = {
  areas: { 'area-c': COMPOSED_AREA },
  noise: { luminance: 30, color: 20, detail: 50 },
  sharpness: { amount: 50, radius: 1, edges: 0 },
  finish: { vignette: 25, vignetteSize: 50, vignetteRoundness: 0, vignetteFeather: 50, grain: { amount: 0, size: 25, roughness: 50 } },
  framing: { rotate: 90, flipH: true, crop: { x: 0.03, y: 0.05, width: 0.9, height: 0.88 } },
};

/**
 * The composed mask with what reads round a pixel: its strokes follow
 * edges and its brightness range is smoothed, across every tile's edge,
 * with Rotate and Flip; nothing else reaches past a pixel.
 */
const FOLLOWING_AREA = {
  ...COMPOSED_AREA,
  id: 'area-f',
  components: [
    {
      id: 'base',
      op: 'add',
      kind: 'brush',
      strokes: [
        { id: 's1', p: [1000, 9000, 10000, 10500, 19000, 9500], s: 0.05, f: 40, w: 100, e: false, g: true },
        { id: 's2', p: [10500, 1000, 9500, 19000], s: 0.04, f: 60, w: 80, e: false, g: true },
        { id: 's3', p: [10000, 10000], s: 0.02, f: 50, w: 100, e: true, g: true },
      ],
    },
    { id: 'p1', op: 'intersect', kind: 'brightness', range: { lo: 25, hi: 85, soft: 15, smooth: 60 } },
    { id: 'p2', op: 'subtract', kind: 'linear', geometry: { x0: 0.75, y0: 0.2, x1: 0.95, y1: 0.4 } },
  ],
};
const FOLLOWING_EDGES: RecipePatch = {
  areas: { 'area-f': FOLLOWING_AREA },
  framing: { rotate: 90, flipH: true },
};

const STRAIGHTENED: RecipePatch = {
  areas: { 'area-c': COMPOSED_AREA },
  noise: { luminance: 30, color: 20, detail: 50 },
  sharpness: { amount: 50, radius: 1, edges: 0 },
  framing: { angle: 7 },
};

/**
 * Spot fixes (develop::spots): a healed circle and a cloned one whose
 * sources lie across a tile's edge from them, and a healed brushed stroke
 * across the middle, under a crop. Each tile reads every spot's ring and
 * source within its apron.
 */
const SPOTS: RecipePatch = {
  framing: { crop: { x: 0.02, y: 0.03, width: 0.95, height: 0.94 } },
  spots: {
    s1: { id: 's1', mode: 'heal', shape: { kind: 'circle', cx: 0.45, cy: 0.4, r: 0.03 }, dx: 0.08, dy: 0.05, feather: 40, opacity: 100 },
    s2: { id: 's2', mode: 'clone', shape: { kind: 'circle', cx: 0.62, cy: 0.7, r: 0.02 }, dx: -0.1, dy: -0.12, feather: 10, opacity: 80 },
    s3: { id: 's3', mode: 'heal', shape: { kind: 'brush', p: [4000, 10000, 9000, 11000, 15000, 9500], r: 0.01 }, dx: 0, dy: 0.06, feather: 50, opacity: 100 },
  },
};

const PNG16 = { format: 'png', pngDepth: 16, maxLongEdge: null, metadata: 'none', quality: 1 };
const PNG8 = { format: 'png', pngDepth: 8, maxLongEdge: null, metadata: 'none', quality: 1, colorSpace: 'display-p3' };
const JPEG = { format: 'jpeg', maxLongEdge: null, metadata: 'none', quality: 0.92 };
const TIFF = { format: 'tiff', maxLongEdge: null, metadata: 'none', colorSpace: 'display-p3' };
const HDR_PNG = { format: 'hdr-png', maxLongEdge: null, metadata: 'none' };
const HDR_JPEG = { format: 'hdr-jpeg', maxLongEdge: null, metadata: 'none', quality: 0.9 };

/** The RAW sample, cropped to a part of its frame (so the files stay small enough to hand back), and a limit that makes that a few tiles. */
const RAF_SAMPLE = 'DSCF8078.RAF';
const RAF_LIMIT = 2048;
const RAF_FRAMING = { crop: { x: 0.31, y: 0.27, width: 0.42, height: 0.44 } };
/** Every stage, with the noise reduction raised (the RAW's own, which follows its measured noise) to reach far. */
const RAF_EDIT: RecipePatch = { ...EVERYTHING, noise: { luminance: 60, color: 60, detail: 50 }, framing: RAF_FRAMING };
/** The photo as it opens: the sharpening and noise reduction a RAW opens with, and the crop. */
const RAF_AS_OPENED: RecipePatch = { framing: RAF_FRAMING };

const STRAIGHTENED_SIXTEEN = { max: 1024, mean: 2, seam: 64 };
const STRAIGHTENED_JPEG = { max: 16, mean: 0.2, seam: 2 };

interface Exported {
  readonly whole: Buffer[];
  readonly tiled: Buffer[];
  readonly plan: Plan;
  readonly notes: string[];
}

/** Each of `formats` exported whole and in tiles at `limit`, the same photo and edit. */
async function exportBoth(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer } | string,
  limit: number,
  patch: RecipePatch,
  formats: readonly Record<string, unknown>[],
): Promise<Exported> {
  const started = Date.now();
  await open(page, file, '');
  const whole: Buffer[] = [];
  for (const settings of formats) whole.push(await exportBytes(page, settings, patch));
  console.log(`whole: ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const tiledAt = Date.now();
  await open(page, file, `?texture-limit=${limit}`);
  const tiled: Buffer[] = [];
  for (const settings of formats) {
    tiled.push(await exportBytes(page, settings, patch));
    expect(await page.evaluate(() => window.__photonamousTiles?.finished), `${String(settings.format)} was made in tiles`).toBe(true);
  }
  const plan = await lastPlan(page);
  const notes = await page.evaluate(() => [...(window.__photosHarnessNotes ?? [])]);
  const renderer = await page.evaluate(() => window.__photonamousEngine?.rendererName());
  console.log(`tiles on ${renderer}: ${plan.columns} × ${plan.rows}, apron ${plan.apron}, ${((Date.now() - tiledAt) / 1000).toFixed(1)} s`);
  return { whole, tiled, plan, notes };
}

/** How far a tiled file may be from the whole's, by what it holds (see the top of this file). */
interface Limits {
  readonly max: number;
  readonly mean: number;
  /**
   * The most the difference along the tiles' edges may be beyond elsewhere's.
   * In 16 bits a single texel's leak along an edge can be a half-float step
   * (32) larger than the largest elsewhere (measured: 48 against 32, at one
   * texel of 31 differing in the edges' band against 3500 elsewhere); the
   * rate check in expectNearlyWhole is what tells a seam from that.
   */
  readonly seam: number;
}
/**
 * SwiftShader's leaks, as measured (16-bit: the largest 1280 where
 * sharpening steepens an edge, on average 0.03 of a step; 8-bit: one step
 * at a hundred or so pixels), with room. On the machine's GPU the files
 * must be the same bytes.
 */
const SIXTEEN: Limits = { max: 2048, mean: 0.1, seam: 32 };
const EIGHT: Limits = { max: 2, mean: 0.001, seam: 0 };
/** JPEG: the same compression of two canvases a step apart here and there (measured: 11 at most, 0.006 on average). */
const JPEG_LIMITS: Limits = { max: 16, mean: 0.02, seam: 0 };
/**
 * A RAW photo whose file's lens corrections are in use (a RAF opens with
 * them): its layer is resampled once more, and SwiftShader rounds a tile's
 * reads of it a little differently from the whole's (measured 2026-11-30,
 * with Noise and Color noise at 60: 0.393 on average, WebGPU and WebGL
 * alike, against 0.098 with the Lens switch off; as the photo opens: 0.088
 * against 0.017). On the machine's GPU the files must still be the same
 * bytes.
 */
const RAW_LENS_SIXTEEN: Limits = { max: 2048, mean: 0.6, seam: 32 };

type Decoder = 'png' | 'tiff' | 'page';

/** The tiled file against the whole's: the same bytes, or pixels within `limits`, with no seam. */
async function expectNearlyWhole(page: Page, name: string, whole: Buffer | undefined, tiled: Buffer | undefined, plan: Plan, decoder: Decoder, limits: Limits): Promise<Difference | null> {
  if (!whole || !tiled) throw new Error(`${name}: a file is missing`);
  if (whole.equals(tiled)) {
    console.log(`${name}: the same bytes`);
    return null;
  }
  // The machine's GPU lands every read on its texel, so the tiles are exact there (but for Straighten's turn).
  if (isHardwareGpu && limits !== STRAIGHTENED_SIXTEEN && limits !== STRAIGHTENED_JPEG) expect.soft(false, `${name}: on the machine's GPU the tiles are the whole's bytes`).toBe(true);
  const decode = (bytes: Buffer) => (decoder === 'png' ? Promise.resolve(decodePng(bytes)) : decoder === 'tiff' ? Promise.resolve(decodeTiff(bytes)) : decodeInPage(page, bytes));
  const d = difference(await decode(whole), await decode(tiled), plan);
  console.log(`${name}: ${JSON.stringify(d)}`);
  expect.soft(d.max, `${name}: the largest difference`).toBeLessThanOrEqual(limits.max);
  expect.soft(d.mean, `${name}: the mean difference`).toBeLessThan(limits.mean);
  expect.soft(d.seamMax, `${name}: along the tiles' edges, against elsewhere`).toBeLessThanOrEqual(Math.max(d.elsewhereMax, 1) + limits.seam);
  expect.soft(d.seamRate, `${name}: the share that differs along the tiles' edges, against elsewhere`).toBeLessThanOrEqual(2 * d.elsewhereRate + 0.001);
  return d;
}

test.describe('exports in tiles', () => {
  test.setTimeout(20 * 60_000);

  test('every stage at once: the 16-bit PNG, the JPEG and the HDR PNG are the whole photo’s', async ({ page }) => {
    const file = { name: 'tiles.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 3000, 2000) };
    const { whole, tiled, plan, notes } = await exportBoth(page, file, 2048, EVERYTHING, [PNG16, JPEG, HDR_PNG]);
    expect(notes).toEqual([]);
    expect(plan.tiles.length).toBeGreaterThan(1);
    expect(plan.apron).toBeGreaterThan(200);
    await expectNearlyWhole(page, 'every stage, 16-bit PNG', whole[0], tiled[0], plan, 'png', SIXTEEN);
    await expectNearlyWhole(page, 'every stage, JPEG', whole[1], tiled[1], plan, 'page', JPEG_LIMITS);
    await expectNearlyWhole(page, 'every stage, HDR PNG', whole[2], tiled[2], plan, 'png', SIXTEEN);
  });

  test('per pixel and by position in a 3 × 3 grid: the TIFF, the 8-bit PNG and the HDR JPEG are the whole photo’s', async ({ page }) => {
    const file = { name: 'grid.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1500, 1500) };
    const { whole, tiled, plan } = await exportBoth(page, file, 640, PER_PIXEL, [TIFF, PNG8, HDR_JPEG]);
    expect([plan.columns, plan.rows]).toEqual([3, 3]);
    expect(plan.apron).toBe(0);
    await expectNearlyWhole(page, '3 × 3, TIFF', whole[0], tiled[0], plan, 'tiff', SIXTEEN);
    await expectNearlyWhole(page, '3 × 3, 8-bit PNG', whole[1], tiled[1], plan, 'png', EIGHT);
    // The gain-map JPEG's base picture, as a browser without HDR shows it.
    await expectNearlyWhole(page, '3 × 3, HDR JPEG', whole[2], tiled[2], plan, 'page', JPEG_LIMITS);
  });

  test('spot fixes: each tile reads every spot’s source and ring within its apron, so the tiles are the whole photo’s', async ({ page }) => {
    const file = { name: 'spots.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1800, 1200) };
    const { whole, tiled, plan } = await exportBoth(page, file, 1024, SPOTS, [PNG16, JPEG]);
    expect(plan.tiles.length).toBeGreaterThan(1);
    // The largest spot's ring (1.25 r + 2 on each side) and its source's offset, in the photo's own pixels.
    expect(plan.apron).toBeGreaterThan(0.08 * 1800);
    await expectNearlyWhole(page, 'spot fixes, 16-bit PNG', whole[0], tiled[0], plan, 'png', SIXTEEN);
    await expectNearlyWhole(page, 'spot fixes, JPEG', whole[1], tiled[1], plan, 'page', JPEG_LIMITS);
  });

  test('Rotate and Flip: the tiles’ windows are turned as the whole is', async ({ page }) => {
    const file = { name: 'turned.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1600, 1000) };
    // 860 makes 2 × 2 tiles whose edges are clear of this picture's hard
    // lines. SwiftShader's rounding differs from the whole's along those
    // lines whatever the tiles are (the same rows differ under any plan),
    // and an edge that lands beside one would be read as a seam.
    const { whole, tiled, plan } = await exportBoth(page, file, 860, TURNED_QUARTER, [PNG16]);
    expect([plan.columns, plan.rows]).toEqual([2, 2]);
    const a = decodePng(whole[0] ?? Buffer.alloc(0));
    expect([a.width, a.height]).toEqual([880, 1440]);
    await expectNearlyWhole(page, 'Rotate and Flip, 16-bit PNG', whole[0], tiled[0], plan, 'png', SIXTEEN);
  });

  test('a smoothed range and strokes that follow edges: the tiles’ apron holds what they read, and the tiles are the whole’s', async ({ page }) => {
    const file = { name: 'edges.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1600, 1000) };
    const { whole, tiled, plan } = await exportBoth(page, file, 1024, FOLLOWING_EDGES, [PNG16]);
    expect(plan.tiles.length).toBeGreaterThan(1);
    // The widest stroke's radius (5 % of 1600) and two pixels.
    expect(plan.apron).toBeGreaterThanOrEqual(82);
    await expectNearlyWhole(page, 'masks that read round a pixel, 16-bit PNG', whole[0], tiled[0], plan, 'png', SIXTEEN);
  });

  test('Straighten: the tiles differ from the whole by a bilinear read’s rounding, and no more at their edges', async ({ page }) => {
    const file = { name: 'straight.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1800, 1200) };
    const { whole, tiled, plan } = await exportBoth(page, file, 1024, STRAIGHTENED, [PNG16, JPEG]);
    expect(plan.tiles.length).toBeGreaterThan(1);
    // A few 8-bit steps at most where the turned picture has hard edges; on average far less than one.
    await expectNearlyWhole(page, 'Straighten, 16-bit PNG', whole[0], tiled[0], plan, 'png', STRAIGHTENED_SIXTEEN);
    await expectNearlyWhole(page, 'Straighten, JPEG', whole[1], tiled[1], plan, 'page', STRAIGHTENED_JPEG);
  });

  test('a RAW photo’s tiles are rendered from windows of its frame and are the whole photo’s', async ({ page }) => {
    const dir = process.env.LOPSY_RAF_SAMPLES;
    const name = dir && existsSync(dir) ? readdirSync(dir).find((f) => f === RAF_SAMPLE) : undefined;
    test.skip(!dir || !name, 'Set LOPSY_RAF_SAMPLES to the sample-raf-images folder to run this test');
    // A path: a camera file is larger than Playwright takes as a buffer.
    const { whole, tiled, plan } = await exportBoth(page, join(dir ?? '', name ?? ''), RAF_LIMIT, RAF_EDIT, [PNG16]);
    expect(plan.tiles.length).toBeGreaterThan(1);
    await expectNearlyWhole(page, 'RAW, 16-bit PNG', whole[0], tiled[0], plan, 'png', RAW_LENS_SIXTEEN);
  });

  test('a RAW photo as it opens, with its own sharpening and noise reduction: the tiles are the whole photo’s', async ({ page }) => {
    const dir = process.env.LOPSY_RAF_SAMPLES;
    const name = dir && existsSync(dir) ? readdirSync(dir).find((f) => f === RAF_SAMPLE) : undefined;
    test.skip(!dir || !name, 'Set LOPSY_RAF_SAMPLES to the sample-raf-images folder to run this test');
    const { whole, tiled, plan } = await exportBoth(page, join(dir ?? '', name ?? ''), RAF_LIMIT, RAF_AS_OPENED, [PNG16]);
    expect(plan.tiles.length).toBeGreaterThan(1);
    // The defaults sharpen and reduce noise: the tiles carry an apron for them.
    expect(plan.apron).toBeGreaterThan(0);
    await expectNearlyWhole(page, 'RAW as it opens, 16-bit PNG', whole[0], tiled[0], plan, 'png', RAW_LENS_SIXTEEN);
  });
});

/**
 * The export's photo (output sharpening and a watermark, engine/CLAUDE.md)
 * is drawn on each tile at the photo's own size, the sharpening's reach in
 * the apron and the mark placed in the whole photo's pixels, so a tiled file
 * is the whole one as before. At another size than the photo's own the
 * browser resizes the assembled picture after the engine: the mark is drawn
 * over it there, and the sharpening is left out and said.
 */
/** In the middle of a 3 × 3 grid of a 1500-pixel photo, across two tiles' edges; narrower than the 640 the tests take the GPU's limit to be, which caps the mark's canvas (a wider line is set smaller to fit it). */
const MARK = { enabled: true, text: 'Tiles 2026 Fg', font: 'inter', size: 6, opacity: 0.8, color: 'white', place: 'center', margin: 3 };
const SHARPEN = { for: 'glossy', amount: 'high' };
const UNSHARPENED = 'Output sharpening was not applied to this photo: this device’s graphics had to resize it after rendering.';

/** Where the app's mark lies on a photo of `photo` pixels (engine/watermark-canvas.ts, through the harness). */
async function markRect(page: Page, photo: { width: number; height: number }, watermark: Record<string, unknown>): Promise<Rect> {
  const rect = await page.evaluate(
    async ({ photo, watermark }) => {
      const draw = window.__photosHarnessWatermark;
      if (!draw) throw new Error('no watermark hook');
      const mark = await draw(photo, watermark, 16384);
      return mark && { x: mark.x, y: mark.y, width: mark.canvas.width, height: mark.canvas.height };
    },
    { photo, watermark },
  );
  if (!rect) throw new Error('no mark for this photo');
  return rect;
}

test.describe('the export’s photo in tiles', () => {
  test.setTimeout(20 * 60_000);

  test('sharpened and watermarked: the JPEG, 16-bit PNG, TIFF, HDR PNG and HDR JPEG are the whole photo’s, the mark across the tiles’ edges', async ({ page }) => {
    const file = { name: 'grid.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1500, 1500) };
    const photo = { sharpen: SHARPEN, watermark: MARK };
    const formats = [JPEG, PNG16, TIFF, HDR_PNG, HDR_JPEG].map((f) => ({ ...f, ...photo }));
    const { whole, tiled, plan, notes } = await exportBoth(page, file, 640, PER_PIXEL, formats);
    expect(notes).toEqual([]);
    expect([plan.columns, plan.rows]).toEqual([3, 3]);
    // The edit reaches no neighbours (an apron of 0 without the sharpening); the sharpening reaches 3 pixels, which
    // the apron takes, rounded up to even (tile-plan.ts).
    expect(plan.apron).toBe(4);
    // The mark lies across the tiles' edges.
    const own = decodePng(tiled[1] ?? Buffer.alloc(0));
    const rect = await markRect(page, { width: own.width, height: own.height }, MARK);
    const crossed = plan.tiles.filter(({ kept }) => kept.x < rect.x + rect.width && rect.x < kept.x + kept.width && kept.y < rect.y + rect.height && rect.y < kept.y + kept.height);
    console.log(`the mark ${JSON.stringify(rect)} lies on ${crossed.length} tiles`);
    expect(crossed.length).toBeGreaterThanOrEqual(2);
    await expectNearlyWhole(page, 'marked, JPEG', whole[0], tiled[0], plan, 'page', JPEG_LIMITS);
    await expectNearlyWhole(page, 'marked, 16-bit PNG', whole[1], tiled[1], plan, 'png', SIXTEEN);
    await expectNearlyWhole(page, 'marked, TIFF', whole[2], tiled[2], plan, 'tiff', SIXTEEN);
    await expectNearlyWhole(page, 'marked, HDR PNG', whole[3], tiled[3], plan, 'png', SIXTEEN);
    await expectNearlyWhole(page, 'marked, HDR JPEG', whole[4], tiled[4], plan, 'page', JPEG_LIMITS);
    // And it is there: the whole 16-bit PNG without it differs inside the mark only.
    await open(page, file, '');
    const unmarked = decodePng(await exportBytes(page, { ...PNG16, sharpen: SHARPEN }, PER_PIXEL));
    let inside = 0;
    let outside = 0;
    const marked = decodePng(whole[1] ?? Buffer.alloc(0));
    for (let y = 0; y < own.height; y++) {
      for (let x = 0; x < own.width; x++) {
        const i = (y * own.width + x) * own.channels;
        const differs = [0, 1, 2].some((ch) => marked.data[i + ch] !== unmarked.data[i + ch]);
        if (!differs) continue;
        if (x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) inside++;
        else outside++;
      }
    }
    expect(inside).toBeGreaterThan(1000);
    expect(outside).toBe(0);
  });

  test('in tiles at another size than the photo’s own: the mark is drawn after the resize, and the sharpening is said to be left out', async ({ page }) => {
    const file = { name: 'wide.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1600, 1100) };
    await open(page, file, '?texture-limit=640');
    // An 8-bit PNG, drawn into the tiles' canvas as a JPEG is, and lossless, so the mark can be compared exactly.
    const smaller = { format: 'png', pngDepth: 8, metadata: 'none', size: { mode: 'long', px: 1200 } };
    const plain = await exportBytes(page, smaller, PER_PIXEL);
    expect(await page.evaluate(() => window.__photonamousTiles?.finished), 'made in tiles').toBe(true);
    expect(await page.evaluate(() => window.__photosHarnessNotes)).toEqual([]);
    const marked = await exportBytes(page, { ...smaller, sharpen: SHARPEN, watermark: MARK }, PER_PIXEL);
    expect(await page.evaluate(() => window.__photonamousTiles?.finished), 'made in tiles').toBe(true);
    expect(await page.evaluate(() => window.__photosHarnessNotes)).toEqual([UNSHARPENED]);
    const a = await decodeInPage(page, plain);
    const b = await decodeInPage(page, marked);
    const rect = await markRect(page, { width: a.width, height: a.height }, MARK);
    let inside = 0;
    let outsideSum = 0;
    let outsideValues = 0;
    for (let y = 0; y < a.height; y++) {
      for (let x = 0; x < a.width; x++) {
        const isInside = x >= rect.x - 8 && x < rect.x + rect.width + 8 && y >= rect.y - 8 && y < rect.y + rect.height + 8;
        for (let ch = 0; ch < 3; ch++) {
          const i = (y * a.width + x) * 4 + ch;
          const d = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
          if (isInside) inside += d > 24 ? 1 : 0;
          else {
            outsideSum += d;
            outsideValues++;
          }
        }
      }
    }
    console.log(`at 1200 in tiles: ${inside} values changed by the mark, ${(outsideSum / outsideValues).toFixed(4)} on average outside it`);
    expect(inside).toBeGreaterThan(1000);
    // Not sharpened: outside the mark nothing moves.
    expect(outsideSum / outsideValues).toBe(0);
    // Drawn once, at its opacity, over the resized picture: the browser's own drawing of it over the unmarked file.
    const over = await markedByBrowser(page, plain, { width: a.width, height: a.height }, MARK);
    const d = regionDifference(b, over.image, over.rect);
    console.log(`at 1200 in tiles, against the browser’s mark: ${JSON.stringify(d)}`);
    expect(d.outside.count).toBe(0);
    expect(d.inside.max).toBeLessThanOrEqual(1);
  });
});

/**
 * A JPEG smaller than the held image, from the held image (sized by its
 * short edge, so the export renderer loads the full size rather than the
 * working image): what an export is when no tiles are made, before and
 * after a tile run.
 */
const SMALL_FROM_HELD = { ...JPEG, size: { mode: 'short', px: 400 } };

test.describe('when tiles cannot be made', () => {
  test.setTimeout(10 * 60_000);
  const DETAILS: RecipePatch = { localContrast: { large: 50, small: 40, haze: 0 } };

  test('an apron that leaves no workable tile exports at the held size, and says so', async ({ page }) => {
    const file = { name: 'wide.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1600, 1100) };
    await open(page, file, '?texture-limit=640');
    const png = decodePng(await exportBytes(page, PNG16, DETAILS));
    expect([png.width, png.height]).toEqual([638, 439]);
    expect(await page.evaluate(() => window.__photonamousTiles?.plan)).toBeNull();
    expect(await page.evaluate(() => window.__photosHarnessNotes)).toEqual([
      'This photo could not be exported at its full size of 1600 × 1100 a part at a time with these settings, so it was exported at 638 × 439.',
    ]);
  });

  test('a tile that fails exports at the held size, says so, and leaves the engine as it was', async ({ page }) => {
    const file = { name: 'wide.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1600, 1100) };
    await open(page, file, '?texture-limit=640');
    const small = SMALL_FROM_HELD;
    const before = await exportBytes(page, small, PER_PIXEL);
    await page.evaluate(() => {
      window.__photonamousTiles = { plan: null, done: 0, finished: false, failAt: 2 };
    });
    const png = decodePng(await exportBytes(page, PNG16, PER_PIXEL));
    expect([png.width, png.height]).toEqual([606, 413]);
    expect(await page.evaluate(() => window.__photonamousTiles?.done)).toBe(2);
    const notes = await page.evaluate(() => window.__photosHarnessNotes ?? []);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^This photo could not be exported at its full size of 1520 × 1034 a part at a time \(.*tile 2 failed.*\), so it was exported at 606 × 413\.$/);
    // The held image is back: a small export is what it was before the tiles.
    expect((await exportBytes(page, small, PER_PIXEL)).equals(before)).toBe(true);
    // And tiles work again.
    await page.evaluate(() => {
      window.__photonamousTiles = { plan: null, done: 0, finished: false, failAt: null };
    });
    const full = decodePng(await exportBytes(page, PNG16, PER_PIXEL));
    expect([full.width, full.height]).toEqual([1520, 1034]);
  });

  test('a cancelled export stops between tiles and leaves the engine as it was', async ({ page }) => {
    const file = { name: 'wide.jpg', mimeType: 'image/jpeg', buffer: await picture(page, 1600, 1100) };
    await open(page, file, '?texture-limit=640');
    const small = SMALL_FROM_HELD;
    const before = await exportBytes(page, small, PER_PIXEL);
    const cancelled = exportBytes(page, PNG16, PER_PIXEL, true).then(
      () => 'finished',
      (err: unknown) => String(err),
    );
    await page.waitForFunction(() => (window.__photonamousTiles?.done ?? 0) >= 1, undefined, { timeout: 120_000 });
    await page.evaluate(() => {
      if (window.__photosHarnessAbort) window.__photosHarnessAbort.aborted = true;
    });
    expect(await cancelled).toMatch(/cancelled/);
    expect(await page.evaluate(() => window.__photonamousTiles?.finished)).toBe(false);
    expect(await page.evaluate(() => window.__photosHarnessNotes)).toEqual([]);
    expect((await exportBytes(page, small, PER_PIXEL)).equals(before)).toBe(true);
  });
});
