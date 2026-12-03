/**
 * "Add from Google Drive" (spec 5.3, 6.5): files the user picked (through
 * the Picker, so `drive.file` lets the app see them) are adopted into the
 * library. Each is checked against the library by Drive's checksum before
 * any download, read, inspected and given previews, then either moved into
 * `Originals/YYYY/YYYY-MM-DD/` or left where it is, and tagged. Nothing is
 * uploaded: the original already is in storage.
 */

import type { OriginalsCache } from '../cache/originals-cache';
import { DEFAULT_RECIPE, PIPELINE_VERSION, recipeHash } from '../library/recipe';
import type { Recipe } from '../library/recipe';
import type { AlbumId, AssetId, ImageFormat, LibrarySession, LibraryView, NewAsset, VersionId } from '../library/types';
import { isStorageError } from '../storage/errors';
import { shownMessage } from '../shown-message';
import type { FileId, StoredFile } from '../storage/types';
import { ensureFolderPath, originalsFolderSegments } from './folders';
import type { FolderCache } from './folders';
import { sha256Hex } from './hash';
import { DEFAULT_IMPORT_OPTIONS, LOPSY_DOCUMENT, MAX_ORIGINAL_BYTES, NOT_A_PHOTO, PAIR_HALF, PREVIEW_SIZES, SIDECAR_UNREADABLE, TOO_LARGE } from './importer';
import { ItemBoard, queuedItem, type ImportItemEvent } from './item';
import { problem } from '../problem';
import { inspectImage } from './inspect';
import { renderImportPreviews } from './render-previews';
import { PAIRED_PICTURE_FORMATS, isRawJpegPair, pairCandidatesByName } from './pairs';
import type { PairableFile } from './pairs';
import { applySidecarFile, applySidecarToExisting, isSidecarName, matchSidecars, SIDECAR_UNREADABLE_DUPLICATE, sidecarCameraProfiles } from '../xmp/sidecars';
import { ROLES, storageTags } from '../library/layout';
import type { EmbeddedPreview, ImportJob, ImportNote, ImportOptions, ImportSkip, PreviewRenderer } from './types';

export interface StorageImportOptions extends ImportOptions {
  /** Move picked files into `Originals/` (default), or leave them where they are and only tag them. */
  readonly move: boolean;
}

export interface StorageImportContext {
  readonly session: LibrarySession;
  readonly previewRenderer: PreviewRenderer;
  readonly options?: Partial<StorageImportOptions>;
  readonly now?: () => Date;
  /** When given, each download is kept in the device's originals cache for editing later. */
  readonly originalsCache?: OriginalsCache;
  readonly recipe?: Recipe;
  readonly keywords?: readonly string[];
  readonly albumId?: AlbumId;
}

/** Picked files' facts looked up this many at a time. */
const FACT_LOOKUPS_AT_ONCE = 8;

/** MIME types worth downloading to look at; the magic bytes decide after that. */
function mayBePhoto(mimeType: string): boolean {
  return mimeType === '' || mimeType.startsWith('image/') || mimeType === 'application/octet-stream';
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

interface Work {
  readonly index: number;
  readonly fileId: FileId;
  readonly assetId: AssetId;
  file: StoredFile | null;
  /** The picked `.xmp` sidecar to apply once the asset is added. */
  sidecar: StoredFile | null;
  /** Set for a sidecar file: it is skipped with this reason. */
  skipReason: ImportSkip | null;
  readonly read: Deferred<PairableFile | null>;
  readonly outcome: Deferred<AssetId | null>;
}

class Stopped extends Error {
  constructor() {
    super('Cancelled');
  }
}

/** What a person is shown of an error (shown-message.ts). */
function errorMessage(error: unknown): string {
  return shownMessage(error, 'Import');
}

/** Adopts files already in storage (picked from Drive) into the library. */
export function startImportFromStorage(fileIds: readonly FileId[], ctx: StorageImportContext): ImportJob {
  const { session, previewRenderer, originalsCache } = ctx;
  const options: StorageImportOptions = { ...DEFAULT_IMPORT_OPTIONS, move: true, ...ctx.options };
  const concurrency = Math.max(1, Math.floor(options.concurrency) || 1);
  const now = ctx.now ?? (() => new Date());
  const jobId = crypto.randomUUID();
  const abort = new AbortController();
  let stopped = false;

  const board = new ItemBoard(
    fileIds.map((fileId, index) => queuedItem(`${jobId}:${index}`, fileId, 0)),
    'an import from storage',
  );
  const works: Work[] = fileIds.map((fileId, index) => ({
    index,
    fileId,
    assetId: crypto.randomUUID(),
    file: null,
    sidecar: null,
    skipReason: null,
    read: deferred<PairableFile | null>(),
    outcome: deferred<AssetId | null>(),
  }));

  const isTerminal = (index: number) => board.isTerminal(index);
  const checkStopped = () => {
    if (stopped) throw new Stopped();
  };

  // Every storage call waits for sign-in in the session's adapter (the app's sign-in adapter), as the import job's do.
  // The library's camera profiles, for a sidecar that names one (crs:CameraProfile).
  const cameraProfiles = sidecarCameraProfiles(() => session.listCameraProfiles());

  let indexedView: LibraryView | null = null;
  let libraryBySha = new Map<string, AssetId>();
  const existingAsset = (sha: string): AssetId | null => {
    const view = session.getView();
    if (view !== indexedView) {
      libraryBySha = new Map();
      for (const asset of view.assets.values()) if (!asset.deleted) libraryBySha.set(asset.sha256, asset.id);
      indexedView = view;
    }
    return libraryBySha.get(sha.toLowerCase()) ?? null;
  };

  /** One claim per file ID and per checksum: a later copy waits for the earlier one and takes over if it fails. */
  const claims = new Map<string, Work>();
  const claim = async (work: Work, key: string): Promise<AssetId | null> => {
    for (;;) {
      const earlier = claims.get(key);
      if (!earlier || earlier === work) {
        claims.set(key, work);
        return null;
      }
      const outcome = await earlier.outcome.promise;
      if (outcome !== null) return outcome;
      if (claims.get(key) === earlier) claims.set(key, work);
    }
  };

  const duplicateOf = async (work: Work, sha: string): Promise<AssetId | null> => {
    if (!options.skipDuplicates) return null;
    const existing = existingAsset(sha);
    if (existing !== null) return existing;
    return claim(work, `sha:${sha.toLowerCase()}`);
  };

  /** Applies a duplicate's sidecar to the asset already in the library, when that one is untouched. */
  const duplicateNote = async (work: Work, assetId: AssetId, sha: string): Promise<ImportNote | null> => {
    if (!work.sidecar || existingAsset(sha) !== assetId) return null;
    const sidecarId = work.sidecar.id;
    const blob = await session.adapter.readContent(sidecarId, { signal: abort.signal }).catch(() => null);
    if (!blob) return SIDECAR_UNREADABLE_DUPLICATE;
    return applySidecarToExisting(session, assetId, blob, cameraProfiles);
  };

  const folderCache: FolderCache = new Map();
  const previewRecipeHash = recipeHash(DEFAULT_RECIPE);

  const renderPreviews = (preview: EmbeddedPreview | null, format: ImageFormat | null) =>
    renderImportPreviews(previewRenderer, preview, format, PREVIEW_SIZES);

  const download = async (work: Work, file: StoredFile): Promise<Blob> => {
    const onProgress = (received: number) => board.apply(work.index, { type: 'sent', sentBytes: received }, false);
    if (originalsCache && file.sha256) {
      const ref = { fileId: file.id, sha256: file.sha256, byteSize: file.size };
      return originalsCache.readOriginal(session.adapter, ref, { signal: abort.signal, onProgress });
    }
    return session.adapter.readContent(file.id, { signal: abort.signal, onProgress });
  };

  const finish = (work: Work, event: ImportItemEvent, outcome: AssetId | null = null) => {
    work.outcome.resolve(outcome);
    board.apply(work.index, event);
  };

  const run = async (work: Work) => {
    const { index } = work;
    try {
      if (isTerminal(index)) return;
      checkStopped();
      const file = work.file;
      if (!file) {
        finish(work, { type: 'failed', reason: problem('not-found', 'Not found, or not shared with the app') });
        return;
      }
      if (work.skipReason !== null) {
        finish(work, { type: 'skipped', reason: work.skipReason });
        return;
      }
      if (file.isFolder) {
        finish(work, { type: 'refused', reason: problem('folder', 'A folder: pick the photos in it') });
        return;
      }
      if (file.trashed) {
        finish(work, { type: 'refused', reason: problem('in-trash', "In Drive's trash") });
        return;
      }
      if (!mayBePhoto(file.mimeType)) {
        finish(work, { type: 'refused', reason: NOT_A_PHOTO });
        return;
      }
      if (file.size > MAX_ORIGINAL_BYTES) {
        finish(work, { type: 'refused', reason: TOO_LARGE });
        return;
      }
      const sameFile = await claim(work, `id:${file.id}`);
      if (sameFile !== null) {
        finish(work, { type: 'duplicate', assetId: sameFile, note: null }, sameFile);
        return;
      }
      if (file.sha256) {
        const dup = await duplicateOf(work, file.sha256);
        if (dup !== null) {
          finish(work, { type: 'duplicate', assetId: dup, note: await duplicateNote(work, dup, file.sha256) }, dup);
          return;
        }
      }
      checkStopped();

      board.apply(index, { type: 'move', state: 'reading', sentBytes: 0 });
      const content = await download(work, file);
      checkStopped();
      const bytes = new Uint8Array(await content.arrayBuffer());
      const sha = await sha256Hex(bytes);
      if (file.sha256 && file.sha256.toLowerCase() !== sha) {
        finish(work, { type: 'failed', reason: problem('checksum-mismatch', 'The download does not match the checksum Drive reports') });
        return;
      }
      if (!file.sha256) {
        originalsCache?.cache.put(sha, content).catch(() => undefined);
        const dup = await duplicateOf(work, sha);
        if (dup !== null) {
          finish(work, { type: 'duplicate', assetId: dup, note: await duplicateNote(work, dup, sha) }, dup);
          return;
        }
      }
      const inspected = inspectImage(bytes, content);
      if (!inspected || inspected.metadata.format === 'lopsy') {
        finish(work, { type: 'refused', reason: inspected ? LOPSY_DOCUMENT : NOT_A_PHOTO });
        return;
      }
      const { metadata } = inspected;
      work.read.resolve({ id: String(index), name: file.name, format: metadata.format, capturedAt: metadata.capturedAt });

      let pairedWith: AssetId | null = null;
      const rawIndex = pairOf.get(String(index));
      const rawWork = rawIndex === undefined ? undefined : works[Number(rawIndex)];
      if (rawWork && PAIRED_PICTURE_FORMATS.has(metadata.format)) {
        const raw = await rawWork.read.promise;
        const self: PairableFile = { id: String(index), name: file.name, format: metadata.format, capturedAt: metadata.capturedAt };
        if (raw && isRawJpegPair(raw, self)) {
          if (options.rawPlusJpeg === 'raw-only') {
            finish(work, { type: 'skipped', reason: PAIR_HALF });
            return;
          }
          pairedWith = await rawWork.outcome.promise;
          checkStopped();
        }
      }

      const previews = await renderPreviews(inspected.preview, metadata.format);
      checkStopped();

      board.apply(index, { type: 'move', state: 'uploading', sentBytes: file.size });
      let placed = file;
      if (options.move) {
        const modified = Date.parse(file.modifiedTime);
        const segments = originalsFolderSegments(metadata.capturedAt, Number.isNaN(modified) ? now() : new Date(modified));
        const folderId = await ensureFolderPath(session.adapter, session.layout.originalsId, segments, folderCache, { 'lp.lib': session.libraryId });
        checkStopped();
        if (file.parentId !== folderId) placed = await session.adapter.move(file.id, folderId);
      }
      placed = await session.adapter.updateProperties(
        file.id,
        storageTags(session.libraryId, ROLES.original, { 'lp.asset': work.assetId, 'lp.sha': sha }),
      );

      const asset: NewAsset = {
        id: work.assetId,
        kind: 'original',
        fileId: placed.id,
        sha256: sha,
        fileName: placed.name,
        byteSize: bytes.length,
        format: metadata.format,
        mimeType: metadata.mimeType,
        capturedAt: metadata.capturedAt,
        importedAt: now().toISOString(),
        importId: jobId,
        width: metadata.width,
        height: metadata.height,
        orientation: metadata.orientation,
        camera: metadata.camera,
        lens: metadata.lens,
        exposure: metadata.exposure,
        gps: metadata.gps,
        pairedWith,
        source: null,
        renderFileId: null,
        ...(ctx.recipe ? { recipe: ctx.recipe } : {}),
        ...(ctx.keywords ? { keywords: ctx.keywords } : {}),
      };
      const { assetId, versionId } = session.addAsset(asset);
      if (ctx.albumId !== undefined) {
        const albumId = ctx.albumId;
        session.withoutLibraryHistory(() => session.setAlbumMember(albumId, assetId, true));
      }

      let note: ImportNote | null = previews.note;
      if (work.sidecar) {
        const sidecar = work.sidecar;
        const applied = await session.adapter
          .readContent(sidecar.id, { signal: abort.signal })
          .then((blob) => applySidecarFile(session, assetId, versionId, blob, metadata.orientation, cameraProfiles))
          .catch(() => null);
        if (!applied) note = SIDECAR_UNREADABLE;
      }
      if (!stopped) {
        for (const size of ['thumb', 'screen'] as const) {
          const preview = previews[size];
          if (!preview) continue;
          try {
            await uploadPreview(assetId, versionId, size, preview);
          } catch (error) {
            note = problem('preview-not-uploaded', `Preview not uploaded: ${errorMessage(error)}`);
          }
        }
      }
      finish(work, { type: 'done', assetId, note }, assetId);
    } catch (error) {
      const cancelled = stopped || error instanceof Stopped || (isStorageError(error) && error.code === 'aborted');
      // Stopped is not a failure: the file stays in Drive as it was, and can be added again.
      if (cancelled) finish(work, { type: 'stopped' });
      else finish(work, { type: 'failed', reason: problem('error', errorMessage(error)) });
    } finally {
      work.read.resolve(null);
      work.outcome.resolve(null);
    }
  };

  const uploadPreview = async (
    assetId: AssetId,
    versionId: VersionId,
    size: 'thumb' | 'screen',
    preview: { readonly blob: Blob; readonly width: number; readonly height: number },
  ) => {
    const stored = await session.adapter.createFile(
      {
        parentId: session.layout.previewsId,
        name: `${assetId}.${versionId}.${PREVIEW_SIZES[size]}.jpg`,
        mimeType: 'image/jpeg',
        properties: storageTags(session.libraryId, ROLES.preview, { 'lp.asset': assetId }),
      },
      preview.blob,
      { signal: abort.signal },
    );
    session.setPreviews(versionId, {
      [size]: {
        fileId: stored.id,
        recipeHash: previewRecipeHash,
        // As at import (importer.ts): the camera's picture stands in for the default recipe on this pipeline.
        pipeline: PIPELINE_VERSION,
        width: preview.width,
        height: preview.height,
      },
    });
  };

  let pairOf = new Map<string, string>();

  const getProgress = () => board.progress();

  const done = (async () => {
    // File facts first (cheap), so names are known for pairing before any download: a few lookups at a time,
    // not one request per picked file at once, and the names told with the byte progress, not one notice per answer.
    let nextFact = 0;
    const factFinder = async () => {
      for (let i = nextFact++; i < works.length; i = nextFact++) {
        const work = works[i];
        if (!work) continue;
        try {
          work.file = await session.adapter.getFile(work.fileId);
        } catch {
          work.file = null;
        }
        if (work.file) board.apply(work.index, { type: 'named', fileName: work.file.name, byteSize: work.file.size }, false);
      }
    };
    await Promise.all(Array.from({ length: Math.min(FACT_LOOKUPS_AT_ONCE, works.length) }, factFinder));
    const applySidecars = options.applySidecars ?? true;
    const names = works.map((w) => w.file?.name ?? '');
    const match = matchSidecars(names);
    for (const work of works) {
      if (!work.file || work.file.isFolder || !isSidecarName(work.file.name)) continue;
      const image = match.imageFor.get(work.index);
      const imageName = image === null || image === undefined ? null : (names[image] ?? null);
      if (imageName === null) work.skipReason = problem('sidecar-unmatched', 'XMP sidecar with no matching photo');
      else if (applySidecars) work.skipReason = problem('sidecar-applied', `XMP sidecar, applied to ${imageName}`);
      else work.skipReason = problem('sidecar-not-applied', `XMP sidecar for ${imageName}, not applied`);
    }
    if (applySidecars) {
      for (const [image, sidecar] of match.sidecarFor) {
        const target = works[image];
        if (target) target.sidecar = works[sidecar]?.file ?? null;
      }
    }
    pairOf = pairCandidatesByName(works.filter((w) => w.file).map((w) => ({ id: String(w.index), name: w.file?.name ?? '' })));
    const raws = new Set([...pairOf.values()].map(Number));
    // RAWs with a JPEG partner go first, so a JPEG never waits on a RAW still queued behind it.
    const queue = [...works.filter((w) => raws.has(w.index)), ...works.filter((w) => !raws.has(w.index))];
    const worker = async () => {
      for (let work = queue.shift(); work; work = queue.shift()) await run(work);
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, works.length) }, worker));
    board.finish();
    return getProgress();
  })();

  const stop = () => {
    if (stopped) return;
    stopped = true;
    board.markStopRequested();
    abort.abort();
    for (const work of works) {
      if (board.stateOf(work.index) === 'queued') finish(work, { type: 'stopped' });
    }
    board.notify();
  };

  return {
    id: jobId,
    getProgress,
    subscribe: (listener) => board.subscribe(listener),
    cancel: stop,
    // Nothing is staged: the files stay in storage, so picking them again resumes.
    pause: stop,
    finished: done,
  };
}
