/**
 * Export contracts (spec 5.5, 6.11). Rendering needs the engine, so it is
 * injected; naming, metadata, packaging and writing are plain code.
 */

import type { Asset, AssetId, Version, VersionId } from '../library/types';
import type { FileId } from '../storage/types';
import type { Problem } from '../problem';

/**
 * 'tiff' is 16-bit, Deflate-compressed, encoded by the engine (`exportTiff16`).
 * The two HDR formats keep highlights above white: 'hdr-png' is a 16-bit
 * PNG in BT.2100 PQ (Rec. 2020, `encodePqPng`), 'hdr-jpeg' an ordinary sRGB
 * JPEG carrying a gain map (ISO 21496-1 and Ultra HDR, `assembleGainMapJpeg`).
 * 'webp' is 8-bit, encoded by the browser as JPEG is, at most
 * `WEBP_MAX_SIDE` on a side.
 */
export type ExportFormat = 'jpeg' | 'png' | 'webp' | 'tiff' | 'hdr-png' | 'hdr-jpeg';

/**
 * The colour space of an exported file. 'adobe-rgb' is a space with Adobe
 * RGB (1998)'s primaries, white and curve, tagged with a profile named as
 * compatible with it; 'prophoto' is ROMM RGB (ISO 22028-2), known as
 * ProPhoto RGB. Both are for print and further editing.
 */
export type ExportColorSpace = 'srgb' | 'display-p3' | 'rec2020' | 'adobe-rgb' | 'prophoto';

/** Every colour space, in the order the dialog lists them. */
export const EXPORT_COLOR_SPACES: readonly ExportColorSpace[] = ['srgb', 'display-p3', 'adobe-rgb', 'rec2020', 'prophoto'];

/** Each colour space's name, as a sentence says it. */
export const COLOR_SPACE_NAMES: Readonly<Record<ExportColorSpace, string>> = {
  srgb: 'sRGB',
  'display-p3': 'Display P3',
  rec2020: 'Rec. 2020',
  'adobe-rgb': 'Adobe RGB (1998) compatible',
  prophoto: 'ProPhoto (ROMM RGB)',
};

/**
 * Whether a colour space bands in 8 bits, so is only offered in a 16-bit
 * file: Rec. 2020 and ProPhoto spread their 256 steps over so wide a gamut
 * that a smooth sky or skin shows them. Adobe RGB (1998)'s gamut is
 * narrower, and 8-bit Adobe RGB JPEGs are what cameras and print labs use.
 */
export function needsSixteenBits(space: ExportColorSpace): boolean {
  return space === 'rec2020' || space === 'prophoto';
}

export interface ExportSettings {
  readonly format: ExportFormat;
  /**
   * Absent means sRGB. Rec. 2020 and ProPhoto only in a 16-bit file: TIFF,
   * or PNG at 16 bits and full size; Adobe RGB (1998) compatible in JPEG,
   * PNG and TIFF, not WebP (`colorSpacesFor`).
   */
  readonly colorSpace?: ExportColorSpace;
  /** JPEG and WebP quality, 0 to 1. */
  readonly quality: number;
  /** The output size (export/size.ts). */
  readonly size: ExportSize;
  /** Whether a photo smaller than `size` is scaled up. Default false. */
  readonly allowEnlarge?: boolean;
  /** PNG only: bits per channel. Default 16. */
  readonly pngDepth?: 8 | 16;
  /** Download only: several files packed into one zip. Default true. */
  readonly zip?: boolean;
  /**
   * A fixed size for the file with the photo contained in it, and a border
   * round the photo (export/frame.ts). Absent: the photo alone. With a
   * fixed size, `size` does not apply.
   */
  readonly frame?: ExportFrame;
  /** Output sharpening for the photo at its exported size (export/sharpen.ts). Absent: off. */
  readonly sharpen?: ExportSharpen;
  /** A text watermark over the photo (export/watermark.ts). Absent, off or without text: none. */
  readonly watermark?: ExportWatermark;
  /** all: camera, exposure, date, copyright (and location unless removed); copyright: Artist and Copyright only; none. */
  readonly metadata: 'all' | 'copyright' | 'none';
  readonly removeLocation: boolean;
  /** Tokens: {name} {date} {seq} {seq:3} {title} {version} {camera}. */
  readonly fileNameTemplate: string;
  readonly copyright?: string;
  readonly creator?: string;
}

import { exportSizeFromJson, sizeProblem, type ExportSize } from './size';
import { exportFrameFromJson, frameProblem, type ExportFrame } from './frame';
import { WEBP_MAX_SIDE } from './webp';
import { exportSharpenFromJson, type ExportSharpen } from './sharpen';
import { exportWatermarkFromJson, watermarkProblem, type ExportWatermark } from './watermark';

const MIME_TYPES: Readonly<Record<ExportFormat, string>> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  tiff: 'image/tiff',
  'hdr-png': 'image/png',
  'hdr-jpeg': 'image/jpeg',
};

/** The media type of an exported file. */
export function mimeTypeFor(format: ExportFormat): string {
  return MIME_TYPES[format];
}

/** Whether the format keeps 16 bits per channel. */
export function isSixteenBit(format: ExportFormat): boolean {
  return format === 'tiff' || format === 'hdr-png';
}

/** Whether the format keeps highlights above white (an HDR file). */
export function isHdrFormat(format: ExportFormat): format is 'hdr-png' | 'hdr-jpeg' {
  return format === 'hdr-png' || format === 'hdr-jpeg';
}

/** Whether the format is made at the photo's full size whatever the size setting says. */
export function isAlwaysFullSize(format: ExportFormat): boolean {
  return format === 'tiff';
}

/**
 * Whether the format can be made larger than the photo. The engine reduces
 * the HDR picture on the GPU but cannot enlarge it, so an HDR file is at
 * most the photo's size.
 */
export function canEnlarge(format: ExportFormat): boolean {
  return !isAlwaysFullSize(format) && !isHdrFormat(format);
}

/** Whether the format's encoder takes the quality setting. The gain-map JPEG uses it for both of its pictures. */
export function usesQuality(format: ExportFormat): boolean {
  return format === 'jpeg' || format === 'webp' || format === 'hdr-jpeg';
}

/** Which way of writing metadata a format's file takes: the PNG's eXIf chunk, the JPEG's APP1, the WebP's EXIF chunk, or none (the engine's TIFF). */
export function containerOf(format: ExportFormat): ExportContainer {
  return CONTAINERS[format];
}

export type ExportContainer = 'png' | 'jpeg' | 'webp' | 'tiff';

/** Every format's container: a table, so a new format must say which. */
const CONTAINERS: Readonly<Record<ExportFormat, ExportContainer>> = {
  jpeg: 'jpeg',
  'hdr-jpeg': 'jpeg',
  png: 'png',
  'hdr-png': 'png',
  webp: 'webp',
  tiff: 'tiff',
};

/**
 * The colour spaces offered for a format: Rec. 2020 and ProPhoto band
 * badly in 8 bits (`needsSixteenBits`), so they need 16: TIFF, or PNG at
 * its default 16 bits (never JPEG or WebP). Adobe RGB (1998) compatible is
 * for print, so JPEG, PNG and TIFF; a WebP is for screens. An HDR format
 * has one space and no choice: the PQ PNG is Rec. 2020, and the gain-map
 * JPEG's base picture is sRGB (plan decision 36).
 */
export function colorSpacesFor(format: ExportFormat, pngDepth: 8 | 16 = 16): readonly ExportColorSpace[] {
  if (format === 'hdr-png') return ['rec2020'];
  if (format === 'hdr-jpeg') return ['srgb'];
  if (format === 'webp') return ['srgb', 'display-p3'];
  const isWide = isSixteenBit(format) || (format === 'png' && pngDepth === 16);
  return EXPORT_COLOR_SPACES.filter((space) => isWide || !needsSixteenBits(space));
}

/** Why a file in `format` cannot be in `space`, or null when it can (`colorSpacesFor`, 16 bits allowing). */
export function colorSpaceProblem(format: ExportFormat, space: ExportColorSpace, pngDepth: 8 | 16 = 16): string | null {
  if (colorSpacesFor(format, pngDepth).includes(space)) return null;
  if (needsSixteenBits(space)) return `${COLOR_SPACE_NAMES[space]} needs a 16-bit file (TIFF, or a 16-bit PNG): in 8 bits it bands.`;
  if (format === 'webp') return `A WebP is for screens. For ${COLOR_SPACE_NAMES[space]}, choose JPEG, PNG or TIFF.`;
  return `This file type cannot be ${COLOR_SPACE_NAMES[space]}.`;
}

/**
 * Whether an export with these settings carries the photo's GPS location
 * (spec 6.13 removes it by default). A synced export preset may turn this
 * on; the UI should say "Location will be kept" whenever it is true.
 */
export function exportKeepsLocation(settings: Pick<ExportSettings, 'metadata' | 'removeLocation'>): boolean {
  return settings.metadata === 'all' && !settings.removeLocation;
}

/** Why the settings cannot be used, or null when they can. */
export function exportSettingsProblem(settings: ExportSettings): string | null {
  const space = settings.colorSpace ?? 'srgb';
  if (isHdrFormat(settings.format)) {
    if (settings.colorSpace !== undefined && !colorSpacesFor(settings.format).includes(settings.colorSpace)) {
      return settings.format === 'hdr-png' ? 'An HDR PNG is always Rec. 2020.' : 'An HDR JPEG’s picture is always sRGB.';
    }
    // The engine reduces the HDR picture but cannot enlarge it.
    if (settings.allowEnlarge === true) return 'HDR files are never made larger than the photo.';
  } else {
    const problem = colorSpaceProblem(settings.format, space, settings.pngDepth ?? 16);
    if (problem !== null) return problem;
  }
  // The engine writes 16-bit PNG at the photo's own size; a resized PNG is encoded by the browser in 8 bits.
  if (needsSixteenBits(space) && settings.format === 'png' && (settings.size.mode !== 'original' || settings.allowEnlarge === true)) {
    return `A ${COLOR_SPACE_NAMES[space]} PNG is made at the original size. Choose Original size, or TIFF.`;
  }
  if (!(settings.quality >= 0 && settings.quality <= 1)) return 'Quality must be between 0 and 1.';
  if (exportSizeFromJson(settings.size) === null) return sizeProblem(settings.size);
  if (settings.pngDepth !== undefined && settings.pngDepth !== 8 && settings.pngDepth !== 16) return 'PNG depth must be 8 or 16 bits.';
  const frame = frameProblem(settings.frame);
  if (frame !== null) return frame;
  const watermark = watermarkProblem(settings.watermark);
  if (watermark !== null) return watermark;
  if (settings.frame?.canvas) {
    // The engine's TIFF is the photo at its full size, and its 16-bit PNG too; a fixed size resizes the photo.
    if (isAlwaysFullSize(settings.format)) return 'A TIFF is always the photo’s full size. Choose another file type for a fixed size.';
    if (needsSixteenBits(space) && settings.format === 'png') return `A ${COLOR_SPACE_NAMES[space]} PNG is made at the original size. Choose Original size, or another colour space.`;
    const { width, height } = settings.frame.canvas;
    if (settings.format === 'webp' && Math.max(width, height) > WEBP_MAX_SIDE) return WEBP_TOO_LARGE;
  }
  return null;
}

/** What a WebP larger than the format allows is refused with, when the settings ask for one. */
export const WEBP_TOO_LARGE = `A WebP is at most ${WEBP_MAX_SIDE.toLocaleString('en-US')} pixels on each side. Choose a smaller size, or JPEG.`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Export settings read back from storage (an export preset), always ones
 * `exportSettingsProblem` accepts: unknown or invalid values fall back to
 * the defaults, a colour space the format cannot carry falls back to the
 * first it can, and when the values together still contradict (a
 * ProPhoto PNG resized, say) the size, then the colour space, gives way.
 */
export function exportSettingsFromJson(value: unknown): ExportSettings {
  const v = isRecord(value) ? value : {};
  const d = DEFAULT_EXPORT_SETTINGS;
  const format: ExportFormat =
    v.format === 'png' || v.format === 'webp' || v.format === 'tiff' || v.format === 'hdr-png' || v.format === 'hdr-jpeg' ? v.format : 'jpeg';
  const space = EXPORT_COLOR_SPACES.find((s) => s === v.colorSpace) ?? 'srgb';
  const offered = colorSpacesFor(format, v.pngDepth === 8 ? 8 : 16);
  const quality = typeof v.quality === 'number' && v.quality >= 0 && v.quality <= 1 ? v.quality : d.quality;
  const sharpen = exportSharpenFromJson(v.sharpen);
  const watermark = exportWatermarkFromJson(v.watermark);
  const read: ExportSettings = {
    format,
    colorSpace: offered.includes(space) ? space : (offered[0] ?? 'srgb'),
    quality,
    size: exportSizeFromJson(v.size) ?? d.size,
    // An HDR file is never enlarged (exportSettingsProblem).
    allowEnlarge: !isHdrFormat(format) && v.allowEnlarge === true,
    pngDepth: v.pngDepth === 8 ? 8 : 16,
    zip: v.zip !== false,
    ...frameFromJson(v.frame, format),
    ...(sharpen ? { sharpen } : {}),
    ...(watermark ? { watermark } : {}),
    metadata: v.metadata === 'copyright' || v.metadata === 'none' ? v.metadata : 'all',
    removeLocation: typeof v.removeLocation === 'boolean' ? v.removeLocation : d.removeLocation,
    fileNameTemplate:
      typeof v.fileNameTemplate === 'string' && v.fileNameTemplate.length <= 200 ? v.fileNameTemplate : d.fileNameTemplate,
    ...(typeof v.copyright === 'string' ? { copyright: v.copyright.slice(0, 500) } : {}),
    ...(typeof v.creator === 'string' ? { creator: v.creator.slice(0, 500) } : {}),
  };
  return consistent(read);
}

/**
 * Settings whose values each read well but together contradict, made to
 * agree: the original size, then without a fixed size, then in sRGB, then
 * the defaults in the same format.
 */
function consistent(settings: ExportSettings): ExportSettings {
  if (exportSettingsProblem(settings) === null) return settings;
  const original: ExportSettings = { ...settings, size: { mode: 'original' }, allowEnlarge: false };
  if (exportSettingsProblem(original) === null) return original;
  const unframed: ExportSettings = original.frame?.canvas ? { ...original, frame: { ...original.frame, canvas: null } } : original;
  if (exportSettingsProblem(unframed) === null) return unframed;
  const srgb: ExportSettings = { ...unframed, colorSpace: colorSpacesFor(settings.format, settings.pngDepth ?? 16)[0] ?? 'srgb' };
  if (exportSettingsProblem(srgb) === null) return srgb;
  return { ...DEFAULT_EXPORT_SETTINGS, format: settings.format, colorSpace: srgb.colorSpace ?? 'srgb', allowEnlarge: false };
}

/** A stored frame as a format can carry it: a TIFF is always the photo's full size, so it keeps a border but no fixed size. */
function frameFromJson(value: unknown, format: ExportFormat): { frame?: ExportFrame } {
  const frame = exportFrameFromJson(value);
  if (!frame) return {};
  if (!isAlwaysFullSize(format) || frame.canvas === null) return { frame };
  return frame.border ? { frame: { ...frame, canvas: null } } : {};
}

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  format: 'jpeg',
  quality: 0.9,
  size: { mode: 'original' },
  allowEnlarge: false,
  pngDepth: 16,
  zip: true,
  metadata: 'all',
  removeLocation: true,
  fileNameTemplate: '{name}',
};

export type ExportDestination =
  /** `Exports/<folderName>/` in the library's storage. */
  | { readonly kind: 'library'; readonly folderName: string }
  /** Blobs handed back to the app; several are also packed into one zip. */
  | { readonly kind: 'download'; readonly zipName?: string }
  /** Both: each file written to `Exports/<folderName>/` and handed back or zipped. */
  | { readonly kind: 'both'; readonly folderName: string; readonly zipName?: string };

/**
 * Renders a version at the settings' size and format. The app implements
 * it with the engine. For 'hdr-jpeg' it also writes the EXIF the settings
 * ask for (`buildExportExif`) into the base picture before the gain map is
 * joined to it (exif-writer.ts `metadataWrittenByRenderer`).
 */
export interface ExportRenderer {
  render(asset: Asset, version: Version, settings: ExportSettings, signal: AbortSignal): Promise<Blob>;
}

/** 'cancelled': not made, because the export was stopped first. Not a failure. */
export type ExportItemState = 'queued' | 'rendering' | 'writing' | 'done' | 'failed' | 'cancelled';

export type ExportFailureCode =
  /** The settings are not ones the export accepts (`exportSettingsProblem`). */
  | 'settings'
  /** A download held in memory would pass its limit (`DOWNLOAD_LIMIT`). */
  | 'download-limit'
  /** The zip the file was only for could not be written. */
  | 'zip'
  /** The photo or version is no longer in the library. */
  | 'not-found'
  /** The render, the storage or anything else, in its own words (shown-message.ts). */
  | 'error';

/** Why an item failed: a code to decide by, and the sentence a person is shown. */
export type ExportFailure = Problem<ExportFailureCode>;

export interface ExportItem {
  readonly id: string;
  readonly assetId: AssetId;
  readonly versionId: VersionId;
  readonly state: ExportItemState;
  /** Chosen when the item is written. */
  readonly fileName: string | null;
  readonly byteSize: number | null;
  /** The written file, for library exports. */
  readonly fileId: FileId | null;
  /** Set when, and only when, the item `failed`. */
  readonly error: ExportFailure | null;
}

export interface ExportProgress {
  readonly items: readonly ExportItem[];
  readonly finished: boolean;
}

export interface ExportedFile {
  readonly name: string;
  readonly blob: Blob;
}

export interface ExportResult extends ExportProgress {
  /**
   * Download exports: every file made, in selection order. Empty when the
   * files went into a zip written to a sink as they were made (`zipEntries`).
   */
  readonly files: readonly ExportedFile[];
  /** Download exports of more than one file, zipped and kept: all of them in one stored zip. Null when the zip was written to a sink. */
  readonly zip: ExportedFile | null;
  /** How many files went into a zip written to the sink the export was given; 0 without one, and 0 when that zip broke (discard it). */
  readonly zipEntries: number;
  /**
   * Why the zip could not be written or finished, or null. The files saved
   * to the library are still exported; a kept zip's files are still in
   * `files`, to hand over one by one.
   */
  readonly zipError: string | null;
  /** Library exports: the `Exports/<folderName>/` folder, once created. */
  readonly folderId: FileId | null;
}

export interface ExportJob {
  readonly id: string;
  getProgress(): ExportProgress;
  subscribe(listener: () => void): () => void;
  cancel(): void;
  /** Resolves when every item has finished or failed; never rejects. */
  readonly finished: Promise<ExportResult>;
}
