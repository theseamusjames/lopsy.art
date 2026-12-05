/**
 * A minimal LibrarySession for import tests: it keeps assets and versions
 * in memory and implements what the importer uses (getView, addAsset,
 * setPreviews, setKeyword, setAlbumMember, listCameraProfiles). Camera
 * profiles are the library's own code on the adapter; adding one needs
 * a `dataId`. Everything else throws.
 */

import * as cameraProfiles from '../../library/camera-profiles';

import { DEFAULT_RECIPE } from '../../library/recipe';
import type {
  AlbumId,
  Asset,
  AssetId,
  ExportPresetId,
  LibraryLayout,
  LibrarySession,
  LibraryView,
  NewAsset,
  PreviewRefs,
  SyncStatus,
  LibraryHistory,
  Preset,
  PresetId,
  Version,
  VersionId,
} from '../../library/types';
import { newId } from '../../library/ids';
import type { FileId, StorageAdapter } from '../../storage/types';
import { notifyAll } from '../../core/listeners';
import { readId } from '../../core/id';

function unused(name: string): never {
  throw new Error(`FakeLibrarySession.${name} is not implemented`);
}

export class FakeLibrarySession implements LibrarySession {
  readonly libraryId = 'lib-test';
  readonly deviceId = 'device-test';
  readonly layout: LibraryLayout;
  readonly readOnly = false;
  readonly lostToAnotherTab = false;
  readonly adapter: StorageAdapter;
  readonly albumMembers: { albumId: AlbumId; assetId: AssetId }[] = [];
  private view: LibraryView = {
    assets: new Map(),
    versions: new Map(),
    albums: new Map(),
    settings: new Map(),
    presets: new Map(),
    exportPresets: new Map(),
  };

  /** Adds a saved preset to the view, for imports that apply one. */
  addPresetForTest(preset: Preset): void {
    this.view = { ...this.view, presets: new Map([...this.view.presets, [preset.id, preset]]) };
  }
  private readonly listeners = new Set<() => void>();
  private nextVersion = 1;

  constructor(
    adapter: StorageAdapter,
    folders: { rootId: FileId; originalsId: FileId; previewsId: FileId; exportsId?: FileId; dataId?: FileId },
  ) {
    this.adapter = adapter;
    this.layout = {
      libraryId: this.libraryId,
      rootId: folders.rootId,
      originalsId: folders.originalsId,
      documentsId: readId('unused-documents'),
      exportsId: folders.exportsId ?? readId('unused-exports'),
      dataId: folders.dataId ?? readId('unused-data'),
      journalId: readId('unused-journal'),
      snapshotsId: readId('unused-snapshots'),
      previewsId: folders.previewsId,
      devicesId: readId('unused-devices'),
    };
  }

  private update(assets: ReadonlyMap<AssetId, Asset>, versions: ReadonlyMap<VersionId, Version>) {
    this.view = { ...this.view, assets, versions };
    // As the real session does: a listener's throw is its own.
    notifyAll(this.listeners, 'the library');
  }

  getView(): LibraryView {
    return this.view;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  addAsset(asset: NewAsset): { assetId: AssetId; versionId: VersionId } {
    const assetId = asset.id ?? newId<AssetId>();
    const versionId = readId<VersionId>(`v${this.nextVersion++}`);
    const { marks, keywords, recipe, id: _id, ...facts } = asset;
    const full: Asset = {
      ...facts,
      id: assetId,
      rating: marks?.rating ?? 0,
      label: marks?.label ?? null,
      setAside: marks?.setAside ?? false,
      title: marks?.title ?? '',
      caption: marks?.caption ?? '',
      keywords: keywords ?? [],
      primaryVersionId: versionId,
      deleted: false,
    };
    const version: Version = {
      id: versionId,
      assetId,
      name: 'Original',
      recipe: recipe ?? DEFAULT_RECIPE,
      createdAt: asset.importedAt,
      thumb: null,
      screen: null,
      deleted: false,
    };
    this.update(new Map(this.view.assets).set(assetId, full), new Map(this.view.versions).set(versionId, version));
    return { assetId, versionId };
  }

  /** Adds an asset as if another device had imported it. */
  seed(asset: NewAsset & { deleted?: boolean }): AssetId {
    const { assetId } = this.addAsset(asset);
    if (asset.deleted) this.deleteAssets([assetId]);
    return assetId;
  }

  setPreviews(versionId: VersionId, previews: PreviewRefs): void {
    const v = this.view.versions.get(versionId);
    if (!v) throw new Error(`No version ${versionId}`);
    this.update(this.view.assets, new Map(this.view.versions).set(versionId, { ...v, ...previews }));
  }

  setKeyword(assetIds: readonly AssetId[], keyword: string, present: boolean): void {
    const assets = new Map(this.view.assets);
    for (const id of assetIds) {
      const a = assets.get(id);
      if (!a) continue;
      const rest = a.keywords.filter((k) => k !== keyword);
      assets.set(id, { ...a, keywords: present ? [...rest, keyword] : rest });
    }
    this.update(assets, this.view.versions);
  }

  deleteAssets(assetIds: readonly AssetId[]): void {
    const assets = new Map(this.view.assets);
    for (const id of assetIds) {
      const a = assets.get(id);
      if (a) assets.set(id, { ...a, deleted: true });
    }
    this.update(assets, this.view.versions);
  }

  setAlbumMember(albumId: AlbumId, assetId: AssetId, present: boolean): void {
    if (present) this.albumMembers.push({ albumId, assetId });
  }

  setAlbumMembers(albumId: AlbumId, members: readonly { readonly assetId: AssetId }[], present: boolean): void {
    for (const { assetId } of members) this.setAlbumMember(albumId, assetId, present);
  }

  setMarks(): void {
    unused('setMarks');
  }
  restoreAssets(): void {
    unused('restoreAssets');
  }
  createVersion(): VersionId {
    return unused('createVersion');
  }
  renameVersion(): void {
    unused('renameVersion');
  }
  deleteVersion(): void {
    unused('deleteVersion');
  }
  editRecipe(): void {
    unused('editRecipe');
  }
  setRecipe(): void {
    unused('setRecipe');
  }
  undo(): boolean {
    return unused('undo');
  }
  redo(): boolean {
    return unused('redo');
  }
  history(): never {
    return unused('history');
  }
  goTo(): boolean {
    return unused('goTo');
  }
  historyState(): never {
    return unused('historyState');
  }
  revertToOriginal(): boolean {
    return unused('revertToOriginal');
  }
  compactHistory(): boolean {
    return unused('compactHistory');
  }
  createAlbum(): AlbumId {
    return unused('createAlbum');
  }
  renameAlbum(): void {
    unused('renameAlbum');
  }
  deleteAlbum(): void {
    unused('deleteAlbum');
  }
  setSetting(): void {
    unused('setSetting');
  }
  setAssetFacts(): void {
    unused('setAssetFacts');
  }
  undoLibrary(): string | null {
    return null;
  }
  redoLibrary(): string | null {
    return null;
  }
  libraryHistory(): LibraryHistory {
    return { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null };
  }
  libraryStep<T>(_label: string, fn: () => T): T {
    return fn();
  }
  withoutLibraryHistory<T>(fn: () => T): T {
    return fn();
  }
  batch<T>(items: readonly T[], run: (part: readonly T[]) => void): Promise<void> {
    run(items);
    return Promise.resolve();
  }
  setPrimaryVersion(): void {
    unused('setPrimaryVersion');
  }
  applyRecipeValues(): void {
    unused('applyRecipeValues');
  }
  savePreset(): PresetId {
    return unused('savePreset');
  }
  renamePreset(): void {
    unused('renamePreset');
  }
  deletePreset(): void {
    unused('deletePreset');
  }
  saveExportPreset(): ExportPresetId {
    return unused('saveExportPreset');
  }
  renameExportPreset(): void {
    unused('renameExportPreset');
  }
  deleteExportPreset(): void {
    unused('deleteExportPreset');
  }
  async syncNow(): Promise<void> {}
  async whenDurable(): Promise<void> {}
  getSyncStatus(): SyncStatus {
    return { state: 'idle', pendingOps: 0, lastSyncedAt: null, error: null };
  }
  subscribeSync(): () => void {
    return () => {};
  }
  async close(): Promise<void> {}

  listCameraProfiles(): Promise<readonly cameraProfiles.CameraProfileRef[]> {
    return cameraProfiles.listCameraProfiles(this.adapter, this.libraryId);
  }

  addCameraProfile(bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<cameraProfiles.CameraProfileRef> {
    return cameraProfiles.addCameraProfile(this.adapter, this.layout, bytes, info);
  }

  readCameraProfile(ref: cameraProfiles.CameraProfileRef): Promise<Uint8Array> {
    return cameraProfiles.readCameraProfile(this.adapter, ref);
  }

  removeCameraProfile(ref: cameraProfiles.CameraProfileRef): Promise<void> {
    return cameraProfiles.removeCameraProfile(this.adapter, ref);
  }
}
