/**
 * DEVELOPMENT DOUBLE. An in-memory `LibrarySession` that behaves enough
 * like the real one to drive the UI: marks, keywords, albums, versions,
 * recipe history and a sync status that ticks. Nothing is stored.
 */

import type {
  Album,
  AlbumId,
  AlbumMember,
  BatchOptions,
  Asset,
  AssetId,
  AssetMarks,
  ExportPreset,
  ExportPresetId,
  HistoryState,
  HistoryStep,
  LibraryHistory,
  Json,
  LibraryLayout,
  LibrarySession,
  LibraryView,
  NewAsset,
  OriginalStatus,
  Preset,
  PresetId,
  PreviewRef,
  PreviewRefs,
  SyncStatus,
  Version,
  VersionId,
} from '@lopsy/photos-core/library/types';
import type { DocumentFacts } from '@lopsy/photos-core/library/types';
import { compactRecipeStates } from '@lopsy/photos-core/library/history-compact';
import {
  DEFAULT_RECIPE,
  isRecipeGroupId,
  PIPELINE_VERSION,
  pickGroups,
  recipeFromPaths,
  recipeHash,
  recipeToPaths,
  sanitizeRecipeValues,
  type Recipe,
  type RecipeGroupId,
  type RecipeValues,
} from '@lopsy/photos-core/library/recipe';
import { exportSettingsFromJson, exportSettingsProblem, type ExportSettings } from '@lopsy/photos-core/export/settings';
import { BUILT_IN_EXPORT_PRESETS, BUILT_IN_PRESETS, PresetTooLargeError, presetFits } from '@lopsy/photos-core/library/presets';
import type { StorageAdapter, StorageKind } from '@lopsy/photos-core/storage/types';
import { cameraProfileId, type CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';
import { readId, type Id } from '@lopsy/photos-core/core/id';

let counter = 0;
export function fakeId<I extends Id<string>>(prefix: string): I {
  counter++;
  return readId<I>(`${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`);
}

function unsupported(): Promise<never> {
  return Promise.reject(new Error('The development backend has no real storage.'));
}

function fakeAdapter(kind: StorageKind, label: string, usedBytes: () => number): StorageAdapter {
  return {
    kind,
    label,
    getRoot: unsupported,
    createFolder: unsupported,
    createFile: unsupported,
    updateContent: unsupported,
    updateProperties: unsupported,
    move: unsupported,
    getFile: unsupported,
    readContent: unsupported,
    listChildren: unsupported,
    findByProperty: unsupported,
    trash: () => Promise.resolve(),
    untrash: () => Promise.resolve(),
    deletePermanently: unsupported,
    getChangeCursor: unsupported,
    listChanges: unsupported,
    getQuota: () => {
      const used = usedBytes();
      // A large seeded library gets a bigger plan, so the fake is not always full.
      const limit = used < 12_000_000_000 ? 15_000_000_000 : Math.ceil((used * 1.5) / 1e11) * 1e11;
      return Promise.resolve({ usedBytes: used, limitBytes: limit });
    },
  };
}

interface RecipeStep extends HistoryStep {
  readonly before: Recipe;
  readonly after: Recipe;
}

/** The preview file ids the fake hands out; fake-previews.ts renders them. */
export function fakePreviewRef(assetId: AssetId, size: 'thumb' | 'screen', recipe: Recipe, aspect: number): PreviewRef {
  const edge = size === 'thumb' ? 512 : 2048;
  const width = aspect >= 1 ? edge : Math.round(edge * aspect);
  const height = aspect >= 1 ? Math.round(edge / aspect) : edge;
  return { fileId: readId(`fake-preview:${assetId}:${size}`), recipeHash: recipeHash(recipe), pipeline: PIPELINE_VERSION, width, height };
}

interface FakeLibState {
  readonly assets: ReadonlyMap<AssetId, Asset>;
  readonly versions: ReadonlyMap<VersionId, Version>;
  readonly albums: ReadonlyMap<AlbumId, Album>;
}

interface FakeLibStep {
  readonly label: string;
  readonly before: FakeLibState;
  readonly after: FakeLibState;
}

export class FakeSession implements LibrarySession {
  readonly libraryId = fakeId('library');
  readonly deviceId = fakeId('device');
  readonly layout: LibraryLayout;
  readonly readOnly = false;
  readonly lostToAnotherTab = false;
  readonly adapter: StorageAdapter;

  private assets = new Map<AssetId, Asset>();
  private versions = new Map<VersionId, Version>();
  private albums = new Map<AlbumId, Album>();
  private settings = new Map<string, Json>();
  private presets = new Map<PresetId, Preset>();
  private exportPresets = new Map<ExportPresetId, ExportPreset>();
  private steps = new Map<VersionId, RecipeStep[]>();
  /** Each edited version's recipe before its first step. */
  private originals = new Map<VersionId, Recipe>();
  private view: LibraryView | null = null;
  private listeners = new Set<() => void>();
  private syncListeners = new Set<() => void>();
  private status: SyncStatus = { state: 'idle', pendingOps: 0, lastSyncedAt: new Date().toISOString(), error: null };
  private timer: ReturnType<typeof setInterval>;

  constructor(kind: StorageKind, label: string) {
    this.adapter = fakeAdapter(kind, label, () => {
      let used = 0;
      for (const a of this.assets.values()) if (!a.deleted) used += a.byteSize;
      return used;
    });
    const ids = ['root', 'originals', 'documents', 'exports', 'data', 'journal', 'snapshots', 'previews', 'devices'];
    const [rootId = '', originalsId = '', documentsId = '', exportsId = '', dataId = '', journalId = '', snapshotsId = '', previewsId = '', devicesId = ''] =
      ids.map((n) => `fake-folder:${n}`);
    this.layout = { libraryId: this.libraryId, rootId: readId(rootId), originalsId: readId(originalsId), documentsId: readId(documentsId), exportsId: readId(exportsId), dataId: readId(dataId), journalId: readId(journalId), snapshotsId: readId(snapshotsId), previewsId: readId(previewsId), devicesId: readId(devicesId) };
    this.timer = setInterval(() => this.tickSync(), 2500);
  }

  getView(): LibraryView {
    if (this.view === null) {
      this.view = {
        assets: new Map(this.assets),
        versions: new Map(this.versions),
        albums: new Map(this.albums),
        settings: new Map(this.settings),
        presets: new Map(this.presets),
        exportPresets: new Map(this.exportPresets),
      };
    }
    return this.view;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Every change goes through here: new view, one more pending op. */
  private changed(ops = 1): void {
    this.view = null;
    for (const l of this.listeners) l();
    this.setStatus({ ...this.status, pendingOps: this.status.pendingOps + ops });
  }

  private patchAssets(ids: readonly AssetId[], patch: (a: Asset) => Asset): void {
    let n = 0;
    for (const id of ids) {
      const a = this.assets.get(id);
      if (!a) continue;
      this.assets.set(id, patch(a));
      n++;
    }
    if (n > 0) this.changed(n);
  }

  private libUndo: FakeLibStep[] = [];
  private libRedo: FakeLibStep[] = [];
  private libDepth = 0;
  private libQuiet = 0;
  private libHistoryValue: LibraryHistory = { canUndo: false, canRedo: false, undoLabel: null, redoLabel: null };

  private snapshot(): FakeLibState {
    return { assets: new Map(this.assets), versions: new Map(this.versions), albums: new Map(this.albums) };
  }

  /** Records `fn` as one library step (fake: whole-library snapshots, no per-field rule). */
  private track<T>(label: string, fn: () => T): T {
    if (this.libQuiet > 0 || this.libDepth > 0) return fn();
    const before = this.snapshot();
    this.libDepth++;
    let result: T;
    try {
      result = fn();
    } finally {
      this.libDepth--;
    }
    const after = this.snapshot();
    const same = (a: ReadonlyMap<string, unknown>, b: ReadonlyMap<string, unknown>) =>
      a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
    if (!same(before.assets, after.assets) || !same(before.versions, after.versions) || !same(before.albums, after.albums)) {
      this.libUndo.push({ label, before, after });
      this.libRedo = [];
      this.libHistoryChanged();
    }
    return result;
  }

  private libHistoryChanged(): void {
    const u = this.libUndo[this.libUndo.length - 1];
    const r = this.libRedo[this.libRedo.length - 1];
    this.libHistoryValue = { canUndo: !!u, canRedo: !!r, undoLabel: u?.label ?? null, redoLabel: r?.label ?? null };
    this.changed(0);
  }

  private restore(state: FakeLibState): void {
    this.assets = new Map(state.assets);
    this.versions = new Map(state.versions);
    this.albums = new Map(state.albums);
  }

  undoLibrary(): string | null {
    const step = this.libUndo.pop();
    if (!step) return null;
    this.restore(step.before);
    this.libRedo.push(step);
    this.libHistoryChanged();
    return step.label;
  }

  redoLibrary(): string | null {
    const step = this.libRedo.pop();
    if (!step) return null;
    this.restore(step.after);
    this.libUndo.push(step);
    this.libHistoryChanged();
    return step.label;
  }

  libraryHistory(): LibraryHistory {
    return this.libHistoryValue;
  }

  libraryStep<T>(label: string, fn: () => T): T {
    return this.track(label, fn);
  }

  /** As the real session's, in one part: the development double has no scale to spread. */
  batch<T>(items: readonly T[], run: (part: readonly T[]) => void, options: BatchOptions = {}): Promise<void> {
    if (options.label === undefined) run(items);
    else this.track(options.label, () => run(items));
    options.onProgress?.(items.length, items.length);
    return Promise.resolve();
  }

  withoutLibraryHistory<T>(fn: () => T): T {
    this.libQuiet++;
    try {
      return fn();
    } finally {
      this.libQuiet--;
    }
  }

  addAsset(asset: NewAsset): { assetId: AssetId; versionId: VersionId } {
    const assetId = asset.id ?? fakeId<AssetId>('asset');
    const versionId = fakeId<VersionId>('version');
    const aspect = asset.width && asset.height ? asset.width / asset.height : 1.5;
    const recipe = asset.recipe ?? DEFAULT_RECIPE;
    const { marks, keywords, recipe: _recipe, id: _id, ...facts } = asset;
    this.assets.set(assetId, {
      ...facts,
      id: assetId,
      rating: marks?.rating ?? 0,
      label: marks?.label ?? null,
      setAside: marks?.setAside ?? false,
      title: marks?.title ?? '',
      caption: marks?.caption ?? '',
      keywords: [...(keywords ?? [])],
      primaryVersionId: versionId,
      deleted: false,
    });
    this.versions.set(versionId, {
      id: versionId,
      assetId,
      name: 'Original',
      recipe,
      createdAt: asset.importedAt,
      thumb: fakePreviewRef(assetId, 'thumb', recipe, aspect),
      screen: fakePreviewRef(assetId, 'screen', recipe, aspect),
      deleted: false,
    });
    this.changed();
    return { assetId: assetId, versionId: versionId };
  }

  /** Fake-only: links the halves of a RAW+JPEG pair (the real import sets this at addAsset). */
  linkPair(a: AssetId, b: AssetId): void {
    this.patchAssets([a], (x) => ({ ...x, pairedWith: b }));
    this.patchAssets([b], (x) => ({ ...x, pairedWith: a }));
  }

  setMarks(assetIds: readonly AssetId[], marks: Partial<AssetMarks>): void {
    this.track('Edit info', () => {
      this.patchAssets(assetIds, (a) => ({ ...a, ...marks }));
    });
  }

  /** As photos-core's session: the facts of a Lopsy document saved again in place. */
  setAssetFacts(assetId: AssetId, facts: DocumentFacts): void {
    const changes = Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined));
    this.patchAssets([assetId], (a) => (a.kind === 'document' ? { ...a, ...changes } : a));
  }

  /** Fake-only: what a repair would record. */
  setOriginalStatus(assetIds: readonly AssetId[], status: OriginalStatus): void {
    this.patchAssets(assetIds, (a) => ({ ...a, originalStatus: status }));
  }

  setKeyword(assetIds: readonly AssetId[], keyword: string, present: boolean): void {
    this.track(present ? 'Add keyword' : 'Remove keyword', () => {
      const k = keyword.trim();
      if (k === '') return;
      this.patchAssets(assetIds, (a) => ({
        ...a,
        keywords: present ? (a.keywords.includes(k) ? a.keywords : [...a.keywords, k]) : a.keywords.filter((x) => x !== k),
      }));
    });
  }

  deleteAssets(assetIds: readonly AssetId[]): void {
    this.track('Delete', () => {
      this.patchAssets(assetIds, (a) => ({ ...a, deleted: true }));
    });
  }

  restoreAssets(assetIds: readonly AssetId[]): void {
    this.track('Restore', () => {
      this.patchAssets(assetIds, (a) => ({ ...a, deleted: false }));
    });
  }

  createVersion(assetId: AssetId, name: string, recipe: Recipe = DEFAULT_RECIPE): VersionId {
    return this.track('New version', () => {
      const asset = this.assets.get(assetId);
      const id = fakeId<VersionId>('version');
      const aspect = asset?.width && asset.height ? asset.width / asset.height : 1.5;
      this.versions.set(id, {
        id,
        assetId,
        name,
        recipe,
        createdAt: new Date().toISOString(),
        thumb: fakePreviewRef(assetId, 'thumb', recipe, aspect),
        screen: fakePreviewRef(assetId, 'screen', recipe, aspect),
        deleted: false,
      });
      this.changed();
      return id;
    });
  }

  private patchVersion(id: VersionId, patch: (v: Version) => Version): void {
    const v = this.versions.get(id);
    if (!v) return;
    this.versions.set(id, patch(v));
    this.changed();
  }

  renameVersion(versionId: VersionId, name: string): void {
    this.track('Rename version', () => {
      this.patchVersion(versionId, (v) => ({ ...v, name }));
    });
  }

  deleteVersion(versionId: VersionId): void {
    this.track('Delete version', () => {
      this.patchVersion(versionId, (v) => ({ ...v, deleted: true }));
    });
  }

  setPrimaryVersion(assetId: AssetId, versionId: VersionId): void {
    this.track('Select version', () => {
      const v = this.versions.get(versionId);
      if (!v || v.deleted || v.assetId !== assetId) throw new Error(`${versionId} is not a live version of ${assetId}`);
      const a = this.assets.get(assetId);
      if (!a) return;
      this.assets.set(assetId, { ...a, primaryVersionId: versionId });
      this.changed();
    });
  }

  editRecipe(versionId: VersionId, changes: RecipeValues, label: string): void {
    const v = this.versions.get(versionId);
    if (!v) return;
    this.setRecipe(versionId, recipeFromPaths({ ...recipeToPaths(v.recipe), ...changes }), label);
  }

  setRecipe(versionId: VersionId, recipe: Recipe, label: string): void {
    const v = this.versions.get(versionId);
    if (!v) return;
    if (!this.originals.has(versionId)) this.originals.set(versionId, v.recipe);
    const kept = (this.steps.get(versionId) ?? []).filter((s) => s.active);
    kept.push({ id: fakeId('step'), label, hlc: new Date().toISOString(), active: true, before: v.recipe, after: recipe });
    this.steps.set(versionId, kept);
    this.patchVersion(versionId, (x) => ({ ...x, recipe }));
  }

  setPreviews(versionId: VersionId, previews: PreviewRefs): void {
    this.patchVersion(versionId, (v) => ({ ...v, ...previews }));
  }

  undo(versionId: VersionId): boolean {
    const steps = this.steps.get(versionId) ?? [];
    const i = steps.map((s) => s.active).lastIndexOf(true);
    const step = steps[i];
    if (!step) return false;
    steps[i] = { ...step, active: false };
    this.patchVersion(versionId, (v) => ({ ...v, recipe: step.before }));
    return true;
  }

  redo(versionId: VersionId): boolean {
    const steps = this.steps.get(versionId) ?? [];
    const i = steps.findIndex((s) => !s.active);
    const step = steps[i];
    if (!step) return false;
    steps[i] = { ...step, active: true };
    this.patchVersion(versionId, (v) => ({ ...v, recipe: step.after }));
    return true;
  }

  history(versionId: VersionId): readonly HistoryStep[] {
    return (this.steps.get(versionId) ?? []).map(({ id, label, hlc, active }) => ({ id, label, hlc, active }));
  }

  goTo(versionId: VersionId, stepId: string | null): boolean {
    const steps = this.history(versionId);
    const index = stepId === null ? -1 : steps.findIndex((s) => s.id === stepId);
    if (stepId !== null && index < 0) return false;
    let moved = false;
    const target = steps[index];
    if (target && !target.active) {
      while (this.history(versionId)[index]?.active === false && this.redo(versionId)) moved = true;
    } else {
      while (this.history(versionId).some((s, i) => i > index && s.active) && this.undo(versionId)) moved = true;
    }
    return moved;
  }

  historyState(versionId: VersionId): HistoryState {
    const recipe = this.versions.get(versionId)?.recipe;
    const original = this.originals.get(versionId) ?? recipe;
    if (!recipe || !original) return { isOriginal: true, canCompact: false };
    return { isOriginal: recipeHash(original) === recipeHash(recipe), canCompact: this.compacted(versionId) !== null };
  }

  revertToOriginal(versionId: VersionId): boolean {
    const original = this.originals.get(versionId);
    const hasSteps = (this.steps.get(versionId)?.length ?? 0) > 0;
    if (!hasSteps && this.historyState(versionId).isOriginal) return false;
    this.steps.set(versionId, []);
    if (original) this.patchVersion(versionId, (v) => ({ ...v, recipe: original }));
    else this.changed();
    return true;
  }

  /** The steps Reset to current values keeps (photos-core `compactRecipeStates`), or null when none would go. */
  private compacted(versionId: VersionId): RecipeStep[] | null {
    const recipe = this.versions.get(versionId)?.recipe;
    const original = this.originals.get(versionId);
    const steps = this.steps.get(versionId) ?? [];
    if (!recipe || !original || steps.length === 0) return null;
    const states = compactRecipeStates(original, steps.map((s) => ({ label: s.label, recipe: s.after, active: s.active })), recipe);
    if (!states) return null;
    let before = original;
    return states.map((state) => {
      const step: RecipeStep = { id: fakeId('step'), label: state.label, hlc: new Date().toISOString(), active: true, before, after: state.recipe };
      before = state.recipe;
      return step;
    });
  }

  compactHistory(versionId: VersionId): boolean {
    const steps = this.compacted(versionId);
    if (!steps) return false;
    this.steps.set(versionId, steps);
    this.changed();
    return true;
  }

  createAlbum(name: string): AlbumId {
    const id = fakeId<AlbumId>('album');
    this.albums.set(id, { id, name, assetIds: [], members: [], deleted: false });
    this.changed();
    return id;
  }

  private patchAlbum(id: AlbumId, patch: (a: Album) => Album): void {
    const a = this.albums.get(id);
    if (!a) return;
    this.albums.set(id, patch(a));
    this.changed();
  }

  renameAlbum(albumId: AlbumId, name: string): void {
    this.patchAlbum(albumId, (a) => ({ ...a, name }));
  }

  deleteAlbum(albumId: AlbumId): void {
    this.patchAlbum(albumId, (a) => ({ ...a, deleted: true }));
  }

  setAlbumMember(albumId: AlbumId, assetId: AssetId, present: boolean, versionId: VersionId | null = null): void {
    this.track(present ? 'Add to album' : 'Remove from album', () => {
      this.patchAlbum(albumId, (a) => {
        const members = a.members;
        const has = members.some((m) => m.assetId === assetId && m.versionId === versionId);
        if (has === present) return a;
        const next = present
          ? [...members, { assetId, versionId }]
          : members.filter((m) => !(m.assetId === assetId && m.versionId === versionId));
        const whole = next.filter((m) => m.versionId === null);
        return {
          ...a,
          assetIds: whole.map((m) => m.assetId),
          members: [...whole, ...next.filter((m) => m.versionId !== null)],
        };
      });
    });
  }

  setAlbumMembers(albumId: AlbumId, members: readonly AlbumMember[], present: boolean): void {
    this.track(present ? 'Add to album' : 'Remove from album', () => {
      for (const m of members) this.setAlbumMember(albumId, m.assetId, present, m.versionId);
    });
  }

  setSetting(key: string, value: Json): void {
    this.settings.set(key, value);
    this.changed();
  }

  applyRecipeValues(versionIds: readonly VersionId[], values: Readonly<Record<string, Json>>, label: string): void {
    const clean = sanitizeRecipeValues(values);
    if (Object.keys(clean).length === 0) return;
    for (const id of new Set(versionIds)) this.editRecipe(id, clean, label);
  }

  savePreset(name: string, recipe: Recipe, groups: readonly RecipeGroupId[]): PresetId {
    const id = fakeId<PresetId>('preset');
    const kept = [...new Set(groups)].filter(isRecipeGroupId);
    const values = pickGroups(recipe, kept);
    // As the real session: a preset that would not fit in one op is refused.
    if (!presetFits(values)) throw new PresetTooLargeError();
    this.presets.set(id, {
      id,
      name,
      groups: kept,
      values,
      createdAt: new Date().toISOString(),
      deleted: false,
    });
    this.changed();
    return id;
  }

  renamePreset(presetId: PresetId, name: string): void {
    const p = this.presets.get(presetId) ?? BUILT_IN_PRESETS.find((starter) => starter.id === presetId);
    if (!p) return;
    this.presets.set(presetId, { ...p, name });
    this.changed();
  }

  deletePreset(presetId: PresetId): void {
    const p = this.presets.get(presetId) ?? BUILT_IN_PRESETS.find((starter) => starter.id === presetId);
    if (!p) return;
    this.presets.set(presetId, { ...p, deleted: true });
    this.changed();
  }

  saveExportPreset(name: string, settings: ExportSettings): ExportPresetId {
    const problem = exportSettingsProblem(settings);
    if (problem !== null) throw new Error(problem);
    const id = fakeId<ExportPresetId>('export-preset');
    this.exportPresets.set(id, {
      id,
      name,
      settings: exportSettingsFromJson(settings),
      createdAt: new Date().toISOString(),
      deleted: false,
    });
    this.changed();
    return id;
  }

  renameExportPreset(presetId: ExportPresetId, name: string): void {
    const p = this.exportPresets.get(presetId) ?? BUILT_IN_EXPORT_PRESETS.find((starter) => starter.id === presetId);
    if (!p) return;
    this.exportPresets.set(presetId, { ...p, name });
    this.changed();
  }

  deleteExportPreset(presetId: ExportPresetId): void {
    const p = this.exportPresets.get(presetId) ?? BUILT_IN_EXPORT_PRESETS.find((starter) => starter.id === presetId);
    if (!p) return;
    this.exportPresets.set(presetId, { ...p, deleted: true });
    this.changed();
  }

  /** Nothing is stored, so everything is as durable as it gets at once. */
  async whenDurable(): Promise<void> {}

  async syncNow(): Promise<void> {
    this.setStatus({ ...this.status, state: 'syncing' });
    await new Promise((r) => setTimeout(r, 600));
    this.setStatus({ state: 'idle', pendingOps: 0, lastSyncedAt: new Date().toISOString(), error: null });
  }

  /** Fake-only: forgets pending ops (after seeding). */
  markSynced(): void {
    this.setStatus({ state: 'idle', pendingOps: 0, lastSyncedAt: new Date().toISOString(), error: null });
  }

  private tickSync(): void {
    if (this.status.pendingOps > 0 && this.status.state === 'idle') void this.syncNow();
  }

  getSyncStatus(): SyncStatus {
    return this.status;
  }

  private setStatus(status: SyncStatus): void {
    this.status = status;
    for (const l of this.syncListeners) l();
  }

  subscribeSync(listener: () => void): () => void {
    this.syncListeners.add(listener);
    return () => this.syncListeners.delete(listener);
  }

  /** Camera profiles the user added: kept in memory here, as the library keeps them in storage. */
  private cameraProfileFiles = new Map<string, { readonly ref: CameraProfileRef; readonly bytes: Uint8Array }>();

  async listCameraProfiles(): Promise<readonly CameraProfileRef[]> {
    return [...this.cameraProfileFiles.values()].map((p) => p.ref).sort((a, b) => a.name.localeCompare(b.name));
  }

  async addCameraProfile(bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<CameraProfileRef> {
    const id = await cameraProfileId(bytes);
    const known = this.cameraProfileFiles.get(id);
    if (known) return known.ref;
    const ref: CameraProfileRef = { id, name: info.name, cameraModel: info.cameraModel, fileId: fakeId('profile'), size: bytes.length };
    this.cameraProfileFiles.set(id, { ref, bytes: bytes.slice() });
    return ref;
  }

  async readCameraProfile(ref: CameraProfileRef): Promise<Uint8Array> {
    const file = this.cameraProfileFiles.get(ref.id);
    if (!file) throw new Error('No such camera profile');
    return file.bytes.slice();
  }

  async removeCameraProfile(ref: CameraProfileRef): Promise<void> {
    this.cameraProfileFiles.delete(ref.id);
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    this.listeners.clear();
    this.syncListeners.clear();
  }
}
