/**
 * A file on this computer that a large download is written to as it is
 * made, where the browser lets a page do that (`showSaveFilePicker`:
 * Chromium). The person chooses the file in the browser's own dialog, once,
 * from the click that starts the export. Elsewhere a download is built in
 * the browser and handed over at the end (download.ts).
 */

import type { ZipSink } from '@lopsy/photos-core/export/zip';

/** Where an export's zip goes as its files are made. */
export interface ZipTarget {
  /** The file's name, as the person chose it. */
  readonly name: string;
  readonly sink: ZipSink;
  /** The zip is whole: keep the file. */
  close(): Promise<void>;
  /** The export was cancelled, or made nothing: leave no file. */
  discard(): Promise<void>;
}

/**
 * A download estimated at this many bytes or more is written straight to a
 * file the person chooses, where the browser can: below it the browser
 * holds the files until the zip is handed over, which is one click fewer.
 */
export const ZIP_TO_FILE_BYTES = 1024 ** 3;

/**
 * `?zip-to-file-at=N` in the URL of a development build: the size, in
 * bytes, from which a zip goes to a chosen file, so the e2e suite reaches
 * that path with small photos. Production builds ignore it.
 */
export function zipToFileThresholdFrom(search: string, isDevelopment: boolean): number {
  if (!isDevelopment) return ZIP_TO_FILE_BYTES;
  const raw = new URLSearchParams(search).get('zip-to-file-at');
  const value = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : ZIP_TO_FILE_BYTES;
}

export const zipToFileThreshold = zipToFileThresholdFrom(typeof location === 'undefined' ? '' : location.search, import.meta.env.DEV);

interface WritableFile {
  write(data: Blob | BufferSource): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
}

interface FileHandle {
  readonly name: string;
  createWritable(): Promise<WritableFile>;
}

interface SaveFilePickerOptions {
  readonly suggestedName: string;
  readonly types: readonly { readonly description: string; readonly accept: Readonly<Record<string, readonly string[]>> }[];
}

type SaveFilePicker = (options: SaveFilePickerOptions) => Promise<FileHandle>;

function picker(): SaveFilePicker | null {
  const candidate: unknown = typeof window === 'undefined' ? undefined : Reflect.get(window, 'showSaveFilePicker');
  return typeof candidate === 'function' ? (candidate.bind(window) as SaveFilePicker) : null;
}

/** Whether this browser can write a download to a file the person chooses. */
export function canChooseZipFile(): boolean {
  return picker() !== null;
}

/**
 * Asks where the zip goes. Call it from the click itself: the browser's
 * dialog needs one. Null when the person closed the dialog (nothing is
 * started then) or the browser cannot do it.
 */
export async function chooseZipFile(suggestedName: string): Promise<ZipTarget | null> {
  const show = picker();
  if (!show) return null;
  let handle: FileHandle;
  try {
    handle = await show({ suggestedName, types: [{ description: 'Zip archive', accept: { 'application/zip': ['.zip'] } }] });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
  const writable = await handle.createWritable();
  return {
    name: handle.name,
    sink: { write: (part) => writable.write(part) },
    close: () => writable.close(),
    // Aborting discards what was written: the browser keeps it in a temporary file until close.
    discard: () => writable.abort().catch(() => undefined),
  };
}
