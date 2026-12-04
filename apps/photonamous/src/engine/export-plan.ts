/**
 * What an export is, decided before the engine is touched: the colour
 * space codes and their refusals, the file's size, whether it is made in
 * tiles, which pictures the engine holds for it and how they are read.
 * Pure: no engine, no canvas, so tested in Node (`export-plan.test.ts`).
 * The develop engine's exports (`photo-exports.ts`, the tile run in
 * `develop-engine.ts`) do what this says.
 */

import type { ExportColorSpace, ExportOptions, CanvasSpace } from './develop-engine-api';
import { PICTURE_16, PICTURE_8, PICTURE_HDR, type PictureKind } from './encode/encode-worker-protocol';
import type { PixelRect } from './tile-plan';
import { limitSize, type Size } from './viewport';
import { WEBP_CANNOT_WRITE } from './webp-support';

export const JPEG_MIME = 'image/jpeg';
export const PNG_MIME = 'image/png';
export const WEBP_MIME = 'image/webp';
export const TIFF_MIME = 'image/tiff';

/** The engine's colour space codes (exportPng16, buildIccProfile, setDevelopWorkingSpace's source). */
export const SRGB = 0;
export const DISPLAY_P3 = 1;
export const REC2020 = 2;
export const ADOBE_RGB = 3;
export const ROMM = 4;

/**
 * The HDR peak, a linear multiple of SDR white: two stops (plan decision 8).
 * The live HDR view, its histogram and HDR files all use it, so what the
 * screen shows above white is what the file holds.
 */
export const HDR_PEAK = 4;
/** The luminance SDR white is given in a PQ file, in cd/m² (ITU-R BT.2408). */
export const PQ_SDR_WHITE_NITS = 203;
/** The gain map is half the picture's width and height (plan decision 14). */
export const GAIN_MAP_SCALE = 2;

export function spaceCode(space: ExportColorSpace | undefined): number {
  if (space === 'display-p3') return DISPLAY_P3;
  if (space === 'rec2020') return REC2020;
  if (space === 'adobe-rgb') return ADOBE_RGB;
  if (space === 'prophoto') return ROMM;
  return SRGB;
}

/**
 * Each code's profile name, as the engine's profile carries it in its
 * `desc` (`lopsy_core::export::profile_description`) and a PNG's `iCCP`
 * names it.
 */
export const PROFILE_NAMES: Readonly<Record<number, string>> = {
  [SRGB]: 'sRGB',
  [DISPLAY_P3]: 'Display P3',
  [REC2020]: 'Rec. 2020',
  [ADOBE_RGB]: 'Adobe RGB (1998) compatible',
  [ROMM]: 'ROMM RGB (ProPhoto compatible)',
};

/** Why an 8-bit file cannot be in the space of `code`, or null when it can: Rec. 2020 and ProPhoto band in 8 bits. */
export function eightBitRefusal(code: number): string | null {
  if (code === REC2020) return 'Rec. 2020 is for 16-bit files (TIFF, 16-bit PNG)';
  if (code === ROMM) return 'ProPhoto is for 16-bit files (TIFF, 16-bit PNG): in 8 bits it bands';
  return null;
}

/** What an export in a print space says without the working space, whose output step is what renders into those spaces. */
export const PRINT_SPACE_NEEDS_FLOAT =
  'Adobe RGB (1998) compatible and ProPhoto files need a GPU that renders in floating point, and this one does not. Choose sRGB or Display P3.';

/** What an HDR file says without the working space. */
export const HDR_NEEDS_FLOAT = 'HDR files need a GPU that renders in floating point, and this one does not. Choose JPEG or PNG.';

/** Why a file in the space of `code` cannot be made on this engine, or null: the print spaces need the working space. */
export function printSpaceRefusal(code: number, isWorkingSpace: boolean): string | null {
  return (code === ADOBE_RGB || code === ROMM) && !isWorkingSpace ? PRINT_SPACE_NEEDS_FLOAT : null;
}

/** The canvas an 8-bit file in the space of `code` is drawn on: Display P3's own, and sRGB for the rest, whose numbers the engine renders for the file (`setCanvasFileOutput`). */
export function canvasSpaceFor(code: number): CanvasSpace {
  return code === DISPLAY_P3 ? 'display-p3' : 'srgb';
}

/** The browser encoder's type for an 8-bit file drawn on a canvas. */
export function canvasMime(format: ExportOptions['format']): string {
  if (format === 'png') return PNG_MIME;
  return format === 'webp' ? WEBP_MIME : JPEG_MIME;
}

/** The blob a browser encoded as `mime`: a browser that cannot write WebP gives a PNG instead, which is an error, never the file. */
export function encodedAs(blob: Blob, mime: string): Blob {
  if (mime === WEBP_MIME && blob.type !== WEBP_MIME) throw new Error(WEBP_CANNOT_WRITE);
  return blob;
}

/**
 * The space the numbers of the engine's 16-bit picture are in for a file
 * in `space`. With the working space the output step renders the file's
 * space, so it is `space`. Without it (the 8-bit fallback) no output
 * step runs and the picture is sRGB whatever is asked for: a Display P3
 * or Rec. 2020 file is then converted on the CPU as it is encoded, in the
 * encoder's worker (`encodeTiff16To`, `encodePng16To`) or, without one,
 * by the engine on the page (`exportTiff16To`, `exportPng16To`).
 * Written as it is under the other space's tag, the file would show too
 * saturated everywhere else.
 */
export function pixelSpaceOf(space: number, isWorkingSpace: boolean): number {
  return isWorkingSpace ? space : SRGB;
}

/** The size an export makes the photo at, on every route: a TIFF is always the document's size; else `size`, or the document limited to `maxSize`. */
export function exportPhotoSize(options: Pick<ExportOptions, 'format' | 'size' | 'maxSize'>, image: Size): Size {
  return options.format === 'tiff' ? image : (options.size ?? limitSize(image, options.maxSize));
}

/** Why `options` asks for a crop that cannot be drawn, or null: a crop is for an unframed JPEG or 8-bit PNG of a given size. */
export function cropRefusal(options: ExportOptions): string | null {
  if (!options.crop) return null;
  const isCanvasFormat = options.format === 'jpeg' || (options.format === 'png' && options.pngDepth === 8);
  return options.frame || !options.size || !isCanvasFormat ? 'A crop is drawn only for an unframed JPEG or 8-bit PNG of a given size' : null;
}

/**
 * An engine's gamut warning code for a draw (export-crop.ts `DrawView`):
 * the file's space's for sRGB, Display P3 and Adobe RGB with the working
 * space; -1 for none (Rec. 2020 and ProPhoto hold every colour shown).
 */
export function gamutWarningCode(space: ExportColorSpace | null, isWorkingSpace: boolean): number {
  const code = space === null || !isWorkingSpace ? -1 : spaceCode(space);
  return code === SRGB || code === DISPLAY_P3 || code === ADOBE_RGB ? code : -1;
}

/**
 * How an export is made on an engine that makes tiles, given the photo's
 * own document size (`own`, the crop at its own size) and the held one's
 * (`image`): in tiles at `out` when that is larger than the held image
 * (for an HDR file only at the photo's own size, with the working space),
 * else as without tiles, with `reduced`, the options it would have been
 * asked with (`ExportOptions.reducedSize`). A tiled export that cannot be
 * made falls back to `reduced` too.
 */
export type TiledExportChoice =
  | { readonly kind: 'whole'; readonly reduced: ExportOptions }
  | { readonly kind: 'tiles'; readonly out: Size; readonly reduced: ExportOptions };

export function chooseTiledExport(options: ExportOptions, own: Size, image: Size, isWorkingSpace: boolean): TiledExportChoice {
  const { size: ownSized, ...unsized } = options;
  const reduced: ExportOptions =
    options.reducedSize === undefined ? options : options.reducedSize === null ? unsized : { ...unsized, size: options.reducedSize };
  const out = options.format === 'tiff' ? own : (ownSized ?? limitSize(own, options.maxSize));
  const isLarger = out.width > image.width || out.height > image.height;
  const isHdr = options.format === 'hdr-png' || options.format === 'hdr-jpeg';
  const isOwn = out.width === own.width && out.height === own.height;
  if (!isLarger || (isHdr && (!isOwn || !isWorkingSpace))) return { kind: 'whole', reduced };
  return { kind: 'tiles', out, reduced };
}

/** The sentence `onReduced` tells when a tiled export was made at `made` instead of the photo's `own` size. */
export function reducedNote(own: Size, made: Size, cause: 'settings' | 'failed', err: unknown): string {
  const why = cause === 'settings' ? 'with these settings' : `(${err instanceof Error ? err.message : String(err)})`;
  return `This photo could not be exported at its full size of ${own.width} × ${own.height} a part at a time ${why}, so it was exported at ${made.width} × ${made.height}.`;
}

/** A picture of an export the engine holds (`holdExport`): its kind, and the file's colour space code (16-bit) or the peak (HDR). */
export interface HeldSpec {
  readonly kind: PictureKind;
  readonly value: number;
}

/** What a tiled export of `options` at `out` makes, the photo's whole size being `whole`. */
export interface TiledFile {
  /** A 16-bit PNG: only at the photo's own size, as without tiles. */
  readonly isPng16: boolean;
  /** The pictures the encoder assembles from every tile's kept part: the HDR and 8-bit ones from one render a tile. */
  readonly pictures: readonly HeldSpec[];
  /** Whether each tile is drawn on the engine's canvas into a 2D canvas of the whole picture (the browser encodes it). */
  readonly usesCanvas: boolean;
}

export function tiledFile(options: Pick<ExportOptions, 'format' | 'pngDepth'>, out: Size, whole: Size, pixelSpace: number): TiledFile {
  const { format } = options;
  const isPng16 = format === 'png' && options.pngDepth !== 8 && out.width === whole.width && out.height === whole.height;
  const pictures: HeldSpec[] = [];
  if (isPng16 || format === 'tiff') pictures.push({ kind: PICTURE_16, value: pixelSpace });
  if (format === 'hdr-png' || format === 'hdr-jpeg') pictures.push({ kind: PICTURE_HDR, value: HDR_PEAK });
  if (format === 'hdr-jpeg') pictures.push({ kind: PICTURE_8, value: 0 });
  const usesCanvas = format === 'jpeg' || format === 'webp' || format === 'hdr-jpeg' || (format === 'png' && !isPng16);
  return { isPng16, pictures, usesCanvas };
}

/** Why a tiled export of `file` in the space of `code` cannot be made, or null: the print spaces need the working space, an 8-bit file in Rec. 2020 or ProPhoto bands. */
export function tiledRefusal(format: ExportOptions['format'], file: Pick<TiledFile, 'isPng16'>, code: number, isWorkingSpace: boolean): string | null {
  const print = printSpaceRefusal(code, isWorkingSpace);
  if (print !== null) return print;
  const isEightBit = format === 'jpeg' || format === 'webp' || (format === 'png' && !file.isPng16);
  return isEightBit ? eightBitRefusal(code) : null;
}

/**
 * About how many bytes of pixels one read of a held export picture brings
 * into the page (`stripsOf`): the engine's memory, which never shrinks,
 * holds one such strip at a time, never the whole picture (review 6.9).
 */
export const EXPORT_STRIP_BYTES = 32 << 20;
export const PICTURE_BYTES_PER_PIXEL: Readonly<Record<PictureKind, number>> = { [PICTURE_16]: 8, [PICTURE_HDR]: 16, [PICTURE_8]: 4 };

/** One strip of a read: rows `rect` of the held picture, written at `at` in the whole. */
export interface Strip {
  readonly rect: PixelRect;
  readonly at: PixelRect;
}

/**
 * `rect` of a held picture of `kind` as strips of whole rows of about
 * `stripBytes` each, top to bottom, each with where it goes in the whole
 * picture (`at`, the same size as `rect`: where `rect` lies there).
 */
export function stripsOf(rect: PixelRect, at: PixelRect, kind: PictureKind, stripBytes = EXPORT_STRIP_BYTES): Strip[] {
  const rows = Math.max(1, Math.floor(stripBytes / (rect.width * PICTURE_BYTES_PER_PIXEL[kind])));
  const strips: Strip[] = [];
  for (let y = 0; y < rect.height; y += rows) {
    const height = Math.min(rows, rect.height - y);
    strips.push({ rect: { x: rect.x, y: rect.y + y, width: rect.width, height }, at: { x: at.x, y: at.y + y, width: rect.width, height } });
  }
  return strips;
}
