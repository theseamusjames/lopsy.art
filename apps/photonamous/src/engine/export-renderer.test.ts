// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Recipe } from '@lopsy/photos-core/library/recipe';
import type { PhotoFacts } from '@lopsy/photos-core/library/detail-defaults';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/settings';
import { DEFAULT_WATERMARK } from '@lopsy/photos-core/export/watermark';
import { harnessAsset, harnessVersion } from '../edit/standalone-asset';
import type { DevelopEngine, ExportOptions } from './develop-engine';
import { createEngineExportRenderer, type ReducedExport } from './export-renderer';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';
import { readId } from '@lopsy/photos-core/core/id';

interface FakeEngine {
  readonly engine: DevelopEngine;
  readonly loads: string[];
  /** The photo facts each load was given. */
  readonly facts: PhotoFacts[];
  readonly recipes: Recipe[];
  readonly exports: ExportOptions[];
  isDisposed: boolean;
  /** Whether its GPU objects are gone. */
  isLost: boolean;
  /** The resolution the photo is loaded at; ensureFullResolution raises it in place. */
  resolution: 'working' | 'full';
  upgrades: number;
  /** The document at the photo's own size when the engine would make tiles of it (`tiledExportSize`). */
  own: { width: number; height: number } | null;
  /** The largest side the GPU draws (`largestDrawnSide`). */
  limit: number;
  /** Long edges asked of `renderPreviews`, one call after another. */
  previews: number[];
  /** Marks the engine lost and tells its `onLost` listeners, as the GPU's loss does. */
  lose(): void;
}

function fakeEngine(): FakeEngine {
  const fake: FakeEngine = {
    loads: [],
    facts: [],
    recipes: [],
    exports: [],
    isDisposed: false,
    isLost: false,
    resolution: 'working',
    upgrades: 0,
    own: null,
    limit: 16384,
    previews: [],
    engine: undefined as unknown as DevelopEngine,
    lose: () => {
      fake.isLost = true;
      for (const listener of [...lostListeners]) listener();
    },
  };
  const lostListeners = new Set<() => void>();
  const engine: Partial<DevelopEngine> = {
    setGrainSeed: () => undefined,
    load: async (source, _format, facts, _onProgress, options) => {
      fake.loads.push(await source.text());
      fake.facts.push(facts);
      fake.resolution = options?.resolution === 'full' ? 'full' : 'working';
      return { width: 10, height: 10 };
    },
    // The working image is half the full size each way.
    imageSize: () => (fake.resolution === 'full' ? { width: 4000, height: 3000 } : { width: 2000, height: 1500 }),
    fullResolutionSize: () => ({ width: 4000, height: 3000 }),
    largestDrawnSide: () => fake.limit,
    renderPreviews: async (maxSizes) => {
      fake.previews.push(...maxSizes);
      return maxSizes.map(() => new Blob(['p'], { type: 'image/jpeg' }));
    },
    tiledExportSize: () => fake.own,
    canExportHdr: () => true,
    isFullResolution: () => fake.resolution === 'full',
    ensureFullResolution: async () => {
      fake.upgrades++;
      fake.resolution = 'full';
    },
    setRecipe: (recipe) => {
      fake.recipes.push(recipe);
    },
    exportImage: async (options) => {
      fake.exports.push(options);
      return new Blob(['x'], { type: options.format === 'png' ? 'image/png' : 'image/jpeg' });
    },
    isLost: () => fake.isLost,
    onLost: (listener) => {
      lostListeners.add(listener);
      return () => lostListeners.delete(listener);
    },
    dispose: () => {
      fake.isDisposed = true;
    },
  };
  return Object.assign(fake, { engine: engine as DevelopEngine });
}

const assetA = harnessAsset(readId('a'), 'a.jpg', 1, 'jpeg', 'image/jpeg');
const assetB = harnessAsset(readId('b'), 'b.jpg', 1, 'jpeg', 'image/jpeg');
const warm: Recipe = recipeOf({ tone: { exposure: 1 } });

describe('createEngineExportRenderer', () => {
  let fakes: FakeEngine[];
  let loadOriginal: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    fakes = [];
    loadOriginal = vi.fn(async (asset: { id: string }) => new Blob([asset.id]));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderer(own: FakeEngine['own'] = null, onNote?: (note: string, reduced: ReducedExport) => void) {
    return createEngineExportRenderer({
      loadOriginal: loadOriginal as unknown as (asset: typeof assetA, signal: AbortSignal) => Promise<Blob>,
      idleMs: 1000,
      createEngine: async () => {
        const f = fakeEngine();
        f.own = own;
        fakes.push(f);
        return f.engine;
      },
      ...(onNote ? { onNote } : {}),
    });
  }

  it('sizes a photo made in tiles from its own size, and says the held image’s size for an export that is not', async () => {
    const notes: unknown[] = [];
    // Held at 4000 × 3000; its own size 8000 × 6000.
    const r = renderer({ width: 8000, height: 6000 }, (note, reduced) => notes.push([note, reduced]));
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    await r.render(assetA, version, DEFAULT_EXPORT_SETTINGS, signal);
    const original = fakes[0]?.exports.at(-1);
    expect(original).toMatchObject({ format: 'jpeg', size: { width: 8000, height: 6000 }, reducedSize: null, signal });
    original?.onReduced?.('made smaller', 'failed');
    expect(notes).toEqual([['made smaller', { format: assetA.format, cause: 'failed' }]]);
    const long = { size: { mode: 'long' as const, px: 5000 } };
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, ...long }, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ size: { width: 5000, height: 3750 }, reducedSize: null });
    const short = { size: { mode: 'short' as const, px: 1500 } };
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, ...short }, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ size: { width: 2000, height: 1500 }, reducedSize: { width: 2000, height: 1500 } });
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-png' }, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'hdr-png', size: { width: 8000, height: 6000 }, reducedSize: null });
  });

  const BORDER = { size: 100, unit: 'px' as const, color: '#102030', outerRadius: 0, innerRadius: 0, filmEdge: true };

  it('a framed export: the photo at the size of its rectangle, at full size, with the frame and the photo’s seed', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const bordered = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: null, background: '#ffffff', border: BORDER } };
    await r.render(assetA, version, bordered, signal);
    const [f] = fakes;
    expect(f?.resolution).toBe('full');
    const options = f?.exports.at(-1);
    expect(options).toMatchObject({ format: 'jpeg', quality: 0.9, colorSpace: 'srgb', size: { width: 4000, height: 3000 } });
    expect(options?.frame).toMatchObject({ width: 4200, height: 3200, photo: { x: 100, y: 100, width: 4000, height: 3000 }, borderColor: '#102030', filmEdge: true });
    expect(typeof options?.frameSeed).toBe('number');
    // Never in tiles: nothing about them is passed.
    expect(options && 'reducedSize' in options).toBe(false);
    expect(options && 'onReduced' in options).toBe(false);

    // A fixed size: the photo fitted inside, whatever the size setting says.
    const fixed = { ...DEFAULT_EXPORT_SETTINGS, size: { mode: 'long' as const, px: 500 }, frame: { canvas: { width: 1080, height: 1350 }, background: '#ffffff', border: null } };
    await r.render(assetA, version, fixed, signal);
    expect(f?.exports.at(-1)).toMatchObject({ size: { width: 1080, height: 810 }, frame: { width: 1080, height: 1350, photo: { x: 0, y: 270 } } });

    // A TIFF is the photo's full size with its border; an HDR file is never enlarged and carries no colour space.
    await r.render(assetA, version, { ...bordered, format: 'tiff', colorSpace: 'rec2020' }, signal);
    expect(f?.exports.at(-1)).toMatchObject({ format: 'tiff', colorSpace: 'rec2020', frame: { width: 4200, height: 3200 } });
    const huge = { canvas: { width: 9000, height: 9000 }, background: '#ffffff', border: null };
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-png', colorSpace: 'rec2020', allowEnlarge: true, frame: huge }, signal);
    const hdr = f?.exports.at(-1);
    expect(hdr).toMatchObject({ format: 'hdr-png', size: { width: 4000, height: 3000 }, frame: { width: 9000, height: 9000 } });
    expect(hdr && 'colorSpace' in hdr).toBe(false);
  });

  it('a framed photo larger than the GPU is made from the held image, and says so; a file the GPU cannot draw is refused', async () => {
    const notes: [string, ReducedExport][] = [];
    const r = renderer({ width: 8000, height: 6000 }, (note, reduced) => notes.push([note, reduced]));
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const bordered = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: null, background: '#ffffff', border: BORDER } };
    await r.render(assetA, version, bordered, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ size: { width: 4000, height: 3000 }, frame: { width: 4200, height: 3200 } });
    expect(notes).toHaveLength(1);
    expect(notes[0]?.[0]).toMatch(/exported from the largest size this device’s graphics can edit, 4000 × 3000, not a part at a time from its full 8000 × 6000/);
    expect(notes[0]?.[1]).toEqual({ format: assetA.format, cause: 'settings' });
    // A fixed size holds the photo smaller than the held image: nothing is lost, nothing is said.
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: { width: 1080, height: 1080 }, background: '#ffffff', border: null } }, signal);
    expect(notes).toHaveLength(1);

    const [f] = fakes;
    if (f) f.limit = 4096;
    await expect(r.render(assetA, version, bordered, signal)).rejects.toThrow(/4200 × 3200 pixels, more than this device’s graphics can draw \(4096 on a side\)/);
  });

  it('previews an export from the working image: the photo alone, or in its frame drawn smaller', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const plain = await r.renderExportPreview(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, size: { mode: 'long', px: 2000 } }, 1200, signal);
    const [f] = fakes;
    expect(f?.resolution).toBe('working');
    expect(f?.recipes).toEqual([warm]);
    // Through the export's own pass, at the file's shape scaled into the box.
    expect(f?.previews).toEqual([]);
    expect(f?.exports.at(-1)).toEqual({ format: 'jpeg', quality: 0.9, maxSize: 1200, size: { width: 1200, height: 900 }, signal: expect.any(AbortSignal) });
    // The size said is the file's, worked out from the full size without loading it.
    expect(plain).toMatchObject({ width: 2000, height: 1500, photo: { width: 2000, height: 1500 }, isFramed: false, reducedFrom: null });

    const bordered = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: null, background: '#ffffff', border: BORDER } };
    const framed = await r.renderExportPreview(assetA, version, bordered, 1050, signal);
    expect(framed).toMatchObject({ width: 4200, height: 3200, photo: { width: 4000, height: 3000 }, isFramed: true });
    expect(f?.resolution).toBe('working');
    const options = f?.exports.at(-1);
    // A quarter of the file: 1050 × 800, the photo 1000 × 750 in a 25 px border, with the seed the export uses.
    expect(options).toMatchObject({ format: 'jpeg', size: { width: 1000, height: 750 }, maxSize: 1000 });
    expect(options?.frame).toMatchObject({ width: 1050, height: 800, photo: { x: 25, y: 25, width: 1000, height: 750 }, filmEdge: true });
    await r.render(assetA, version, bordered, signal);
    expect(f?.exports.at(-1)?.frameSeed).toBe(options?.frameSeed);

    // Settings that cannot be made say why.
    const bad = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: { width: 4, height: 4 }, background: '#ffffff', border: null } };
    await expect(r.renderExportPreview(assetA, version, bad, 1200, signal)).rejects.toThrow(/A fixed size is 16 to 30000 pixels/);
  });

  it('asks an engine that makes no tiles exactly as before', async () => {
    const r = renderer(null);
    await r.render(assetA, harnessVersion(assetA, warm), DEFAULT_EXPORT_SETTINGS, new AbortController().signal);
    expect(fakes[0]?.exports.at(-1)).toEqual({ format: 'jpeg', quality: 0.9, maxSize: undefined, colorSpace: 'srgb', signal: expect.any(AbortSignal) });
  });

  it('loads, applies the version recipe and exports at the settings size', async () => {
    const r = renderer();
    const blob = await r.render(assetA, harnessVersion(assetA, warm), { ...DEFAULT_EXPORT_SETTINGS, size: { mode: 'long', px: 2048 } }, new AbortController().signal);
    expect(blob.type).toBe('image/jpeg');
    const [f] = fakes;
    expect(f?.loads).toEqual(['a']);
    // The photo's facts come from its asset record, for its sharpening and noise-reduction defaults.
    expect(f?.facts).toEqual([{ format: 'jpeg', iso: null }]);
    expect(f?.recipes).toEqual([warm]);
    expect(f?.exports).toEqual([{ format: 'jpeg', quality: 0.9, maxSize: 2048, colorSpace: 'srgb', signal: expect.any(AbortSignal) }]);
  });

  it('sizes by short edge or megapixels, never enlarging unless asked, and passes PNG depth', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const extras = { size: { mode: 'short' as const, px: 1500 } };
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, ...extras }, signal);
    expect(fakes[0]?.exports.at(-1)?.size).toEqual({ width: 2000, height: 1500 });
    const big = { size: { mode: 'megapixels' as const, mp: 48 }, pngDepth: 8 as const };
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'png', ...big }, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'png', pngDepth: 8 });
    expect(fakes[0]?.exports.at(-1)?.size).toBeUndefined();
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, ...big, allowEnlarge: true }, signal);
    expect(fakes[0]?.exports.at(-1)?.size).toEqual({ width: 8000, height: 6000 });
  });

  it('exports TIFF full size in the chosen colour space, Rec. 2020 included', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', colorSpace: 'display-p3', size: { mode: 'long', px: 2048 } }, signal);
    expect(fakes[0]?.exports.at(-1)).toEqual({ format: 'tiff', quality: 0.9, maxSize: undefined, colorSpace: 'display-p3', signal: expect.any(AbortSignal) });
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', colorSpace: 'rec2020' }, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'tiff', colorSpace: 'rec2020' });
  });

  it('exports a WebP as an 8-bit file in its colour space, with its quality', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    await r.render(assetA, harnessVersion(assetA, warm), { ...DEFAULT_EXPORT_SETTINGS, format: 'webp', colorSpace: 'display-p3', quality: 0.8 }, signal);
    expect(fakes[0]?.exports.at(-1)).toEqual({ format: 'webp', quality: 0.8, maxSize: undefined, colorSpace: 'display-p3', signal: expect.any(AbortSignal) });
    const rec2020 = { ...DEFAULT_EXPORT_SETTINGS, format: 'webp' as const, colorSpace: 'rec2020' as const };
    await expect(r.render(assetA, harnessVersion(assetA), rec2020, signal)).rejects.toThrow(/Rec\. 2020/);
  });

  it('refuses a WebP larger than 16,383 pixels a side before drawing anything: at its own size, in tiles, or with a frame', async () => {
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const webp = { ...DEFAULT_EXPORT_SETTINGS, format: 'webp' as const };
    // Held at 4000 × 3000, its own size 18000 × 5000: made in tiles at its own size, too large for a WebP.
    const tiled = renderer({ width: 18000, height: 5000 });
    await expect(tiled.render(assetA, version, webp, signal)).rejects.toThrow(
      'This photo would be a 18000 × 5000 WebP, and a WebP is at most 16,383 pixels on each side. Choose a smaller size, or JPEG.',
    );
    await expect(tiled.renderExportPreview(assetA, version, webp, 1200, signal)).rejects.toThrow(/18000 × 5000 WebP/);
    expect(fakes[0]?.exports).toEqual([]);
    // Smaller, it is made.
    const smaller = { ...webp, size: { mode: 'long' as const, px: 16383 } };
    await tiled.render(assetA, version, smaller, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'webp', size: { width: 16383, height: 4551 } });

    // A frame: the file with it, not the photo inside.
    const r = renderer();
    const wide = { ...webp, allowEnlarge: true, frame: { canvas: { width: 16400, height: 6000 }, background: '#ffffff', border: null } };
    await expect(r.render(assetA, version, wide, signal)).rejects.toThrow(/16400 × 6000 WebP/);
    await r.render(assetA, version, { ...webp, frame: { canvas: null, background: '#ffffff', border: BORDER } }, signal);
    expect(fakes[1]?.exports.at(-1)).toMatchObject({ format: 'webp', frame: { width: 4200, height: 3200 } });
  });

  it('refuses Rec. 2020 for an 8-bit file', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const settings = { ...DEFAULT_EXPORT_SETTINGS, format: 'jpeg' as const, colorSpace: 'rec2020' as const };
    await expect(r.render(assetA, harnessVersion(assetA), settings, signal)).rejects.toThrow(/Rec\. 2020/);
  });

  it('replaces an engine whose GPU was lost, and loads the photo into the new one', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    await r.render(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, signal);
    const [first] = fakes;
    if (first) first.isLost = true;
    await r.render(assetA, harnessVersion(assetA, warm), DEFAULT_EXPORT_SETTINGS, signal);
    await vi.runAllTimersAsync();
    expect(fakes).toHaveLength(2);
    expect(first?.isDisposed).toBe(true);
    expect(fakes[1]?.loads).toEqual(['a']);
    expect(fakes[1]?.exports).toHaveLength(1);
  });

  it('lets an engine go as soon as its GPU is lost, not after the idle (#2056)', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    await r.render(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, signal);
    const [first] = fakes;
    first?.lose();
    await Promise.resolve();
    await Promise.resolve();
    // Freed without a timer running: the page can change to WebGL only once every wgpu engine is freed.
    expect(first?.isDisposed).toBe(true);
    await r.render(assetA, harnessVersion(assetA, warm), DEFAULT_EXPORT_SETTINGS, signal);
    expect(fakes).toHaveLength(2);
    expect(fakes[1]?.loads).toEqual(['a']);
  });

  it('lets an engine lost during a render go once the render ends', async () => {
    let finish: (() => void) | null = null;
    const r = renderer();
    const signal = new AbortController().signal;
    loadOriginal.mockImplementationOnce(
      (asset: { id: string }) =>
        new Promise<Blob>((resolve) => {
          finish = () => resolve(new Blob([asset.id]));
        }),
    );
    const job = r.render(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, signal);
    await vi.waitFor(() => expect(finish).not.toBeNull());
    const [first] = fakes;
    first?.lose();
    await Promise.resolve();
    expect(first?.isDisposed).toBe(false);
    (finish as (() => void) | null)?.();
    await job.catch(() => undefined);
    await Promise.resolve();
    await Promise.resolve();
    expect(first?.isDisposed).toBe(true);
  });

  it('reuses one engine and one decode for versions of the same photo', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    await Promise.all([
      r.render(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, signal),
      r.render(assetA, harnessVersion(assetA, warm), { ...DEFAULT_EXPORT_SETTINGS, format: 'png' }, signal),
      r.render(assetB, harnessVersion(assetB), DEFAULT_EXPORT_SETTINGS, signal),
    ]);
    expect(fakes).toHaveLength(1);
    expect(fakes[0]?.loads).toEqual(['a', 'b']);
    expect(fakes[0]?.exports.map((e) => e.maxSize)).toEqual([undefined, undefined, undefined]);
  });

  it('loads small exports at the working size and brings the same decode up to full size when needed', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    await r.render(assetA, harnessVersion(assetA), { ...DEFAULT_EXPORT_SETTINGS, size: { mode: 'long', px: 2048 } }, signal);
    expect(fakes[0]?.resolution).toBe('working');
    await r.render(assetA, harnessVersion(assetA, warm), DEFAULT_EXPORT_SETTINGS, signal);
    expect(fakes[0]?.resolution).toBe('full');
    expect(fakes[0]?.loads).toEqual(['a']);
    expect(fakes[0]?.upgrades).toBe(1);
    await r.render(assetB, harnessVersion(assetB), { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', size: { mode: 'long', px: 1024 } }, signal);
    expect(fakes[0]?.resolution).toBe('full');
    expect(fakes[0]?.upgrades).toBe(1);
  });

  it('stops at an aborted signal before loading', async () => {
    const r = renderer();
    const abort = new AbortController();
    abort.abort();
    await expect(r.render(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, abort.signal)).rejects.toThrow(/cancelled/);
    expect(loadOriginal).not.toHaveBeenCalled();
  });

  it('releases the engine after an idle spell and on dispose', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    await r.render(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, signal);
    await vi.advanceTimersByTimeAsync(1500);
    expect(fakes[0]?.isDisposed).toBe(true);
    await r.render(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, signal);
    expect(fakes).toHaveLength(2);
    expect(fakes[1]?.loads).toEqual(['a']);
    r.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(fakes[1]?.isDisposed).toBe(true);
  });

  const MARK = { ...DEFAULT_WATERMARK, enabled: true, text: '© 2026' };
  const SHARP = { for: 'glossy' as const, amount: 'high' as const };
  const SHARP_VALUES = { amount: 1.3, sigma: 0.9, limit: 0.12 };

  it('passes the sharpening’s numbers and the watermark on every route: framed, unframed, HDR, tiled', async () => {
    const notes: [string, ReducedExport][] = [];
    const r = renderer({ width: 8000, height: 6000 }, (note, reduced) => notes.push([note, reduced]));
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const withPhoto = { ...DEFAULT_EXPORT_SETTINGS, sharpen: SHARP, watermark: MARK };
    const routes = [
      withPhoto,
      { ...withPhoto, format: 'png' as const },
      { ...withPhoto, format: 'tiff' as const },
      { ...withPhoto, format: 'webp' as const },
      { ...withPhoto, format: 'hdr-png' as const },
      { ...withPhoto, format: 'hdr-jpeg' as const },
      { ...withPhoto, frame: { canvas: null, background: '#ffffff', border: BORDER } },
    ];
    for (const settings of routes) {
      await r.render(assetA, version, settings, signal);
      expect(fakes[0]?.exports.at(-1), settings.format).toMatchObject({ sharpen: SHARP_VALUES, watermark: MARK });
    }
    // A note about the sharpening reaches the person as the tiles' notes do, with the photo's format.
    fakes[0]?.exports.at(-1)?.onNote?.('not sharpened');
    expect(notes.at(-1)).toEqual(['not sharpened', { format: assetA.format, cause: 'unsharpened' }]);
  });

  it('passes no sharpening, and no mark for a watermark that is off or empty', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    for (const watermark of [{ ...MARK, enabled: false }, { ...MARK, text: ' ' }, undefined]) {
      await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, ...(watermark ? { watermark } : {}) }, signal);
      const options = fakes[0]?.exports.at(-1);
      expect(options?.watermark).toBeUndefined();
      expect(options?.sharpen).toBeUndefined();
      expect(options?.onNote).toBeUndefined();
    }
  });

  it('never asks an export for a crop or a gamut warning, whatever the settings', async () => {
    const r = renderer({ width: 8000, height: 6000 });
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const all = [
      DEFAULT_EXPORT_SETTINGS,
      { ...DEFAULT_EXPORT_SETTINGS, sharpen: SHARP, watermark: MARK, colorSpace: 'display-p3' as const },
      { ...DEFAULT_EXPORT_SETTINGS, format: 'png' as const, colorSpace: 'rec2020' as const },
      { ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-jpeg' as const, sharpen: SHARP },
      { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: { width: 1080, height: 1080 }, background: '#000000', border: null }, watermark: MARK },
    ];
    for (const settings of all) await r.render(assetA, version, settings, signal);
    // A preview in between leaves nothing behind for the next export.
    await r.renderExportPreview(assetA, version, all[1] ?? DEFAULT_EXPORT_SETTINGS, 1200, signal, { view: 'actual', gamutWarning: true });
    await r.render(assetA, version, all[1] ?? DEFAULT_EXPORT_SETTINGS, signal);
    const exports = fakes[0]?.exports ?? [];
    const made = exports.filter((_, i) => i !== exports.length - 2);
    expect(made).toHaveLength(all.length + 1);
    for (const options of made) {
      expect('crop' in options).toBe(false);
      expect('gamutWarning' in options).toBe(false);
    }
  });

  it('previews the fit view through the export’s pass: the mark always, the sharpening only at the file’s own size', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const settings = { ...DEFAULT_EXPORT_SETTINGS, sharpen: SHARP, watermark: MARK };
    const scaled = await r.renderExportPreview(assetA, version, settings, 1200, signal);
    expect(scaled).toMatchObject({ view: 'fit', crop: null, showsSharpening: false, showsGamutWarning: false, width: 4000, height: 3000 });
    const drawn = fakes[0]?.exports.at(-1);
    expect(drawn).toMatchObject({ format: 'jpeg', size: { width: 1200, height: 900 }, watermark: MARK });
    expect(drawn?.sharpen).toBeUndefined();
    expect(drawn?.onNote).toBeUndefined();

    const small = { ...settings, size: { mode: 'long' as const, px: 1000 } };
    const one = await r.renderExportPreview(assetA, version, small, 1200, signal);
    expect(one).toMatchObject({ showsSharpening: true, width: 1000, height: 750 });
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ size: { width: 1000, height: 750 }, sharpen: SHARP_VALUES, watermark: MARK });
    expect(fakes[0]?.resolution).toBe('working');

    // In a frame drawn at its own size: sharpened too.
    const framed = { ...small, frame: { canvas: { width: 1000, height: 1000 }, background: '#ffffff', border: null } };
    const inFrame = await r.renderExportPreview(assetA, version, framed, 1200, signal);
    expect(inFrame).toMatchObject({ showsSharpening: true, isFramed: true, photo: { width: 1000, height: 750 } });
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ size: { width: 1000, height: 750 }, sharpen: SHARP_VALUES, frame: { width: 1000, height: 1000 } });
  });

  it('previews the 100 % view: a centred crop of the photo at the file’s size, from the full image when it is larger than the working one', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const settings = { ...DEFAULT_EXPORT_SETTINGS, sharpen: SHARP, watermark: MARK, size: { mode: 'long' as const, px: 1600 } };
    const small = await r.renderExportPreview(assetA, version, settings, 1000, signal, { view: 'actual' });
    expect(small).toMatchObject({ view: 'actual', crop: { x: 300, y: 100, width: 1000, height: 1000 }, showsSharpening: true, width: 1600, height: 1200 });
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'jpeg', size: { width: 1600, height: 1200 }, crop: { x: 300, y: 100, width: 1000, height: 1000 }, sharpen: SHARP_VALUES, watermark: MARK, maxSize: 1600 });
    expect(fakes[0]?.resolution).toBe('working');

    // The original size is larger than the working image: the full image, and the photo without its border.
    const framed = { ...DEFAULT_EXPORT_SETTINGS, frame: { canvas: null, background: '#ffffff', border: BORDER } };
    const big = await r.renderExportPreview(assetA, version, framed, 1200, signal, { view: 'actual' });
    expect(fakes[0]?.resolution).toBe('full');
    expect(big).toMatchObject({ width: 4200, height: 3200, photo: { width: 4000, height: 3000 }, isFramed: true, crop: { x: 1400, y: 900, width: 1200, height: 1200 }, showsSharpening: false });
    const drawn = fakes[0]?.exports.at(-1);
    expect(drawn).toMatchObject({ size: { width: 4000, height: 3000 }, crop: { x: 1400, y: 900, width: 1200, height: 1200 } });
    expect(drawn && 'frame' in drawn).toBe(false);
  });

  it('previews the gamut warning for the file’s colour space, where the engine has the working space', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const p3 = await r.renderExportPreview(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, colorSpace: 'display-p3' }, 1200, signal, { gamutWarning: true });
    expect(p3.showsGamutWarning).toBe(true);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'jpeg', gamutWarning: 'display-p3' });
    expect(fakes[0]?.exports.at(-1)?.colorSpace).toBeUndefined();
    await r.renderExportPreview(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-jpeg' }, 1200, signal, { gamutWarning: true });
    expect(fakes[0]?.exports.at(-1)?.gamutWarning).toBe('srgb');
    for (const settings of [{ ...DEFAULT_EXPORT_SETTINGS, format: 'tiff' as const, colorSpace: 'rec2020' as const }, { ...DEFAULT_EXPORT_SETTINGS, format: 'hdr-png' as const }]) {
      const none = await r.renderExportPreview(assetA, version, settings, 1200, signal, { gamutWarning: true });
      expect(none.showsGamutWarning).toBe(false);
      expect(fakes[0]?.exports.at(-1) && 'gamutWarning' in (fakes[0]?.exports.at(-1) ?? {})).toBe(false);
    }
    const off = await r.renderExportPreview(assetA, version, DEFAULT_EXPORT_SETTINGS, 1200, signal);
    expect(off.showsGamutWarning).toBe(false);
  });

  it('previews no gamut warning on an engine without the working space', async () => {
    const r = createEngineExportRenderer({
      loadOriginal: loadOriginal as unknown as (asset: typeof assetA, signal: AbortSignal) => Promise<Blob>,
      createEngine: async () => {
        const f = fakeEngine();
        fakes.push(f);
        return Object.assign(f.engine, { canExportHdr: () => false });
      },
    });
    const shown = await r.renderExportPreview(assetA, harnessVersion(assetA), DEFAULT_EXPORT_SETTINGS, 1200, new AbortController().signal, { gamutWarning: true });
    expect(shown.showsGamutWarning).toBe(false);
    expect(fakes[0]?.exports.at(-1)?.gamutWarning).toBeUndefined();
    r.dispose();
  });
});
