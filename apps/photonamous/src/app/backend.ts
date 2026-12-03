/**
 * The one seam between the UI and everything behind it (storage, the
 * library database, import, export). The UI starts through this
 * interface and then talks to the `LibrarySession` it returns. The real
 * implementation wraps photos-core; `fake-backend.ts` is a development
 * double. `backend-registry.ts` picks one.
 */

import type { DrivePicker } from '../import/drive-picker';
import type { Asset, AssetId, LibrarySession, PreviewRef, VersionId } from '@lopsy/photos-core/library/types';
import type { KeepOriginals, OriginalsDownload } from '@lopsy/photos-core/cache/keep-originals';
import type { PreviewRefresher } from './preview-refresh';
import type { ImportJob, ImportOptions } from '@lopsy/photos-core/import/types';
import type { InterruptedImport } from '@lopsy/photos-core/import/interrupted';
import type { SignInState } from '@lopsy/photos-core/auth/types';
import type { FileId, StorageQuota } from '@lopsy/photos-core/storage/types';
import type { RepairReport } from '@lopsy/photos-core/library/repair';
import type { NewPrintProfile, PrintProfile } from '@lopsy/photos-core/library/print-profiles';
import type { CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';
import type { ExportPreview, ExportPreviewOptions } from '../engine/export-renderer';
import type { ZipTarget } from './save-file';
import type { FileError } from '@lopsy/tracking/file-error';
import type { ExportExtras } from '../library/export-size';
import type { ExportColorSpace, ExportFormat as CoreExportFormat, ExportSettings } from '@lopsy/photos-core/export/types';

/** Where a library can live, as offered on the start screen. */
export type StorageChoice = 'google-drive' | 'browser' | 'local-folder';

export interface Connection {
  readonly session: LibrarySession;
  /** "Google Drive", or for a test library "This browser" or the folder's name and that it is a test library (`libraryLabel`). The header shows it. */
  readonly accountLabel: string;
}

/**
 * Libraries on this computer (this browser, a picked folder) are test
 * backends (review D9): only development and test builds offer them
 * (`storageEnv`), they are not built for a real library's size, and they
 * say so where they are offered and shown.
 */
export function isTestStorage(kind: StorageChoice): boolean {
  return kind !== 'google-drive';
}

/** What the header calls a library: a test library says it is one. */
export function libraryLabel(kind: StorageChoice, label: string): string {
  return isTestStorage(kind) ? `${label} (test library)` : label;
}

export interface LoadOriginalOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (loadedBytes: number, totalBytes: number | null) => void;
}

/** What the Edit view renders when edits settle. */
export interface EditPreviews {
  readonly thumb: Blob;
  readonly screen: Blob;
  readonly recipeHash: string;
}

export interface DeviceInfo {
  readonly deviceName: string;
  /** Bytes in the caches of originals and previews; null when this storage keeps none (it is on the device already). */
  readonly cacheBytes: number | null;
}

export type ExportFormat = CoreExportFormat;

/** Where an export goes: the library's Exports folder, this computer's downloads, or both. */
export type ExportDestinationChoice = 'library' | 'download' | 'both';

export interface ExportRequest {
  readonly versionIds: readonly VersionId[];
  readonly format: ExportFormat;
  /** Absent means sRGB. */
  readonly colorSpace?: ExportColorSpace;
  /** The preset the dialog started from: its metadata and naming choices carry over. */
  readonly base?: ExportSettings;
  /** 1 to 100; JPEG only. */
  readonly quality: number;
  /** 'library': the library's Exports folder; 'download': the browser's downloads; 'both': each file to both. */
  readonly destination: ExportDestinationChoice;
  /**
   * A file the person chose for a download's zip (save-file.ts): the zip is
   * written there as each photo is made, and nothing is held. Only for a
   * download of several photos as one zip.
   */
  readonly zipTarget?: ZipTarget;
  /** Size by short edge or megapixels, enlarging, PNG depth, zip or not (library/export-size.ts). */
  readonly extras?: ExportExtras;
  /** The export's name: its folder under Exports, and its zip. */
  readonly name: string;
}

export interface ExportFailure {
  readonly versionId: VersionId;
  readonly error: string;
}

export interface ExportProgress {
  readonly total: number;
  readonly done: number;
  readonly failures: readonly ExportFailure[];
  /** Photos not exported because the export was stopped: they are neither done nor failures. */
  readonly stopped: number;
  readonly finished: boolean;
  /** A finished export into the library: its folder under Exports, for Show in Drive and sharing. */
  readonly folder?: ExportFolder;
}

export interface ExportFolder {
  readonly id: FileId;
  /** Its name under Exports. */
  readonly name: string;
  /** Its page in the storage's web UI; null when the storage has none. */
  readonly webLink: string | null;
}

export interface ExportJob {
  readonly id: string;
  getProgress(): ExportProgress;
  subscribe(listener: () => void): () => void;
  cancel(): void;
  readonly finished: Promise<ExportProgress>;
}

/** The last storage used, offered again on the start screen. */
export interface ReconnectOffer {
  readonly kind: StorageChoice;
  /** The account email or folder name. */
  readonly label: string;
  /** Open it at once without a click (nothing needs the user's permission). */
  readonly automatic: boolean;
}

export interface ConnectOptions {
  /** Reopen the last storage of this kind (the saved folder, the last Google account) instead of asking afresh. */
  readonly reconnect?: boolean;
  /** Take the library over from another tab that has it open. */
  readonly takeOver?: boolean;
}

/** Something the backend says to the person (a toast in the app). */
export interface Notice {
  readonly message: string;
  /** An error; it stays longer. */
  readonly tone?: 'error';
  /** How long it stays, in ms; null until it is taken away. The app's default when absent. */
  readonly ms?: number | null;
  readonly action?: { readonly label: string; readonly run: () => void };
  /** Held until the Export dialog, which shows the result, has closed. */
  readonly afterExportDialog?: boolean;
}

/**
 * The page's side of the backend, given to it at construction so the
 * backend imports no UI (review 10.8): `backend-registry.ts` makes it
 * from the store, the toasts and the tracker.
 */
export interface BackendHost {
  /** Whether the Edit view is open: it owns the GPU, so background previews wait. */
  isEditing(): boolean;
  /** Calls `listener` when the Edit view opens or closes. */
  onEditingChange(listener: () => void): () => void;
  /** Says something; returns what takes it away. */
  notify(notice: Notice): () => void;
  /** A file the app could not handle as asked, for usage statistics. */
  fileError(error: FileError): void;
  /** Hands a file to the browser's downloads. */
  download(blob: Blob, name: string): void;
  /** Opens a page of the storage (a folder in Drive) in a new tab. */
  openLink(url: string): void;
  /** Whether this is a phone (the mobile layout): imports read one file at a time and downloads hold less. */
  isPhone(): boolean;
}

export interface PhotosBackend {
  /** The storage choices this browser and build can offer, in display order. */
  listStorageOptions(): readonly StorageChoice[];

  /** What to offer to reopen, from the last visit. */
  getReconnectOffer(): Promise<ReconnectOffer | null>;

  /**
   * Opens (or creates) the library in that storage. May show a sign-in
   * popup, a folder picker or a permission prompt, so call it from a user
   * gesture. Rejects with an Error whose message the start screen shows;
   * a cancelled picker rejects with `ConnectCancelled`.
   */
  connect(kind: StorageChoice, options?: ConnectOptions): Promise<Connection>;

  /**
   * Asks the user to sign in again (Google's window, so call it from a
   * click), then syncs. Everything waiting for sign-in carries on by itself.
   */
  reauthorize(session: LibrarySession): Promise<void>;

  /**
   * Whether the storage's sign-in needs the person (photos-core
   * `SignInState`): 'needed' while work waits for Reconnect, 'renew' when
   * the token is old and only Reconnect can renew it. Always 'ok' for
   * storage without a sign-in.
   */
  signInState(session: LibrarySession): SignInState;
  subscribeSignIn(session: LibrarySession, listener: () => void): () => void;

  /** Starts importing files into the library. Each photo appears in the view as soon as it is read. */
  startImport(files: readonly File[], session: LibrarySession, options?: Partial<ImportOptions>): ImportJob;

  /** Whether "Add from Google Drive" can be offered (Drive storage). */
  canAddFromDrive(session: LibrarySession): boolean;

  /** Whether Google's Picker can be shown in the page (a Picker key in this build). In a window of its own it always can. */
  canPickDriveInPage(session: LibrarySession): boolean;

  /**
   * Opens Google's Picker, in the page or in a window of its own
   * (`src/import/drive-picker.ts`), and imports the picked files; null
   * when nothing was picked. Call it straight from a click: the window is
   * a pop-up, which a browser allows only then. `signal` closes the
   * Picker in the page.
   */
  addFromDrive(
    session: LibrarySession,
    options: { readonly move: boolean; readonly picker: DrivePicker; readonly signal?: AbortSignal },
  ): Promise<ImportJob | null>;

  /** Checks every original against storage and marks the ones that are missing, trashed or changed. */
  checkLibrary(session: LibrarySession): Promise<RepairReport>;

  /** Adds originals found in storage that the library has no entry for (they stay where they are). */
  addOrphans(session: LibrarySession, fileIds: readonly FileId[]): ImportJob;

  /**
   * Moves originals of deleted photos (a repair's `leftovers`) to the
   * storage's trash. Files that still belong to a photo in the library are
   * left alone. Resolves with how many were moved.
   */
  trashLeftovers(session: LibrarySession, fileIds: readonly FileId[]): Promise<number>;

  /** Takes trashed originals back out of the storage's trash. */
  restoreOriginals(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void>;

  /** This device: its name and what its caches hold (null when it keeps no cache). */
  getDeviceInfo(session: LibrarySession): Promise<DeviceInfo>;

  /** Empties this device's caches of originals and previews; changes waiting to be saved are kept. */
  clearDeviceCache(session: LibrarySession): Promise<void>;

  /** Keep originals (spec 5.7); null when this storage's originals are on the device anyway. */
  getKeepOriginals(session: LibrarySession): KeepOriginals | null;

  /** Saves the choice for this device and applies it (All starts downloading). */
  setKeepOriginals(session: LibrarySession, mode: KeepOriginals): Promise<void>;

  /** The background download of every original while Keep originals is All; null otherwise. */
  getOriginalsDownload(session: LibrarySession): OriginalsDownload | null;

  /** Continues imports a reload interrupted, as one job; null when there are none. */
  resumeImports(session: LibrarySession): Promise<ImportJob | null>;

  /**
   * What a reload left of imports whose files were never staged on this
   * device: one summary, cleared once nothing is missing. Choosing the
   * same files again (startImport) imports only what is missing. Null when
   * there is none.
   */
  getInterruptedImport(session: LibrarySession): Promise<InterruptedImport | null>;

  /** Forgets the interrupted imports' summary. */
  dismissInterruptedImport(session: LibrarySession): Promise<void>;

  /** A stored preview's JPEG. */
  readPreview(session: LibrarySession, ref: PreviewRef): Promise<Blob>;

  /** The original file, from the device cache or downloaded (with progress). */
  loadOriginal(session: LibrarySession, asset: Asset, options?: LoadOriginalOptions): Promise<Blob>;

  /** Keeps the original in the device cache while it is open in Edit. Returns the release. */
  pinOriginal(session: LibrarySession, asset: Asset): () => void;

  /** Background previews for versions changed outside the Edit view; null when this backend has none. */
  getPreviewRefresh(session: LibrarySession): PreviewRefresher | null;

  /** Stores the Edit view's rendered previews as the version's thumb and screen, replacing the old ones. */
  storeEditPreviews(session: LibrarySession, versionId: VersionId, previews: EditPreviews): Promise<void>;

  /** Keeps a printer profile in the library (`Library data/print profiles/`), for the print preview. */
  addPrintProfile(session: LibrarySession, profile: NewPrintProfile): Promise<PrintProfile>;

  /** A kept printer profile's file. */
  readPrintProfile(session: LibrarySession, profile: PrintProfile): Promise<Blob>;

  /** Forgets a printer profile and moves its file to the storage's trash. */
  removePrintProfile(session: LibrarySession, profile: PrintProfile): Promise<void>;

  /** The camera profiles the user added to the library (`Library data/Camera profiles/`), read from storage. */
  listCameraProfiles(session: LibrarySession): Promise<readonly CameraProfileRef[]>;

  /** A kept camera profile's file. */
  readCameraProfile(session: LibrarySession, ref: CameraProfileRef): Promise<Uint8Array>;

  /** Keeps a camera profile file the engine has read in the library; the one already there for the same file. */
  addCameraProfile(session: LibrarySession, bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<CameraProfileRef>;

  /** Takes a camera profile out of the library: its file goes to the storage's trash. */
  removeCameraProfile(session: LibrarySession, ref: CameraProfileRef): Promise<void>;

  /** Tombstones the assets and moves their original files to the storage's trash. */
  trashAssets(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void>;

  /** Undoes trashAssets: the photos and their files come back. */
  untrashAssets(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void>;

  /** Renders and writes the versions. */
  exportVersions(session: LibrarySession, request: ExportRequest): ExportJob;
  /**
   * What an export of `versionId` with `settings` would look like, for the
   * Export dialog: the photo in its frame, drawn by the engine as the
   * export draws it, its long edge at most `maxLongEdge`
   * (engine/export-renderer.ts `renderExportPreview`). `options` asks for
   * the 100 % view or the gamut warning.
   */
  renderExportPreview(
    session: LibrarySession,
    versionId: VersionId,
    settings: ExportSettings,
    maxLongEdge: number,
    signal: AbortSignal,
    options?: ExportPreviewOptions,
  ): Promise<ExportPreview>;

  /** Storage used and available (session.adapter.getQuota()). */
  getQuota(session: LibrarySession): Promise<StorageQuota>;

  /**
   * Closes the library and everything opened for it (its jobs, renderer,
   * background work and device stores, and what `closeWith` was given),
   * and forgets the sign-in on this device.
   */
  disconnect(session: LibrarySession): Promise<void>;

  /** Closes `resource` with the library (at once if it is closed already): something that must not outlive it, such as a Lopsy handoff. */
  closeWith(session: LibrarySession, resource: { close(): void }): void;
}

/** The user closed the picker or popup; the start screen just stays. */
export class ConnectCancelled extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'ConnectCancelled';
  }
}

/** What decides the storage a build offers. */
export interface StorageEnv {
  /** `VITE_GOOGLE_CLIENT_ID`; without it there is no Google sign-in. */
  readonly googleClientId: string | undefined;
  /** Whether libraries kept on this computer (this browser, a picked folder) are offered. */
  readonly localLibraries: boolean;
}

/**
 * This build's storage settings. Libraries on this computer are for
 * development and tests: storage the browser may clear is too easily lost
 * for a photo library, so a production build offers cloud storage only,
 * unless it was built with `VITE_LOCAL_LIBRARIES=true` (the site tests are).
 */
export function storageEnv(): StorageEnv {
  return {
    googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID,
    localLibraries: import.meta.env.DEV || import.meta.env.VITE_LOCAL_LIBRARIES === 'true',
  };
}

/** Choices this build offers and the browser can support, before any backend is asked. */
export function browserStorageChoices(env: StorageEnv): StorageChoice[] {
  const choices: StorageChoice[] = [];
  if (env.googleClientId) choices.push('google-drive');
  if (!env.localLibraries) return choices;
  if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
    choices.push('browser');
  }
  if (typeof window !== 'undefined' && 'showDirectoryPicker' in window) choices.push('local-folder');
  return choices;
}
