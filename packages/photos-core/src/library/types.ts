/**
 * The library's data model and the API the UI uses. The design is in
 * docs/photonamous-spec.md, 6.6 and 7.
 *
 * Storage model: every entity (asset, version, album, setting) is a bag of
 * last-writer-wins fields plus last-writer-wins set memberships. Every
 * change is an `Op`, stamped with a hybrid logical clock and appended to
 * this device's journal. Merging is order-independent: the same ops in any
 * order give the same state. The typed views below (`Asset`, `Version`,
 * `Album`) are read from those fields.
 */

import type { FileId, StorageAdapter } from '../storage/types';
import type { Id } from '../core/id';
import type { Problem } from '../core/problem';
import type { ExportSettings } from '../export/settings';
import type { Recipe, RecipeGroupId, RecipeValues } from './recipe';
import type { CameraProfileRef } from './camera-profiles';
import type { ImageFormat } from './formats';

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** Ids (core/id.ts): made only by `newId` and `readId`. */
export type AssetId = Id<'asset'>;
export type VersionId = Id<'version'>;
export type AlbumId = Id<'album'>;

export type EntityKind = 'asset' | 'version' | 'album' | 'setting' | 'preset' | 'exportPreset';

export type PresetId = Id<'preset'>;
export type ExportPresetId = Id<'export-preset'>;

/** An edit preset (spec 5.4): the values of some recipe groups, applied with `applyRecipeValues`. */
export interface Preset {
  readonly id: PresetId;
  readonly name: string;
  readonly groups: readonly RecipeGroupId[];
  /** Recipe values by dotted path, as `pickGroups` gives them. */
  readonly values: Readonly<Record<string, Json>>;
  readonly createdAt: string;
  readonly deleted: boolean;
  /** One of the presets every library starts with (`BUILT_IN_PRESETS`): its values come from code. */
  readonly builtIn?: boolean;
}

/** Saved export settings (spec 5.5). */
export interface ExportPreset {
  readonly id: ExportPresetId;
  readonly name: string;
  readonly settings: ExportSettings;
  readonly createdAt: string;
  readonly deleted: boolean;
  readonly builtIn?: boolean;
}

/** One change. Fields are dotted paths into the entity (`recipe.tone.exposure`). */
export type Op =
  | {
      /** Sets fields, each last-writer-wins by the envelope's HLC. */
      readonly t: 'set';
      readonly kind: EntityKind;
      readonly id: string;
      readonly fields: Readonly<Record<string, Json>>;
    }
  | {
      /** Adds or removes one member of a set field, last-writer-wins per member. */
      readonly t: 'member';
      readonly kind: EntityKind;
      readonly id: string;
      readonly set: string;
      readonly member: string;
      readonly present: boolean;
    };

export interface OpStep {
  readonly id: string;
  readonly label: string;
  /** Set on an undo: the ID of the step it reverts. */
  readonly undoes?: string;
  /** Set on a redo: the ID of the step it re-applies. */
  readonly redoes?: string;
}

export interface OpEnvelope {
  /** `${device}:${seq}`, unique across the library. */
  readonly id: string;
  readonly device: string;
  /** Counts up from 1 per device, with no gaps. */
  readonly seq: number;
  /** Hybrid logical clock stamp; compares as a string (hlc.ts). */
  readonly hlc: string;
  /** Schema version of the op. */
  readonly v: number;
  /** Groups ops into one history step (one slider release, one paste). */
  readonly step?: OpStep;
  readonly op: Op;
}

export type Rating = 0 | 1 | 2 | 3 | 4 | 5;
/** The colour labels, in the order lists show them: the one definition every label list derives from. */
export const COLOR_LABELS = ['red', 'yellow', 'green', 'blue', 'purple'] as const;
export type ColorLabel = (typeof COLOR_LABELS)[number];
/** The formats are defined once, in formats.ts. */
export type { ImageFormat };

export interface CameraInfo {
  readonly make: string;
  readonly model: string;
}

export interface ExposureInfo {
  readonly iso: number | null;
  /** As written for people: '1/250', '2.5'. */
  readonly shutter: string | null;
  readonly aperture: number | null;
  /** Millimetres. */
  readonly focalLength: number | null;
}

export interface GpsInfo {
  readonly lat: number;
  readonly lon: number;
  readonly alt: number | null;
}

export interface PreviewRef {
  readonly fileId: FileId;
  /** The recipe the preview was rendered from (recipe.ts `recipeHash`). */
  readonly recipeHash: string;
  /**
   * The rendering pipeline that made it (recipe.ts `PIPELINE_VERSION`). A
   * reference stored before previews recorded it reads as 1.
   */
  readonly pipeline: number;
  readonly width: number;
  readonly height: number;
}

/** A version's two preview sizes, as `setPreviews` takes them: either or both. */
export type PreviewRefs = Partial<Readonly<Record<'thumb' | 'screen', PreviewRef>>>;

/** Facts about the file, fixed at import, that every kind of asset has. */
interface FileFacts {
  /** The original's file in storage. */
  readonly fileId: FileId;
  readonly sha256: string;
  readonly fileName: string;
  readonly byteSize: number;
  readonly format: ImageFormat;
  readonly mimeType: string;
  /** Capture time as the camera wrote it, e.g. '2026-11-14T16:02:11' (+ offset when known). */
  readonly capturedAt: string | null;
  /** ISO 8601. */
  readonly importedAt: string;
  readonly importId: string;
  /** Oriented size, when known. */
  readonly width: number | null;
  readonly height: number | null;
  /** EXIF orientation, 1 to 8. */
  readonly orientation: number;
  readonly camera: CameraInfo | null;
  readonly lens: string | null;
  readonly exposure: ExposureInfo | null;
  readonly gps: GpsInfo | null;
  /** The other half of a RAW+JPEG pair. */
  readonly pairedWith: AssetId | null;
}

/** A photo as imported: it has no source and no render. */
export interface OriginalFacts extends FileFacts {
  readonly kind: 'original';
  readonly source: null;
  readonly renderFileId: null;
}

/** A Lopsy document saved into the library. */
export interface DocumentAssetFacts extends FileFacts {
  readonly kind: 'document';
  /** The photo and edit it was made from; null for a save that came with none. */
  readonly source: { readonly assetId: AssetId; readonly versionId: VersionId; readonly recipeHash: string } | null;
  /** The flattened render of the `.lopsy`, once there is one. */
  readonly renderFileId: FileId | null;
}

/** Facts about the file, fixed at import; what an asset can hold depends on its kind. */
export type AssetFacts = OriginalFacts | DocumentAssetFacts;

/** What the user sets on a photo. */
export interface AssetMarks {
  readonly rating: Rating;
  readonly label: ColorLabel | null;
  readonly setAside: boolean;
  readonly title: string;
  readonly caption: string;
}

export type Asset = AssetFacts & AssetMarks & AssetState;

/** What the library keeps about an asset besides its facts and marks. */
export interface AssetState {
  readonly id: AssetId;
  readonly keywords: readonly string[];
  /** The version the grid shows. Created with the asset. */
  readonly primaryVersionId: VersionId;
  readonly deleted: boolean;
  /**
   * What the last repair found in storage for the original: absent or
   * 'ok' when it is there and matches. Set by `repairLibrary` (repair.ts).
   */
  readonly originalStatus?: OriginalStatus;
}

/** 'missing': deleted from storage; 'trashed': in the storage's trash; 'changed': its checksum differs. */
export type OriginalStatus = 'ok' | 'missing' | 'trashed' | 'changed';

export interface Version {
  readonly id: VersionId;
  readonly assetId: AssetId;
  readonly name: string;
  readonly recipe: Recipe;
  readonly createdAt: string;
  /**
   * When its recipe last changed (an edit, a paste, a preset, an undo or
   * redo), on whichever device; absent while it has never been edited.
   * An ordinary last-writer-wins field.
   */
  readonly editedAt?: string;
  /** 512 px, for the grid. */
  readonly thumb: PreviewRef | null;
  /** 2048 px, for Single view and Compare. */
  readonly screen: PreviewRef | null;
  readonly deleted: boolean;
}

/** One entry of an album (spec 7): a whole photo (`versionId` null, it shows its primary version) or one version of it. */
export interface AlbumMember {
  readonly assetId: AssetId;
  readonly versionId: VersionId | null;
}

export interface Album {
  readonly id: AlbumId;
  readonly name: string;
  /** Whole-photo members only, sorted. */
  readonly assetIds: readonly AssetId[];
  /** Every member: whole photos first (as `assetIds`), then single versions, sorted. */
  readonly members: readonly AlbumMember[];
  readonly deleted: boolean;
}

/** Library undo and redo, as the UI shows them. Per session: it starts empty on every load. */
export interface LibraryHistory {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** The label of the step Undo would undo ('Rating', 'Delete', …), or null. */
  readonly undoLabel: string | null;
  readonly redoLabel: string | null;
}

/** The merged state, as the UI reads it. A new object only when something changed. */
export interface LibraryView {
  readonly assets: ReadonlyMap<AssetId, Asset>;
  readonly versions: ReadonlyMap<VersionId, Version>;
  readonly albums: ReadonlyMap<AlbumId, Album>;
  /** Synced settings, by key. */
  readonly settings: ReadonlyMap<string, Json>;
  /**
   * The edit presets the library has records for, deleted ones included:
   * the user's own, and the starters they renamed or deleted. The whole
   * list, starters included, is `allPresets` in presets.ts.
   */
  readonly presets: ReadonlyMap<PresetId, Preset>;
  readonly exportPresets: ReadonlyMap<ExportPresetId, ExportPreset>;
}

/** Folder IDs of a library (spec 6.5, Layout). */
export interface LibraryLayout {
  readonly libraryId: string;
  /** `Photonamous/` */
  readonly rootId: FileId;
  readonly originalsId: FileId;
  readonly documentsId: FileId;
  readonly exportsId: FileId;
  /** `Library data/` */
  readonly dataId: FileId;
  /** `Library data/journal/` (one subfolder per device under it). */
  readonly journalId: FileId;
  readonly snapshotsId: FileId;
  readonly previewsId: FileId;
  readonly devicesId: FileId;
}

export interface SyncStatus {
  /**
   * idle: up to date; syncing: talking to storage; offline: storage
   * unreachable, retrying; paused: needs the user (sign in again);
   * error: a failure that needs attention (see `error`).
   */
  readonly state: 'idle' | 'syncing' | 'offline' | 'paused' | 'error';
  /** Local ops not yet written to storage. */
  readonly pendingOps: number;
  readonly lastSyncedAt: string | null;
  /** Why saving stopped or waits: by code, with the sentence to show. Null when nothing is wrong. */
  readonly error: SyncError | null;
  /**
   * Whether every change made here is saved on this device, so it
   * survives the tab closing (false while a write is under way, and while
   * device writes fail). Absent where nothing is kept on the device.
   */
  readonly savedOnDevice?: boolean;
  /**
   * What sync could not read or do, in words, oldest first: journal files
   * no device can read, bad lines, a refused change feed, failed roll-ups.
   */
  readonly problems?: readonly SyncProblem[];
}

export type SyncErrorCode =
  /** The storage is full: nothing is retried until the person frees space. */
  | 'storage-full'
  /** The storage refused the sign-in: it needs the person. */
  | 'sign-in'
  /** The storage cannot be reached (offline, rate limited): retried. */
  | 'offline'
  /** Another tab took the library over: this one stops for good. */
  | 'lock-lost'
  /** Another device uses a newer version of the app. */
  | 'newer-app'
  /** Changes could not be saved on this device. */
  | 'device-write'
  /** Any other failure, in the storage's or the library's words. */
  | 'failed';

export type SyncError = Problem<SyncErrorCode>;

export type SyncProblemCode =
  /** A journal file from another device that no device can read. */
  | 'unreadable-changes'
  /** A line of a journal file that could not be read. */
  | 'bad-line'
  /** The storage's change feed was refused; folders are listed instead. */
  | 'change-feed'
  /** The library is too large for a snapshot. */
  | 'snapshot-too-large'
  /** Rolling up old journal files failed or was skipped. */
  | 'roll-up'
  /** A device's clock is more than a day ahead. */
  | 'clock-ahead';

export type SyncProblem = Problem<SyncProblemCode>;

export interface HistoryStep {
  readonly id: string;
  readonly label: string;
  readonly hlc: string;
  /** False once undone (and not redone). */
  readonly active: boolean;
  /** Made on this device. Undo and redo act only on this device's steps. */
  readonly own?: boolean;
  /**
   * This device's active step with at least one field nobody has changed
   * since; undoing it restores only those fields.
   */
  readonly undoable?: boolean;
  /** The step `undo()` would undo now. */
  readonly nextUndo?: boolean;
  /** The step `redo()` would redo now. */
  readonly nextRedo?: boolean;
  /**
   * How many `redo()` calls bring this undone step back: 1 for the step
   * `redo()` would redo now. Absent on an active step, and on an undone
   * one redo cannot reach (an edit made since its undo ended its chain).
   */
  readonly redoSteps?: number;
}

/**
 * What the History menu's two actions would do to a version: whether its
 * recipe is its original, and whether its history has steps that are not
 * in effect now.
 */
export interface HistoryState {
  /** The recipe is the version's original, so Revert to original would only clear the history. */
  readonly isOriginal: boolean;
  /** Reset to current values would remove a step (one undone, superseded or put back). */
  readonly canCompact: boolean;
}

/** A new asset: its facts plus optional starting marks. */
export type NewAsset = AssetFacts & NewAssetExtras;

export interface NewAssetExtras {
  readonly id?: AssetId;
  readonly marks?: Partial<AssetMarks>;
  readonly keywords?: readonly string[];
  /** The primary version's starting recipe (a preset applied at import). */
  readonly recipe?: Recipe;
}

/** How `LibrarySession.batch` runs. */
export interface BatchOptions {
  /** Items per part; one part runs per task (default `OPS_PER_WRITE`). */
  readonly size?: number;
  /** Every library command in the batch is one undo step with this label; without it, each command is its own. */
  readonly label?: string;
  /** Called after each part with how many items are done. */
  readonly onProgress?: (done: number, total: number) => void;
}

/** The file facts a re-saved document can change. */
export type DocumentFacts = Partial<Pick<DocumentAssetFacts, 'sha256' | 'byteSize' | 'width' | 'height' | 'renderFileId'>>;

export interface LibrarySession {
  readonly libraryId: string;
  readonly deviceId: string;
  readonly layout: LibraryLayout;
  readonly adapter: StorageAdapter;
  /** True when the library was made by a newer app: it can be looked at, not changed. */
  readonly readOnly: boolean;
  /** True once another tab took the library over: commands then throw. */
  readonly lostToAnotherTab: boolean;

  /** Current merged state. Stable identity until something changes (fits useSyncExternalStore). */
  getView(): LibraryView;
  /** Called after any change, local or merged from another device. */
  subscribe(listener: () => void): () => void;

  /** Each command applies locally at once and is queued for sync. */
  addAsset(asset: NewAsset): { readonly assetId: AssetId; readonly versionId: VersionId };
  setMarks(assetIds: readonly AssetId[], marks: Partial<AssetMarks>): void;
  setKeyword(assetIds: readonly AssetId[], keyword: string, present: boolean): void;
  /** Tombstones the assets. Trashing their files is the caller's job. */
  deleteAssets(assetIds: readonly AssetId[]): void;
  restoreAssets(assetIds: readonly AssetId[]): void;

  createVersion(assetId: AssetId, name: string, recipe?: Recipe): VersionId;
  renameVersion(versionId: VersionId, name: string): void;
  deleteVersion(versionId: VersionId): void;
  /**
   * Makes the version the one the photo shows. Throws when the version is
   * not a live version of that photo.
   */
  setPrimaryVersion(assetId: AssetId, versionId: VersionId): void;
  /** Sets recipe values by dotted path ('tone.exposure') as one history step. */
  editRecipe(versionId: VersionId, changes: RecipeValues, label: string): void;
  /** Replaces the whole recipe (paste, reset, preset) as one history step. */
  setRecipe(versionId: VersionId, recipe: Recipe, label: string): void;
  /**
   * Records a version's rendered previews, either size or both, as one op.
   * A render of an older edit than the version's, or by an older pipeline
   * than its recipe's, is not kept.
   */
  setPreviews(versionId: VersionId, previews: PreviewRefs): void;

  /** Undo or redo the version's latest recipe step. False when there is none. */
  undo(versionId: VersionId): boolean;
  redo(versionId: VersionId): boolean;
  history(versionId: VersionId): readonly HistoryStep[];
  /**
   * Undoes or redoes the version's steps until it stands at `stepId` (null:
   * the original), as the History panel's click does; listeners hear once.
   * False when nothing moved.
   */
  goTo(versionId: VersionId, stepId: string | null): boolean;
  /** Where the version's history starts, and whether its recipe is its original. */
  historyState(versionId: VersionId): HistoryState;
  /**
   * Puts back the version's original recipe (as it was made: imported, or
   * copied by New version), every device's edits since left out, and
   * starts its history there: nothing to undo or redo, on any device.
   * Cannot be undone. False when there was nothing to change.
   */
  revertToOriginal(versionId: VersionId): boolean;
  /**
   * Reset to current values: the recipe stays exactly as it is, and the
   * history keeps only the steps in effect now, each with only what it set
   * that is in effect (`history-compact.ts`); undone, superseded and
   * put-back steps go, on every device. Undoing the kept steps walks back
   * to the original. Cannot be undone. False when no step would go.
   */
  compactHistory(versionId: VersionId): boolean;

  createAlbum(name: string): AlbumId;
  renameAlbum(albumId: AlbumId, name: string): void;
  deleteAlbum(albumId: AlbumId): void;
  /**
   * Adds or removes a member. With `versionId`, the member is that one
   * version of the photo; without it (or null), the whole photo. The two
   * are separate memberships: removing one leaves the other.
   */
  setAlbumMember(albumId: AlbumId, assetId: AssetId, present: boolean, versionId?: VersionId | null): void;
  /** Adds or removes many members as one command and one undo step; members that do not exist are left out. */
  setAlbumMembers(albumId: AlbumId, members: readonly AlbumMember[], present: boolean): void;

  setSetting(key: string, value: Json): void;

  /**
   * Updates a document's file facts after it was saved again in place
   * (spec 6.12). Documents only: an original's facts never change, and the
   * originals cache keys on its sha256. Throws for anything else.
   */
  setAssetFacts(assetId: AssetId, facts: DocumentFacts): void;

  /**
   * Sets recipe values on each version as its own history step labelled
   * `label` (Paste edits, a preset, Sync). Paths outside the recipe are
   * dropped and values clamped as `recipeFromPaths` reads them.
   */
  applyRecipeValues(versionIds: readonly VersionId[], values: Readonly<Record<string, Json>>, label: string): void;

  /** Saves the recipe's values for `groups` as a preset. Throws `PresetTooLargeError` when they do not fit in one (`presetFits`). */
  savePreset(name: string, recipe: Recipe, groups: readonly RecipeGroupId[]): PresetId;
  renamePreset(presetId: PresetId, name: string): void;
  deletePreset(presetId: PresetId): void;

  saveExportPreset(name: string, settings: ExportSettings): ExportPresetId;
  renameExportPreset(presetId: ExportPresetId, name: string): void;
  deleteExportPreset(presetId: ExportPresetId): void;

  /**
   * Undoes this session's latest library step (marks, keywords, album
   * membership, delete and restore, version create/rename/delete, the
   * shown version) by writing the earlier values as new ops; returns its
   * label, or null when there is nothing to undo. A field changed since
   * by another device, or by anything outside library history on this
   * one, is left as it is; a step with nothing left to undo is dropped
   * and the one before it is undone instead.
   */
  undoLibrary(): string | null;
  /** Redoes the latest undone library step, with the same rule; null when there is none. */
  redoLibrary(): string | null;
  /** What Undo and Redo would do now. Changes notify `subscribe` listeners. */
  libraryHistory(): LibraryHistory;
  /** Runs `fn` with every library command in it recorded as one step named `label` (e.g. make shown, then delete). */
  libraryStep<T>(label: string, fn: () => T): T;
  /** Runs `fn` without recording its library commands (an import applying sidecar marks). */
  withoutLibraryHistory<T>(fn: () => T): T;
  /**
   * Runs `run` over `items` in parts, one task each, so a command over
   * thousands of photos keeps the page answering; listeners hear once, at
   * the end. A refused part rejects, and the parts before it stay (as one
   * undo step with `label`).
   */
  batch<T>(items: readonly T[], run: (part: readonly T[]) => void, options?: BatchOptions): Promise<void>;

  /**
   * Resolves once every command made so far is saved on this device, so it
   * survives the tab closing; rejects if that save failed. Await it before
   * an action that cannot be taken back, such as trashing files or
   * deleting a staged import.
   */
  whenDurable(): Promise<void>;
  /** Writes queued ops and reads other devices' now. */
  syncNow(): Promise<void>;
  getSyncStatus(): SyncStatus;
  subscribeSync(listener: () => void): () => void;

  /**
   * Camera profiles the user added (`camera-profiles.ts`): files in the
   * library, read from storage each call. A recipe names one by its id.
   */
  listCameraProfiles(): Promise<readonly CameraProfileRef[]>;
  /** Stores a profile file the engine has read; the one already there for the same file. */
  addCameraProfile(bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<CameraProfileRef>;
  readCameraProfile(ref: CameraProfileRef): Promise<Uint8Array>;
  /** Moves the profile's file to the storage's trash. */
  removeCameraProfile(ref: CameraProfileRef): Promise<void>;

  /** Flushes what it can, stops timers. */
  close(): Promise<void>;
}
