/**
 * `openLibrary`: the `LibrarySession` the UI uses (types.ts). Commands turn
 * into ops that apply to the local merge store at once, go into the outbox
 * and are written to storage by the sync engine.
 */

import type { FileId, StorageAdapter } from '../storage/types';
import { HybridClock } from './hlc';
import { newId } from './ids';
import { readId } from '../core/id';
import { ensureLibrary, LIBRARY_SCHEMA_VERSION } from './layout';
import {
  LibraryBusyError,
  libraryLockName,
  LibraryLockLostError,
  NoopLibraryLock,
  WebLocksLibraryLock,
  type LibraryLock,
  type LibraryLockHandle,
} from './lock';
import { isStorageError } from '../core/errors';
import { notifyAll } from '../core/listeners';
import { EMPTY_BOOKKEEPING, ownerMarker, type LocalStore, type SyncBookkeeping } from './local-store';
import { MergeStore, stampOf, stampOpId, type EntityRecord, type RecipeWrite } from './merge-store';
import { planCompaction, type CompactionPlan } from './history-compact';
import { exportSettingsFromJson, exportSettingsProblem, type ExportSettings } from '../export/settings';
import { BUILT_IN_PREFIX, isStarterExportPreset, isStarterPreset, PresetTooLargeError, presetFits } from './presets';
import { isNewerPipeline, isPreviewHashOf, NewerPipelineError } from './pipeline';
import {
  isRecipeGroupId,
  pickGroups,
  sanitizeRecipeValues,
  type RecipeGroupId,
  DEFAULT_RECIPE,
  removedAreaValues,
  recipeHash,
  recipeLeafJson,
  recipeFromPaths,
  recipeToPaths,
  pipelineFrom,
  UNRECORDED_PIPELINE,
  type Recipe,
  type RecipeValues,
} from './recipe';
import { loadNewestSnapshot } from './snapshot';
import * as cameraProfiles from './camera-profiles';
import { SyncEngine, type SyncTimers } from './sync';
import type {
  AlbumId,
  AlbumMember,
  AssetId,
  BatchOptions,
  AssetMarks,
  DocumentFacts,
  HistoryState,
  HistoryStep,
  Json,
  LibraryLayout,
  LibrarySession,
  LibraryView,
  NewAsset,
  Op,
  OpEnvelope,
  OpStep,
  LibraryHistory,
  EntityKind,
  OriginalStatus,
  PresetId,
  ExportPresetId,
  PreviewRefs,
  SyncStatus,
  VersionId,
} from './types';
import { OP_SIZE_BUDGET } from './journal';
import { LIMITS, OP_SCHEMA_VERSION, validateEnvelope } from './validate';
import { recipePathsOf, ViewCache } from './view';
import { LibraryError } from '../core/errors';

export interface OpenLibraryOptions {
  readonly adapter: StorageAdapter;
  readonly store: LocalStore;
  readonly deviceName?: string;
  readonly appVersion?: string;
  readonly now?: () => number;
  /** Timers for flush, pull and retry. False: only `syncNow()` and `close()` talk to storage. */
  readonly autoSync?: boolean;
  /** Write a snapshot after this many ops applied since the last one (spec: 5,000). */
  readonly snapshotEvery?: number;
  readonly timers?: SyncTimers;
  /** List every journal folder after this many pulls through the storage change feed (default 60). */
  readonly fullPullEvery?: number;
  /** One writer per device (lock.ts). Default: Web Locks in browsers, none elsewhere. */
  readonly lock?: LibraryLock;
  /** Take the library over from another tab instead of failing with `LibraryBusyError`. */
  readonly takeOver?: boolean;
  /** Roll up this device's journal segments after this many small ones (default 20). */
  readonly rollUpAt?: number;
}

export const DEFAULT_SNAPSHOT_EVERY = 5000;

/** Thrown by commands on a library whose schema is newer than this app. */
export class LibraryReadOnlyError extends LibraryError {
  constructor() {
    super('read-only', 'This library was updated by a newer version of Photonamous. Reload to update before making changes.');
    this.name = 'LibraryReadOnlyError';
  }
}

/**
 * The recipe as `recipe.*` field values. Every object leaf is copied whole:
 * a crop rectangle, and a mask's linear or radial geometry, whose keys are
 * not a rectangle's.
 */
export function recipeFields(recipe: Recipe): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [path, value] of Object.entries(recipeToPaths(recipe))) {
    out[`recipe.${path}`] = recipeLeafJson(value);
  }
  return out;
}

/** The recipe leaf that records the pipeline a version was edited with. */
const PIPELINE_FIELD = 'recipe.pipeline';

/**
 * The version field that says where its history starts: written by Revert
 * to original and Reset to current values, last-writer-wins like any
 * field. Its value is `{ id, from }` (a new id each time, so a second one
 * is a change too); the write's stamp is the start. Steps whose first write
 * comes before it are history no longer, on every device that has it; the
 * steps Reset to current values keeps are written again after it.
 */
const HISTORY_START_FIELD = 'historyStart';

/**
 * A new version's recipe fields: the leaves off their default, and always
 * its pipeline. The pipeline is written once, here, and never by an edit,
 * so it costs one field per version; were it left out at its default, a
 * later build with a newer default would read the version as its own.
 */
function newVersionRecipeFields(recipe: Recipe): Record<string, Json> {
  const out: Record<string, Json> = { [PIPELINE_FIELD]: recipe.pipeline };
  for (const [path, value] of Object.entries(recipeFields(recipe))) {
    if (JSON.stringify(value) !== DEFAULT_FIELD_TEXT.get(path)) out[path] = value;
  }
  return out;
}

/**
 * What each recipe field holds when it was never written: the default
 * recipe's value, but for the pipeline, which a version that never wrote
 * it was edited with the first of (UNRECORDED_PIPELINE).
 */
const UNWRITTEN_FIELDS: Readonly<Record<string, Json>> = { ...recipeFields(DEFAULT_RECIPE), [PIPELINE_FIELD]: UNRECORDED_PIPELINE };

const DEFAULT_FIELD_TEXT: ReadonlyMap<string, string> = new Map(
  Object.entries(UNWRITTEN_FIELDS).map(([path, value]) => [path, JSON.stringify(value)]),
);

const DEFAULT_PATHS: Readonly<Record<string, Json>> = Object.fromEntries(
  Object.entries(UNWRITTEN_FIELDS).map(([k, v]) => [k.slice('recipe.'.length), v]),
);

function assetFields(asset: NewAsset, versionId: VersionId): Record<string, Json> {
  const marks = asset.marks ?? {};
  return {
    kind: asset.kind,
    fileId: asset.fileId,
    sha256: asset.sha256,
    fileName: asset.fileName,
    byteSize: asset.byteSize,
    format: asset.format,
    mimeType: asset.mimeType,
    capturedAt: asset.capturedAt,
    importedAt: asset.importedAt,
    importId: asset.importId,
    width: asset.width,
    height: asset.height,
    orientation: asset.orientation,
    camera: asset.camera ? { make: asset.camera.make, model: asset.camera.model } : null,
    lens: asset.lens,
    exposure: asset.exposure
      ? {
          iso: asset.exposure.iso ?? null,
          shutter: asset.exposure.shutter ?? null,
          aperture: asset.exposure.aperture ?? null,
          focalLength: asset.exposure.focalLength ?? null,
        }
      : null,
    gps: asset.gps ? { lat: asset.gps.lat, lon: asset.gps.lon, alt: asset.gps.alt ?? null } : null,
    pairedWith: asset.pairedWith,
    source: asset.source
      ? { assetId: asset.source.assetId, versionId: asset.source.versionId, recipeHash: asset.source.recipeHash }
      : null,
    renderFileId: asset.renderFileId,
    rating: marks.rating ?? 0,
    label: marks.label ?? null,
    setAside: marks.setAside ?? false,
    title: marks.title ?? '',
    caption: marks.caption ?? '',
    primaryVersionId: versionId,
    deleted: false,
  };
}

/**
 * The longest text a command writes: what every device's validation
 * accepts (validate.ts `LIMITS`). Text typed past them is cut here, at the
 * command, so a long caption is kept shorter rather than refused; the
 * inputs that take it say the same with `maxLength`.
 */
export const TEXT_LIMITS = {
  /** A title, a caption, a name. */
  text: LIMITS.stringLength,
  /** A keyword (a set member). */
  keyword: LIMITS.memberLength,
} as const;

/** `text` cut to at most `max` UTF-16 units, never inside a surrogate pair. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

function marksFields(marks: Partial<AssetMarks>): Record<string, Json> {
  const out: Record<string, Json> = {};
  if (marks.rating !== undefined) out.rating = marks.rating;
  if (marks.label !== undefined) out.label = marks.label;
  if (marks.setAside !== undefined) out.setAside = marks.setAside;
  if (marks.title !== undefined) out.title = clipText(marks.title, TEXT_LIMITS.text);
  if (marks.caption !== undefined) out.caption = clipText(marks.caption, TEXT_LIMITS.text);
  return out;
}

function name(text: string): string {
  return clipText(text, TEXT_LIMITS.text);
}

interface StepInfo {
  readonly id: string;
  readonly label: string;
  readonly hlc: string;
  /** The device that made the step. */
  readonly device: string;
  /** The step's first write, for ordering. */
  readonly first: RecipeWrite;
  readonly fields: Record<string, Json>;
  /** The ops that wrote the step. */
  readonly opIds: Set<string>;
  /** The step's latest write. */
  lastWrite: { hlc: string; opId: string };
  active: boolean;
  /** The latest undo or redo of this step. */
  lastEvent: { readonly hlc: string; readonly opId: string; readonly undo: boolean } | null;
  lastUndoHlc: string | null;
}

function deviceOf(opId: string): string {
  return opId.slice(0, opId.indexOf(':'));
}

function before(a: RecipeWrite, b: RecipeWrite): boolean {
  return a.hlc < b.hlc || (a.hlc === b.hlc && a.opId < b.opId);
}

function analyseHistory(writes: readonly RecipeWrite[]): StepInfo[] {
  const steps = new Map<string, StepInfo>();
  const events: { target: string; undo: boolean; hlc: string; opId: string }[] = [];
  for (const w of writes) {
    const step = w.step;
    if (!step) continue;
    if (step.undoes !== undefined) {
      events.push({ target: step.undoes, undo: true, hlc: w.hlc, opId: w.opId });
    } else if (step.redoes !== undefined) {
      events.push({ target: step.redoes, undo: false, hlc: w.hlc, opId: w.opId });
    } else {
      const existing = steps.get(step.id);
      if (existing) {
        Object.assign(existing.fields, w.fields);
        existing.opIds.add(w.opId);
        existing.lastWrite = { hlc: w.hlc, opId: w.opId };
      } else {
        steps.set(step.id, {
          id: step.id,
          label: step.label,
          hlc: w.hlc,
          device: deviceOf(w.opId),
          first: w,
          fields: { ...w.fields },
          opIds: new Set([w.opId]),
          lastWrite: { hlc: w.hlc, opId: w.opId },
          active: true,
          lastEvent: null,
          lastUndoHlc: null,
        });
      }
    }
  }
  for (const e of events) {
    const s = steps.get(e.target);
    if (!s) continue;
    const last = s.lastEvent;
    if (last && (last.hlc > e.hlc || (last.hlc === e.hlc && last.opId > e.opId))) continue;
    s.lastEvent = { hlc: e.hlc, opId: e.opId, undo: e.undo };
    s.active = !e.undo;
    if (e.undo) s.lastUndoHlc = e.hlc;
  }
  return [...steps.values()].sort((a, b) => (before(a.first, b.first) ? -1 : 1));
}

/** What `openLibrary` returns: the `LibrarySession` contract plus maintenance commands. */
export interface PhotosLibrarySession extends LibrarySession {
  /** Records what a repair found for the assets' originals (shown as a badge). */
  setOriginalStatus(assetIds: readonly AssetId[], status: OriginalStatus): void;
}

export type { DocumentFacts };

export class NotADocumentError extends LibraryError {
  constructor(assetId: AssetId) {
    super('not-a-document', `Asset ${assetId} is not a document; an original's facts never change.`);
    this.name = 'NotADocumentError';
  }
}

/** A field or a set member that library history tracks. */
type LibTarget =
  | { readonly t: 'field'; readonly kind: EntityKind; readonly id: string; readonly path: string }
  | { readonly t: 'member'; readonly kind: EntityKind; readonly id: string; readonly set: string; readonly member: string };

/** One field or set member a library step changed, with its values before and after. */
type LibEntry =
  | (Extract<LibTarget, { t: 'field' }> & { readonly before: Json; readonly after: Json })
  | (Extract<LibTarget, { t: 'member' }> & { readonly before: boolean; readonly after: boolean });

interface LibStep {
  readonly label: string;
  readonly entries: LibEntry[];
  /** When the step was made: ops library history wrote at or after it may be what it checks. */
  readonly serial: number;
}

/** Library undo keeps this many steps. */
const MAX_LIBRARY_STEPS = 100;

/**
 * And at most this many entries over every step it keeps (a select-all
 * rating on 100,000 photos is 100,000): older steps are dropped first, the
 * newest is always kept.
 */
export const MAX_LIBRARY_ENTRIES = 500_000;

/**
 * A library command over many photos is written in parts of this many ops,
 * each its own write to the device and the outbox, under one undo step.
 */
export const OPS_PER_WRITE = 2000;

function marksLabel(marks: Partial<AssetMarks>): string {
  const keys = Object.keys(marks).filter((k) => marks[k as keyof AssetMarks] !== undefined);
  if (keys.length !== 1) return 'Edit info';
  switch (keys[0]) {
    case 'rating':
      return 'Rating';
    case 'label':
      return 'Label';
    case 'setAside':
      return marks.setAside ? 'Drop' : 'Bring back';
    case 'title':
      return 'Title';
    default:
      return 'Caption';
  }
}

function isShownVersionEntry(e: LibEntry): e is Extract<LibEntry, { t: 'field' }> {
  return e.t === 'field' && e.kind === 'asset' && e.path === 'primaryVersionId';
}

/** The ops that write `write` ('before' to undo, 'after' to redo) for each entry, one set op per entity. */
function libraryOps(entries: readonly LibEntry[], write: 'before' | 'after'): Op[] {
  const ops: Op[] = [];
  const sets = new Map<string, Extract<Op, { t: 'set' }>>();
  for (const e of entries) {
    if (e.t === 'member') {
      ops.push({ t: 'member', kind: e.kind, id: e.id, set: e.set, member: e.member, present: e[write] });
      continue;
    }
    const key = `${e.kind}\u0000${e.id}`;
    let op = sets.get(key);
    if (!op) {
      op = { t: 'set', kind: e.kind, id: e.id, fields: {} };
      sets.set(key, op);
      ops.push(op);
    }
    (op.fields as Record<string, Json>)[e.path] = e[write];
  }
  return ops;
}

class Session implements PhotosLibrarySession {
  private readonly libUndo: LibStep[] = [];
  private readonly libRedo: LibStep[] = [];
  /**
   * Envelope IDs library history wrote, with the serial of the newest step
   * when each was written: a field last written by any other op has been
   * changed since. An ID is kept while a step at or before its serial is
   * on either stack (`pruneLibraryOps`); a step made later never reads it.
   */
  private readonly libOps = new Map<string, number>();
  private libSerial = 0;
  private libGroup: LibStep | null = null;
  /** Steps still being recorded (a batch's, across tasks): their ops are kept like a stacked step's. */
  private readonly openLibSteps = new Set<LibStep>();
  /** While above zero, listeners hear nothing; `notifyHeld` says something changed meanwhile. */
  private holdNotify = 0;
  private notifyHeld = false;
  private libQuiet = 0;
  private libHistoryView: { undo: LibStep | undefined; redo: LibStep | undefined; value: LibraryHistory } | null = null;
  readonly libraryId: string;
  readonly deviceId: string;
  readonly adapter: StorageAdapter;
  private currentLayout: LibraryLayout;
  private readonly lockHandle: LibraryLockHandle;
  private lockLost = false;
  private readonlyFlag: boolean;
  private readonly merge: MergeStore;
  private readonly clock: HybridClock;
  private readonly cache: ViewCache;
  private readonly engine: SyncEngine;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private nextSeq: number;

  constructor(init: {
    layout: LibraryLayout;
    adapter: StorageAdapter;
    deviceId: string;
    nextSeq: number;
    merge: MergeStore;
    clock: HybridClock;
    now: () => number;
    readOnly: boolean;
    lock: LibraryLockHandle;
    makeEngine: (onApplied: (changed: Parameters<ViewCache['update']>[0]) => void) => SyncEngine;
  }) {
    this.readonlyFlag = init.readOnly;
    this.currentLayout = init.layout;
    this.lockHandle = init.lock;
    this.libraryId = init.layout.libraryId;
    this.adapter = init.adapter;
    this.deviceId = init.deviceId;
    this.nextSeq = init.nextSeq;
    this.merge = init.merge;
    this.clock = init.clock;
    this.now = init.now;
    this.cache = new ViewCache(this.merge);
    this.engine = init.makeEngine((changed) => {
      if (this.merge.maxHlc) this.clock.receive(this.merge.maxHlc);
      if (this.cache.defer(changed)) this.notify();
    });
    this.lockHandle.onLost(() => {
      this.lockLost = true;
      this.engine.lose();
      this.notify();
    });
  }

  get layout(): LibraryLayout {
    return this.currentLayout;
  }

  /** True when the library was made by a newer app (sync status says so too). */
  get readOnly(): boolean {
    return this.readonlyFlag;
  }

  /**
   * True once another tab took the library over; commands then throw. The
   * lock's notice says so, or a device write the owner marker refused
   * (the other tab claimed it before the notice reached this one), after
   * which the sync engine has stopped.
   */
  get lostToAnotherTab(): boolean {
    return this.lockLost || this.engine.isLost;
  }

  updateLayout(layout: LibraryLayout): void {
    this.currentLayout = layout;
  }

  markReadOnly(): void {
    this.readonlyFlag = true;
    this.engine.markReadOnly();
  }

  get syncEngine(): SyncEngine {
    return this.engine;
  }

  getView(): LibraryView {
    return this.cache.view;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  addAsset(asset: NewAsset): { readonly assetId: AssetId; readonly versionId: VersionId } {
    const assetId = asset.id ?? newId<AssetId>(this.now());
    // Read from the store, not the view, so an import does not rebuild the view after every photo.
    const existing = asset.id === undefined ? undefined : this.merge.get('asset', assetId);
    const primary = existing?.fields.get('primaryVersionId')?.value;
    if (existing?.fields.has('fileId') && typeof primary === 'string') return { assetId, versionId: readId<VersionId>(primary) };
    const versionId = newId<VersionId>(this.now());
    const ops: Op[] = [
      { t: 'set', kind: 'asset', id: assetId, fields: assetFields(asset, versionId) },
      ...normalizedKeywords(asset.keywords ?? []).map(
        (member): Op => ({ t: 'member', kind: 'asset', id: assetId, set: 'keywords', member, present: true }),
      ),
      { t: 'set', kind: 'version', id: versionId, fields: this.versionFields(assetId, 'Original', asset.recipe) },
    ];
    this.emit(ops);
    return { assetId, versionId };
  }

  setMarks(assetIds: readonly AssetId[], marks: Partial<AssetMarks>): void {
    const fields = marksFields(marks);
    if (Object.keys(fields).length === 0) return;
    this.recordLibrary(
      marksLabel(marks),
      this.existing('asset', assetIds).map((id): Op => ({ t: 'set', kind: 'asset', id, fields })),
    );
  }

  setKeyword(assetIds: readonly AssetId[], keyword: string, present: boolean): void {
    const [member] = normalizedKeywords([keyword]);
    if (member === undefined) return;
    this.recordLibrary(
      present ? 'Add keyword' : 'Remove keyword',
      this.existing('asset', assetIds).map((id): Op => ({ t: 'member', kind: 'asset', id, set: 'keywords', member, present })),
    );
  }

  deleteAssets(assetIds: readonly AssetId[]): void {
    this.recordLibrary(
      'Delete',
      this.existing('asset', assetIds).map((id): Op => ({ t: 'set', kind: 'asset', id, fields: { deleted: true } })),
    );
  }

  restoreAssets(assetIds: readonly AssetId[]): void {
    this.recordLibrary(
      'Restore',
      this.existing('asset', assetIds).map((id): Op => ({ t: 'set', kind: 'asset', id, fields: { deleted: false } })),
    );
  }

  createVersion(assetId: AssetId, versionName: string, recipe?: Recipe): VersionId {
    if (!this.exists('asset', assetId)) throw new LibraryError('not-found', `${assetId} is not a photo in this library`);
    const versionId = newId<VersionId>(this.now());
    // Undo of a new version deletes it; redo brings it back.
    this.recordLibrary(
      'New version',
      [{ t: 'set', kind: 'version', id: versionId, fields: this.versionFields(assetId, name(versionName), recipe) }],
      [{ t: 'field', kind: 'version', id: versionId, path: 'deleted', before: true, after: false }],
    );
    return versionId;
  }

  renameVersion(versionId: VersionId, versionName: string): void {
    if (!this.exists('version', versionId)) return;
    this.recordLibrary('Rename version', [{ t: 'set', kind: 'version', id: versionId, fields: { name: name(versionName) } }]);
  }

  deleteVersion(versionId: VersionId): void {
    if (!this.exists('version', versionId)) return;
    this.recordLibrary('Delete version', [{ t: 'set', kind: 'version', id: versionId, fields: { deleted: true } }]);
  }

  undoLibrary(): string | null {
    return this.moveLibraryStep(this.libUndo, this.libRedo, 'after', 'before');
  }

  redoLibrary(): string | null {
    return this.moveLibraryStep(this.libRedo, this.libUndo, 'before', 'after');
  }

  libraryHistory(): LibraryHistory {
    const undo = this.libUndo[this.libUndo.length - 1];
    const redo = this.libRedo[this.libRedo.length - 1];
    const cached = this.libHistoryView;
    if (cached && cached.undo === undo && cached.redo === redo) return cached.value;
    const value: LibraryHistory = { canUndo: !!undo, canRedo: !!redo, undoLabel: undo?.label ?? null, redoLabel: redo?.label ?? null };
    this.libHistoryView = { undo, redo, value };
    return value;
  }

  libraryStep<T>(label: string, fn: () => T): T {
    if (this.libGroup) return fn();
    const group: LibStep = { label, entries: [], serial: ++this.libSerial };
    this.libGroup = group;
    try {
      return fn();
    } finally {
      this.libGroup = null;
      if (group.entries.length > 0) this.pushLibraryStep(group);
    }
  }

  async batch<T>(items: readonly T[], run: (part: readonly T[]) => void, options: BatchOptions = {}): Promise<void> {
    const size = Math.max(1, Math.floor(options.size ?? OPS_PER_WRITE));
    const group: LibStep | null = options.label === undefined ? null : { label: options.label, entries: [], serial: ++this.libSerial };
    if (group) this.openLibSteps.add(group);
    let changed = false;
    try {
      for (let start = 0; start < items.length; start += size) {
        if (start > 0) await nextTask();
        const outer = this.libGroup;
        // Commands made between parts (a key press) are steps of their own, not part of this one.
        if (group) this.libGroup = group;
        this.holdNotify += 1;
        try {
          run(items.slice(start, start + size));
        } finally {
          this.holdNotify -= 1;
          if (group) this.libGroup = outer;
          if (this.notifyHeld && this.holdNotify === 0) {
            this.notifyHeld = false;
            changed = true;
          }
        }
        options.onProgress?.(Math.min(items.length, start + size), items.length);
      }
    } finally {
      if (group) {
        this.openLibSteps.delete(group);
        // A part that was refused leaves the parts before it as one step that can be undone.
        if (group.entries.length > 0) this.pushLibraryStep(group);
        else this.pruneLibraryOps();
      }
      // Listeners hear once, at the end (a refused part included).
      if (changed) this.notify();
    }
  }

  goTo(versionId: VersionId, stepId: string | null): boolean {
    if (this.isNewerVersion(versionId)) return false;
    const steps = this.history(versionId);
    const index = stepId === null ? -1 : steps.findIndex((s) => s.id === stepId);
    if (stepId !== null && index < 0) return false;
    const target = steps[index];
    let undos = 0;
    let redos = 0;
    if (target && !target.active) redos = target.redoSteps ?? 0;
    else for (let i = index + 1; i < steps.length; i++) if (steps[i]?.active && steps[i]?.own !== false) undos += 1;
    if (undos === 0 && redos === 0) return false;
    let moved = false;
    this.holdNotify += 1;
    try {
      for (let i = 0; i < undos; i++) moved = this.undo(versionId) || moved;
      for (let i = 0; i < redos; i++) moved = this.redo(versionId) || moved;
    } finally {
      this.releaseNotify();
    }
    return moved;
  }

  withoutLibraryHistory<T>(fn: () => T): T {
    this.libQuiet += 1;
    try {
      return fn();
    } finally {
      this.libQuiet -= 1;
    }
  }

  /** The value an entry's field or member holds now, and whether this session's library history wrote it last. */
  private libCurrent(entry: LibTarget): { value: Json; ours: boolean } {
    const record = this.merge.get(entry.kind, entry.id);
    if (entry.t === 'member') {
      const reg = record?.sets.get(entry.set)?.get(entry.member);
      return reg ? { value: reg.present, ours: this.libOps.has(stampOpId(reg.stamp)) } : { value: false, ours: true };
    }
    const reg = record?.fields.get(entry.path);
    return reg ? { value: reg.value, ours: this.libOps.has(stampOpId(reg.stamp)) } : { value: null, ours: true };
  }

  /**
   * Emits `ops` as a library step: what each field and member held before
   * is kept so the step can be undone. `entries` replaces the computed ones.
   */
  private recordLibrary(label: string, ops: readonly Op[], entries?: readonly LibEntry[]): void {
    if (this.libQuiet > 0) {
      this.emit(ops);
      return;
    }
    const computed: LibEntry[] = [];
    if (!entries) {
      for (const op of ops) {
        if (op.t === 'member') {
          const target = { t: 'member', kind: op.kind, id: op.id, set: op.set, member: op.member } as const;
          const before = this.libCurrent(target).value === true;
          if (before !== op.present) computed.push({ ...target, before, after: op.present });
          continue;
        }
        for (const [path, after] of Object.entries(op.fields)) {
          if (after === undefined) continue;
          const target = { t: 'field', kind: op.kind, id: op.id, path } as const;
          const before = this.libCurrent(target).value;
          if (!sameJson(before, after)) computed.push({ ...target, before, after });
        }
      }
    }
    const group = this.libGroup;
    const serial = group ? group.serial : ++this.libSerial;
    // Written in parts, each its own write, so a command over many photos never makes one huge one.
    this.holdNotify += 1;
    try {
      for (let start = 0; start < ops.length; start += OPS_PER_WRITE) {
        const part = start === 0 && ops.length <= OPS_PER_WRITE ? ops : ops.slice(start, start + OPS_PER_WRITE);
        for (const env of this.emit(part)) this.libOps.set(env.id, serial);
      }
    } finally {
      this.releaseNotify();
    }
    const stepEntries = entries ?? computed;
    if (stepEntries.length === 0) return;
    if (group) {
      // A loop, not a spread: a step can hold more entries than a call takes arguments.
      for (const entry of stepEntries) group.entries.push(entry);
      return;
    }
    this.pushLibraryStep({ label, entries: [...stepEntries], serial });
  }

  private pushLibraryStep(step: LibStep): void {
    this.libUndo.push(step);
    if (this.libUndo.length > MAX_LIBRARY_STEPS) this.libUndo.shift();
    this.libRedo.length = 0;
    let entries = 0;
    for (const s of this.libUndo) entries += s.entries.length;
    // The oldest steps go first; the newest stays, however large.
    while (this.libUndo.length > 1 && entries > MAX_LIBRARY_ENTRIES) entries -= this.libUndo.shift()?.entries.length ?? 0;
    this.pruneLibraryOps();
    this.notify();
  }

  /** Forgets the op IDs no step left on either stack (or still being recorded) can read. */
  private pruneLibraryOps(): void {
    let oldest = Infinity;
    for (const s of this.libUndo) oldest = Math.min(oldest, s.serial);
    for (const s of this.libRedo) oldest = Math.min(oldest, s.serial);
    for (const s of this.openLibSteps) oldest = Math.min(oldest, s.serial);
    if (this.libGroup) oldest = Math.min(oldest, this.libGroup.serial);
    // Serials only grow in insertion order, so the IDs to forget are at the front.
    for (const [id, serial] of this.libOps) {
      if (serial >= oldest) break;
      this.libOps.delete(id);
    }
  }

  /** Undo or redo: writes `to` for every entry still holding `expect`, written by this history. */
  private moveLibraryStep(from: LibStep[], to: LibStep[], expect: 'before' | 'after', write: 'before' | 'after'): string | null {
    for (;;) {
      const step = from.pop();
      if (!step) {
        this.notify();
        return null;
      }
      const held = step.entries.filter((e) => {
        const now = this.libCurrent(e);
        return now.ours && sameJson(now.value, e[expect]);
      });
      // The shown version is written last and only when it is still a live version of that photo
      // (another device may have deleted it since); the rest of the step may be what brings it back.
      const shown = held.filter(isShownVersionEntry);
      const rest = held.filter((e) => !isShownVersionEntry(e));
      this.emitLibraryOps(libraryOps(rest, write));
      const live = shown.filter((e) => this.isLiveVersionOf(readId<AssetId>(e.id), e[write]));
      this.emitLibraryOps(libraryOps(live, write));
      const done = [...rest, ...live];
      // Everything in it was changed since: dropped, and the step before is tried.
      if (done.length === 0) continue;
      to.push({ label: step.label, entries: done, serial: step.serial });
      this.notify();
      return step.label;
    }
  }

  private emitLibraryOps(ops: readonly Op[]): void {
    if (ops.length === 0) return;
    // Any step on the stacks now may read these; one made later never does.
    for (let start = 0; start < ops.length; start += OPS_PER_WRITE) {
      for (const env of this.emit(ops.slice(start, start + OPS_PER_WRITE))) this.libOps.set(env.id, this.libSerial);
    }
  }

  /** Whether `versionId` is a version of `assetId` that is not deleted, in the merged state. */
  private isLiveVersionOf(assetId: AssetId, versionId: Json): boolean {
    if (typeof versionId !== 'string') return false;
    const fields = this.merge.get('version', versionId)?.fields;
    return fields?.get('assetId')?.value === assetId && fields.get('deleted')?.value !== true;
  }

  setPrimaryVersion(assetId: AssetId, versionId: VersionId): void {
    const version = this.getView().versions.get(versionId);
    if (!version || version.deleted || version.assetId !== assetId) {
      throw new LibraryError('not-found', `${versionId} is not a live version of ${assetId}`);
    }
    this.recordLibrary('Select version', [{ t: 'set', kind: 'asset', id: assetId, fields: { primaryVersionId: versionId } }]);
  }

  editRecipe(versionId: VersionId, changes: RecipeValues, label: string): void {
    if (!this.exists('version', versionId)) return;
    this.refuseNewerVersion(versionId);
    const fields: Record<string, Json> = {};
    // An edit never relabels the pipeline the version was made with.
    for (const [path, value] of Object.entries(changes)) if (path !== 'pipeline' && value !== undefined) fields[`recipe.${path}`] = value;
    if (Object.keys(fields).length === 0) return;
    this.emit([{ t: 'set', kind: 'version', id: versionId, fields }], this.newStep(label));
  }

  setRecipe(versionId: VersionId, recipe: Recipe, label: string): void {
    const record = this.merge.get('version', versionId);
    if (!this.exists('version', versionId) || !record) return;
    this.refuseNewerVersion(versionId);
    // A recipe this build read from a newer pipeline has lost what it does not know.
    if (isNewerPipeline(recipe)) throw new NewerPipelineError();
    // Read from the store, not the view, so a reset of many photos does not rebuild the view for each.
    const current = recipeFromPaths(recipePathsOf(record));
    const fields = recipeFields(recipe);
    // An area left out of the new recipe is deleted, not left as it was.
    for (const [path, value] of Object.entries(removedAreaValues(current, recipe))) fields[`recipe.${path}`] = value;
    this.emit([{ t: 'set', kind: 'version', id: versionId, fields }], this.newStep(label));
  }

  setPreviews(versionId: VersionId, previews: PreviewRefs): void {
    const version = this.getView().versions.get(versionId);
    // Not this build's render of a version from a newer pipeline: the newer build's preview stays.
    if (version && isNewerPipeline(version.recipe)) return;
    const current = version ? recipeHash(version.recipe) : null;
    const fields: Record<string, Json> = {};
    for (const size of ['thumb', 'screen'] as const) {
      const preview = previews[size];
      if (!preview) continue;
      // A render of an older edit, finishing after a newer one (here or on another device), is not kept.
      if (version && current !== null && !isPreviewHashOf(preview, version.recipe, current)) continue;
      fields[size] = {
        fileId: preview.fileId,
        recipeHash: preview.recipeHash,
        // In the reference, so every device knows which pipeline rendered the shared file.
        pipeline: preview.pipeline,
        width: preview.width,
        height: preview.height,
      };
    }
    // Both sizes in one op: one change for every view of the library, not two.
    if (Object.keys(fields).length > 0) this.emit([{ t: 'set', kind: 'version', id: versionId, fields }], undefined, true);
  }

  /**
   * Undoes this device's latest step that can still be undone. Only fields
   * the step (or its last redo) still holds are written back: a field
   * someone changed since, on any device, keeps that newer value.
   */
  undo(versionId: VersionId): boolean {
    if (this.isNewerVersion(versionId)) return false;
    const writes = this.merge.recipeWrites(versionId);
    const steps = this.historySteps(versionId, writes);
    const target = [...steps].reverse().find((s) => this.undoable(versionId, s, steps));
    if (!target) return false;
    const fields: Record<string, Json> = {};
    for (const path of this.heldFields(versionId, target, steps)) {
      fields[`recipe.${path}`] = this.valueBefore(versionId, writes, target.first, path);
    }
    this.emit([{ t: 'set', kind: 'version', id: versionId, fields }], {
      id: newId(this.now()),
      label: clipText(`Undo ${target.label}`, LIMITS.stepLabelLength),
      undoes: target.id,
    });
    return true;
  }

  /** Redoes this device's most recently undone step, for the fields its undo still holds. */
  redo(versionId: VersionId): boolean {
    if (this.isNewerVersion(versionId)) return false;
    const steps = this.historySteps(versionId, this.merge.recipeWrites(versionId));
    const target = this.redoTarget(versionId, steps);
    if (!target) return false;
    const fields: Record<string, Json> = {};
    for (const path of this.heldFields(versionId, target, steps)) fields[`recipe.${path}`] = target.fields[path] as Json;
    this.emit([{ t: 'set', kind: 'version', id: versionId, fields }], {
      id: newId(this.now()),
      label: clipText(`Redo ${target.label}`, LIMITS.stepLabelLength),
      redoes: target.id,
    });
    return true;
  }

  history(versionId: VersionId): readonly HistoryStep[] {
    const steps = this.historySteps(versionId, this.merge.recipeWrites(versionId));
    const undoTarget = [...steps].reverse().find((s) => this.undoable(versionId, s, steps));
    const redoTarget = this.redoTarget(versionId, steps);
    const chain = redoTarget ? this.redoChain(steps) : [];
    return steps.map((s) => {
      const place = chain.indexOf(s);
      return {
        id: s.id,
        label: s.label,
        hlc: s.hlc,
        active: s.active,
        own: s.device === this.deviceId,
        undoable: this.undoable(versionId, s, steps),
        nextUndo: s === undoTarget,
        nextRedo: s === redoTarget,
        ...(place >= 0 ? { redoSteps: place + 1 } : {}),
      };
    });
  }

  /**
   * The steps `redo()` can bring back, in the order it would: this device's
   * undone steps whose undo is newer than its newest edit, most recently
   * undone first. A step undone before a later edit is not among them.
   */
  private redoChain(steps: readonly StepInfo[]): StepInfo[] {
    const own = steps.filter((s) => s.device === this.deviceId);
    const newestEdit = own.reduce((newest, s) => (s.hlc > newest ? s.hlc : newest), '');
    return own
      .filter((s) => !s.active && s.lastEvent !== null && deviceOf(s.lastEvent.opId) === this.deviceId)
      .filter((s) => s.lastUndoHlc !== null && s.lastUndoHlc >= newestEdit)
      .sort((a, b) => ((a.lastUndoHlc ?? '') > (b.lastUndoHlc ?? '') ? -1 : 1));
  }

  /**
   * The step's fields nobody has changed since the step's latest write (the
   * step itself, or its last undo or redo): no other device, and no newer
   * edit here, has written them after it. This device's undos and redos,
   * and its steps undone since, do not count, so undoing several steps in
   * a row still works.
   */
  private heldFields(versionId: VersionId, step: StepInfo, steps: readonly StepInfo[]): string[] {
    const writes = this.merge.recipeWrites(versionId);
    const undoneHere = new Set(steps.filter((s) => s.device === this.deviceId && !s.active).map((s) => s.id));
    const ref = step.lastEvent ?? step.lastWrite;
    const touched = new Set<string>();
    // What the field held right after `ref`: the step's value, or the value its undo restored.
    const held = (path: string): Json =>
      step.lastEvent?.undo === true
        ? this.valueBefore(versionId, writes, step.first, path)
        : ((step.fields[path] ?? null) as Json);
    for (const w of writes) {
      if (w.hlc < ref.hlc || (w.hlc === ref.hlc && w.opId <= ref.opId)) continue;
      const ownUndoRedo =
        deviceOf(w.opId) === this.deviceId && w.step !== null && (w.step.undoes !== undefined || w.step.redoes !== undefined);
      // This device's own steps that it has undone since do not count either: their change is gone.
      if (ownUndoRedo || (w.step !== null && undoneHere.has(w.step.id))) continue;
      for (const [path, value] of Object.entries(w.fields)) {
        // A write of the value the field already held (a command that changed nothing) does not count.
        if (!sameJson(value, held(path))) touched.add(path);
      }
    }
    return Object.keys(step.fields).filter((path) => !touched.has(path));
  }

  private undoable(versionId: VersionId, step: StepInfo, steps: readonly StepInfo[]): boolean {
    return step.device === this.deviceId && step.active && this.heldFields(versionId, step, steps).length > 0;
  }

  private redoTarget(versionId: VersionId, steps: readonly StepInfo[]): StepInfo | null {
    let target: StepInfo | null = null;
    for (const s of steps) {
      if (s.device !== this.deviceId || s.active || !s.lastEvent || deviceOf(s.lastEvent.opId) !== this.deviceId) continue;
      if (!target || (s.lastUndoHlc ?? '') > (target.lastUndoHlc ?? '')) target = s;
    }
    if (!target || target.lastUndoHlc === null) return null;
    const undoneAt = target.lastUndoHlc;
    // A new edit on this device after the undo ends the redo chain, as in any editor.
    if (steps.some((s) => s.device === this.deviceId && s.hlc > undoneAt)) return null;
    return this.heldFields(versionId, target, steps).length > 0 ? target : null;
  }

  /**
   * The version's history steps: those made after its history's start
   * (`HISTORY_START_FIELD`). The writes before it stay in the log, so the
   * value a field had before a later step is still found there, but they
   * are steps no longer: not listed, not undone, not redone. A step is
   * placed by its first write, so one written in pieces is in or out whole.
   */
  private historySteps(versionId: VersionId, writes: readonly RecipeWrite[]): StepInfo[] {
    const steps = analyseHistory(writes);
    const start = this.merge.get('version', versionId)?.fields.get(HISTORY_START_FIELD)?.stamp;
    if (start === undefined) return steps;
    return steps.filter((s) => stampOf(s.first.hlc, s.first.opId) > start);
  }

  /**
   * The version's original recipe, as stored paths: what its writes outside
   * any step say (making it: an import's starting recipe, New version's
   * copy), over what the log folded away and the defaults. The pipeline is
   * the version's own, which no edit changes. Undone steps, other devices'
   * steps and the history's start play no part: this is the photo before
   * every edit. A revert's or a reset's write is a step, so not among them.
   */
  private originalPaths(versionId: VersionId, pipeline: number): Record<string, Json> {
    const paths: Record<string, Json> = { ...DEFAULT_PATHS };
    for (const [path, register] of this.merge.foldedRecipeValues(versionId)) paths[path] = register.value;
    for (const w of this.merge.recipeWrites(versionId)) if (w.step === null) Object.assign(paths, w.fields);
    paths.pipeline = pipeline;
    return paths;
  }

  private historyStartOp(versionId: VersionId, from: 'original' | 'compacted'): Op {
    return { t: 'set', kind: 'version', id: versionId, fields: { [HISTORY_START_FIELD]: { id: newId(this.now()), from } } };
  }

  /** What Reset to current values would make of the version's history (`history-compact.ts`). */
  private compactionPlan(versionId: VersionId, record: EntityRecord, current: Recipe): CompactionPlan {
    const originalPaths = this.originalPaths(versionId, current.pipeline);
    const steps = this.historySteps(versionId, this.merge.recipeWrites(versionId));
    return planCompaction({
      original: recipeFromPaths(originalPaths),
      current,
      originalPaths,
      currentPaths: { ...DEFAULT_PATHS, ...recipePathsOf(record) },
      steps: steps.map((s) => ({ id: s.id, label: s.label, active: s.active, fields: s.fields })),
    });
  }

  historyState(versionId: VersionId): HistoryState {
    const record = this.merge.get('version', versionId);
    const current = this.getView().versions.get(versionId)?.recipe;
    if (!record || !current) return { isOriginal: true, canCompact: false };
    const original = recipeFromPaths(this.originalPaths(versionId, current.pipeline));
    return { isOriginal: recipeHash(original) === recipeHash(current), canCompact: this.compactionPlan(versionId, record, current).removesAny };
  }

  revertToOriginal(versionId: VersionId): boolean {
    const record = this.merge.get('version', versionId);
    if (!this.exists('version', versionId) || !record) return false;
    this.refuseNewerVersion(versionId);
    const current = recipeFromPaths(recipePathsOf(record));
    const original = recipeFromPaths(this.originalPaths(versionId, current.pipeline));
    const hasSteps = this.historySteps(versionId, this.merge.recipeWrites(versionId)).length > 0;
    if (!hasSteps && recipeHash(original) === recipeHash(current)) return false;
    const fields = recipeFields(original);
    // Masks and spot fixes the original does not have are deleted, as a whole-recipe write does.
    for (const [path, value] of Object.entries(removedAreaValues(current, original))) fields[`recipe.${path}`] = value;
    // The recipe as a step, so its every leaf is in the log (the value a later step's undo goes back to), then the start
    // after it, which leaves that step out of the history: nothing undoes it. Listeners hear once.
    this.holdNotify += 1;
    try {
      this.emit([{ t: 'set', kind: 'version', id: versionId, fields }], this.newStep('Revert to original'));
      this.emit([this.historyStartOp(versionId, 'original')]);
    } finally {
      this.releaseNotify();
    }
    return true;
  }

  compactHistory(versionId: VersionId): boolean {
    const record = this.merge.get('version', versionId);
    if (!this.exists('version', versionId) || !record) return false;
    this.refuseNewerVersion(versionId);
    const current = recipeFromPaths(recipePathsOf(record));
    const plan = this.compactionPlan(versionId, record, current);
    if (!plan.removesAny) return false;
    const fieldsOf = (paths: Readonly<Record<string, Json>>): Record<string, Json> =>
      Object.fromEntries(Object.entries(paths).map(([path, value]) => [`recipe.${path}`, value]));
    // In one batch that listeners hear once, so nothing draws the edit half way: the paths in effect put back to the
    // original as a step (so the log holds the value each kept step's undo restores), the history's start after it,
    // which leaves that step out, then each kept step again at its current values. The edit ends as it began, and
    // "Last edited" is left as it was.
    this.holdNotify += 1;
    try {
      this.emit([{ t: 'set', kind: 'version', id: versionId, fields: fieldsOf(plan.before) }], this.newStep('Reset to current values'), false, true);
      this.emit([this.historyStartOp(versionId, 'compacted')]);
      for (const step of plan.steps) {
        this.emit([{ t: 'set', kind: 'version', id: versionId, fields: fieldsOf(step.fields) }], this.newStep(step.label), false, true);
      }
    } finally {
      this.releaseNotify();
    }
    return true;
  }

  createAlbum(albumName: string): AlbumId {
    const albumId = newId<AlbumId>(this.now());
    this.emit([{ t: 'set', kind: 'album', id: albumId, fields: { name: name(albumName), deleted: false } }]);
    return albumId;
  }

  renameAlbum(albumId: AlbumId, albumName: string): void {
    if (!this.exists('album', albumId)) return;
    this.emit([{ t: 'set', kind: 'album', id: albumId, fields: { name: name(albumName) } }]);
  }

  deleteAlbum(albumId: AlbumId): void {
    if (!this.exists('album', albumId)) return;
    this.emit([{ t: 'set', kind: 'album', id: albumId, fields: { deleted: true } }]);
  }

  setAlbumMember(albumId: AlbumId, assetId: AssetId, present: boolean, versionId: VersionId | null = null): void {
    if (versionId !== null && (assetId.includes('/') || versionId.includes('/'))) throw new LibraryError('invalid', 'Invalid album member');
    this.setAlbumMembers(albumId, [{ assetId, versionId }], present);
  }

  setAlbumMembers(albumId: AlbumId, members: readonly AlbumMember[], present: boolean): void {
    if (!this.exists('album', albumId)) return;
    const ops: Op[] = [];
    const seen = new Set<string>();
    for (const { assetId, versionId } of members) {
      if (!this.exists('asset', assetId)) continue;
      let op: Op;
      if (versionId === null) {
        op = { t: 'member', kind: 'album', id: albumId, set: 'assets', member: assetId, present };
      } else {
        // A member is `asset/version`; only a live record of a version of that photo is one.
        if (assetId.includes('/') || versionId.includes('/') || this.merge.get('version', versionId)?.fields.get('assetId')?.value !== assetId) continue;
        op = { t: 'member', kind: 'album', id: albumId, set: 'versions', member: `${assetId}/${versionId}`, present };
      }
      const key = `${op.set}\u0000${op.member}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ops.push(op);
    }
    if (ops.length === 0) return;
    this.recordLibrary(present ? 'Add to album' : 'Remove from album', ops);
  }

  setOriginalStatus(assetIds: readonly AssetId[], status: OriginalStatus): void {
    this.emit(
      assetIds.map((id): Op => ({ t: 'set', kind: 'asset', id, fields: { originalStatus: status } })),
      undefined,
      true,
    );
  }

  setAssetFacts(assetId: AssetId, facts: DocumentFacts): void {
    const kind = this.merge.get('asset', assetId)?.fields.get('kind')?.value;
    if (kind !== 'document') throw new NotADocumentError(assetId);
    const fields: Record<string, Json> = {};
    if (facts.sha256 !== undefined) fields.sha256 = facts.sha256;
    if (facts.byteSize !== undefined) fields.byteSize = facts.byteSize;
    if (facts.width !== undefined) fields.width = facts.width;
    if (facts.height !== undefined) fields.height = facts.height;
    if (facts.renderFileId !== undefined) fields.renderFileId = facts.renderFileId;
    if (Object.keys(fields).length === 0) return;
    this.emit([{ t: 'set', kind: 'asset', id: assetId, fields }]);
  }

  applyRecipeValues(versionIds: readonly VersionId[], values: Readonly<Record<string, Json>>, label: string): void {
    const clean = sanitizeRecipeValues(values);
    const fields: Record<string, Json> = {};
    for (const [path, value] of Object.entries(clean)) fields[`recipe.${path}`] = value;
    if (Object.keys(fields).length === 0) return;
    // History is per version, so each version gets its own step and undoes on its own.
    this.holdNotify += 1;
    try {
      for (const id of new Set(versionIds)) {
        // A version from a newer pipeline is left as it is, and one that is not there gets nothing; the others still get the change.
        if (!this.exists('version', id) || this.isNewerVersion(id)) continue;
        this.emit([{ t: 'set', kind: 'version', id, fields }], this.newStep(label));
      }
    } finally {
      this.releaseNotify();
    }
  }

  savePreset(presetName: string, recipe: Recipe, groups: readonly RecipeGroupId[]): PresetId {
    const id = newId<PresetId>(this.now());
    const kept = [...new Set(groups)].filter(isRecipeGroupId);
    const values = pickGroups(recipe, kept);
    if (!presetFits(values)) throw new PresetTooLargeError();
    this.emit([
      {
        t: 'set',
        kind: 'preset',
        id,
        fields: {
          name: name(presetName),
          groups: kept,
          values,
          createdAt: new Date(this.now()).toISOString(),
          deleted: false,
        },
      },
    ]);
    return id;
  }

  renamePreset(presetId: PresetId, presetName: string): void {
    // A starter is renamed and deleted like any preset; a `builtin:` ID that is no starter is nothing.
    if (presetId.startsWith(BUILT_IN_PREFIX) && !isStarterPreset(presetId)) return;
    this.emit([{ t: 'set', kind: 'preset', id: presetId, fields: { name: name(presetName) } }]);
  }

  deletePreset(presetId: PresetId): void {
    // A starter is renamed and deleted like any preset; a `builtin:` ID that is no starter is nothing.
    if (presetId.startsWith(BUILT_IN_PREFIX) && !isStarterPreset(presetId)) return;
    this.emit([{ t: 'set', kind: 'preset', id: presetId, fields: { deleted: true } }]);
  }

  saveExportPreset(presetName: string, settings: ExportSettings): ExportPresetId {
    const problem = exportSettingsProblem(settings);
    if (problem !== null) throw new LibraryError('invalid', problem);
    const id = newId<ExportPresetId>(this.now());
    const stored = JSON.parse(JSON.stringify(exportSettingsFromJson(settings))) as Json;
    this.emit([
      {
        t: 'set',
        kind: 'exportPreset',
        id,
        fields: { name: name(presetName), settings: stored, createdAt: new Date(this.now()).toISOString(), deleted: false },
      },
    ]);
    return id;
  }

  renameExportPreset(presetId: ExportPresetId, presetName: string): void {
    // A starter is renamed and deleted like any preset; a `builtin:` ID that is no starter is nothing.
    if (presetId.startsWith(BUILT_IN_PREFIX) && !isStarterExportPreset(presetId)) return;
    this.emit([{ t: 'set', kind: 'exportPreset', id: presetId, fields: { name: name(presetName) } }]);
  }

  deleteExportPreset(presetId: ExportPresetId): void {
    // A starter is renamed and deleted like any preset; a `builtin:` ID that is no starter is nothing.
    if (presetId.startsWith(BUILT_IN_PREFIX) && !isStarterExportPreset(presetId)) return;
    this.emit([{ t: 'set', kind: 'exportPreset', id: presetId, fields: { deleted: true } }]);
  }

  setSetting(key: string, value: Json): void {
    this.emit([{ t: 'set', kind: 'setting', id: key, fields: { value } }]);
  }

  whenDurable(): Promise<void> {
    return this.engine.whenDurable();
  }

  syncNow(): Promise<void> {
    return this.engine.syncNow();
  }

  getSyncStatus(): SyncStatus {
    return this.engine.getStatus();
  }

  subscribeSync(listener: () => void): () => void {
    return this.engine.subscribe(listener);
  }

  listCameraProfiles(): Promise<readonly cameraProfiles.CameraProfileRef[]> {
    return cameraProfiles.listCameraProfiles(this.adapter, this.libraryId);
  }

  addCameraProfile(bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<cameraProfiles.CameraProfileRef> {
    if (this.readonlyFlag) return Promise.reject(new LibraryReadOnlyError());
    return cameraProfiles.addCameraProfile(this.adapter, this.layout, bytes, info);
  }

  readCameraProfile(ref: cameraProfiles.CameraProfileRef): Promise<Uint8Array> {
    return cameraProfiles.readCameraProfile(this.adapter, ref);
  }

  removeCameraProfile(ref: cameraProfiles.CameraProfileRef): Promise<void> {
    if (this.readonlyFlag) return Promise.reject(new LibraryReadOnlyError());
    return cameraProfiles.removeCameraProfile(this.adapter, ref);
  }

  async close(): Promise<void> {
    try {
      await this.engine.close();
    } finally {
      this.lockHandle.release();
    }
  }

  /**
   * Whether the entity is in the library as the view shows it: an asset
   * with its file, a version with its photo, an album with its name.
   * Commands write nothing for one that is not (deleted ones count: a
   * restore needs them).
   */
  private exists(kind: 'asset' | 'version' | 'album', id: string): boolean {
    const fields = this.merge.get(kind, id)?.fields;
    if (!fields) return false;
    const key = kind === 'asset' ? 'fileId' : kind === 'version' ? 'assetId' : 'name';
    return typeof fields.get(key)?.value === 'string';
  }

  private existing(kind: 'asset' | 'version' | 'album', ids: readonly string[]): string[] {
    const out: string[] = [];
    for (const id of ids) if (this.exists(kind, id)) out.push(id);
    return out;
  }

  /** A new recipe history step, its label cut to what validation accepts. */
  private newStep(label: string): OpStep {
    return { id: newId(this.now()), label: clipText(label, LIMITS.stepLabelLength) };
  }

  /**
   * Whether the version's recipe is from a newer pipeline than this build's
   * (it is then never written). Read from the store, as the view reads it,
   * so a paste onto many photos does not rebuild the view for each one.
   */
  private isNewerVersion(versionId: VersionId): boolean {
    const recorded = this.merge.get('version', versionId)?.fields.get(PIPELINE_FIELD)?.value;
    return isNewerPipeline({ pipeline: pipelineFrom(recorded) });
  }

  private refuseNewerVersion(versionId: VersionId): void {
    if (this.isNewerVersion(versionId)) throw new NewerPipelineError();
  }

  private versionFields(assetId: AssetId, name: string, recipe: Recipe | undefined): Record<string, Json> {
    // A copy of a recipe this build read from a newer pipeline would carry that pipeline without all its settings.
    if (recipe && isNewerPipeline(recipe)) throw new NewerPipelineError();
    return {
      assetId,
      name,
      createdAt: new Date(this.now()).toISOString(),
      thumb: null,
      screen: null,
      deleted: false,
      // Leaves at their default are left out: a missing leaf reads as the default, and a new version's
      // 70-odd recipe fields would otherwise dominate the size of a large library's state.
      ...newVersionRecipeFields(recipe ?? DEFAULT_RECIPE),
    };
  }

  private valueBefore(versionId: VersionId, writes: readonly RecipeWrite[], step: RecipeWrite, path: string): Json {
    for (let i = writes.length - 1; i >= 0; i--) {
      const w = writes[i] as RecipeWrite;
      if (before(w, step) && Object.prototype.hasOwnProperty.call(w.fields, path)) return w.fields[path] as Json;
    }
    return this.merge.foldedRecipeValue(versionId, path) ?? DEFAULT_PATHS[path] ?? null;
  }

  /**
   * Applies and queues ops. `internal` writes (previews, repair marks) drop
   * values that are already there. A user's command is always written in
   * full, so it beats any older change from another device that has not
   * arrived yet; a recipe step that changes nothing here is written
   * without a history step, so it does not show in history. A `set` op
   * with more fields than `LIMITS.fieldsPerOp`, or more than
   * OP_SIZE_BUDGET of JSON, is written as several (`splitSetOp`) under the
   * same step, each with the same `editedAt`; history merges a step's
   * writes, so it undoes and redoes as one.
   */
  private emit(given: readonly Op[], step?: OpStep, internal = false, keepsEditedAt = false): readonly OpEnvelope[] {
    if (this.lostToAnotherTab) throw new LibraryLockLostError();
    if (this.readonlyFlag) throw new LibraryReadOnlyError();
    // An undo or redo is always recorded, even when it changes nothing, so the history moves on.
    const undoRedo = step !== undefined && (step.undoes !== undefined || step.redoes !== undefined);
    const ops: Op[] = [];
    let changesSomething = false;
    let editedAt: string | null = null;
    for (const op of given) {
      const cleaned = op.t === 'set' ? withoutUndefined(op) : op;
      const effective = this.withoutNoOps(cleaned);
      if (effective) changesSomething = true;
      if (internal) {
        if (effective) ops.push(...splitSetOp(effective, {}));
      } else if (effective && !keepsEditedAt && changesRecipe(effective) && this.merge.get('version', effective.id)?.fields.has('assetId')) {
        // An existing version's recipe changed (not a new version's first write): stamp when, for "Last edited".
        // Every piece of a split op carries the same stamp.
        editedAt ??= new Date(this.now()).toISOString();
        ops.push(...splitSetOp(cleaned, { editedAt }));
      } else {
        ops.push(...splitSetOp(cleaned, {}));
      }
    }
    if (ops.length === 0) return [];
    if (step && !undoRedo && !changesSomething) step = undefined;
    const envelopes: OpEnvelope[] = [];
    // Seqs are taken only once every op has passed, so a refused piece leaves no gap.
    let seq = this.nextSeq;
    for (const op of ops) {
      const env: OpEnvelope = {
        id: `${this.deviceId}:${seq}`,
        device: this.deviceId,
        seq,
        hlc: this.clock.now(),
        v: OP_SCHEMA_VERSION,
        ...(step ? { step } : {}),
        op,
      };
      // Every device validates what it reads, so anything that would be rejected there is refused here.
      const checked = validateEnvelope(env);
      if (typeof checked === 'string') throw new LibraryError('invalid', `Invalid change: ${checked}`);
      envelopes.push(env);
      seq += 1;
    }
    // Queued before anything is committed: if queueing throws, no seq is spent and nothing is applied,
    // so this tab never shows a change other devices will not get.
    this.engine.enqueue(envelopes, seq);
    this.nextSeq = seq;
    const changed = this.merge.applyOps(envelopes);
    if (this.cache.defer(changed)) this.notify();
    return envelopes;
  }

  /** The op without what would not change the local state; null when nothing is left. */
  private withoutNoOps(op: Op): Op | null {
    const record = this.merge.get(op.kind, op.id);
    if (!record) return op;
    if (op.t === 'member') {
      const current = record.sets.get(op.set)?.get(op.member);
      // A member never added counts as absent.
      return (current?.present ?? false) === op.present ? null : op;
    }
    let fields: Record<string, Json> | null = null;
    for (const [path, value] of Object.entries(op.fields)) {
      const current = record.fields.get(path);
      // A recipe leaf never written holds its default.
      const unchanged =
        current !== undefined
          ? sameJson(current.value, value)
          : op.kind === 'version' && DEFAULT_FIELD_TEXT.get(path) === JSON.stringify(value);
      if (unchanged) {
        fields ??= { ...op.fields };
        delete fields[path];
      }
    }
    if (!fields) return op;
    return Object.keys(fields).length === 0 ? null : { ...op, fields };
  }

  private notify(): void {
    if (this.holdNotify > 0) {
      this.notifyHeld = true;
      return;
    }
    notifyAll(this.listeners, 'the library');
  }

  /** Ends a `holdNotify`: listeners hear once if anything changed meanwhile. */
  private releaseNotify(): void {
    this.holdNotify -= 1;
    if (this.notifyHeld && this.holdNotify === 0) {
      this.notifyHeld = false;
      this.notify();
    }
  }
}

/** Lets the page draw and answer input before the next part of a batch. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function changesRecipe(op: Op): op is Extract<Op, { t: 'set' }> {
  return op.t === 'set' && op.kind === 'version' && Object.keys(op.fields).some((path) => path.startsWith(RECIPE_FIELD_PREFIX));
}

const RECIPE_FIELD_PREFIX = 'recipe.';

/** An op with at most this many fields, none of them an object or a long string, is not measured. */
const SMALL_OP_FIELDS = 16;
const LONG_STRING = 1000;

/**
 * A `set` op as the ops that write it: one, unless its fields (with
 * `carry`, which every piece gets) number more than `LIMITS.fieldsPerOp` or
 * take more than OP_SIZE_BUDGET as JSON. Then several ops for the same
 * entity, with disjoint fields in their own order, which `emit` writes
 * under one step. A single field larger than the budget is a piece of its
 * own (validation decides whether it may be written at all).
 */
function splitSetOp(op: Op, carry: Readonly<Record<string, Json>>): Op[] {
  if (op.t !== 'set') return [op];
  const entries = Object.entries(op.fields);
  const isSmall =
    entries.length <= SMALL_OP_FIELDS &&
    entries.every(([, v]) => (typeof v !== 'object' || v === null) && (typeof v !== 'string' || v.length <= LONG_STRING));
  if (isSmall) return [{ ...op, fields: { ...op.fields, ...carry } }];
  const carried = Object.entries(carry);
  const maxFields = LIMITS.fieldsPerOp - carried.length;
  const fieldBytes = (path: string, value: Json) => path.length + JSON.stringify(value).length + 4;
  const carryBytes = carried.reduce((sum, [path, value]) => sum + fieldBytes(path, value), 2);
  const pieces: Op[] = [];
  let fields: Record<string, Json> = {};
  let count = 0;
  let bytes = carryBytes;
  for (const [path, value] of entries) {
    const size = fieldBytes(path, value);
    if (count > 0 && (count >= maxFields || bytes + size > OP_SIZE_BUDGET)) {
      pieces.push({ ...op, fields: { ...fields, ...carry } });
      fields = {};
      count = 0;
      bytes = carryBytes;
    }
    fields[path] = value;
    count += 1;
    bytes += size;
  }
  pieces.push({ ...op, fields: { ...fields, ...carry } });
  return pieces;
}

/** Callers may leave optional values undefined; JSON would drop them, so they are dropped here too. */
function withoutUndefined(op: Extract<Op, { t: 'set' }>): Op {
  if (!Object.values(op.fields).some((v) => v === undefined)) return op;
  const fields: Record<string, Json> = {};
  for (const [k, v] of Object.entries(op.fields)) if (v !== undefined) fields[k] = v;
  return { ...op, fields };
}

function sameJson(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function normalizedKeywords(keywords: readonly string[]): string[] {
  return [...new Set(keywords.map((k) => clipText(k.trim(), TEXT_LIMITS.keyword).trim()).filter((k) => k !== ''))];
}

function loadingKey(libraryId: string): string {
  return `loading-snapshot:${libraryId}`;
}

function badKey(libraryId: string): string {
  return `bad-snapshots:${libraryId}`;
}

/**
 * The snapshots that must not be loaded again: one whose loading marker
 * is still set crashed this device (too large, or hostile) last time.
 */
async function badSnapshots(store: LocalStore, libraryId: string): Promise<Set<string>> {
  const bad = new Set<string>();
  try {
    const parsed: unknown = JSON.parse((await store.getMarker(badKey(libraryId))) ?? '[]');
    if (Array.isArray(parsed)) for (const n of parsed) if (typeof n === 'string') bad.add(n);
  } catch {
    // A damaged list only loses the memory of old crashes.
  }
  const crashed = await store.getMarker(loadingKey(libraryId));
  if (crashed !== null) {
    bad.add(crashed);
    await store.setMarker(badKey(libraryId), JSON.stringify([...bad].slice(-20)));
    await store.setMarker(loadingKey(libraryId), null);
  }
  return bad;
}

async function bootstrap(
  adapter: StorageAdapter,
  layout: LibraryLayout,
  store: LocalStore,
): Promise<{ merge: MergeStore; bookkeeping: SyncBookkeeping }> {
  const skip = await badSnapshots(store, layout.libraryId);
  const newest = await loadNewestSnapshot(adapter, layout.snapshotsId, layout.libraryId, {
    skip,
    // Set before decoding and cleared once the session is built: if decoding kills the tab, the next open skips it.
    before: (name) => store.setMarker(loadingKey(layout.libraryId), name),
  });
  for (const problem of newest.errors) console.warn('Skipped snapshot', problem);
  if (!newest.snapshot || !newest.file) return { merge: new MergeStore(), bookkeeping: EMPTY_BOOKKEEPING };
  return {
    merge: newest.snapshot.store,
    bookkeeping: { ...EMPTY_BOOKKEEPING, vector: newest.snapshot.vector, snapshot: newest.file.name },
  };
}

export const NO_WEB_LOCKS_MESSAGE =
  'This browser cannot keep two tabs from writing the library at once (it has no Web Locks). Update it to open the library.';

/** Web Locks in a browser, which refuses to open without them; outside a browser (tests, Node), none needed. */
function defaultLock(): LibraryLock {
  const nav: unknown = typeof navigator === 'undefined' ? undefined : navigator;
  const hasLocks = typeof nav === 'object' && nav !== null && 'locks' in nav && nav.locks !== undefined;
  if (hasLocks) return new WebLocksLibraryLock();
  if (typeof document !== 'undefined') throw new LibraryError('no-web-locks', NO_WEB_LOCKS_MESSAGE);
  return new NoopLibraryLock();
}

function canOpenOffline(error: unknown): boolean {
  return isStorageError(error) && (error.code === 'network' || error.code === 'rate-limited' || error.code === 'auth');
}

/**
 * Opens (creating if needed) the library in `adapter`'s storage. When storage
 * is unreachable but this device has opened the library before, it opens
 * from the device and finds the library in storage in the background.
 */
export async function openLibrary(options: OpenLibraryOptions): Promise<PhotosLibrarySession> {
  const now = options.now ?? Date.now;
  const { adapter, store } = options;
  let layout: LibraryLayout;
  let readOnly = false;
  let offlineError: unknown;
  let otherJournals: readonly FileId[] = [];
  const last = await store.lastLayout();
  const ensureOptions = { now, ...(last ? { preferLibraryId: last.libraryId, preferRootId: last.rootId } : {}) };
  try {
    const ensured = await ensureLibrary(adapter, ensureOptions);
    layout = ensured.layout;
    otherJournals = ensured.otherJournals.map((j) => j.journalId);
    readOnly = ensured.manifest.schemaVersion > LIBRARY_SCHEMA_VERSION;
  } catch (error) {
    const savedLayout = canOpenOffline(error) ? await store.lastLayout() : null;
    if (!savedLayout) throw error;
    layout = savedLayout;
    offlineError = error;
  }
  const online = offlineError === undefined;

  const lock = options.lock ?? defaultLock();
  const handle = await lock.acquire(libraryLockName(layout.libraryId), { steal: options.takeOver === true });
  if (!handle) throw new LibraryBusyError();

  let snapshotLoaded = false;
  try {
    // Claimed before loading: a write the old tab started earlier commits first (IndexedDB runs
    // overlapping read-write transactions in order), and any it starts later is refused.
    const owner = newId(now());
    await store.setMarker(ownerMarker(layout.libraryId), owner);
    const saved = await store.load(layout.libraryId);
    let deviceId: string;
    let nextSeq: number;
    let merge: MergeStore | null = null;
    let bookkeeping: SyncBookkeeping;
    let outbox: readonly OpEnvelope[] = [];
    // Set when the store does not come from the device's saved rows: the first save writes it all.
    let stateUnsaved = false;
    const fromStorage = async () => {
      const fresh = online ? await bootstrap(adapter, layout, store) : { merge: new MergeStore(), bookkeeping: EMPTY_BOOKKEEPING };
      snapshotLoaded = true;
      stateUnsaved = true;
      fresh.merge.markAllDirty();
      return fresh;
    };
    if (saved) {
      deviceId = saved.deviceId;
      outbox = saved.outbox;
      bookkeeping = saved.sync ?? EMPTY_BOOKKEEPING;
      const maxOutbox = outbox.reduce((m, op) => Math.max(m, op.seq), 0);
      nextSeq = Math.max(saved.nextSeq, maxOutbox + 1, bookkeeping.flushedSeq + 1);
      if (saved.state) {
        try {
          merge = MergeStore.fromRows(saved.state.rows, saved.state.maxHlc);
        } catch (error) {
          console.warn('Saved library state is unreadable; reloading from storage', error);
        }
      }
      if (!merge) {
        const fresh = await fromStorage();
        merge = fresh.merge;
        bookkeeping = { ...fresh.bookkeeping, flushedSeq: bookkeeping.flushedSeq };
      }
      merge.applyOps(outbox);
      if (online) await store.write(layout.libraryId, { layout, owner });
    } else {
      deviceId = newId(now());
      nextSeq = 1;
      const fresh = await fromStorage();
      merge = fresh.merge;
      bookkeeping = fresh.bookkeeping;
      // The state itself is saved by the first sync (in transactions of its own size); until then a
      // reload builds it from storage again.
      await store.write(layout.libraryId, { deviceId, nextSeq, sync: bookkeeping, layout, owner });
    }

    const clock = new HybridClock(deviceId, now);
    if (merge.maxHlc) clock.receive(merge.maxHlc);
    const mergeStore = merge;
    const libraryId = layout.libraryId;
    const ensure = async (): Promise<LibraryLayout> => {
      const ensured = await ensureLibrary(adapter, { now, preferLibraryId: libraryId, preferRootId: layout.rootId });
      if (ensured.layout.libraryId !== libraryId) {
        throw new LibraryError('other-library', 'The library in storage is not the one this device opened before.');
      }
      if (ensured.manifest.schemaVersion > LIBRARY_SCHEMA_VERSION) session.markReadOnly();
      await store.write(libraryId, { layout: ensured.layout, owner });
      session.updateLayout(ensured.layout);
      session.syncEngine.setOtherJournals(ensured.otherJournals.map((j) => j.journalId));
      return ensured.layout;
    };
    const session: Session = new Session({
      layout,
      adapter,
      deviceId,
      nextSeq,
      merge: mergeStore,
      clock,
      now,
      readOnly,
      lock: handle,
      makeEngine: (onApplied) =>
        new SyncEngine({
          adapter,
          layout,
          deviceId,
          deviceName: options.deviceName ?? 'This device',
          appVersion: options.appVersion ?? '0.0.0',
          store: mergeStore,
          local: store,
          owner,
          bookkeeping,
          outbox,
          stateUnsaved,
          now,
          stamp: () => clock.now(),
          snapshotEvery: options.snapshotEvery ?? DEFAULT_SNAPSHOT_EVERY,
          autoSync: options.autoSync ?? true,
          readOnly,
          settings: () => Object.fromEntries(session.getView().settings),
          ...(online ? {} : { ensure, initialError: offlineError }),
          otherJournals,
          ...(options.fullPullEvery !== undefined ? { fullPullEvery: options.fullPullEvery } : {}),
          ...(options.rollUpAt !== undefined ? { rollUpAt: options.rollUpAt } : {}),
          ...(options.timers ? { timers: options.timers } : {}),
          onApplied,
        }),
    });
    await store.setMarker(loadingKey(layout.libraryId), null);
    session.syncEngine.start();
    return session;
  } catch (error) {
    // The marker stands for a snapshot that killed the tab. One that loaded, followed by an error
    // (the first state write failing, say), must not be skipped next time.
    if (snapshotLoaded) await store.setMarker(loadingKey(layout.libraryId), null).catch(() => undefined);
    handle.release();
    throw error;
  }
}
