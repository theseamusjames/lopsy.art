/**
 * The `file_error` events Photonamous sends (packages/tracking/README.md),
 * each built apart from what the person is shown: fixed sentences, the
 * engine's refusal sentences, and a format from the fixed list. Never a
 * file name, a folder or album name, a Drive id or anything in the file.
 * Pure: the places that tell the person send them.
 */

import { engineReason, formatFromName, type FileError, type FileFormat } from '@lopsy/tracking/file-error';
import type { ImportItem } from '@lopsy/photos-core/import/types';
import { MAX_ORIGINAL_BYTES } from '@lopsy/photos-core/import/importer';
import { cannotDecodeSentence, noPreviewNote, type BrowserDecodedFormat } from '@lopsy/photos-core/import/browser-decode';
import { BROWSER_DECODED_FORMATS, PHOTO_FORMATS, RAW_FORMATS, type ImageFormat } from '@lopsy/photos-core/library/formats';
import type { FullSizeOutcome } from '../engine/full-size';

/** Files an import sheet leaves out because the app does not read their type: one event per format, with the count. */
export function skippedFileErrors(names: readonly string[]): FileError[] {
  const counts = new Map<FileFormat, number>();
  for (const name of names) {
    const format = formatFromName(name);
    counts.set(format, (counts.get(format) ?? 0) + 1);
  }
  return [...counts].map(([format, count]) => ({ kind: 'unsupported-type', reason: 'File type not supported', format, count }));
}

/**
 * Every library format is one an event may name (a compile error here
 * says a new format needs adding to tracking's `FILE_FORMATS`).
 */
const asFileFormats = (formats: Iterable<ImageFormat>): ReadonlySet<FileFormat> => new Set<FileFormat>(formats);

/** Formats the importer reads; a file of one of these it refuses was named as one and is not one. */
const READABLE = asFileFormats(PHOTO_FORMATS);

/** An imported photo with no preview because this browser cannot decode its format (its import note says so). */
function noPreviewError(item: ImportItem): Omit<FileError, 'count'> | null {
  if (item.state !== 'done' || item.error === null) return null;
  const format = BROWSER_DECODED_FORMATS.find((f) => item.error === noPreviewNote(f));
  return format ? { kind: 'decode-failed', reason: noPreviewNote(format), format } : null;
}


/**
 * An import item the importer refused ('unsupported'), by its fixed error
 * sentence; null for one that is not a file refusal (a folder, a file in
 * Drive's trash) or an error this does not know.
 */
function itemError(item: ImportItem): Omit<FileError, 'count'> | null {
  const format = formatFromName(item.fileName);
  switch (item.error) {
    case 'Not a supported photo format':
      return READABLE.has(format)
        ? { kind: 'decode-failed', reason: 'Not a supported photo format', format }
        : { kind: 'unsupported-type', reason: 'Not a supported photo format', format };
    case 'Larger than 1 GB':
      return { kind: 'too-large', reason: 'File size exceeded 1 GB', format, limit: MAX_ORIGINAL_BYTES };
    case 'Lopsy documents are not imported as photos':
      return { kind: 'unsupported-type', reason: 'Lopsy documents are not imported as photos', format: 'lopsy' };
    default:
      return null;
  }
}

/**
 * The files an import refused, and the photos it imported without a
 * preview because this browser cannot decode them (a HEIC outside
 * Safari): one event per reason and format, with the count. Duplicates
 * are not failures.
 */
export function importFileErrors(items: readonly ImportItem[]): FileError[] {
  const groups = new Map<string, { error: Omit<FileError, 'count'>; count: number }>();
  for (const item of items) {
    const error = item.state === 'unsupported' ? itemError(item) : noPreviewError(item);
    if (!error) continue;
    const key = `${error.kind}|${error.reason}|${error.format}`;
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { error, count: 1 });
  }
  return [...groups.values()].map(({ error, count }) => ({ ...error, count }));
}

/** A photo the Edit view could not open because this browser does not decode its format (a HEIC outside Safari). */
export function browserDecodeFileError(format: BrowserDecodedFormat): FileError {
  return { kind: 'decode-failed', reason: cannotDecodeSentence(format), format };
}

/** Why a photo is shown below its own size for the device's sake, as an event. */
export function fullSizeFileError(outcome: FullSizeOutcome, limit: number, format: FileFormat): FileError {
  if (outcome === 'too-large') return { kind: 'too-large', reason: `Photo long edge exceeded ${limit}`, format, limit };
  if (outcome === 'stepped-down') return { kind: 'too-large', reason: 'Graphics memory ran short at full size; photo shown smaller', format };
  return { kind: 'too-large', reason: 'Photo could not load at full size on this device', format };
}

/** Edit in Lopsy refused a photo larger than Lopsy can open on this device. */
export function lopsyRefusalFileError(limit: number, format: FileFormat): FileError {
  return { kind: 'too-large', reason: `Edit in Lopsy: photo long edge exceeded ${limit}`, format, limit };
}

/** An export of a photo larger than the GPU, meant for tiles, made at the held size: with these settings, or after a tile failed. */
export function reducedExportFileError(cause: 'settings' | 'failed', format: FileFormat): FileError {
  return {
    kind: 'too-large',
    reason: cause === 'settings' ? 'Export made smaller: settings cannot be made in parts' : 'Export made smaller: making it in parts failed',
    format,
  };
}

const RAW_FILE_FORMATS = asFileFormats(RAW_FORMATS);

/** The fixed sentences of a RAW decode that went wrong after the engine took the file. */
const RAW_FIXED = new Set(['The RAW file decoded to an empty image']);

/**
 * A photo the Edit view could not open (the decode, not the reading of the
 * original from storage, which is no fault of the file). `engineSentence`:
 * the engine refused the file with this sentence (`RawPrepareError`,
 * `RawRefusedError`); null for any other failure, whose message is never
 * sent. `fileName` only keeps an engine sentence that mentions it out.
 */
export function openFailureFileError(
  message: string,
  engineSentence: string | null,
  format: FileFormat,
  fileName: string | null,
): FileError {
  if (RAW_FILE_FORMATS.has(format)) {
    if (engineSentence !== null) {
      return { kind: 'raw-refused', reason: engineReason(engineSentence, 'RAW file could not be decoded', fileName), format };
    }
    return { kind: 'raw-refused', reason: RAW_FIXED.has(message) ? message.replace(/^The /, '') : 'RAW file could not be decoded', format };
  }
  return { kind: 'decode-failed', reason: 'Photo could not be decoded', format };
}

/** A file added as a printer profile that the engine could not read, or one too large to keep: never its name or its contents. */
export function printProfileFileError(cause: 'unreadable' | 'too-large', limit: number): FileError {
  return cause === 'too-large'
    ? { kind: 'too-large', reason: 'Printer profile larger than the limit', format: 'other', limit }
    : { kind: 'decode-failed', reason: 'Printer profile could not be read', format: 'other' };
}
