/**
 * DEVELOPMENT DOUBLE of PhotosBackend. Everything lives in memory and is
 * gone on reload. Import and export walk through their states on timers so
 * the progress UI can be seen working. Use `?backend=fake&seed=N`.
 */

import { addPrintProfile, readPrintProfile, removePrintProfile, type NewPrintProfile, type PrintProfile } from '@lopsy/photos-core/library/print-profiles';
import type { Asset, AssetId, LibrarySession, PreviewRef, VersionId } from '@lopsy/photos-core/library/types';
import type { CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';
import type { KeepOriginals, OriginalsDownload } from '@lopsy/photos-core/cache/keep-originals';
import type { PreviewRefresher } from '../preview-refresh';
import type { ExportPreview } from '../../engine/export-renderer';
import type { ImportItem, ImportJob, ImportOptions, ImportProgress } from '@lopsy/photos-core/import/types';
import { importItemReducer, queuedItem, type ImportItemEvent } from '@lopsy/photos-core/import/item';
import type { InterruptedImport } from '@lopsy/photos-core/import/interrupted';
import type { SignInState } from '@lopsy/photos-core/auth/types';
import type { FileId, StorageQuota } from '@lopsy/photos-core/storage/types';
import type { RepairReport } from '@lopsy/photos-core/library/repair';
import { PIPELINE_VERSION } from '@lopsy/photos-core/library/recipe';
import {
  browserStorageChoices,
  libraryLabel,
  storageEnv,
  type Connection,
  type DeviceInfo,
  type EditPreviews,
  type ExportJob,
  type ExportProgress,
  type ExportRequest,
  type PhotosBackend,
  type ReconnectOffer,
  type SidecarOptions,
  type StorageChoice,
  libraryOf,
} from '../backend';
import { baseNameOf, extensionOf, isPhotoFile, isRawFile } from '../../import/import-summary';
import { MIME_TYPES, formatFromExtension } from '@lopsy/photos-core/library/formats';
import { FakeSession, fakeId } from './fake-session';
import { importedFileOf, readFakePreview, rememberImportedFile, rememberPreview } from './fake-previews';
import { seedLibrary } from './fake-seed';
import { readId } from '@lopsy/photos-core/core/id';
import { downloadSidecars, type SidecarDownload } from '../sidecar-download';
import { downloadBlob } from '../download';

const LABELS: Record<StorageChoice, string> = {
  'google-drive': 'Google Drive',
  browser: 'This browser',
  'local-folder': 'Pictures',
};

function asFake(session: LibrarySession): FakeSession {
  if (!(session instanceof FakeSession)) throw new Error('The fake backend only works with its own sessions.');
  return session;
}

/** A tiny observable used by the fake jobs. */
class Observable<T> {
  private listeners = new Set<() => void>();
  constructor(protected state: T) {}
  get(): T {
    return this.state;
  }
  set(state: T): void {
    this.state = state;
    for (const l of this.listeners) l();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

function fakeImport(files: readonly File[], session: FakeSession, options: Partial<ImportOptions>): ImportJob {
  const rawStems = new Set(files.filter((f) => isRawFile(f.name)).map((f) => baseNameOf(f.webkitRelativePath || f.name)));
  const isPairJpeg = (f: File) => !isRawFile(f.name) && rawStems.has(baseNameOf(f.webkitRelativePath || f.name));
  const kept = files.filter((f) => !(options.rawPlusJpeg === 'raw-only' && isPairJpeg(f)));
  const known = new Set([...session.getView().assets.values()].filter((a) => !a.deleted).map((a) => a.sha256));
  const progress = new Observable<ImportProgress>({
    finished: false,
    items: kept.map((f) => queuedItem(fakeId('item'), f.name, f.size)),
  });
  const importId = fakeId('import');
  const assetByStem = new Map<string, AssetId>();
  let cancelled = false;
  let resolveFinished: (p: ImportProgress) => void = () => {};
  const finished = new Promise<ImportProgress>((r) => (resolveFinished = r));
  const concurrency = options.concurrency ?? 3;

  const update = (i: number, event: ImportItemEvent) => {
    const items = [...progress.get().items];
    const item = items[i];
    if (!item) return;
    items[i] = importItemReducer(item, event);
    progress.set({ items, finished: false });
  };
  // The asset each file became before its upload finished, to take back if the upload fails.
  const added = new Map<number, AssetId>();

  const step = (i: number): ImportItem['state'] | null => {
    const item = progress.get().items[i];
    const file = kept[i];
    if (!item || !file) return null;
    const ext = extensionOf(file.name);
    switch (item.state) {
      case 'queued':
        update(i, { type: 'move', state: 'reading' });
        return 'reading';
      case 'reading': {
        if (!isPhotoFile(file.name)) return update(i, { type: 'refused', reason: { code: 'not-a-photo', message: 'Not a photo this app can read' } }), null;
        const sha = `fake-sha:${file.name}:${file.size}`;
        const same = options.skipDuplicates !== false && known.has(sha);
        const existing = same ? [...session.getView().assets.values()].find((a) => a.sha256 === sha && !a.deleted) : undefined;
        if (existing) return update(i, { type: 'duplicate', assetId: existing.id, note: null }), null;
        known.add(sha);
        const stem = baseNameOf(file.webkitRelativePath || file.name);
        const format = formatFromExtension(ext) ?? 'jpeg';
        const { assetId } = session.addAsset({
          kind: 'original',
          fileId: fakeId('file'),
          sha256: sha,
          fileName: file.name,
          byteSize: file.size,
          format,
          mimeType: MIME_TYPES[format],
          capturedAt: null,
          importedAt: new Date().toISOString(),
          importId,
          width: null,
          height: null,
          orientation: 1,
          camera: null,
          lens: null,
          exposure: null,
          gps: null,
          pairedWith: null,
          source: null,
          renderFileId: null,
        });
        rememberImportedFile(assetId, file);
        const partner = assetByStem.get(stem);
        if (partner && options.rawPlusJpeg !== 'raw-only') session.linkPair(partner, assetId);
        assetByStem.set(stem, assetId);
        added.set(i, assetId);
        update(i, { type: 'move', state: 'uploading' });
        return 'uploading';
      }
      case 'uploading': {
        if (file.name.toLowerCase().includes('fail')) {
          const assetId = added.get(i);
          if (assetId) session.deleteAssets([assetId]);
          update(i, { type: 'failed', reason: { code: 'error', message: 'The upload was refused (simulated)' } });
          return null;
        }
        const sent = Math.min(item.byteSize, item.sentBytes + Math.max(1, Math.ceil(item.byteSize / 4)));
        update(i, { type: 'move', state: sent >= item.byteSize ? 'verifying' : 'uploading', sentBytes: sent });
        return 'uploading';
      }
      case 'verifying': {
        const assetId = added.get(i);
        if (assetId) update(i, { type: 'done', assetId, note: null });
        return null;
      }
      default:
        return null;
    }
  };

  let next = 0;
  const run = async () => {
    while (!cancelled) {
      const i = next++;
      if (i >= kept.length) return;
      while (!cancelled && step(i) !== null) await new Promise((r) => setTimeout(r, 120 + Math.random() * 200));
    }
  };
  void Promise.all(Array.from({ length: concurrency }, run)).then(() => {
    const items = progress.get().items.map((it) =>
      it.state === 'queued' || it.state === 'reading' || it.state === 'uploading' ? importItemReducer(it, { type: 'stopped' }) : it,
    );
    progress.set({ items, finished: true });
    resolveFinished(progress.get());
  });

  return {
    id: importId,
    getProgress: () => progress.get(),
    subscribe: (l) => progress.subscribe(l),
    cancel: () => {
      cancelled = true;
    },
    // The fake keeps no queue to resume from, so pausing stops it like cancel.
    pause: () => {
      cancelled = true;
    },
    finished,
  };
}

function fakeExport(request: ExportRequest): ExportJob {
  const total = request.versionIds.length;
  const progress = new Observable<ExportProgress>({ total, done: 0, failures: [], stopped: 0, finished: total === 0 });
  let resolveFinished: (p: ExportProgress) => void = () => {};
  const finished = new Promise<ExportProgress>((r) => (resolveFinished = r));
  if (total === 0) resolveFinished(progress.get());
  const timer = setInterval(() => {
    const p = progress.get();
    const done = p.done + 1;
    progress.set({ ...p, done, finished: done >= total });
    if (done >= total) {
      clearInterval(timer);
      resolveFinished(progress.get());
    }
  }, 250);
  return {
    id: fakeId('export'),
    getProgress: () => progress.get(),
    subscribe: (l) => progress.subscribe(l),
    cancel: () => {
      clearInterval(timer);
      const p = progress.get();
      progress.set({ ...p, finished: true });
      resolveFinished(progress.get());
    },
    finished,
  };
}

export class FakeBackend implements PhotosBackend {
  constructor(private readonly seedCount: number) {}

  listStorageOptions(): readonly StorageChoice[] {
    const choices = browserStorageChoices(storageEnv());
    return choices.includes('browser') ? choices : ['browser', ...choices];
  }

  async getReconnectOffer(): Promise<ReconnectOffer | null> {
    return null;
  }

  async reauthorize(session: LibrarySession): Promise<void> {
    await session.syncNow();
  }

  signInState(): SignInState {
    return 'ok';
  }

  subscribeSignIn(): () => void {
    return () => {};
  }

  async connect(kind: StorageChoice): Promise<Connection> {
    await new Promise((r) => setTimeout(r, 400));
    const session = new FakeSession(kind === 'google-drive' ? 'google-drive' : kind, LABELS[kind]);
    seedLibrary(session, this.seedCount);
    return { session, accountLabel: libraryLabel(kind, LABELS[kind]), library: libraryOf(this, session) };
  }

  startImport(files: readonly File[], session: LibrarySession, options: Partial<ImportOptions> = {}): ImportJob {
    return fakeImport(files, asFake(session), options);
  }

  readPreview(session: LibrarySession, ref: PreviewRef): Promise<Blob> {
    const assetId = ref.fileId.split(':')[1] ?? '';
    const name = session.getView().assets.get(readId(assetId))?.fileName ?? '';
    return readFakePreview(ref, name);
  }

  canAddFromDrive(): boolean {
    return false;
  }

  canPickDriveInPage(): boolean {
    return false;
  }

  async addFromDrive(): Promise<ImportJob | null> {
    return null;
  }

  async checkLibrary(session: LibrarySession): Promise<RepairReport> {
    const assets = [...session.getView().assets.values()].filter((a) => !a.deleted);
    const by = (status: string) => assets.filter((a) => (a.originalStatus ?? 'ok') === status).map((a) => a.id);
    return {
      originalsFound: assets.length,
      assetsChecked: assets.length,
      orphans: [],
      leftovers: [],
      missing: by('missing'),
      trashed: by('trashed'),
      changed: by('changed'),
      restored: [],
    };
  }

  addOrphans(session: LibrarySession): ImportJob {
    return fakeImport([], asFake(session), {});
  }

  async trashLeftovers(_session: LibrarySession, fileIds: readonly FileId[]): Promise<number> {
    return fileIds.length;
  }

  async restoreOriginals(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void> {
    asFake(session).setOriginalStatus(assetIds, 'ok');
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    return { deviceName: 'This browser (development backend)', cacheBytes: 0 };
  }

  async clearDeviceCache(): Promise<void> {}

  private keepOriginals: KeepOriginals = 'recent';

  getKeepOriginals(): KeepOriginals {
    return this.keepOriginals;
  }

  async setKeepOriginals(_session: LibrarySession, mode: KeepOriginals): Promise<void> {
    this.keepOriginals = mode;
  }

  getOriginalsDownload(): OriginalsDownload | null {
    return null;
  }

  getPreviewRefresh(): PreviewRefresher | null {
    return null;
  }

  async resumeImports(): Promise<ImportJob | null> {
    return null;
  }

  async getInterruptedImport(): Promise<InterruptedImport | null> {
    return null;
  }

  async dismissInterruptedImport(): Promise<void> {}

  async loadOriginal(session: LibrarySession, asset: Asset): Promise<Blob> {
    if (asset.kind === 'document' && asset.renderFileId) return session.adapter.readContent(asset.renderFileId);
    const file = importedFileOf(asset.id);
    if (file) return file;
    const screen = session.getView().versions.get(asset.primaryVersionId)?.screen;
    if (!screen) throw new Error('This photo has no picture in the development backend.');
    return readFakePreview({ ...screen, fileId: readId(`fake-preview:${asset.id}:screen`) }, asset.fileName);
  }

  pinOriginal(): () => void {
    return () => {};
  }

  async storeEditPreviews(session: LibrarySession, versionId: VersionId, previews: EditPreviews): Promise<void> {
    const refs: { thumb?: PreviewRef; screen?: PreviewRef } = {};
    for (const size of ['thumb', 'screen'] as const) {
      const fileId = `fake-edit:${versionId}:${size}:${previews.recipeHash}`;
      rememberPreview(fileId, previews[size]);
      const old = session.getView().versions.get(versionId)?.[size];
      refs[size] = {
        fileId: readId(fileId),
        recipeHash: previews.recipeHash,
        pipeline: PIPELINE_VERSION,
        width: old?.width ?? (size === 'thumb' ? 512 : 2048),
        height: old?.height ?? (size === 'thumb' ? 341 : 1365),
      };
    }
    session.setPreviews(versionId, refs);
  }

  addPrintProfile(session: LibrarySession, profile: NewPrintProfile): Promise<PrintProfile> {
    return addPrintProfile(session, profile);
  }

  readPrintProfile(session: LibrarySession, profile: PrintProfile): Promise<Blob> {
    return readPrintProfile(session.adapter, profile);
  }

  removePrintProfile(session: LibrarySession, profile: PrintProfile): Promise<void> {
    return removePrintProfile(session, profile);
  }

  // Camera profiles: the fake session keeps them in memory, and this library never waits for sign-in.
  listCameraProfiles(session: LibrarySession): Promise<readonly CameraProfileRef[]> {
    return session.listCameraProfiles();
  }

  readCameraProfile(session: LibrarySession, ref: CameraProfileRef): Promise<Uint8Array> {
    return session.readCameraProfile(ref);
  }

  addCameraProfile(session: LibrarySession, bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<CameraProfileRef> {
    return session.addCameraProfile(bytes, info);
  }

  removeCameraProfile(session: LibrarySession, ref: CameraProfileRef): Promise<void> {
    return session.removeCameraProfile(ref);
  }

  async trashAssets(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void> {
    const view = session.getView();
    // The record first, then the files (as the real backend does).
    session.withoutLibraryHistory(() => session.deleteAssets(assetIds));
    await session.whenDurable();
    for (const id of assetIds) {
      const asset = view.assets.get(id);
      if (asset) await session.adapter.trash(asset.fileId);
    }
  }

  async untrashAssets(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void> {
    session.withoutLibraryHistory(() => session.restoreAssets(assetIds));
    const view = session.getView();
    for (const id of assetIds) {
      const asset = view.assets.get(id);
      if (asset) await session.adapter.untrash(asset.fileId).catch(() => undefined);
    }
  }

  exportSidecars(session: LibrarySession, assetIds: readonly AssetId[], options?: SidecarOptions): Promise<SidecarDownload> {
    // No host here: the browser's download, as the page's host does it.
    return downloadSidecars(session, assetIds, downloadBlob, options);
  }

  exportVersions(_session: LibrarySession, request: ExportRequest): ExportJob {
    return fakeExport(request);
  }

  renderExportPreview(): Promise<ExportPreview> {
    // No engine here: the dialog keeps the photo's stored preview.
    return Promise.reject(new Error('This build has no engine to draw the preview with.'));
  }

  getQuota(session: LibrarySession): Promise<StorageQuota> {
    return session.adapter.getQuota();
  }

  private readonly owned = new Map<LibrarySession, Set<{ close(): void }>>();

  closeWith(session: LibrarySession, resource: { close(): void }): void {
    const owned = this.owned.get(session) ?? new Set();
    owned.add(resource);
    this.owned.set(session, owned);
  }

  async disconnect(session: LibrarySession): Promise<void> {
    for (const resource of this.owned.get(session) ?? []) resource.close();
    this.owned.delete(session);
    await session.close();
  }
}
