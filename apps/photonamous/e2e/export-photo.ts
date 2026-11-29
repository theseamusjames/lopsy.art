import { inflateSync } from 'node:zlib';
import { expect, type Page } from './test';
import { waitForReady } from './harness';

/**
 * Helpers for the specs that make exports through the Edit harness's
 * export renderer, the app's export path (`__photosHarnessExport`), and
 * read the files back: export-tiles.spec.ts, and the export's photo
 * (sharpening, a watermark) and its preview in export-frame.spec.ts. The
 * test reads the files the app wrote; the app itself never decodes pixels
 * in TypeScript.
 */

declare global {
  interface Window {
    __photosHarnessExport?: (settings: Record<string, unknown>, recipe?: unknown, abort?: { aborted: boolean }) => Promise<Blob>;
    __photosHarnessPreview?: (settings: Record<string, unknown>, maxLongEdge: number, options?: Record<string, unknown>) => Promise<PreviewMeta & { blob: Blob }>;
    __photosHarnessWatermark?: (
      photo: { width: number; height: number },
      watermark: Record<string, unknown>,
      maxSide: number,
    ) => Promise<{ canvas: HTMLCanvasElement; x: number; y: number; opacity: number } | null>;
    __photosHarnessStep?: (recipe: unknown) => void;
    __photosHarnessNotes?: string[];
  }
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What `renderExportPreview` says of its drawing (engine/export-renderer.ts `ExportPreview`, less its blob). */
export interface PreviewMeta {
  readonly width: number;
  readonly height: number;
  readonly photo: { readonly width: number; readonly height: number };
  readonly isFramed: boolean;
  readonly view: 'fit' | 'actual';
  readonly crop: Rect | null;
  readonly showsSharpening: boolean;
  readonly showsGamutWarning: boolean;
}

export interface Decoded {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  /** 8- or 16-bit values, row by row. */
  readonly data: Uint16Array;
}

/** Opens `file` in the Edit harness, with the query (an override) for the page, and waits for it. */
export async function openInHarness(page: Page, file: { name: string; mimeType: string; buffer: Buffer } | string, query = ''): Promise<void> {
  await page.goto(`/edit-harness.html${query}`);
  await expect(page.getByTestId('harness-file')).toBeAttached();
  await page.getByTestId('harness-file').setInputFiles(file);
  await waitForReady(page, 240_000);
}

/** The open photo exported through the export renderer with `settings` (over the defaults) and its own recipe. */
export async function harnessExport(page: Page, settings: Record<string, unknown>): Promise<Buffer> {
  const base64 = await page.evaluate(async (settings) => {
    const run = window.__photosHarnessExport;
    if (!run) throw new Error('no export hook');
    const bytes = new Uint8Array(await (await run(settings)).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }, settings);
  return Buffer.from(base64, 'base64');
}

/** The Export dialog's preview of the open photo with `settings`, and what it says of itself. */
export async function harnessPreview(page: Page, settings: Record<string, unknown>, maxLongEdge: number, options?: Record<string, unknown>): Promise<{ bytes: Buffer; meta: PreviewMeta }> {
  const { base64, meta } = await page.evaluate(
    async ({ settings, maxLongEdge, options }) => {
      const run = window.__photosHarnessPreview;
      if (!run) throw new Error('no preview hook');
      const { blob, ...meta } = await run(settings, maxLongEdge, options);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { base64: btoa(binary), meta };
    },
    { settings, maxLongEdge, options },
  );
  return { bytes: Buffer.from(base64, 'base64'), meta };
}

/** The open version's recipe changed by `patch` (deep-merged), as its next step. */
export async function editHarnessRecipe(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate((patch) => {
    const merge = (a: unknown, b: unknown): unknown => {
      if (typeof a !== 'object' || a === null || Array.isArray(a) || typeof b !== 'object' || b === null || Array.isArray(b)) return b;
      const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
      for (const [k, v] of Object.entries(b as Record<string, unknown>)) out[k] = merge(out[k], v);
      return out;
    };
    const base = (window as unknown as { __photosHarness?: { recipe: unknown } }).__photosHarness?.recipe;
    if (!window.__photosHarnessStep) throw new Error('no step hook');
    Reflect.set(window, '__hooksBeforeStep', [window.__photosHarnessExport, window.__photosHarnessPreview]);
    window.__photosHarnessStep(merge(base, patch));
  }, patch);
  // The hooks render the version shown, which the page takes up on its next render.
  await page.waitForFunction(() => {
    const before = Reflect.get(window, '__hooksBeforeStep') as unknown[];
    return window.__photosHarnessExport !== before[0] && window.__photosHarnessPreview !== before[1];
  });
}

// ---- reading the files -----------------------------------------------------

/** A PNG's pixels (8 or 16 bits, RGB or RGBA), unfiltered here. */
export function decodePng(bytes: Buffer): Decoded {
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
    for (let i = 0; i < width * channels; i++) {
      out[y * width * channels + i] = bytesPer === 2 ? row.readUInt16BE(i * 2) : (row[i] ?? 0);
    }
    prev = row;
  }
  return { width, height, channels, data: out };
}

/** The engine's 16-bit RGBA TIFF (little-endian, Deflate strips, horizontal predictor), unpacked here. */
export function decodeTiff(bytes: Buffer): Decoded {
  const ifd = bytes.readUInt32LE(4);
  const count = bytes.readUInt16LE(ifd);
  const tags = new Map<number, { type: number; count: number; value: number }>();
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12;
    const type = bytes.readUInt16LE(at + 2);
    const n = bytes.readUInt32LE(at + 4);
    tags.set(bytes.readUInt16LE(at), { type, count: n, value: type === 3 && n === 1 ? bytes.readUInt16LE(at + 8) : bytes.readUInt32LE(at + 8) });
  }
  const tag = (id: number) => {
    const t = tags.get(id);
    if (!t) throw new Error(`no TIFF tag ${id}`);
    return t;
  };
  const width = tag(256).value;
  const height = tag(257).value;
  const rowsPerStrip = tag(278).value;
  const list = (id: number): number[] => {
    const t = tag(id);
    if (t.count === 1) return [t.value];
    return Array.from({ length: t.count }, (_, i) => (t.type === 3 ? bytes.readUInt16LE(t.value + i * 2) : bytes.readUInt32LE(t.value + i * 4)));
  };
  const offsets = list(273);
  const lengths = list(279);
  const out = new Uint16Array(width * height * 4);
  offsets.forEach((offset, strip) => {
    const raw = inflateSync(bytes.subarray(offset, offset + (lengths[strip] ?? 0)));
    const rows = Math.min(rowsPerStrip, height - strip * rowsPerStrip);
    for (let r = 0; r < rows; r++) {
      const y = strip * rowsPerStrip + r;
      for (let i = 0; i < width * 4; i++) {
        const v = raw.readUInt16LE((r * width * 4 + i) * 2);
        // Predictor 2: each sample is the difference from the same channel of the pixel to its left.
        out[y * width * 4 + i] = i >= 4 ? (v + (out[y * width * 4 + i - 4] ?? 0)) & 0xffff : v;
      }
    }
  });
  return { width, height, channels: 4, data: out };
}

/** A JPEG's, PNG's or WebP's 8-bit RGBA pixels, decoded by the browser with no colour conversion, optionally resized by it. */
export async function decodeInPage(page: Page, bytes: Buffer, resize?: { width: number; height: number }): Promise<Decoded> {
  const values = await page.evaluate(
    async ({ base64, resize }) => {
      const binary = atob(base64);
      const data = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const options: ImageBitmapOptions = resize
        ? { colorSpaceConversion: 'none', resizeWidth: resize.width, resizeHeight: resize.height, resizeQuality: 'high' }
        : { colorSpaceConversion: 'none' };
      const bitmap = await createImageBitmap(new Blob([data]), options);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let out = '';
      for (let i = 0; i < pixels.length; i += 0x8000) out += String.fromCharCode(...pixels.subarray(i, i + 0x8000));
      return { width: bitmap.width, height: bitmap.height, data: btoa(out) };
    },
    { base64: bytes.toString('base64'), resize },
  );
  return { width: values.width, height: values.height, channels: 4, data: Uint16Array.from(Buffer.from(values.data, 'base64')) };
}

/**
 * `base` (an 8-bit file of the photo at `photo` pixels, its photo at
 * `offset` in it) with the watermark laid over it by the browser, as an
 * export draws the mark: the app's own mark canvas for that size, drawn at
 * its opacity over the picture's encoded values. And where the mark lies,
 * in the file's pixels.
 */
export async function markedByBrowser(
  page: Page,
  base: Buffer,
  photo: { width: number; height: number },
  watermark: Record<string, unknown>,
  offset = { x: 0, y: 0 },
): Promise<{ image: Decoded; rect: Rect }> {
  const values = await page.evaluate(
    async ({ base64, photo, watermark, offset }) => {
      const binary = atob(base64);
      const data = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([data]), { colorSpaceConversion: 'none' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.drawImage(bitmap, 0, 0);
      const draw = window.__photosHarnessWatermark;
      if (!draw) throw new Error('no watermark hook');
      const mark = await draw(photo, watermark, 16384);
      if (!mark) throw new Error('no mark for this photo');
      ctx.globalAlpha = mark.opacity;
      ctx.drawImage(mark.canvas, offset.x + mark.x, offset.y + mark.y);
      const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let out = '';
      for (let i = 0; i < pixels.length; i += 0x8000) out += String.fromCharCode(...pixels.subarray(i, i + 0x8000));
      const rect = { x: offset.x + mark.x, y: offset.y + mark.y, width: mark.canvas.width, height: mark.canvas.height };
      return { width: bitmap.width, height: bitmap.height, data: btoa(out), rect };
    },
    { base64: base.toString('base64'), photo, watermark, offset },
  );
  return { image: { width: values.width, height: values.height, channels: 4, data: Uint16Array.from(Buffer.from(values.data, 'base64')) }, rect: values.rect };
}

export interface RegionDifference {
  /** Of R, G and B inside the rectangle (`inside`) and outside it (`outside`): the largest difference, the mean, and how many values differ. */
  readonly inside: { readonly max: number; readonly mean: number; readonly count: number };
  readonly outside: { readonly max: number; readonly mean: number; readonly count: number };
}

function contains(r: Rect | null, x: number, y: number, grow: number): boolean {
  return r !== null && x >= r.x - grow && x < r.x + r.width + grow && y >= r.y - grow && y < r.y + r.height + grow;
}

/**
 * Two pictures of one size compared inside and outside `rect` (grown by
 * `grow` pixels, for a JPEG's blocks), within `area` of them (all of them
 * when null).
 */
export function regionDifference(a: Decoded, b: Decoded, rect: Rect | null, grow = 0, area: Rect | null = null): RegionDifference {
  expect([a.width, a.height], 'the two pictures are the same size').toEqual([b.width, b.height]);
  const sums = { inside: [0, 0, 0, 0], outside: [0, 0, 0, 0] };
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (area && !contains(area, x, y, 0)) continue;
      const s = contains(rect, x, y, grow) ? sums.inside : sums.outside;
      for (let ch = 0; ch < 3; ch++) {
        const d = Math.abs((a.data[(y * a.width + x) * a.channels + ch] ?? 0) - (b.data[(y * b.width + x) * b.channels + ch] ?? 0));
        s[0] = Math.max(s[0] ?? 0, d);
        s[1] = (s[1] ?? 0) + d;
        s[2] = (s[2] ?? 0) + (d > 0 ? 1 : 0);
        s[3] = (s[3] ?? 0) + 1;
      }
    }
  }
  const of = (s: number[]) => ({ max: s[0] ?? 0, mean: (s[1] ?? 0) / Math.max(1, s[3] ?? 0), count: s[2] ?? 0 });
  return { inside: of(sums.inside), outside: of(sums.outside) };
}

/** The part `rect` of `image`, as a picture of its own. */
export function cropped(image: Decoded, rect: Rect): Decoded {
  const data = new Uint16Array(rect.width * rect.height * image.channels);
  for (let y = 0; y < rect.height; y++) {
    const from = ((rect.y + y) * image.width + rect.x) * image.channels;
    data.set(image.data.subarray(from, from + rect.width * image.channels), y * rect.width * image.channels);
  }
  return { width: rect.width, height: rect.height, channels: image.channels, data };
}

/** The mean of R, G and B over `rect`, and how far its pixels stray from it. */
export function regionStats(image: Decoded, rect: Rect): { readonly mean: [number, number, number]; readonly spread: number } {
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      for (let ch = 0; ch < 3; ch++) sum[ch] = (sum[ch] ?? 0) + (image.data[(y * image.width + x) * image.channels + ch] ?? 0);
      n++;
    }
  }
  const mean: [number, number, number] = [(sum[0] ?? 0) / n, (sum[1] ?? 0) / n, (sum[2] ?? 0) / n];
  let spread = 0;
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      for (let ch = 0; ch < 3; ch++) spread = Math.max(spread, Math.abs((image.data[(y * image.width + x) * image.channels + ch] ?? 0) - mean[ch]));
    }
  }
  return { mean, spread };
}

/** The bounding box of the pixels where `a` and `b` differ by more than `threshold` in some channel, and how many there are; null when none do. */
export function changedBox(a: Decoded, b: Decoded, threshold: number): (Rect & { readonly count: number }) | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let count = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      let isChanged = false;
      for (let ch = 0; ch < 3 && !isChanged; ch++) {
        isChanged = Math.abs((a.data[(y * a.width + x) * a.channels + ch] ?? 0) - (b.data[(y * b.width + x) * b.channels + ch] ?? 0)) > threshold;
      }
      if (!isChanged) continue;
      count++;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return count === 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1, count };
}
