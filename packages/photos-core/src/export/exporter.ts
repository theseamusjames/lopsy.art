/**
 * The export job (spec 5.5, 6.11): each selected version is rendered by
 * the injected renderer, given the metadata the settings ask for, then
 * written to `Exports/<folderName>/`, handed back for download, or both.
 * Several downloads are zipped (stored, not compressed) as they are made:
 * each file goes into the zip when it is delivered, to the sink the export
 * was given (a file on disk, so nothing is held), or else into a Blob
 * handed back at the end.
 *
 * One render at a time (the GPU is the bottleneck), and the next photo
 * renders while the last one is uploaded and zipped: at most
 * `MAX_UNDELIVERED` finished files wait for delivery, which runs in
 * selection order. Failures are per item and never stop the job; a file
 * saved to the library is never marked failed. A zip that breaks is a
 * job-level `zipError`, and `finished` always resolves.
 *
 * A download with no file to write into holds every file until the end, so
 * it is capped (`DownloadLimit`): past the cap the photo and the rest fail
 * with a message saying so.
 *
 * POC scope: the queue is not persisted in IndexedDB (spec 6.11), so a
 * reload loses the job.
 */

import { ensureFolderPath, TakenNames } from '../import/folders';
import type { FolderCache } from '../import/folders';
import type { Asset, AssetId, LibrarySession, Version, VersionId } from '../library/types';
import { isStorageError } from '../storage/errors';
import { notifyAll } from '../listeners';
import { withSignIn } from '../auth/sign-in-wait';
import type { SignInGate } from '../auth/types';
import { shownMessage } from '../shown-message';
import { problem } from '../problem';
import type { FileId } from '../storage/types';
import { applyExportMetadata } from './exif-writer';
import { exportFileName, sanitizeFileName } from './file-names';
import { exportSettingsProblem, mimeTypeFor } from './types';
import type {
  ExportDestination,
  ExportItem,
  ExportItemState,
  ExportJob,
  ExportProgress,
  ExportRenderer,
  ExportResult,
  ExportSettings,
  ExportedFile,
  ExportFailureCode,
} from './types';
import { blobPartsSink, createZipWriter, type ZipSink } from './zip';
import { ROLES, storageTags } from '../library/layout';

/** What a download with no file to write into may hold: the files' bytes and their count. */
export interface DownloadLimit {
  readonly bytes: number;
  readonly files: number;
}

/** A download held in memory (no chosen file, as in Firefox and Safari): about 1 GB or 200 files. */
export const DOWNLOAD_LIMIT: DownloadLimit = { bytes: 1024 ** 3, files: 200 };

/** The same on a phone, whose page is ended sooner for memory. */
export const PHONE_DOWNLOAD_LIMIT: DownloadLimit = { bytes: 300 * 1024 ** 2, files: 200 };

/** What a person is told when a download passes its limit. */
export function downloadLimitMessage(limit: DownloadLimit): string {
  const size = limit.bytes >= 1024 ** 3 ? `${Math.round(limit.bytes / 1024 ** 3)} GB` : `${Math.round(limit.bytes / 1024 ** 2)} MB`;
  return `This browser can download up to about ${size} at once. Choose fewer photos, or save to the library.`;
}

/** Finished files waiting for, or in, their upload while the next photo renders. */
const MAX_UNDELIVERED = 2;

export interface ExportContext {
  readonly session: LibrarySession;
  readonly renderer: ExportRenderer;
  /** Whole settings; ones `exportSettingsProblem` refuses fail every item with its reason. */
  readonly settings: ExportSettings;
  readonly destination: ExportDestination;
  readonly now?: () => Date;
  /** The storage's sign-in: writing to a library folder refused for sign-in waits for the next token (auth/sign-in-wait.ts). */
  readonly signIn?: SignInGate;
  /**
   * Where a download's zip is written as its files are made (a file the
   * person chose). Used only when the export zips (a download of several
   * files with `zip` on); the caller closes it when the job has finished,
   * or discards it when `zipEntries` is 0 or the job was cancelled.
   * Without one the zip is kept and handed back (`ExportResult.zip`).
   */
  readonly zipSink?: ZipSink;
  /** What a download without a `zipSink` may hold; `DOWNLOAD_LIMIT` when absent (a phone passes `PHONE_DOWNLOAD_LIMIT`). */
  readonly downloadLimit?: DownloadLimit;
}

export interface ExportSelection {
  readonly assetId: AssetId;
  readonly versionId: VersionId;
}

class Cancelled extends Error {
  constructor() {
    super('Cancelled');
  }
}

/** A refusal of the export's own, with the code its item fails with. */
class ExportRefusal extends Error {
  constructor(
    readonly code: Exclude<ExportFailureCode, 'error'>,
    message: string,
  ) {
    super(message);
  }
}

/** What a person is shown of an error (shown-message.ts). */
function errorMessage(error: unknown): string {
  return shownMessage(error, 'Export');
}

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A rendered file with its metadata, waiting to be delivered. */
interface Made {
  readonly asset: Asset;
  readonly version: Version;
  readonly index: number;
  readonly blob: Blob;
}

export function startExport(selection: readonly ExportSelection[], ctx: ExportContext): ExportJob {
  const { session, renderer, destination } = ctx;
  const signIn = ctx.signIn ?? null;
  const settings = ctx.settings;
  const settingsProblem = exportSettingsProblem(settings);
  const now = ctx.now ?? (() => new Date());
  const jobId = crypto.randomUUID();
  const abort = new AbortController();
  let cancelled = false;

  const items: ExportItem[] = selection.map((s, index) => ({
    id: `${jobId}:${index}`,
    assetId: s.assetId,
    versionId: s.versionId,
    state: 'queued',
    fileName: null,
    byteSize: null,
    fileId: null,
    error: null,
  }));
  const listeners = new Set<() => void>();
  let snapshot: ExportProgress | null = null;
  let finished = false;

  const notify = () => {
    notifyAll(listeners, 'an export');
  };
  const patch = (index: number, change: Partial<ExportItem>) => {
    const current = items[index];
    if (!current) return;
    items[index] = { ...current, ...change };
    snapshot = null;
    notify();
  };
  const stateOf = (index: number): ExportItemState => items[index]?.state ?? 'failed';
  const checkCancelled = () => {
    if (cancelled) throw new Cancelled();
  };
  const fail = (index: number, error: unknown) => {
    const wasCancelled = cancelled || error instanceof Cancelled || (isStorageError(error) && error.code === 'aborted');
    if (wasCancelled) patch(index, { state: 'cancelled', error: null });
    else if (error instanceof ExportRefusal) patch(index, { state: 'failed', error: problem(error.code, error.message) });
    else patch(index, { state: 'failed', error: problem('error', errorMessage(error)) });
  };

  const files: ExportedFile[] = [];
  const savesToLibrary = destination.kind !== 'download';
  const downloads = destination.kind !== 'library';
  // Several downloads go into one zip, each as it is made.
  const zips = downloads && selection.length > 1 && settings.zip !== false;
  const kept = zips && !ctx.zipSink ? blobPartsSink() : null;
  const zipWriter = zips ? createZipWriter(ctx.zipSink ?? kept?.sink ?? blobPartsSink().sink) : null;
  let zipEntries = 0;
  /** A zip written to a sink is the download's only copy of each file; a kept one's files are also in `files`. */
  const zipIsOnlyDownload = ctx.zipSink !== undefined;
  /** Set once the zip could not be written: nothing more goes into it, and it is never finished. */
  let zipError: string | null = null;
  // A download with nowhere to write holds every file until the end.
  const limit = downloads && !ctx.zipSink ? (ctx.downloadLimit ?? DOWNLOAD_LIMIT) : null;
  const limitMessage = limit ? downloadLimitMessage(limit) : null;
  let heldBytes = 0;
  /** Set once a file would pass the limit: the rest are not made. */
  let overLimit = limit !== null && selection.length > limit.files;
  const taken = new TakenNames();
  const folderCache: FolderCache = new Map();
  let folderId: FileId | null = null;
  let folderNamesRead = false;

  const libraryFolder = async (): Promise<FileId> => {
    if (destination.kind === 'download') throw new Error('Not a library export');
    const id = await ensureFolderPath(
      session.adapter,
      session.layout.exportsId,
      [sanitizeFileName(destination.folderName)],
      folderCache,
      { 'lp.lib': session.libraryId },
    );
    if (!folderNamesRead) {
      for (const child of await session.adapter.listChildren(id)) taken.add(child.name);
      folderNamesRead = true;
    }
    folderId = id;
    return id;
  };

  /** Renders one photo with its metadata; null when it failed (and is marked so). */
  const make = async (index: number): Promise<Made | null> => {
    const chosen = selection[index];
    if (!chosen || stateOf(index) !== 'queued') return null;
    try {
      checkCancelled();
      if (settingsProblem !== null) throw new ExportRefusal('settings', settingsProblem);
      if (overLimit && limitMessage) throw new ExportRefusal('download-limit', limitMessage);
      // A photo that would go only into a zip that broke is not made.
      if (zipError !== null && zipIsOnlyDownload && !savesToLibrary) throw new ExportRefusal('zip', zipError);
      const view = session.getView();
      const asset = view.assets.get(chosen.assetId);
      const version = view.versions.get(chosen.versionId);
      if (!asset || asset.deleted) throw new ExportRefusal('not-found', 'Photo not in the library');
      if (!version || version.deleted || version.assetId !== asset.id) throw new ExportRefusal('not-found', 'Version not found');

      patch(index, { state: 'rendering' });
      const rendered = await renderer.render(asset, version, settings, abort.signal);
      checkCancelled();
      const blob = await applyExportMetadata(rendered, asset, settings);
      checkCancelled();
      // The first file is always held; one that would take the download past its limit is not made, nor are the rest.
      if (limit && limitMessage) {
        if (heldBytes > 0 && heldBytes + blob.size > limit.bytes) {
          overLimit = true;
          throw new ExportRefusal('download-limit', limitMessage);
        }
        heldBytes += blob.size;
      }
      return { asset, version, index, blob };
    } catch (error) {
      fail(index, error);
      return null;
    }
  };

  /** Saves a made file to the library and adds it to the download; never rejects. */
  const deliver = async ({ asset, version, index, blob }: Made): Promise<void> => {
    let fileId: FileId | null = null;
    try {
      checkCancelled();
      patch(index, { state: 'writing' });
      const parentId = savesToLibrary ? await withSignIn(signIn, libraryFolder, { signal: abort.signal }) : null;
      checkCancelled();
      const name = exportFileName(settings.fileNameTemplate, { asset, version, seq: index + 1 }, settings.format, taken);
      if (parentId !== null) {
        const newFile = {
          parentId,
          name,
          mimeType: mimeTypeFor(settings.format),
          properties: storageTags(session.libraryId, ROLES.export, { 'lp.asset': asset.id }),
        };
        // A write once started is finished, not aborted: a stop that lands during it would otherwise
        // leave an empty or partial file the count does not include (the browser's folder made the
        // file before writing it). A stop still ends a wait for sign-in, and keeps the next photo from starting.
        fileId = (await withSignIn(signIn, () => session.adapter.createFile(newFile, blob), { signal: abort.signal })).id;
        // No check for a cancel from here on: the file is saved, so the photo is exported, and the count must match the folder.
      }
      if (zipWriter) {
        if (zipError === null) {
          try {
            await zipWriter.add({ name, blob, modified: now() });
            zipEntries++;
          } catch (error) {
            zipError = `The zip could not be written: ${errorMessage(error)}`;
          }
        }
        // A photo saved to the library, or handed back as a file, is still exported; one only for a broken zip is not.
        if (zipError !== null && zipIsOnlyDownload && fileId === null) throw new ExportRefusal('zip', zipError);
      }
      // A zip written to a sink has the file now, and nothing keeps it; a kept zip holds the same Blob.
      if (downloads && !ctx.zipSink) files.push({ name, blob });
      patch(index, { state: 'done', fileName: name, byteSize: blob.size, fileId });
    } catch (error) {
      fail(index, error);
    }
  };

  const getProgress = (): ExportProgress => {
    if (!snapshot) snapshot = { items: items.slice(), finished };
    return snapshot;
  };

  /** Delivers in selection order, one at a time, beside the renders. */
  let delivering: Promise<void> = Promise.resolve();
  let undelivered = 0;
  let slotFreed: (() => void) | null = null;

  const run = async (): Promise<void> => {
    for (let index = 0; index < selection.length; index++) {
      while (undelivered >= MAX_UNDELIVERED) await new Promise<void>((resolve) => (slotFreed = resolve));
      const made = await make(index);
      if (!made) continue;
      undelivered++;
      delivering = delivering
        .then(() => deliver(made))
        .finally(() => {
          undelivered--;
          const freed = slotFreed;
          slotFreed = null;
          freed?.();
        });
    }
    await delivering;
  };

  const finishZip = async (): Promise<ExportedFile | null> => {
    // A cancelled zip, a broken one, or one nothing went into, is never finished: there is no archive to hand over.
    if (!zipWriter || zipEntries === 0 || cancelled || zipError !== null) return null;
    try {
      await zipWriter.finish();
    } catch (error) {
      zipError = `The zip could not be finished: ${errorMessage(error)}`;
      return null;
    }
    if (!kept || destination.kind === 'library') return null;
    const base = sanitizeFileName(destination.zipName ?? `Lopsy export ${localDay(now())}`).replace(/\.zip$/i, '');
    return { name: `${base}.zip`, blob: kept.toBlob() };
  };

  const done = (async (): Promise<ExportResult> => {
    try {
      await run();
    } catch (error) {
      // Nothing in `run` should throw (each item catches its own); if it does, the items not finished say why.
      items.forEach((item, index) => {
        if (item.state !== 'done' && item.state !== 'failed' && item.state !== 'cancelled') fail(index, error);
      });
    }
    const zip = await finishZip();
    finished = true;
    snapshot = null;
    notify();
    // A sink's zip that broke holds no usable archive: 0 entries tells the caller to discard it.
    const sinkEntries = ctx.zipSink && !cancelled && zipError === null ? zipEntries : 0;
    return { ...getProgress(), files: files.slice(), zip, zipEntries: sinkEntries, zipError, folderId };
  })();

  return {
    id: jobId,
    getProgress,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      abort.abort();
      items.forEach((item, index) => {
        if (item.state === 'queued') patch(index, { state: 'cancelled', error: null });
      });
    },
    finished: done,
  };
}
