/**
 * The export job (spec 5.5, 6.11): each selected version is rendered by
 * the injected renderer, given the metadata the settings ask for, then
 * written to `Exports/<folderName>/`, handed back for download, or both.
 * Several downloads are zipped (stored, not compressed) as they are made:
 * each file goes into the zip when it is rendered, to the sink the export
 * was given (a file on disk, so nothing is held), or else into a Blob
 * handed back at the end. One item at a time: the GPU is the bottleneck.
 * Failures are per item and never stop the job.
 *
 * POC scope: the queue is not persisted in IndexedDB (spec 6.11), so a
 * reload loses the job.
 */

import { ensureFolderPath } from '../import/folders';
import type { FolderCache } from '../import/folders';
import type { AssetId, LibrarySession, VersionId } from '../library/types';
import { isStorageError } from '../storage/errors';
import { notifyAll } from '../listeners';
import { withSignIn } from '../auth/sign-in-wait';
import type { SignInGate } from '../auth/types';
import { shownMessage } from '../shown-message';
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
} from './types';
import { blobPartsSink, createZipWriter, type ZipSink } from './zip';
import { ROLES, storageTags } from '../library/layout';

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

/** What a person is shown of an error (shown-message.ts). */
function errorMessage(error: unknown): string {
  return shownMessage(error, 'Export');
}

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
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

  const files: ExportedFile[] = [];
  const savesToLibrary = destination.kind !== 'download';
  const downloads = destination.kind !== 'library';
  // Several downloads go into one zip, each as it is made.
  const zips = downloads && selection.length > 1 && settings.zip !== false;
  const kept = zips && !ctx.zipSink ? blobPartsSink() : null;
  const zipWriter = zips ? createZipWriter(ctx.zipSink ?? kept?.sink ?? blobPartsSink().sink) : null;
  let zipEntries = 0;
  const taken = new Set<string>();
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

  const run = async (index: number) => {
    const chosen = selection[index];
    if (!chosen || stateOf(index) !== 'queued') return;
    try {
      checkCancelled();
      if (settingsProblem !== null) throw new Error(settingsProblem);
      const view = session.getView();
      const asset = view.assets.get(chosen.assetId);
      const version = view.versions.get(chosen.versionId);
      if (!asset || asset.deleted) throw new Error('Photo not in the library');
      if (!version || version.deleted || version.assetId !== asset.id) throw new Error('Version not found');

      patch(index, { state: 'rendering' });
      const rendered = await renderer.render(asset, version, settings, abort.signal);
      checkCancelled();
      const blob = await applyExportMetadata(rendered, asset, settings);
      checkCancelled();

      patch(index, { state: 'writing' });
      const parentId = savesToLibrary ? await withSignIn(signIn, libraryFolder, { signal: abort.signal }) : null;
      checkCancelled();
      const name = exportFileName(settings.fileNameTemplate, { asset, version, seq: index + 1 }, settings.format, taken);
      let fileId: FileId | null = null;
      if (parentId !== null) {
        const newFile = {
          parentId,
          name,
          mimeType: mimeTypeFor(settings.format),
          properties: storageTags(session.libraryId, ROLES.export, { 'lp.asset': asset.id }),
        };
        fileId = (await withSignIn(signIn, () => session.adapter.createFile(newFile, blob, { signal: abort.signal }), { signal: abort.signal })).id;
        // No check for a cancel here: the file is saved, so the photo is exported, and the count must match the folder.
      }
      if (zipWriter) {
        await zipWriter.add({ name, blob, modified: now() });
        zipEntries++;
      }
      // A zip written to a sink has the file now, and nothing keeps it; a kept zip holds the same Blob.
      if (downloads && !ctx.zipSink) files.push({ name, blob });
      patch(index, { state: 'done', fileName: name, byteSize: blob.size, fileId });
    } catch (error) {
      const wasCancelled =
        cancelled || error instanceof Cancelled || (isStorageError(error) && error.code === 'aborted');
      patch(index, { state: 'failed', error: wasCancelled ? 'Cancelled' : errorMessage(error) });
    }
  };

  const getProgress = (): ExportProgress => {
    if (!snapshot) snapshot = { items: items.slice(), finished };
    return snapshot;
  };

  const done = (async (): Promise<ExportResult> => {
    for (let index = 0; index < selection.length; index++) await run(index);
    let zip: ExportedFile | null = null;
    // A cancelled zip, or one nothing went into, is never finished: there is no archive to hand over.
    if (zipWriter && zipEntries > 0 && !cancelled) {
      await zipWriter.finish();
      if (kept && destination.kind !== 'library') {
        const base = sanitizeFileName(destination.zipName ?? `Lopsy export ${localDay(now())}`).replace(/\.zip$/i, '');
        zip = { name: `${base}.zip`, blob: kept.toBlob() };
      }
    }
    finished = true;
    snapshot = null;
    notify();
    return { ...getProgress(), files: files.slice(), zip, zipEntries: ctx.zipSink && !cancelled ? zipEntries : 0, folderId };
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
        if (item.state === 'queued') patch(index, { state: 'failed', error: 'Cancelled' });
      });
    },
    finished: done,
  };
}
