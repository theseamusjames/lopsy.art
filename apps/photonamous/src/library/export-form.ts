/** What the Export dialog offers and says about photos-core's ExportSettings. Pure. */

import {
  COLOR_SPACE_NAMES,
  canEnlarge,
  colorSpacesFor,
  exportKeepsLocation,
  exportSettingsProblem,
  isAlwaysFullSize,
  isHdrFormat,
  type ExportColorSpace,
  type ExportFormat,
  type ExportSettings,
} from '@lopsy/photos-core/export/settings';
import { frameLayout, frameProblem, isFramed, type ExportFrame } from '@lopsy/photos-core/export/frame';
import { DEFAULT_SHARPEN, type ExportSharpen, type SharpenAmount, type SharpenFor } from '@lopsy/photos-core/export/sharpen';
import { DEFAULT_WATERMARK, hasWatermark, watermarkProblem, type ExportWatermark, type WatermarkColor, type WatermarkFont, type WatermarkPlace } from '@lopsy/photos-core/export/watermark';
import { WEBP_MAX_SIDE } from '@lopsy/photos-core/export/webp';
import { allowsEnlarge, outputSize, pngDepthOf, sizingOf, zipsDownload, type PixelSize, type SizeSpec } from './export-size';
import { editableLimit, heldSize } from '../engine/full-size';
import type { VersionId } from '@lopsy/photos-core/library/types';

/**
 * The colour spaces the dialog offers for a format: sRGB and Display P3
 * always, Adobe RGB (1998) compatible for JPEG, PNG and TIFF, and Rec.
 * 2020 and ProPhoto too for a 16-bit file (TIFF, 16-bit PNG). The engine
 * renders straight into each and tags the file (`exportPng16`,
 * `exportTiff16`, `buildIccProfile`).
 */
export function offeredColorSpaces(format: ExportFormat, pngDepth: 8 | 16 = 16, isOriginalSize = true): ExportColorSpace[] {
  // A PNG at any size but the original is written in 8 bits whatever its depth says, and Rec. 2020 is for 16.
  const depth = format === 'png' && !isOriginalSize ? 8 : pngDepth;
  return [...colorSpacesFor(format, depth)];
}

/** Whether the photo is exported at its own size: no size asked for, no enlarging, no fixed size. */
export function isOriginalSize(settings: Pick<ExportSettings, 'frame' | 'size' | 'allowEnlarge'>): boolean {
  return settings.size.mode === 'original' && !allowsEnlarge(settings) && !settings.frame?.canvas;
}

export const COLOR_SPACE_WORDS: Readonly<Record<ExportColorSpace, string>> = {
  srgb: 'sRGB — for screens and the web',
  'display-p3': 'Display P3 — wider colour, for recent screens',
  rec2020: 'Rec. 2020 — widest, for 16-bit files',
  'adobe-rgb': 'Adobe RGB (1998) compatible — for print',
  prophoto: 'ProPhoto (ROMM RGB) — widest, for print and editing in 16 bits',
};

/**
 * What the dialog says under Colours, or null when there is nothing to
 * add: for an 8-bit file, why the widest spaces are not offered; for a
 * WebP, why Adobe RGB is not; for a print space, what the file is for.
 */
export function colorSpaceNote(format: ExportFormat, space: ExportColorSpace, offered: readonly ExportColorSpace[]): string | null {
  if (isHdrFormat(format)) return null;
  if (space === 'adobe-rgb') return 'Tagged with an Adobe RGB (1998) compatible profile: for print labs and programs that manage colour. On the web it shows correctly only in browsers that read the profile.';
  if (space === 'prophoto') return 'Tagged with a ROMM RGB (ProPhoto) profile: for print and further editing. Programs that ignore the profile show it dull.';
  if (offered.includes('prophoto')) return null;
  const webp = format === 'webp' ? ' Adobe RGB (1998) compatible is for print, so JPEG, PNG and TIFF.' : '';
  return `ProPhoto and Rec. 2020 are for 16-bit files (TIFF, or a 16-bit PNG at the original size): their colours are so far apart that 8 bits show bands in smooth skies and skin.${webp}`;
}

/** Whether the exported files will say where the photos were taken. The engine's TIFF carries no EXIF, so never for TIFF. */
export function locationKept(settings: ExportSettings): boolean {
  return settings.format !== 'tiff' && exportKeepsLocation(settings);
}

export type HdrFormat = 'hdr-png' | 'hdr-jpeg';

/**
 * The dialog's words for the HDR formats: what each is, which programs it
 * is designed to show in HDR, and what the others show. None has been
 * checked by a person on an HDR display yet (plan decisions 13 to 15), so
 * each says what the format is made for, not what will happen.
 */
export const HDR_FORMAT_WORDS: Readonly<Record<HdrFormat, { readonly label: string; readonly hint: string; readonly help: string }>> = {
  'hdr-jpeg': {
    label: 'HDR JPEG (gain map)',
    hint: 'An ordinary JPEG in every program, HDR where the viewer can show it',
    help:
      'An ordinary JPEG in every program, with a gain map that Chrome, Edge, Safari 26 and Android are designed to use to show the highlights in HDR. The one to send to people.',
  },
  'hdr-png': {
    label: 'HDR PNG (16-bit, PQ)',
    hint: 'For HDR (PQ) viewers; flat and dull in others',
    help:
      '16-bit Rec. 2020 with the HDR (PQ) curve, made for HDR viewers such as Safari 26. Programs that do not read its HDR tag show it with flat, dull colours.',
  },
};

/** The order the dialog lists the HDR formats in: the one that opens everywhere first. */
export const HDR_FORMATS: readonly HdrFormat[] = ['hdr-jpeg', 'hdr-png'];

/** What the Colours field says for a format that has no choice of space; null when it offers one. */
export function fixedColorWords(format: ExportFormat): string | null {
  if (format === 'hdr-png') return 'Rec. 2020, HDR (PQ)';
  if (format === 'hdr-jpeg') return 'sRGB, with the HDR gain map';
  return null;
}

/**
 * Why the HDR formats are not offered, or null when they are: they need
 * the engine's float working space, which the 8-bit fallback lacks.
 */
export function hdrUnavailableReason(isEightBit: boolean): string | null {
  return isEightBit ? 'HDR files are not available: this GPU cannot render in floating point.' : null;
}

/**
 * Why WebP is not offered, or null when it is or the browser has not yet
 * answered (`webp-support.ts`): a browser that cannot encode WebP gives
 * another type, and the dialog never exports another format silently.
 */
export function webpUnavailableReason(canWrite: boolean | null): string | null {
  return canWrite === false ? 'WebP is not offered: this browser cannot write WebP files.' : null;
}

/** The settings without a frame that draws nothing, and for a TIFF (always the photo's full size) without a fixed size. */
function fitFrame(settings: ExportSettings): ExportSettings {
  const { frame, ...rest } = settings;
  if (!frame) return settings;
  const fitted: ExportFrame = isAlwaysFullSize(settings.format) && frame.canvas ? { ...frame, canvas: null } : frame;
  if (fitted.canvas === null && fitted.border === null) return rest;
  return fitted === frame ? settings : { ...rest, frame: fitted };
}

/**
 * Settings made consistent: a colour space the format can carry at this
 * size, TIFF at full size with no fixed size, HDR files never enlarged;
 * and enlarging, PNG depth and zipping set to what they mean, so two
 * settings that export the same are the same.
 */
export function fitExportChoices(settings: ExportSettings): ExportSettings {
  const space = settings.colorSpace ?? 'srgb';
  const offered = offeredColorSpaces(settings.format, pngDepthOf(settings), isOriginalSize(settings));
  const framed = fitFrame(settings);
  const fitted = offered.includes(space) ? framed : { ...framed, colorSpace: offered[0] ?? 'srgb' };
  const isFull = isAlwaysFullSize(settings.format);
  return {
    ...fitted,
    size: isFull ? { mode: 'original' } : settings.size,
    allowEnlarge: !isFull && canEnlarge(settings.format) && allowsEnlarge(settings),
    pngDepth: pngDepthOf(settings),
    zip: zipsDownload(settings),
  };
}

/** The dialog's groups a choice that cannot be exported may belong to. */
export type ProblemGroup = 'file' | 'size' | 'border' | 'watermark';

/**
 * The group whose controls fix what `exportSettingsProblem` says of these
 * settings, so the dialog can say it there: a fixed size's numbers in
 * Size (a WebP's larger than the format allows too), a border's in
 * Border, a watermark's in Watermark, everything else (a colour space the
 * file cannot hold at this size, a quality) in File. Only asked when there
 * is a problem.
 */
export function problemGroup(settings: ExportSettings): ProblemGroup {
  const frame = settings.frame;
  if (settings.format === 'webp' && frame?.canvas && Math.max(frame.canvas.width, frame.canvas.height) > WEBP_MAX_SIDE) return 'size';
  if (frame && frameProblem(frame) !== null) {
    // A problem that is still there without the border is the fixed size's.
    return frameProblem({ ...frame, border: null }) !== null ? 'size' : 'border';
  }
  if (settings.size !== undefined && settings.size.mode !== 'original') {
    const value = settings.size.mode === 'megapixels' ? settings.size.mp : settings.size.px;
    if (!(value > 0)) return 'size';
  }
  // Only when the watermark's is the problem said: another, found first, is fixed elsewhere.
  const mark = watermarkProblem(settings.watermark);
  if (mark !== null && exportSettingsProblem(settings) === mark) return 'watermark';
  return 'file';
}

/** What the sharpening is for, in the order the dialog offers them after Off. */
export const SHARPEN_FOR_WORDS: Readonly<Record<SharpenFor, string>> = {
  screen: 'Screen',
  matte: 'Matte paper',
  glossy: 'Glossy paper',
};

export const SHARPEN_AMOUNT_WORDS: Readonly<Record<SharpenAmount, string>> = {
  low: 'Low',
  standard: 'Standard',
  high: 'High',
};

/**
 * The sharpening after a choice of what it is for: none for Off; from Off,
 * the kind at Standard; from another kind, the kind with the amount kept.
 */
export function sharpenFor(current: ExportSharpen | undefined, next: SharpenFor | 'off'): ExportSharpen | undefined {
  if (next === 'off') return undefined;
  return { for: next, amount: current?.amount ?? DEFAULT_SHARPEN.amount };
}

/** The monospace face is the device's own (no file in the app hosts one), so it is named by kind, not by family. */
export const WATERMARK_FONT_WORDS: Readonly<Record<WatermarkFont, string>> = {
  inter: 'Inter',
  mono: 'Monospace',
};

export const WATERMARK_COLOR_WORDS: Readonly<Record<WatermarkColor, string>> = {
  white: 'White',
  black: 'Black',
};

/** Each of the nine places' names, as its radio says it. */
export const WATERMARK_PLACE_WORDS: Readonly<Record<WatermarkPlace, string>> = {
  'top-left': 'Top left',
  top: 'Top',
  'top-right': 'Top right',
  left: 'Left',
  center: 'Centre',
  right: 'Right',
  'bottom-left': 'Bottom left',
  bottom: 'Bottom',
  'bottom-right': 'Bottom right',
};

/** The line under the watermark's text field when the box is ticked and nothing is typed (nothing is added, and the export goes on); null otherwise. */
export function watermarkNote(w: ExportWatermark | undefined): string | null {
  return w !== undefined && w.enabled && w.text.trim().length === 0 ? 'Type the text to add.' : null;
}

/**
 * The watermark "Start from the defaults" keeps, as it keeps the Creator
 * and Copyright typed: the text, turned off, with every other choice at its
 * default. Undefined when nothing is typed.
 */
export function keptWatermark(w: ExportWatermark | undefined): ExportWatermark | undefined {
  return w !== undefined && w.text.length > 0 ? { ...DEFAULT_WATERMARK, text: w.text } : undefined;
}

/**
 * The watermark's choices as one comparable value, without its text (which
 * the defaults keep); null when they are the defaults' (none at all counts
 * as those).
 */
export function watermarkChoicesKey(w: ExportWatermark | undefined): string | null {
  if (w === undefined) return null;
  const values = (m: ExportWatermark) => [m.enabled, m.font, m.size, m.opacity, m.color, m.place, m.margin];
  const key = JSON.stringify(values(w));
  return key === JSON.stringify(values(DEFAULT_WATERMARK)) ? null : key;
}

/** A colour space the preview's gamut warning can mark colours outside of. */
export type GamutWarningSpace = 'srgb' | 'display-p3' | 'adobe-rgb';

/**
 * The colour space the preview's gamut warning marks colours outside of for
 * these settings; null when there is none to mark: Rec. 2020 is the
 * editor's own, and ProPhoto holds all of it.
 */
export function gamutWarningTarget(settings: Pick<ExportSettings, 'format' | 'colorSpace'>): GamutWarningSpace | null {
  if (settings.format === 'hdr-png') return null;
  // An HDR JPEG's picture is always sRGB.
  if (settings.format === 'hdr-jpeg') return 'srgb';
  const space = settings.colorSpace ?? 'srgb';
  return space === 'rec2020' || space === 'prophoto' ? null : space;
}

/**
 * What each export setting changes in the dialog's preview: null for one
 * the preview does not draw, else the part of it that changes the picture.
 * Every field of ExportSettings is listed (the type requires it), so a new
 * setting must say whether it draws before it compiles.
 */
const PREVIEW_PARTS: { readonly [K in keyof ExportSettings]-?: ((value: ExportSettings[K]) => unknown) | null } = {
  // A TIFF is made from a 16-bit render, an HDR file from the HDR one.
  format: (format) => [format === 'tiff', isHdrFormat(format)],
  // Only through the gamut warning, which the key names with the space it marks.
  colorSpace: null,
  quality: null,
  size: (size) => size ?? null,
  allowEnlarge: (allow) => allow ?? false,
  pngDepth: null,
  zip: null,
  frame: (frame) => frame ?? null,
  sharpen: (sharpen) => sharpen ?? null,
  // A watermark that marks nothing (no text, no opacity) draws nothing.
  watermark: (watermark) => (hasWatermark(watermark) ? watermark : null),
  metadata: null,
  removeLocation: null,
  fileNameTemplate: null,
  copyright: null,
  creator: null,
};

/** The fields of ExportSettings, for tests that every one is classified. */
export const EXPORT_SETTING_FIELDS = Object.keys(PREVIEW_PARTS) as readonly (keyof ExportSettings)[];

/** Whether a change of this setting changes the preview. */
export function drawsInPreview(field: keyof ExportSettings): boolean {
  return PREVIEW_PARTS[field] !== null;
}

/**
 * The Export dialog's preview key: it renders again when this changes. The
 * settings' drawn parts (`PREVIEW_PARTS`), the view chosen under the
 * preview, and the space the gamut warning marks while it is on. A change
 * of quality, names or metadata draws nothing.
 */
export function exportPreviewKey(settings: ExportSettings, view: 'fit' | 'actual', gamutWarning: GamutWarningSpace | null): string {
  const parts = EXPORT_SETTING_FIELDS.map((field) => {
    const part = PREVIEW_PARTS[field] as ((value: unknown) => unknown) | null;
    return part === null ? null : part(settings[field]);
  });
  return JSON.stringify([parts, view, gamutWarning]);
}

const GAMUT_WORDS: Readonly<Record<ExportColorSpace, string>> = COLOR_SPACE_NAMES;

/** The gamut warning toggle's name: "Show colours outside sRGB", following the Colours chosen. */
export function gamutWarningLabel(settings: Pick<ExportSettings, 'format' | 'colorSpace'>): string {
  const target = gamutWarningTarget(settings);
  const space = target ?? (settings.format === 'hdr-png' ? 'rec2020' : (settings.colorSpace ?? 'srgb'));
  return `Show colours outside ${GAMUT_WORDS[space]}`;
}

/**
 * Why the gamut warning cannot be shown, or null when it can: a Rec. 2020
 * or ProPhoto file (an HDR PNG included) holds every colour the editor
 * works in, and the 8-bit fallback (no working space,
 * `hdrUnavailableReason`) renders in sRGB already.
 */
export function gamutWarningUnavailable(settings: Pick<ExportSettings, 'format' | 'colorSpace'>, isEightBit: boolean): string | null {
  if (gamutWarningTarget(settings) === null) {
    const space = settings.format === 'hdr-png' ? 'rec2020' : (settings.colorSpace ?? 'srgb');
    return `${GAMUT_WORDS[space]} holds every colour the editor works in.`;
  }
  if (isEightBit) return 'Not available: this GPU cannot render in floating point, so the picture holds only sRGB colours.';
  return null;
}

/** A measured stage is rounded up to this many device pixels, so a pixel's change of the window draws nothing again. */
const STAGE_STEP = 16;

/**
 * The long edge the Export dialog's preview is asked for: `cap` for Fit;
 * for the 100 % view the stage's long side in device pixels (rounded up a
 * little), so the crop at the file's own pixels fills it, at most `cap`.
 */
export function previewLongEdge(view: 'fit' | 'actual', stageLongEdge: number | null, cap: number): number {
  if (view === 'fit' || stageLongEdge === null || !(stageLongEdge > 0)) return cap;
  return Math.min(cap, Math.ceil(stageLongEdge / STAGE_STEP) * STAGE_STEP);
}

/** What a screen reader hears after a drawing with the gamut warning on (the grey itself is colour alone). */
export function gamutWarningWords(target: GamutWarningSpace): string {
  return `Colours outside ${GAMUT_WORDS[target]} are shown in grey.`;
}

/** The Size field's choices: the size setting's modes, and a fixed size for the file (a frame's canvas). */
export type SizeMode = SizeSpec['mode'] | 'fixed';

/** What the Size field shows for these settings. */
export function sizeModeOf(settings: Pick<ExportSettings, 'frame' | 'size'>): SizeMode {
  return settings.frame?.canvas ? 'fixed' : settings.size.mode;
}

/**
 * What the dialog's Size field offers for a format: whether the size can
 * be chosen, whether "Don't enlarge" is offered, and the line said under
 * it. HDR files can be made smaller but never larger than the photo (the
 * engine reduces the HDR picture but cannot enlarge it). A 16-bit PNG is
 * the engine's own, written at the photo's original size; at any other
 * size the browser encodes the PNG, in 8 bits, and the line says so.
 */
export function sizeChoicesFor(
  format: ExportFormat,
  mode: SizeMode,
  pngDepth: 8 | 16 = 8,
): { readonly canChoose: boolean; readonly offersEnlarge: boolean; readonly note: string | null } {
  if (isAlwaysFullSize(format)) {
    return { canChoose: false, offersEnlarge: false, note: 'TIFF is always the full size. It keeps no camera details (EXIF).' };
  }
  if (isHdrFormat(format)) {
    return {
      canChoose: true,
      offersEnlarge: false,
      note: mode === 'original' ? null : 'HDR files are never enlarged: a photo smaller than this stays as it is.',
    };
  }
  const note = format === 'png' && pngDepth === 16 && mode !== 'original' ? 'At this size the PNG is written in 8 bits: 16 bits are for the original size.' : null;
  return { canChoose: true, offersEnlarge: mode !== 'original', note };
}

/**
 * What the dialog says when a border or fixed size meets a photo larger
 * than this device's GPU can edit (`textureLimit`, null when unknown): a
 * framed export is drawn round a whole picture the GPU holds, so it is
 * made from the largest size the device can edit, never a part at a time.
 * Null when no photo is affected: none is over the limit, or the photo in
 * its frame is no larger than that size anyway (a fixed size usually is).
 */
export function framedDeviceNote(
  photos: readonly (PixelSize | null)[],
  textureLimit: number | null,
  settings: Pick<ExportSettings, 'format' | 'size' | 'allowEnlarge' | 'frame'>,
): string | null {
  const { format, frame } = settings;
  if (!isFramed(frame) || textureLimit === null || !(textureLimit > 0)) return null;
  const limit = editableLimit(textureLimit);
  const long = (size: PixelSize) => Math.max(size.width, size.height);
  const options = {
    frame,
    size: isAlwaysFullSize(format) ? ({ mode: 'original' } as const) : settings.size,
    allowEnlarge: allowsEnlarge(settings) && canEnlarge(format),
  };
  const over = photos.filter((own): own is PixelSize => {
    if (own === null || long(own) <= limit) return false;
    const placed = frameLayout(own, options)?.photo;
    return placed !== undefined && long(placed) > limit;
  });
  const [first] = over;
  if (!first) return null;
  if (photos.length === 1) {
    const held = heldSize(first, limit);
    return (
      `This photo is ${first.width} × ${first.height} pixels, more than this device’s graphics can edit at once (${limit} on a side). ` +
      `With a border or a fixed size it is exported from the largest size they can edit, ${held.width} × ${held.height}, not a part at a time.`
    );
  }
  const count = over.length === 1 ? 'One of these photos is' : `${over.length} of these photos are`;
  return `${count} more than this device’s graphics can edit at once (${limit} pixels on a side). With a border or a fixed size each is exported from at most ${limit} pixels on its long edge, not a part at a time.`;
}

/** The size the format makes the photo at: its own for TIFF, and enlarged only where the format can be. */
function sizedFor(settings: ExportSettings): { readonly size: SizeSpec; readonly allowEnlarge: boolean } {
  const fullSize = isAlwaysFullSize(settings.format);
  return { size: fullSize ? { mode: 'original' } : settings.size, allowEnlarge: allowsEnlarge(settings) && canEnlarge(settings.format) };
}

/**
 * The size of the file each photo's export will be: the photo at the size
 * asked for, or in its frame. `photos` are the photos' sizes as edited
 * (after rotation and crop); one of unknown size gives null. This is the
 * dialog's arithmetic, for saying the sizes of photos it has not drawn: the
 * export itself works its size out from the photo the engine has loaded.
 */
export function exportFileSizes(photos: readonly (PixelSize | null)[], settings: ExportSettings): (PixelSize | null)[] {
  const sized = sizedFor(settings);
  return photos.map((own) => {
    if (own === null) return null;
    const layout = frameLayout(own, { ...sized, frame: settings.frame });
    const out = layout ?? outputSize(own, sized);
    return { width: out.width, height: out.height };
  });
}

/**
 * The exports' sizes in a line: each different size once, in the photos'
 * order, "1080 × 1350 | 1350 × 1080", and past `most` of them how many
 * more there are. Empty when no size is known.
 */
export function sizesLine(sizes: readonly (PixelSize | null)[], most = 3): string {
  const seen = new Set<string>();
  for (const size of sizes) {
    if (size === null) continue;
    seen.add(`${size.width} × ${size.height}`);
  }
  const shown = [...seen].slice(0, most).join(' | ');
  return seen.size > most ? `${shown} | ${seen.size - most} more` : shown;
}

/** Bytes a pixel of each format's file takes, roughly: enough to tell a small download from a large one. */
function bytesPerPixel(settings: Pick<ExportSettings, 'format' | 'quality' | 'pngDepth'>): number {
  const jpeg = 0.1 + 0.6 * settings.quality * settings.quality;
  if (settings.format === 'jpeg') return jpeg;
  // Lossy WebP is about a quarter smaller than a JPEG of the same quality.
  if (settings.format === 'webp') return jpeg * 0.75;
  if (settings.format === 'hdr-jpeg') return jpeg * 1.3;
  if (settings.format === 'png') return settings.pngDepth === 8 ? 2.5 : 5.5;
  return settings.format === 'tiff' ? 6.5 : 5.5;
}

/**
 * About how many bytes an export of `photos` (their own sizes; one of
 * unknown size counts as 24 megapixels) will make: for choosing how a
 * download is handed over, not for showing. A 16-bit PNG at another size
 * than the original is written in 8 bits.
 */
export function estimateExportBytes(photos: readonly (PixelSize | null)[], settings: ExportSettings): number {
  const unknown = { width: 6000, height: 4000 };
  const sized = sizedFor(settings);
  let pixels = 0;
  let isResized = false;
  for (const photo of photos) {
    const own = photo ?? unknown;
    const layout = frameLayout(own, { ...sized, frame: settings.frame });
    const out = layout ?? outputSize(own, sized);
    if (settings.frame?.canvas || out.width !== own.width) isResized = true;
    pixels += out.width * out.height;
  }
  const depth = settings.format === 'png' && isResized ? 8 : pngDepthOf(settings);
  return Math.round(pixels * bytesPerPixel({ ...settings, pngDepth: depth }));
}

/**
 * What the Export dialog says when the size chosen asks more of some
 * photos than this device's GPU can edit at once (`textureLimit`, its
 * largest texture side; null when unknown). `photos` are the photos' own
 * sizes, as imported; a photo of unknown size is left out. Null when no
 * photo is affected.
 *
 * Where the engine makes tiles (`canTile`: float targets, so not the 8-bit
 * fallback), each is exported at the size asked for, its own included, a
 * part at a time (tile-plan.ts), except an HDR file smaller than its own
 * size, which is made from the largest size the device can edit. Without
 * tiles each is exported at that largest size (`full-size.ts`), a crop
 * smaller in proportion, and an enlargement asked for is made from it. A
 * photo the export cannot make in parts after all (a file the RAW decode
 * refuses, an edit that leaves no workable tile) is said when it is made.
 */
export function deviceSizeNote(
  photos: readonly (PixelSize | null)[],
  textureLimit: number | null,
  settings: Pick<ExportSettings, 'format' | 'size' | 'allowEnlarge'>,
  canTile = false,
): string | null {
  if (textureLimit === null || !(textureLimit > 0)) return null;
  const { format } = settings;
  const asking = sizingOf(settings);
  const limit = editableLimit(textureLimit);
  const isHdr = isHdrFormat(format);
  const asked = (own: PixelSize) => (isAlwaysFullSize(format) ? own : outputSize(own, isHdr ? { ...asking, allowEnlarge: false } : asking));
  const long = (size: PixelSize) => Math.max(size.width, size.height);
  const over = photos.filter((own): own is PixelSize => own !== null && long(own) > limit && long(asked(own)) > limit);
  const [first] = over;
  if (!first) return null;
  if (canTile) {
    // An HDR file below its own size is made from the held image (develop-engine.ts `encodeTiledOrNot`).
    const isHdrReduced = (own: PixelSize) => isHdr && long(asked(own)) < long(own);
    if (photos.length === 1) {
      const lead = `This photo is ${first.width} × ${first.height} pixels, more than this device’s graphics can edit at once (${limit} on a side).`;
      if (isHdrReduced(first)) {
        const held = heldSize(first, limit);
        return `${lead} An HDR file is made a part at a time only at its full size; smaller, the largest this device can make is ${held.width} × ${held.height}.`;
      }
      const full = long(asked(first)) === long(first) ? ' at its full size,' : '';
      return `${lead} It is exported${full} a part at a time.`;
    }
    const count = over.length === 1 ? 'One of these photos is' : `${over.length} of these photos are`;
    const hdr = over.some(isHdrReduced) ? ` An HDR file smaller than its photo’s own size is made at most ${limit} pixels on its long edge.` : '';
    return `${count} more than this device’s graphics can edit at once (${limit} pixels on a side), so each is exported a part at a time.${hdr}`;
  }
  const enlarged = asking.allowEnlarge && !isAlwaysFullSize(format) && !isHdr ? ' Larger sizes are enlarged from that.' : '';
  if (photos.length === 1) {
    const held = heldSize(first, limit);
    return (
      `This photo is ${first.width} × ${first.height} pixels, more than this device’s graphics can edit (${limit} on a side). ` +
      `The largest this device can export of it is ${held.width} × ${held.height}, a crop smaller in proportion.${enlarged}`
    );
  }
  const count = over.length === 1 ? 'One of these photos is' : `${over.length} of these photos are`;
  return (
    `${count} more than this device’s graphics can edit (${limit} pixels on a side), so each is exported at most ` +
    `${limit} pixels on its long edge, a crop smaller in proportion.${enlarged}`
  );
}

/** How many photos a failure's line names before it counts the rest. */
const NAMED_FAILURES = 3;
/** How many different failures the dialog lists. */
const LISTED_FAILURES = 3;

/**
 * What failed in an export, a line for each different reason with the
 * photos it stopped: "a.jpg, b.jpg and 4 more: the reason". In a large
 * export "2 failed" alone does not say which two to look at.
 */
export function failureLines(failures: readonly { readonly versionId: VersionId; readonly error: string }[], nameOf: (versionId: VersionId) => string | null): string[] {
  const byReason = new Map<string, string[]>();
  for (const failure of failures) {
    const names = byReason.get(failure.error) ?? [];
    names.push(nameOf(failure.versionId) ?? 'A photo no longer in the library');
    byReason.set(failure.error, names);
  }
  return [...byReason.entries()].slice(0, LISTED_FAILURES).map(([reason, names]) => {
    const rest = names.length - NAMED_FAILURES;
    const named = names.slice(0, NAMED_FAILURES).join(', ');
    return `${named}${rest > 0 ? ` and ${rest} more` : ''}: ${reason}`;
  });
}
