// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RECIPE, type Recipe } from '@lopsy/photos-core/library/recipe';
import { DEFAULT_EXPORT_SETTINGS } from '@lopsy/photos-core/export/types';
import { harnessAsset, harnessVersion } from '../edit/EditHarness/harness-asset';
import type { DevelopEngine, ExportOptions } from './develop-engine';
import { createEngineExportRenderer, type ReducedExport } from './export-renderer';
import { DEFAULT_EXTRAS, withExtras } from '../library/export-size';

interface FakeEngine {
  readonly engine: DevelopEngine;
  readonly loads: string[];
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
  /** Long edges asked of `renderPreview`. */
  previews: number[];
}

function fakeEngine(): FakeEngine {
  const fake: FakeEngine = {
    loads: [],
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
  };
  const engine: Partial<DevelopEngine> = {
    setGrainSeed: () => undefined,
    load: async (source, _format, _onProgress, options) => {
      fake.loads.push(await source.text());
      fake.resolution = options?.resolution === 'full' ? 'full' : 'working';
      return { width: 10, height: 10 };
    },
    // The working image is half the full size each way.
    imageSize: () => (fake.resolution === 'full' ? { width: 4000, height: 3000 } : { width: 2000, height: 1500 }),
    fullResolutionSize: () => ({ width: 4000, height: 3000 }),
    largestDrawnSide: () => fake.limit,
    renderPreview: async (maxSize) => {
      fake.previews.push(maxSize);
      return new Blob(['p'], { type: 'image/jpeg' });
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
    dispose: () => {
      fake.isDisposed = true;
    },
  };
  return Object.assign(fake, { engine: engine as DevelopEngine });
}

const assetA = harnessAsset('a', 'a.jpg', 1, 'jpeg', 'image/jpeg');
const assetB = harnessAsset('b', 'b.jpg', 1, 'jpeg', 'image/jpeg');
const warm: Recipe = { ...DEFAULT_RECIPE, tone: { ...DEFAULT_RECIPE.tone, exposure: 1 } };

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
    const long = { ...DEFAULT_EXTRAS, size: { mode: 'long' as const, px: 5000 } };
    await r.render(assetA, version, withExtras(DEFAULT_EXPORT_SETTINGS, long) as typeof DEFAULT_EXPORT_SETTINGS, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ size: { width: 5000, height: 3750 }, reducedSize: null });
    const short = { ...DEFAULT_EXTRAS, size: { mode: 'short' as const, px: 1500 } };
    await r.render(assetA, version, withExtras(DEFAULT_EXPORT_SETTINGS, short) as typeof DEFAULT_EXPORT_SETTINGS, signal);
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
    const fixed = { ...DEFAULT_EXPORT_SETTINGS, maxLongEdge: 500, size: { mode: 'long' as const, px: 500 }, frame: { canvas: { width: 1080, height: 1350 }, background: '#ffffff', border: null } };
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
    const plain = await r.renderExportPreview(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, maxLongEdge: 2000, size: { mode: 'long', px: 2000 } }, 1200, signal);
    const [f] = fakes;
    expect(f?.resolution).toBe('working');
    expect(f?.recipes).toEqual([warm]);
    expect(f?.previews).toEqual([1200]);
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
    expect(fakes[0]?.exports.at(-1)).toEqual({ format: 'jpeg', quality: 0.9, maxSize: undefined, colorSpace: 'srgb' });
  });

  it('loads, applies the version recipe and exports at the settings size', async () => {
    const r = renderer();
    const blob = await r.render(assetA, harnessVersion(assetA, warm), { ...DEFAULT_EXPORT_SETTINGS, maxLongEdge: 2048 }, new AbortController().signal);
    expect(blob.type).toBe('image/jpeg');
    const [f] = fakes;
    expect(f?.loads).toEqual(['a']);
    expect(f?.recipes).toEqual([warm]);
    expect(f?.exports).toEqual([{ format: 'jpeg', quality: 0.9, maxSize: 2048, colorSpace: 'srgb' }]);
  });

  it('sizes by short edge or megapixels, never enlarging unless asked, and passes PNG depth', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    const extras = { ...DEFAULT_EXTRAS, size: { mode: 'short' as const, px: 1500 } };
    await r.render(assetA, version, withExtras(DEFAULT_EXPORT_SETTINGS, extras) as typeof DEFAULT_EXPORT_SETTINGS, signal);
    expect(fakes[0]?.exports.at(-1)?.size).toEqual({ width: 2000, height: 1500 });
    const big = { ...DEFAULT_EXTRAS, size: { mode: 'megapixels' as const, mp: 48 }, pngDepth: 8 as const };
    await r.render(assetA, version, withExtras({ ...DEFAULT_EXPORT_SETTINGS, format: 'png' }, big) as typeof DEFAULT_EXPORT_SETTINGS, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'png', pngDepth: 8 });
    expect(fakes[0]?.exports.at(-1)?.size).toBeUndefined();
    await r.render(assetA, version, withExtras(DEFAULT_EXPORT_SETTINGS, { ...big, allowEnlarge: true }) as typeof DEFAULT_EXPORT_SETTINGS, signal);
    expect(fakes[0]?.exports.at(-1)?.size).toEqual({ width: 8000, height: 6000 });
  });

  it('exports TIFF full size in the chosen colour space, Rec. 2020 included', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    const version = harnessVersion(assetA, warm);
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', colorSpace: 'display-p3', maxLongEdge: 2048 }, signal);
    expect(fakes[0]?.exports.at(-1)).toEqual({ format: 'tiff', quality: 0.9, maxSize: undefined, colorSpace: 'display-p3' });
    await r.render(assetA, version, { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', colorSpace: 'rec2020' }, signal);
    expect(fakes[0]?.exports.at(-1)).toMatchObject({ format: 'tiff', colorSpace: 'rec2020' });
  });

  it('exports a WebP as an 8-bit file in its colour space, with its quality', async () => {
    const r = renderer();
    const signal = new AbortController().signal;
    await r.render(assetA, harnessVersion(assetA, warm), { ...DEFAULT_EXPORT_SETTINGS, format: 'webp', colorSpace: 'display-p3', quality: 0.8 }, signal);
    expect(fakes[0]?.exports.at(-1)).toEqual({ format: 'webp', quality: 0.8, maxSize: undefined, colorSpace: 'display-p3' });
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
    const smaller = withExtras(webp, { ...DEFAULT_EXTRAS, size: { mode: 'long', px: 16383 } }) as typeof DEFAULT_EXPORT_SETTINGS;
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
    await r.render(assetA, harnessVersion(assetA), { ...DEFAULT_EXPORT_SETTINGS, maxLongEdge: 2048 }, signal);
    expect(fakes[0]?.resolution).toBe('working');
    await r.render(assetA, harnessVersion(assetA, warm), { ...DEFAULT_EXPORT_SETTINGS, maxLongEdge: null }, signal);
    expect(fakes[0]?.resolution).toBe('full');
    expect(fakes[0]?.loads).toEqual(['a']);
    expect(fakes[0]?.upgrades).toBe(1);
    await r.render(assetB, harnessVersion(assetB), { ...DEFAULT_EXPORT_SETTINGS, format: 'tiff', maxLongEdge: 1024 }, signal);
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
});
