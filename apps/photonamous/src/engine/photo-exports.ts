/**
 * A develop engine's files (apps/photonamous/CLAUDE.md, "Export encoders",
 * "Export frames", "The export's photo"): the frame and the export's
 * photo set for one file and cleared, the 8-bit files drawn on the canvas
 * and encoded by the browser, the 16-bit and HDR ones held by the engine
 * and read in strips into the encoder's worker, and the file tagged with
 * its space. What to make is export-plan.ts's; the canvas's draws, the
 * held document and the tile run are the engine's (`ExportHost`).
 */

import {
  assembleGainMapJpeg,
  buildIccProfile,
  clearExportFrame,
  holdExport,
  releaseHeldExport,
  setExportFrame,
  type Engine,
} from '@lopsy/engine-web/pkg/lopsy_wasm';
import { insertJpegExif } from '@lopsy/photos-core/export/exif-writer';
import type { FrameLayout } from '@lopsy/photos-core/export/frame';
import type { ExportOptions } from './develop-engine-api';
import { encodedFile, encodedGainMap, type PictureAssembly } from './encode/encode-client';
import { PICTURE_16, PICTURE_8, PICTURE_HDR, type PictureKind } from './encode/encode-worker-protocol';
import { exportEncoder } from './encode/export-encoder';
import { tagFileColor } from './encode/tag-color';
import type { DrawView } from './export-crop';
import { clearExportPhoto, drawMarkOn, hasExportPhoto, markAfterResize, setExportPhoto } from './export-photo';
import {
  ADOBE_RGB,
  GAIN_MAP_SCALE,
  HDR_NEEDS_FLOAT,
  HDR_PEAK,
  JPEG_MIME,
  PNG_MIME,
  PQ_SDR_WHITE_NITS,
  PROFILE_NAMES,
  SRGB,
  TIFF_MIME,
  canvasMime,
  canvasSpaceFor,
  eightBitRefusal,
  encodedAs,
  exportPhotoSize,
  pixelSpaceOf,
  printSpaceRefusal,
  spaceCode,
  stripsOf,
  type HeldSpec,
} from './export-plan';
import { frameValues } from './frame-values';
import { DecodeAbortedError } from './raw/raw-decode';
import type { PixelRect, Tile } from './tile-plan';
import { limitSize, type Size } from './viewport';
import { readHeldExportF32, readHeldExportU16, readHeldExportU8 } from './wasm';
import type { PlacedWatermark } from './watermark-canvas';

/**
 * A browser-encoded PNG or JPEG with the profile of the space its pixels
 * are in, when the encoder left it untagged (Chromium tags a Display P3
 * canvas's files itself, and every JPEG, an sRGB one's as sRGB). An sRGB
 * PNG gets the sRGB chunk alone, as the engine's own sRGB PNG does. A WebP
 * always gets the profile, in place of any the encoder wrote, sRGB
 * included. An Adobe RGB file was drawn on an sRGB canvas, so whatever tag
 * the encoder wrote is taken out and its own profile put in.
 */
function tagColor(blob: Blob, code: number): Promise<Blob> {
  // An Adobe RGB file was drawn on an sRGB canvas: a tag the browser wrote itself (Chromium tags every JPEG) says sRGB, and is taken out.
  return tagFileColor(blob, { name: PROFILE_NAMES[code] ?? 'sRGB', data: buildIccProfile(code) }, { replace: code === ADOBE_RGB, pngSrgbChunk: code === SRGB });
}

/**
 * The gain map's grey PNG (from the engine) as a JPEG, encoded by the
 * browser: decoded, drawn on a canvas of its own size and encoded at
 * `quality`, the same quality as the base picture.
 */
async function encodeGreyJpeg(png: Uint8Array, size: Size, quality: number): Promise<Uint8Array> {
  // The map's values are gains, not colours: nothing may convert them.
  const bitmap = await createImageBitmap(new Blob([png as BlobPart], { type: PNG_MIME }), { colorSpaceConversion: 'none' });
  try {
    const out = new OffscreenCanvas(size.width, size.height);
    const ctx = out.getContext('2d');
    if (!ctx) throw new Error('the browser could not make a canvas to encode the gain map with');
    ctx.drawImage(bitmap, 0, 0);
    const blob = await out.convertToBlob({ type: JPEG_MIME, quality });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

/** A rectangle of the held picture `index`, of `kind`. */
function readHeld(engine: Engine, kind: PictureKind, index: number, rect: PixelRect): Promise<Uint16Array | Float32Array | Uint8Array> {
  if (kind === PICTURE_16) return readHeldExportU16(engine, index, rect.x, rect.y, rect.width, rect.height);
  if (kind === PICTURE_HDR) return readHeldExportF32(engine, index, rect.x, rect.y, rect.width, rect.height);
  return readHeldExportU8(engine, index, rect.x, rect.y, rect.width, rect.height);
}

/** Has the engine hold the export's pictures of `specs` at `size`, rendered once (`holdExport`): their size, the frame's canvas when a frame is set. */
export function holdPictures(engine: Engine, specs: readonly HeldSpec[], size: Size): Size {
  const [width = 0, height = 0] = holdExport(engine, Uint8Array.from(specs.map((s) => s.kind)), Float32Array.from(specs.map((s) => s.value)), size.width, size.height);
  return { width, height };
}

/** The 2D canvas a tiled export of a canvas format assembles in (`PhotoEngine.tileCanvas`). */
export interface TileCanvas {
  draw(tile: Tile): void;
  /** The whole picture's size. */
  readonly width: number;
  readonly height: number;
  /** The whole picture as a file at `out`; at another size, resized by the browser with `mark` drawn over it (export-photo.ts). */
  encode(out: Size, mime: string, quality: number | undefined, mark: PlacedWatermark | null): Promise<Blob>;
  close(): void;
}

/** What the exports ask of the develop engine they make files of. */
export interface ExportHost {
  readonly engine: Engine;
  /** Whether the engine edits in the working space (not the 8-bit fallback). */
  readonly isWorkingSpace: boolean;
  /** The GPU's largest texture side. */
  readonly textureLimit: number;
  isDisposed(): boolean;
  /** The document's size as shown (framed, cropped); null before a load. */
  imageSize(): Size | null;
  /** A resample the screen's recipe left behind, made now: the engine composites some pictures for itself. */
  catchUpLayer(): void;
  /** The screen's frame is drawn again (a hold drew the composite for an export). */
  invalidate(): void;
  /**
   * The edited image drawn on the engine's canvas at each of `sizes` and
   * copied out (`PhotoEngine.drawAtSizes`); null for a size the GPU cannot
   * draw at.
   */
  drawAtSizes(sizes: readonly Size[], fileSpace?: number, framed?: Size | null, view?: DrawView): (OffscreenCanvas | null)[];
}

export class PhotoExports {
  constructor(private readonly host: ExportHost) {}

  /** The file from the pictures a tile run assembled in the encoder (`assembly`) and drew on `canvas`. */
  async encodeAssembled(options: ExportOptions, out: Size, space: number, canvas: TileCanvas | null, assembly: PictureAssembly | null): Promise<Blob> {
    const pixelSpace = pixelSpaceOf(space, this.host.isWorkingSpace);
    if (options.format === 'tiff' || options.format === 'hdr-png' || (options.format === 'png' && !canvas)) {
      if (!assembly) throw new Error('No picture was assembled');
      if (options.format === 'tiff') return new Blob([(await encodedFile(assembly, { kind: 'tiff16', picture: 0, colorSpace: space, pixelSpace })) as BlobPart], { type: TIFF_MIME });
      if (options.format === 'hdr-png') return new Blob([(await encodedFile(assembly, { kind: 'pq-png', picture: 0, sdrWhiteNits: PQ_SDR_WHITE_NITS })) as BlobPart], { type: PNG_MIME });
      return new Blob([(await encodedFile(assembly, { kind: 'png16', picture: 0, colorSpace: space, pixelSpace })) as BlobPart], { type: PNG_MIME });
    }
    if (!canvas) throw new Error('No picture was drawn');
    const quality = options.format === 'hdr-jpeg' ? (options.quality ?? 0.9) : options.quality;
    // The gain map over the whole picture, its numbers from the whole, computed in the encoder while the base is encoded here.
    const gainMap = options.format === 'hdr-jpeg' && assembly ? encodedGainMap(assembly, { kind: 'gain-map', hdr: 0, sdr: 1, sdrSpace: SRGB, scale: GAIN_MAP_SCALE }) : null;
    gainMap?.catch(() => undefined);
    const mime = canvasMime(options.format);
    const isResized = out.width !== canvas.width || out.height !== canvas.height;
    const drawn = await canvas.encode(out, mime, quality, isResized ? await this.markAfterResize(options, out) : null);
    if (options.format !== 'hdr-jpeg') return tagColor(encodedAs(drawn, mime), space);
    if (!gainMap) throw new Error('No picture was assembled');
    // The base is the canvas's JPEG, as without tiles.
    const base = await tagColor(drawn, SRGB);
    const { png: mapPng, metadata, ...mapSize } = await gainMap;
    const mapJpeg = await encodeGreyJpeg(mapPng, mapSize, quality ?? 0.9);
    const baseBytes = insertJpegExif(new Uint8Array(await base.arrayBuffer()), options.exif ?? null);
    const file = assembleGainMapJpeg(baseBytes, mapJpeg, metadata, SRGB);
    return new Blob([file as BlobPart], { type: JPEG_MIME });
  }

  async encode(options: ExportOptions): Promise<Blob> {
    const frame = options.frame;
    if (!frame) return this.withExportPhoto(options, () => this.encodeUnframed(options, null));
    const image = this.host.imageSize();
    if (!image || this.host.isDisposed()) throw new Error('No photo is loaded');
    // The photo is rendered at the size of its rectangle in the frame; a TIFF is always the document's size.
    const out = exportPhotoSize(options, image);
    if (out.width !== frame.photo.width || out.height !== frame.photo.height) {
      throw new Error(`The frame is for a ${frame.photo.width} × ${frame.photo.height} photo, not a ${out.width} × ${out.height} one`);
    }
    // The engine draws the frame over a canvas of its size and round every read, until it is cleared.
    setExportFrame(this.host.engine, frameValues(frame, options.frameSeed ?? 0));
    try {
      return await this.withExportPhoto(options, () => this.encodeUnframed(options, frame));
    } finally {
      if (!this.host.isDisposed()) clearExportFrame(this.host.engine);
    }
  }

  /** `work` with the engine's export photo set for the photo at its exported size (export-photo.ts), cleared however it ends. */
  private async withExportPhoto<T>(options: ExportOptions, work: () => Promise<T>): Promise<T> {
    const image = this.host.imageSize();
    if (!hasExportPhoto(options) || !image) return work();
    // The size `encodeUnframed` makes the photo at, on every route.
    const out = exportPhotoSize(options, image);
    await setExportPhoto(this.host.engine, out, options, this.host.textureLimit);
    try {
      return await work();
    } finally {
      if (!this.host.isDisposed()) clearExportPhoto(this.host.engine);
    }
  }

  /** The engine's export photo left off for a picture the browser resizes to `out` after it, and the mark to draw over it instead. */
  async markAfterResize(options: ExportOptions, out: Size): Promise<PlacedWatermark | null> {
    if (!hasExportPhoto(options)) return null;
    clearExportPhoto(this.host.engine);
    return markAfterResize(out, options, this.host.textureLimit);
  }

  /** The file, at the frame's size while the engine has `frame` set (`encode`), else the photo's. */
  private async encodeUnframed(options: ExportOptions, frame: FrameLayout | null): Promise<Blob> {
    const image = this.host.imageSize();
    if (!image || this.host.isDisposed()) throw new Error('No photo is loaded');
    const space = spaceCode(options.colorSpace);
    const printRefusal = printSpaceRefusal(space, this.host.isWorkingSpace);
    if (printRefusal !== null) throw new Error(printRefusal);
    if (options.format === 'tiff') return this.encodeTiff16(space, options.signal);
    const framed = frame ? { width: frame.width, height: frame.height } : null;
    if (options.format === 'hdr-png' || options.format === 'hdr-jpeg') {
      const hdrOut = options.size ?? limitSize(image, options.maxSize);
      return this.encodeHdr(options.format, image, hdrOut, options.quality ?? 0.9, options.exif ?? null, frame, options.frameSeed, options);
    }
    const out = options.size ?? limitSize(image, options.maxSize);
    const mime = canvasMime(options.format);
    const isFullSize = out.width === image.width && out.height === image.height;
    if (options.format === 'png' && isFullSize && options.pngDepth !== 8) return this.encodePng16(space, options.signal);
    // An 8-bit file in Rec. 2020 or ProPhoto would band; the export dialog offers them for 16-bit files only.
    const refusal = eightBitRefusal(space);
    if (refusal !== null) throw new Error(refusal);
    const view = options.crop || options.gamutWarning ? { crop: options.crop ?? null, gamutWarning: options.gamutWarning ?? null } : undefined;
    const drawn = this.host.drawAtSizes([out], space, framed, view)[0] ?? null;
    if (!drawn && options.crop) throw new Error(`This device’s graphics cannot draw a ${out.width} × ${out.height} photo`);
    if (!drawn && framed && !isFullSize) {
      // The other way to an 8-bit file is the engine's full-size picture resized by the browser, and a frame is drawn at its file's size.
      throw new Error(
        `This device’s graphics cannot draw a ${framed.width} × ${framed.height} picture in this colour space. Choose sRGB, the original size without a fixed size, or a smaller size.`,
      );
    }
    // Without a frame and at another size than the document's, the browser resizes the engine's PNG.
    const mark = !drawn && !framed && !isFullSize ? await this.markAfterResize(options, out) : null;
    const blob = drawn ? await drawn.convertToBlob({ type: mime, quality: options.quality }) : await this.encodeFromPng16(framed ?? out, mime, options.quality, space, mark, options.signal);
    return tagColor(encodedAs(blob, mime), space);
  }

  /**
   * An HDR file of the whole document at `out`, its own size (the full
   * size, which `atSizeWith` loads, as for TIFF) or smaller. The engine
   * renders the HDR picture (linear Rec. 2020 up to `HDR_PEAK`; smaller,
   * reduced on the GPU before the output step) and, for the gain-map JPEG,
   * the sRGB picture at the same size from the same render, and holds them
   * (`assembleWhole`); they are read in strips into the encoder's worker,
   * which makes the PQ PNG, or the gain map, encoded by the browser from
   * its grey PNG, so no pixel passes through TypeScript. The gain-map
   * JPEG's base is the ordinary sRGB JPEG export at the same size, drawn by
   * the canvas: the engine has no encoder for an RGBA8 picture, so the base
   * cannot be made from the held picture itself. At a smaller size the two
   * differ by under one 8-bit step on average on real photos (plan decision
   * 44), less than the JPEG's own compression.
   */
  private async encodeHdr(
    format: 'hdr-png' | 'hdr-jpeg',
    image: Size,
    out: Size,
    quality: number,
    exif: Uint8Array | null,
    frame: FrameLayout | null = null,
    frameSeed?: number,
    photo: Pick<ExportOptions, 'sharpen' | 'watermark' | 'onNote' | 'signal'> = {},
  ): Promise<Blob> {
    if (!this.host.isWorkingSpace) throw new Error(HDR_NEEDS_FLOAT);
    // The engine reduces the HDR picture but cannot enlarge it.
    if (out.width > image.width || out.height > image.height) throw new Error('HDR files cannot be made larger than the photo');
    try {
      // Both pictures of a gain-map file from one render of the chain, at `out` (in the frame, when the engine has one set, at its size),
      // read in strips into the encoder's worker, which assembles and encodes them (review 6.8, 6.9).
      const held: HeldSpec[] = [{ kind: PICTURE_HDR, value: HDR_PEAK }];
      if (format === 'hdr-jpeg') held.push({ kind: PICTURE_8, value: 0 });
      const assembly = await this.assembleWhole(held, out, photo.signal);
      if (format === 'hdr-png') {
        const bytes = await encodedFile(assembly, { kind: 'pq-png', picture: 0, sdrWhiteNits: PQ_SDR_WHITE_NITS });
        return new Blob([bytes as BlobPart], { type: PNG_MIME });
      }
      // Computed in the encoder's worker while the base is made here.
      const gainMap = encodedGainMap(assembly, { kind: 'gain-map', hdr: 0, sdr: 1, sdrSpace: SRGB, scale: GAIN_MAP_SCALE });
      gainMap.catch(() => undefined);
      // In the same frame and the same export photo: `encode` sets them again and clears them, and nothing after this reads the engine.
      const base = await this.encode({
        format: 'jpeg',
        quality,
        colorSpace: 'srgb',
        size: out,
        ...(frame ? { frame, ...(frameSeed !== undefined ? { frameSeed } : {}) } : {}),
        sharpen: photo.sharpen,
        watermark: photo.watermark,
        onNote: photo.onNote,
      });
      const { png: mapPng, metadata, ...mapSize } = await gainMap;
      const mapJpeg = await encodeGreyJpeg(mapPng, mapSize, quality);
      const baseBytes = insertJpegExif(new Uint8Array(await base.arrayBuffer()), exif);
      const file = assembleGainMapJpeg(baseBytes, mapJpeg, metadata, SRGB);
      return new Blob([file as BlobPart], { type: JPEG_MIME });
    } catch (err) {
      if (err instanceof DecodeAbortedError) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(
        `The HDR file could not be made (${reason}). HDR files need about 24 bytes of memory for each pixel of the file, in the encoder's worker; ` +
          'on a large photo the browser may not have that much. A smaller size, a smaller crop, or an ordinary JPEG or PNG, may work.',
      );
    }
  }

  private async encodeTiff16(space: number, signal?: AbortSignal): Promise<Blob> {
    return new Blob([(await this.encode16('tiff16', space, signal)) as BlobPart], { type: TIFF_MIME });
  }

  /**
   * The 16-bit TIFF or PNG of the document at its size (in the frame when
   * one is set): the picture held by the engine, read in strips into the
   * encoder's worker, which assembles and encodes it (`assembleWhole`).
   */
  private async encode16(file: 'tiff16' | 'png16', space: number, signal?: AbortSignal): Promise<Uint8Array> {
    const pixelSpace = pixelSpaceOf(space, this.host.isWorkingSpace);
    const image = this.host.imageSize();
    if (!image || this.host.isDisposed()) throw new Error('No photo is loaded');
    // The engine composites the 16-bit picture for itself: no live frame first, only a layer a render would have caught up.
    this.host.catchUpLayer();
    const assembly = await this.assembleWhole([{ kind: PICTURE_16, value: pixelSpace }], image, signal);
    return encodedFile(assembly, { kind: file, picture: 0, colorSpace: space, pixelSpace });
  }

  /**
   * The export's pictures of `specs` at `size` (the document's, or smaller
   * for an HDR file), rendered once and held by the engine
   * (`holdPictures`), read in strips into a session of the encoder
   * (`exportEncoder.assemble`), and let go. The session's pictures have the
   * held ones' size, the frame's canvas when a frame is set; the caller
   * encodes its file. The page's memory holds one strip at a time.
   */
  private async assembleWhole(specs: readonly HeldSpec[], size: Size, signal?: AbortSignal): Promise<PictureAssembly> {
    const checkAbort = () => {
      if (signal?.aborted || this.host.isDisposed()) throw new DecodeAbortedError();
    };
    // The worker is started (or found not to start) before the engine holds anything.
    await exportEncoder.usable();
    checkAbort();
    let assembly: PictureAssembly | null = null;
    try {
      const held = holdPictures(this.host.engine, specs, size);
      assembly = await exportEncoder.assemble(specs.map(({ kind }) => ({ kind, ...held })), signal);
      const whole = { x: 0, y: 0, ...held };
      for (const [index, spec] of specs.entries()) await this.readInStrips(assembly, index, spec.kind, whole, whole, checkAbort);
      return assembly;
    } catch (err) {
      assembly?.close();
      throw err;
    } finally {
      if (!this.host.isDisposed()) releaseHeldExport(this.host.engine);
      // The hold drew the composite for the export; the screen's frame is drawn again.
      this.host.invalidate();
    }
  }

  /**
   * `rect` of the held picture `index` (of `kind`), read a strip of rows at
   * a time (about `EXPORT_STRIP_BYTES`, export-plan.ts `stripsOf`) and written into `assembly`'s
   * picture `index` at `at` (the same size: where `rect` lies in the whole).
   */
  async readInStrips(assembly: PictureAssembly, index: number, kind: PictureKind, rect: PixelRect, at: PixelRect, checkAbort: () => void): Promise<void> {
    for (const strip of stripsOf(rect, at, kind)) {
      const pixels = await readHeld(this.host.engine, kind, index, strip.rect);
      checkAbort();
      assembly.write(index, { ...strip.at, pixels });
    }
  }

  private async encodePng16(space = SRGB, signal?: AbortSignal): Promise<Blob> {
    return new Blob([(await this.encode16('png16', space, signal)) as BlobPart], { type: PNG_MIME });
  }

  /** For outputs larger than a drawing buffer: the engine's PNG, resized and re-encoded by the browser. An abort ends the PNG's encode (`signal`). */
  async encodeFromPng16(size: Size, mime: string, quality: number | undefined, space = SRGB, mark: PlacedWatermark | null = null, signal?: AbortSignal): Promise<Blob> {
    const png = await this.encodePng16(space, signal);
    // An Adobe RGB PNG's numbers are kept as they are, on an sRGB canvas, and the file is tagged after (tagColor).
    const conversion: ImageBitmapOptions = space === ADOBE_RGB ? { colorSpaceConversion: 'none' } : {};
    const bitmap = await createImageBitmap(png, { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high', ...conversion });
    try {
      const out = new OffscreenCanvas(size.width, size.height);
      // A P3 canvas keeps the P3 PNG's colours and tags the encoded file as Display P3.
      const ctx = out.getContext('2d', { colorSpace: canvasSpaceFor(space) });
      if (!ctx) throw new Error('The browser could not make a canvas to encode with');
      ctx.drawImage(bitmap, 0, 0);
      drawMarkOn(ctx, mark);
      return out.convertToBlob({ type: mime, quality });
    } finally {
      bitmap.close();
    }
  }
}
