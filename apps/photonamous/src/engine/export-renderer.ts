/**
 * The export renderer (photos-core export/types.ts) on the engine: its own
 * DevelopEngine on a canvas that is never shown, so exports run without the
 * Edit view. The engine is kept between items (and a photo loaded twice in
 * a row is decoded once) and released after a short idle.
 */

import { colorSpaceProblem, colorSpacesFor, exportSettingsProblem, isAlwaysFullSize, isHdrFormat, type ExportSettings } from '@lopsy/photos-core/export/settings';
import { type ExportRenderer } from '@lopsy/photos-core/export/types';
import type { Asset, ImageFormat, Version } from '@lopsy/photos-core/library/types';
import { photoFacts } from '@lopsy/photos-core/library/detail-defaults';
import type { DevelopEngine, PreviewSource } from './develop-engine';
import { buildExportExif } from '@lopsy/photos-core/export/exif-writer';
import { frameLayout, isFramed, scaleFrameLayout, type FrameLayout } from '@lopsy/photos-core/export/frame';
import { WEBP_MAX_SIDE } from '@lopsy/photos-core/export/webp';
import { maxLongEdgeFor } from '@lopsy/photos-core/export/size';
import { allowsEnlarge, outputSize, pngDepthOf, sizingOf } from '../library/export-size';
import { developSource } from '../library/develop-source';
import { grainSeed } from './finish-controls';
import { limitSize, type Size } from './viewport';
import { sharpenValues } from '@lopsy/photos-core/export/sharpen';
import { hasWatermark, type ExportWatermark } from '@lopsy/photos-core/export/watermark';
import type { OutputSharpenValues } from './export-photo';
import { centreCrop } from './export-crop';

export interface EngineExportRendererOptions {
  readonly loadOriginal: (asset: Asset, signal: AbortSignal) => Promise<Blob>;
  /** How long the engine is kept after the last render; 20 s by default. */
  readonly idleMs?: number;
  /** Test seam; the real engine by default. */
  readonly createEngine?: (canvas: HTMLCanvasElement) => Promise<DevelopEngine>;
  /**
   * Whether a photo larger than the GPU can edit is exported at its own
   * size in tiles (the default), or, false, at the held image's size, as
   * the Edit view's own renders are (`useEditRenderer`).
   */
  readonly tiledExports?: boolean;
  /**
   * Told when an export of a photo larger than the GPU can edit, meant to
   * be made at its own size in tiles, was made at the held size instead
   * (`ExportOptions.onReduced`): a sentence for the person.
   */
  readonly onNote?: (note: string, reduced: ReducedExport) => void;
}

/**
 * A note about an export: the photo's format, and why. 'settings' and
 * 'failed': made at the held size (`ExportOptions.onReduced`);
 * 'unsharpened': made without its output sharpening, the browser having
 * resized the picture after the engine (`ExportOptions.onNote`).
 */
export interface ReducedExport {
  readonly format: ImageFormat;
  readonly cause: 'settings' | 'failed' | 'unsharpened';
}

export class ExportAbortedError extends Error {
  constructor() {
    super('The export was cancelled');
    this.name = 'AbortError';
  }
}

const DEFAULT_IDLE_MS = 20_000;

function hiddenCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return canvas;
}

/**
 * The engine module (and its wasm) loads with the first export, not with
 * the app. When WebGPU fails to start and the page changes to WebGL, the
 * engine is made again on a new canvas (develop-engine.ts `RendererChangedError`).
 * Its canvas is never shown, so it makes the exports of a photo larger than
 * the GPU can edit at the photo's own size, in tiles, on the same engine:
 * a second engine would double the GPU memory on exactly the devices with
 * least of it.
 */
async function createRealEngine(canvas: HTMLCanvasElement, tiledExports: boolean): Promise<DevelopEngine> {
  const m = await import('./develop-engine');
  try {
    return await m.createDevelopEngine(canvas, { tiledExports });
  } catch (err) {
    if (err instanceof m.RendererChangedError) return m.createDevelopEngine(hiddenCanvas(), { tiledExports });
    throw err;
  }
}

function checkSignal(signal: AbortSignal): void {
  if (signal.aborted) throw new ExportAbortedError();
}

/** What the Export dialog shows of one photo with the settings chosen (`EngineRenderer.renderExportPreview`). */
export interface ExportPreview {
  /** A JPEG of the file as it would be made, its long edge at most the size asked for. */
  readonly blob: Blob;
  /** The size of the file the export would write. */
  readonly width: number;
  readonly height: number;
  /** Where the photo lies in that file; the whole of it when there is no frame. */
  readonly photo: { readonly width: number; readonly height: number };
  /** Whether the file has a frame (a fixed size or a border). */
  readonly isFramed: boolean;
  /**
   * Set when the photo is larger than this device's graphics can edit and
   * the export is made from the largest size they can: that size's long
   * edge. A framed export is never made a part at a time.
   */
  readonly reducedFrom: { readonly own: Size; readonly held: Size } | null;
  /** How the picture was drawn (`ExportPreviewOptions.view`). */
  readonly view: 'fit' | 'actual';
  /** For 'actual': the part of the photo shown, in the photo's exported pixels. Null for 'fit'. */
  readonly crop: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | null;
  /** Whether output sharpening shows in this drawing: only when it is at the file's real pixel size. */
  readonly showsSharpening: boolean;
  /** Whether the gamut warning was drawn. */
  readonly showsGamutWarning: boolean;
}

/** How the Export dialog's preview is drawn (`EngineRenderer.renderExportPreview`). */
export interface ExportPreviewOptions {
  /** 'fit' (the default): the whole file, scaled to `maxLongEdge`. 'actual': a centre crop of the photo at the file's real pixel size, at most `maxLongEdge` on a side, without its border. */
  readonly view?: 'fit' | 'actual';
  /** Marks the colours the settings' colour space cannot hold. Preview only; ignored where it cannot be shown. */
  readonly gamutWarning?: boolean;
}

/** The colour space the gamut warning marks for: the file's, where it can hold less than the working space shows (not Rec. 2020 or ProPhoto). */
function gamutSpaceOf(settings: ExportSettings): 'srgb' | 'display-p3' | 'adobe-rgb' | undefined {
  const space = isHdrFormat(settings.format) ? colorSpacesFor(settings.format)[0] : (settings.colorSpace ?? 'srgb');
  return space === 'srgb' || space === 'display-p3' || space === 'adobe-rgb' ? space : undefined;
}

/** A sentence for an export that cannot be previewed, or made, as asked. */
export class ExportSettingsError extends Error {}

/**
 * Refuses a WebP larger than the format can be, before anything is drawn:
 * a photo at its own size, a size asked for, or a file with its frame.
 */
function refuseOversizeWebp(settings: ExportSettings, file: Size | null): void {
  if (settings.format !== 'webp' || !file || (file.width <= WEBP_MAX_SIDE && file.height <= WEBP_MAX_SIDE)) return;
  throw new ExportSettingsError(
    `This photo would be a ${file.width} × ${file.height} WebP, and a WebP is at most ${WEBP_MAX_SIDE.toLocaleString('en-US')} pixels on each side. Choose a smaller size, or JPEG.`,
  );
}

/** The version's previews at the grid's and Single view's sizes (photos-core PREVIEW_SIZES). */
export interface RenderedPreviews {
  readonly thumb: Blob;
  readonly screen: Blob;
}

/**
 * What the Edit view renders on the export renderer's engine rather than
 * its own (plan decision 85, review D2): its stored previews, its Export
 * JPEG, Edit in Lopsy's and Done's 16-bit PNG, and the split view's before.
 * The screen's engine then only ever holds the screen's recipe, so no
 * frame can show an export's and no edit made meanwhile reaches a file.
 */
export type EditRenderer = Pick<EngineRenderer, 'render' | 'renderPreviews'>;

export interface EngineRenderer extends ExportRenderer {
  /**
   * Renders a version's thumb and screen previews on the same engine as
   * exports, after any export queued before it (one render at a time).
   * `source` 'held' (a phone-sized window) makes them from the working
   * image whatever its size; 'load', the default, loads the full size
   * when a crop or Straighten leaves the working image below 2048 px.
   */
  renderPreviews(asset: Asset, version: Version, signal: AbortSignal, source?: PreviewSource): Promise<RenderedPreviews>;
  /**
   * What an export of the version with `settings` would look like: the
   * photo in its frame, drawn by the same engine and shader as the export,
   * from the working image, with its long edge at most `maxLongEdge`. It
   * shows the picture and its frame, in sRGB; not the file type's
   * compression, colour space or HDR.
   */
  renderExportPreview(asset: Asset, version: Version, settings: ExportSettings, maxLongEdge: number, signal: AbortSignal, options?: ExportPreviewOptions): Promise<ExportPreview>;
  dispose(): void;
}

/** The JPEG quality of the Export dialog's preview. */
const PREVIEW_QUALITY = 0.9;
const THUMB_LONG_EDGE = 512;
const SCREEN_LONG_EDGE = 2048;

export function createEngineExportRenderer(options: EngineExportRendererOptions): EngineRenderer {
  const idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  const tiledExports = options.tiledExports !== false;
  const create = options.createEngine ?? ((canvas: HTMLCanvasElement) => createRealEngine(canvas, tiledExports));
  let engine: Promise<DevelopEngine> | null = null;
  /** The photo loaded, by id and content: a Lopsy document saved again keeps its id and gets a new sha256. */
  let loadedPhoto: string | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let isDisposed = false;
  let pending = 0;

  /** Set when the engine's GPU was lost during a render: it is let go once the queue is empty. */
  let isEngineLost = false;

  const release = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const current = engine;
    engine = null;
    loadedPhoto = null;
    isEngineLost = false;
    current?.then((e) => e.dispose()).catch(() => undefined);
  };

  const getEngine = (): Promise<DevelopEngine> => {
    if (!engine) {
      const made = create(hiddenCanvas());
      engine = made;
      made.then(
        (e) => {
          // A lost engine is let go at once, not after the idle: until every wgpu engine is freed the page cannot
          // change to WebGL (engine-start.ts `changeToWebgl`), and one whose GPU process is gone never draws again.
          e.onLost(() => {
            if (engine !== made) return;
            if (pending === 0) release();
            else isEngineLost = true;
          });
        },
        () => {
          if (engine === made) engine = null;
        },
      );
    }
    return engine;
  };

  /**
   * The engine with `asset` loaded at least at `resolution`: a photo loaded
   * at the working size is brought up to full size in place when a larger
   * output needs it.
   */
  const loaded = async (asset: Asset, signal: AbortSignal, resolution: 'working' | 'full'): Promise<DevelopEngine> => {
    checkSignal(signal);
    if (isDisposed) throw new Error('The export renderer was disposed');
    let e = await getEngine();
    if (e.isLost()) {
      // The GPU was lost since the last render: a new engine, with nothing loaded.
      release();
      e = await getEngine();
    }
    checkSignal(signal);
    const photo = `${asset.id}|${asset.sha256}`;
    if (loadedPhoto !== photo) {
      loadedPhoto = null;
      const source = developSource(asset);
      const original = await options.loadOriginal(source, signal);
      checkSignal(signal);
      // The facts are the asset's own (a document's are not RAW), so every renderer and the Edit view agree.
      await e.load(original, source.format, photoFacts(asset), undefined, { resolution });
      loadedPhoto = photo;
      checkSignal(signal);
    } else if (resolution === 'full' && !e.isFullResolution()) {
      await e.ensureFullResolution();
      checkSignal(signal);
    }
    e.setGrainSeed(grainSeed(asset.id));
    return e;
  };

  /**
   * The frame of a photo whose full-size document is `base`, as the
   * settings ask: the layout, and the size the photo is rendered at in it.
   * An HDR file is never enlarged, and a TIFF is always the photo's size.
   */
  const layoutFor = (base: Size, settings: ExportSettings): FrameLayout => {
    const sizing = sizingOf(settings);
    const fullSize = isAlwaysFullSize(settings.format);
    const layout = frameLayout(base, {
      frame: settings.frame,
      size: fullSize ? { mode: 'original' } : sizing.size,
      allowEnlarge: allowsEnlarge(settings) && !isHdrFormat(settings.format) && !fullSize,
    });
    if (!layout) throw new ExportSettingsError(exportSettingsProblem(settings) ?? 'The border or fixed size cannot be made with these settings.');
    return layout;
  };

  /** What the settings ask of the export's photo, as the engine takes it (export-photo.ts). Never a crop or a gamut warning. */
  const photoOptionsFor = (settings: ExportSettings): { sharpen: OutputSharpenValues | undefined; watermark: ExportWatermark | undefined } => ({
    sharpen: settings.sharpen ? sharpenValues(settings.sharpen) : undefined,
    watermark: hasWatermark(settings.watermark) ? settings.watermark : undefined,
  });

  /** An export's options for its photo, and where a note about it goes (`UNSHARPENED_NOTE`). */
  const exportPhotoFor = (asset: Asset, settings: ExportSettings) => {
    const photo = photoOptionsFor(settings);
    if (!photo.sharpen) return photo;
    return { ...photo, onNote: (note: string) => options.onNote?.(note, { format: asset.format, cause: 'unsharpened' as const }) };
  };

  /** A framed export: the photo at the size of its rectangle, the engine drawing the frame round it. Never in tiles. */
  const renderFramed = async (asset: Asset, version: Version, settings: ExportSettings, signal: AbortSignal): Promise<Blob> => {
    const e = await loaded(asset, signal, 'full');
    e.setRecipe(version.recipe);
    const base = e.imageSize();
    if (!base) throw new Error('No photo is loaded');
    const layout = layoutFor(base, settings);
    refuseOversizeWebp(settings, layout);
    const limit = e.largestDrawnSide();
    if (layout.width > limit || layout.height > limit) {
      throw new ExportSettingsError(
        `With its border this photo is ${layout.width} × ${layout.height} pixels, more than this device’s graphics can draw (${limit} on a side). Choose a smaller size or a narrower border.`,
      );
    }
    const isHdr = isHdrFormat(settings.format);
    if (isHdr && !e.canExportHdr()) throw new Error('HDR files need a GPU that renders in floating point, and this one does not. Choose JPEG or PNG.');
    const space = settings.colorSpace ?? 'srgb';
    const sizing = sizingOf(settings);
    const spaceProblem = isHdr ? null : colorSpaceProblem(settings.format, space, pngDepthOf(settings));
    if (spaceProblem !== null) throw new Error(spaceProblem);
    // A photo larger than the GPU can edit is made from the held image: say so, as an export that falls back from tiles does.
    const own = e.tiledExportSize();
    if (own && (own.width > base.width || own.height > base.height)) {
      const asked = isAlwaysFullSize(settings.format) ? own : settings.frame?.canvas ? null : outputSize(own, sizing);
      if (asked && (asked.width > base.width || asked.height > base.height)) {
        options.onNote?.(
          `With a border, this photo was exported from the largest size this device’s graphics can edit, ${base.width} × ${base.height}, not a part at a time from its full ${own.width} × ${own.height}.`,
          { format: asset.format, cause: 'settings' },
        );
      }
    }
    const blob = await e.exportImage({
      format: settings.format,
      quality: settings.quality,
      ...(isHdr ? { exif: settings.format === 'hdr-jpeg' ? buildExportExif(asset, settings) : null } : { colorSpace: space }),
      size: { width: layout.photo.width, height: layout.photo.height },
      ...(settings.format === 'png' ? { pngDepth: pngDepthOf(settings) } : {}),
      frame: layout,
      frameSeed: grainSeed(asset.id),
      signal,
      ...exportPhotoFor(asset, settings),
    });
    checkSignal(signal);
    return blob;
  };

  const renderExportPreviewOne = async (
    asset: Asset,
    version: Version,
    settings: ExportSettings,
    maxLongEdge: number,
    signal: AbortSignal,
    preview: ExportPreviewOptions,
  ): Promise<ExportPreview> => {
    const longest = Math.max(1, Math.round(maxLongEdge));
    const isFramedExport = isFramed(settings.frame);
    // The working image covers a fit preview; the full size's dimensions are known without loading it.
    let e = await loaded(asset, signal, 'working');
    e.setRecipe(version.recipe);
    const base = e.fullResolutionSize() ?? e.imageSize();
    if (!base) throw new Error('No photo is loaded');
    const own = e.tiledExportSize();
    const sizing = sizingOf(settings);
    const layout = isFramedExport ? layoutFor(base, settings) : null;
    const from = own ?? base;
    const out = isAlwaysFullSize(settings.format) ? from : outputSize(from, isHdrFormat(settings.format) ? { ...sizing, allowEnlarge: false } : sizing);
    refuseOversizeWebp(settings, layout ?? out);
    // A framed export is never made in tiles: it comes from the held image (`renderFramed`).
    const reducedFrom = layout && own && (own.width > base.width || own.height > base.height) ? { own, held: base } : null;
    const file = layout
      ? { width: layout.width, height: layout.height, photo: { width: layout.photo.width, height: layout.photo.height }, isFramed: true, reducedFrom }
      : { width: out.width, height: out.height, photo: out, isFramed: false, reducedFrom: null };
    const gamutWarning = preview.gamutWarning === true && e.canExportHdr() ? gamutSpaceOf(settings) : undefined;
    const photo = photoOptionsFor(settings);
    const shown = { showsGamutWarning: gamutWarning !== undefined };
    if (preview.view === 'actual') {
      // The file's own pixels: the photo drawn at its exported size, from the full image when that is larger than the
      // working one (a photo larger than the GPU: the held image, enlarged), and a part of it kept.
      const size = file.photo;
      const held = e.imageSize();
      if (!held) throw new Error('No photo is loaded');
      if (size.width > held.width || size.height > held.height) e = await loaded(asset, signal, 'full');
      const crop = centreCrop(size, longest);
      const blob = await e.exportImage({
        format: 'jpeg',
        quality: PREVIEW_QUALITY,
        maxSize: Math.max(size.width, size.height),
        size,
        crop,
        signal,
        ...photo,
        ...(gamutWarning ? { gamutWarning } : {}),
      });
      checkSignal(signal);
      return { blob, ...file, view: 'actual', crop, showsSharpening: photo.sharpen !== undefined, ...shown };
    }
    const working = e.imageSize();
    if (!working) throw new Error('No photo is loaded');
    const small = layout ? scaleFrameLayout(layout, longest) : null;
    const size = small ? { width: small.photo.width, height: small.photo.height } : limitSize(out, longest);
    // Sharpening's radius is in the file's pixels: drawn only when the preview's photo is at the file's size.
    const isFileSize = size.width === file.photo.width && size.height === file.photo.height;
    const blob = await e.exportImage({
      format: 'jpeg',
      quality: PREVIEW_QUALITY,
      // The photo may be enlarged past the working image; a preview is never worth the full size.
      maxSize: Math.min(Math.max(size.width, size.height), Math.max(working.width, working.height)),
      size,
      ...(small ? { frame: small, frameSeed: grainSeed(asset.id) } : {}),
      signal,
      watermark: photo.watermark,
      ...(isFileSize && photo.sharpen ? { sharpen: photo.sharpen } : {}),
      ...(gamutWarning ? { gamutWarning } : {}),
    });
    checkSignal(signal);
    return { blob, ...file, view: 'fit', crop: null, showsSharpening: isFileSize && photo.sharpen !== undefined, ...shown };
  };

  const renderOne = async (asset: Asset, version: Version, settings: ExportSettings, signal: AbortSignal): Promise<Blob> => {
    if (isFramed(settings.frame)) return renderFramed(asset, version, settings, signal);
    // A small export can come from the working image; anything larger, and every TIFF, needs the full size.
    // Sizes by short edge or megapixels, and enlarging, are worked out from the full image.
    const sizing = sizingOf(settings);
    const byLongEdge = (sizing.size.mode === 'original' || sizing.size.mode === 'long') && !sizing.allowEnlarge;
    const fullSize = isAlwaysFullSize(settings.format);
    // The most the file can measure whatever the photo's size: only a long edge without enlarging gives one.
    const maxLong = maxLongEdgeFor(sizing.size, sizing.allowEnlarge);
    const isSmall = byLongEdge && !fullSize && maxLong !== null && maxLong <= 2048;
    const e = await loaded(asset, signal, isSmall ? 'working' : 'full');
    e.setRecipe(version.recipe);
    const image = e.imageSize();
    // A photo larger than the GPU can edit: sizes are worked out from its own size, which tiles make,
    // and from the held image for an export that is not made in tiles (develop-engine.ts `reducedSize`).
    const own = e.tiledExportSize();
    const tiles = (sized: (base: Size) => Size | null) => {
      if (!own || !image) return { signal };
      // What the engine is asked for without tiles: a size only where it is not the held image's own.
      const reduced = sized(image);
      const reducedSize = reduced && (reduced.width !== image.width || reduced.height !== image.height) ? reduced : null;
      const onReduced = (note: string, cause: 'settings' | 'failed') => options.onNote?.(note, { format: asset.format, cause });
      return { signal, onReduced, reducedSize };
    };
    if (isHdrFormat(settings.format)) {
      if (!e.canExportHdr()) throw new Error('HDR files need a GPU that renders in floating point, and this one does not. Choose JPEG or PNG.');
      // The engine reduces the HDR picture but cannot enlarge it, so an HDR file is never enlarged (photos-core exportSettingsProblem).
      const hdrSized = (base: Size) => outputSize(base, { ...sizing, allowEnlarge: false });
      const base = own ?? image;
      const hdrSize = base ? hdrSized(base) : null;
      // The gain-map JPEG's EXIF goes into its base picture before assembly (photos-core metadataWrittenByRenderer).
      const exif = settings.format === 'hdr-jpeg' ? buildExportExif(asset, settings) : null;
      const blob = await e.exportImage({
        format: settings.format,
        quality: settings.quality,
        exif,
        maxSize: maxLong ?? undefined,
        ...(hdrSize && base && (own || hdrSize.width !== base.width || hdrSize.height !== base.height) ? { size: hdrSize } : {}),
        ...tiles(hdrSized),
        ...exportPhotoFor(asset, settings),
      });
      checkSignal(signal);
      return blob;
    }
    const space = settings.colorSpace ?? 'srgb';
    const base = own ?? image;
    const sized = (from: Size) => (fullSize ? null : outputSize(from, sizing));
    const size = base ? sized(base) : null;
    // Before the engine draws: an 8-bit file in Rec. 2020 or ProPhoto bands (photos-core colorSpacesFor).
    const spaceProblem = colorSpaceProblem(settings.format, space, pngDepthOf(settings));
    if (spaceProblem !== null) throw new Error(spaceProblem);
    // The size the file is made at: in tiles the photo's own, else the held image's.
    refuseOversizeWebp(settings, size ?? base);
    const blob = await e.exportImage({
      format: settings.format,
      quality: settings.quality,
      // The engine's TIFF is the full image; the dialog says so.
      maxSize: settings.format === 'tiff' ? undefined : (maxLong ?? undefined),
      colorSpace: space,
      ...(size && base && (own || size.width !== base.width || size.height !== base.height) ? { size } : {}),
      ...(settings.format === 'png' ? { pngDepth: pngDepthOf(settings) } : {}),
      ...tiles(sized),
      ...exportPhotoFor(asset, settings),
    });
    checkSignal(signal);
    return blob;
  };

  const renderPreviewsOne = async (asset: Asset, version: Version, signal: AbortSignal, source: PreviewSource): Promise<RenderedPreviews> => {
    // Previews are at most the screen size, which the working image covers unless a crop or Straighten takes it below:
    // then the engine loads the full size ('load'). Both from one render of the edit.
    const e = await loaded(asset, signal, 'working');
    e.setRecipe(version.recipe);
    const [thumb, screen] = await e.renderPreviews([THUMB_LONG_EDGE, SCREEN_LONG_EDGE], undefined, source);
    checkSignal(signal);
    if (!thumb || !screen) throw new Error('The previews were not rendered');
    return { thumb, screen };
  };

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    pending++;
    const job = queue.then(work);
    queue = job.catch(() => undefined).then(() => {
      pending--;
      if (isDisposed || pending > 0) return;
      if (isEngineLost) release();
      else idleTimer = setTimeout(release, idleMs);
    });
    return job;
  };

  return {
    render(asset, version, settings, signal) {
      return enqueue(() => renderOne(asset, version, settings, signal));
    },
    renderPreviews(asset, version, signal, source = 'load') {
      return enqueue(() => renderPreviewsOne(asset, version, signal, source));
    },
    renderExportPreview(asset, version, settings, maxLongEdge, signal, previewOptions) {
      return enqueue(() => renderExportPreviewOne(asset, version, settings, maxLongEdge, signal, previewOptions ?? {}));
    },
    dispose() {
      isDisposed = true;
      release();
    },
  };
}
