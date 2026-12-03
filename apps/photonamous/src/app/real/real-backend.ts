/**
 * The PhotosBackend on photos-core: the storage adapters, openLibrary, the
 * importer and the export job.
 */

import type { Asset, AssetId, LibrarySession, PreviewRef, VersionId } from '@lopsy/photos-core/library/types';
import type { ImportJob, ImportOptions } from '@lopsy/photos-core/import/types';
import type { FileId, StorageAdapter, StorageQuota } from '@lopsy/photos-core/storage/types';
import { isHdrFormat, type ExportProgress as CoreProgress, type ExportResult, type ExportSettings } from '@lopsy/photos-core/export/types';
import { openLibrary } from '@lopsy/photos-core/library/session';
import { IndexedDbLocalStore } from '@lopsy/photos-core/library/local-store';
import { openBrowserStorage, openPickedFolder } from '@lopsy/photos-core/storage/local-folder-adapter';
import { GoogleDriveAdapter } from '@lopsy/photos-core/storage/google-drive/drive-adapter';
import { IndexedDbUploadSessionStore } from '@lopsy/photos-core/storage/google-drive/upload-sessions';
import { AccountMismatchError, fetchDriveAccountId, GoogleTokenSource } from '@lopsy/photos-core/auth/google-token-source';
import { afterDialog } from '../after-dialog';
import { renewOnClicks } from './gesture-refresh';
import { isStorageError } from '@lopsy/photos-core/storage/errors';
import { withSignIn } from '@lopsy/photos-core/auth/sign-in-wait';
import type { SignInState } from '@lopsy/photos-core/auth/types';
import { resumeImports, startImport } from '@lopsy/photos-core/import/importer';
import { OpfsStagingStore, type StagingStore } from '@lopsy/photos-core/import/staging';
import { IndexedDbImportQueueStore, type ImportQueueStore } from '@lopsy/photos-core/import/queue-store';
import { dismissInterruptedImports, readInterruptedImports, type InterruptedImport } from '@lopsy/photos-core/import/interrupted';
import { openAccountCaches, type AccountCaches } from '@lopsy/photos-core/cache/account-caches';
import { LibraryBusyError } from '@lopsy/photos-core/library/lock';
import type { PhotosLibrarySession } from '@lopsy/photos-core/library/session';
import { repairLibrary, type RepairReport } from '@lopsy/photos-core/library/repair';
import { trashLeftoverOriginals } from './trash-assets';
import { startImportFromStorage } from '@lopsy/photos-core/import/from-storage';
import { pickDriveFiles } from '@lopsy/photos-core/storage/google-drive/picker';
import { pickDriveFilesInWindow } from '@lopsy/photos-core/storage/google-drive/picker-window';
import type { DrivePicker } from '../../import/drive-picker';
import { drivePickRedirectUri } from './drive-pick-return';
import { budgetFor, OriginalsDownload, type KeepOriginals } from '@lopsy/photos-core/cache/keep-originals';
import { PREVIEWS_DEFAULT_BUDGET } from '@lopsy/photos-core/cache/preview-cache';
import { IMPORTABLE_MIME_TYPES } from '@lopsy/photos-core/import/detect-format';
import { createBrowserPreviewRenderer } from '@lopsy/photos-core/import/browser-preview-renderer';
import { startExport } from '@lopsy/photos-core/export/exporter';
import {
  browserStorageChoices,
  libraryLabel,
  storageEnv,
  ConnectCancelled,
  type Connection,
  type ConnectOptions,
  type DeviceInfo,
  type EditPreviews,
  type LoadOriginalOptions,
  type ExportJob,
  type ExportProgress,
  type ExportRequest,
  type PhotosBackend,
  type ReconnectOffer,
  type StorageChoice,
} from '../backend';
import { getExportRenderer, setExportRendererFactory } from '../export-renderer-registry';
import { createEngineExportRenderer, type EngineRenderer, type ExportPreview, type ExportPreviewOptions } from '../../engine/export-renderer';
import { cachedRecipeHash, PreviewRefresher } from '../preview-refresh';
import { isTransientStorageError, PreviewUploads } from './preview-uploads';
import { useUi } from '../store';
import {
  DRIVE_LABEL,
  describeDevice,
  libraryStoreName,
  loadLastConnection,
  reconnectOffer,
  saveLastConnection,
  uploadSessionStoreName,
} from './connection-memory';
import { ensureReadWrite, loadFolderHandle, pickFolder, saveFolderHandle } from './folder-handle-store';
import { CANCELLED, filesToDownload, fromCoreProgress, toExportDestination, toExportSelection, toExportSettings } from './export-mapping';
import { getPreviewSource, setPreviewSource } from './preview-source';
import { storeEditPreviews } from './edit-previews';
import { addPrintProfile, readPrintProfile, removePrintProfile, type NewPrintProfile, type PrintProfile } from '@lopsy/photos-core/library/print-profiles';
import type { CameraProfileRef } from '@lopsy/photos-core/library/camera-profiles';
import { guardSession, unguarded, writeRefusal } from '../guard-session';
import { flagSignInWait, signInAdapter, withStorage } from './sign-in-adapter';
import { EditedHere, recordEdits } from './edited-here';
import { fileMovesMessage, trashAssets, untrashAssets } from './trash-assets';
import { FileMoves, IndexedDbFileMoveStore, MemoryFileMoveStore, type FileMoveStore, type FileMovesProgress } from './file-moves';
import { dismissToast, showErrorToast, showToast } from '../toasts';
import { downloadBlob } from '../download';
import { loadKeepOriginals, saveKeepOriginals } from '../device-settings';
import { developSource } from '../../library/develop-source';
import { reducedExportFileError } from '../file-error-events';
import { track } from '../track';

/** What a session needs beyond the LibrarySession itself. */
interface SessionExtras {
  readonly kind: StorageChoice;
  /** The unguarded session, for repair (setOriginalStatus). */
  readonly raw: PhotosLibrarySession;
  /** Drive's ID for the Google account, the folder name or 'opfs'; and what the storage is called. */
  readonly owner: string;
  readonly label: string;
  readonly tokenSource: GoogleTokenSource | null;
  /** Stops offering clicks to the token source (`renewOnClicks`); null where there is no token. */
  readonly stopRenewing: (() => void) | null;
  /** Device caches; null for the browser's own storage, whose files are already on the device. */
  readonly caches: AccountCaches | null;
  readonly staging: StagingStore | null;
  readonly queue: ImportQueueStore | null;
  /** Files on their way into the storage's trash or out of it (file-moves.ts). */
  readonly moves: FileMoves;
  /** Rendered previews waiting for storage to answer (preview-uploads.ts). */
  readonly uploads: PreviewUploads;
  /** Stops retrying the waiting uploads when the network comes back. */
  readonly stopOnline: () => void;
  /** Versions this page changed the recipe of lately: the background previews take them first, and leave others' to them. */
  readonly editedHere: EditedHere;
}

/**
 * The device-cache folder for a storage: Drive's ID for the account; for a
 * picked folder, the folder's own identity (its storage root id), so two
 * folders (or a copy of one, whose file ids repeat) never share cached
 * previews. Null for the browser's own storage, which needs no cache.
 */
export function cacheAccountId(kind: StorageChoice, owner: string, rootId: string | null = null): string | null {
  if (kind === 'browser') return null;
  if (kind === 'local-folder') {
    if (rootId === null) return null;
    const id = `local-${rootId.replace(/[^A-Za-z0-9_-]/g, '_')}`;
    return id.slice(0, 128);
  }
  return /^[A-Za-z0-9_-]{1,128}$/.test(owner) ? owner : null;
}

/** Whether the library's sign-in can see a file that was just picked. A new grant can take a moment to show, so it looks twice. */
async function canSee(adapter: StorageAdapter, id: FileId): Promise<boolean> {
  if (await adapter.getFile(id)) return true;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  return (await adapter.getFile(id)) !== null;
}

/** Refuses a token for a different Google account than the library's. The app knows the accounts only by Drive's ID, so it cannot name them. */
export function checkSameAccount(expectedId: string, actualId: string): void {
  if (expectedId !== actualId) {
    throw new Error('You signed in with a different Google account than the one this library is in. Sign in with that account to keep saving.');
  }
}

async function optional<T>(open: () => Promise<T>): Promise<T | null> {
  try {
    return await open();
  } catch (error) {
    console.warn('A device store could not be opened; carrying on without it', error);
    return null;
  }
}

interface Opened {
  readonly adapter: StorageAdapter;
  /** Whose library it is, for the local database's name. */
  readonly owner: string;
  readonly label: string;
  readonly tokenSource: GoogleTokenSource | null;
  /** The device's copy of the library, when it was already opened to decide how to open (a remembered Drive library). */
  readonly store?: IndexedDbLocalStore;
  /** A sign-in started from the same click while the library opens from the device; sync goes on once it gives a token. */
  readonly signingIn?: Promise<unknown>;
}

function today(): string {
  const d = new Date();
  return `Export ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** How long apart separate files are handed to the browser: one after another at once, and browsers drop some. */
const DOWNLOAD_GAP_MS = 200;

/** Hands a finished download export to the browser: the zip, or each file a moment after the last. */
async function downloadResult(result: ExportResult, zip: boolean): Promise<void> {
  const files = filesToDownload(result, zip);
  for (const [index, file] of files.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, DOWNLOAD_GAP_MS));
    downloadBlob(file.blob, file.name);
  }
}

/** The gate a job waits on for sign-in, where the storage has one. */
function signInOf(tokenSource: GoogleTokenSource | null | undefined): { signIn?: GoogleTokenSource } {
  return tokenSource ? { signIn: tokenSource } : {};
}

/** The trash job's moves are saved in IndexedDB; in memory where it cannot be opened (the moves then stop with the tab). */
let moveStore: FileMoveStore | null = null;
function fileMoveStore(): FileMoveStore {
  moveStore ??= typeof indexedDB === 'undefined' ? new MemoryFileMoveStore() : new IndexedDbFileMoveStore();
  return moveStore;
}

/** Moves of fewer files than this finish before anyone needs to be told. */
const MOVES_WORTH_SAYING = 50;

function movingMessage(progress: FileMovesProgress): string {
  const files = `${progress.total.toLocaleString('en-US')} files`;
  return progress.direction === 'trash'
    ? `Moving ${files} to the trash. Closing the tab pauses this until the library is next opened.`
    : `Taking ${files} out of the trash. Closing the tab pauses this until the library is next opened.`;
}

/** The page-leave guard while files move: leaving pauses them (they carry on at the next open). */
function holdPage(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : String(error);
}

export class RealBackend implements PhotosBackend {
  private readonly extras = new WeakMap<LibrarySession, SessionExtras>();
  /** Storage opened for a library another tab holds, kept so "Use it here" needs no second sign-in. */
  private busy: { readonly kind: StorageChoice; readonly opened: Opened } | null = null;
  /** The open library; exports and Edit in Lopsy read originals through it. */
  private current: LibrarySession | null = null;

  /** Exports and background previews render on the engine (its own hidden canvas), one renderer for the page. */
  private engineRenderer: EngineRenderer | null = null;

  private getEngineRenderer(): EngineRenderer {
    this.engineRenderer ??= createEngineExportRenderer({
      loadOriginal: (asset, signal) => {
        const session = this.current;
        if (!session) return Promise.reject(new Error('No library is open'));
        return this.loadOriginal(session, asset, { signal });
      },
      // A photo meant for tiles made at the held size instead, or made without its sharpening: said once the Export dialog, which shows the result, has closed.
      onNote: (note, reduced) => {
        afterDialog('export', () => showToast(note, 12_000));
        if (reduced.cause !== 'unsharpened') track.error(reducedExportFileError(reduced.cause, reduced.format));
      },
    });
    return this.engineRenderer;
  }

  /** Background previews for edits made outside the Edit view, per open library. */
  private readonly refreshers = new Map<LibrarySession, { refresher: PreviewRefresher; stop: () => void }>();

  constructor() {
    setExportRendererFactory(() => this.getEngineRenderer());
  }

  getPreviewRefresh(session: LibrarySession): PreviewRefresher | null {
    return this.refreshers.get(session)?.refresher ?? null;
  }

  private startPreviewRefresh(session: LibrarySession): void {
    const refresher = new PreviewRefresher({
      source: session,
      render: (asset, version, signal) => this.getEngineRenderer().renderPreviews(asset, version, signal),
      store: (versionId, previews) => this.storeEditPreviews(session, versionId, previews),
      isWaiting: (versionId, hash) => this.extras.get(session)?.uploads.isWaiting(versionId, hash) === true,
      // An original that could not be read for now (offline, a busy storage) is tried again later.
      isTransient: isTransientStorageError,
      reuse: (versionId, thumb, screen) => {
        session.setPreview(versionId, 'thumb', thumb);
        session.setPreview(versionId, 'screen', screen);
      },
      // The Edit view owns the GPU while it is open.
      isPaused: () => useUi.getState().editing !== null,
      editedHere: (versionId) => this.extras.get(session)?.editedHere.has(versionId) === true,
    });
    let editing = useUi.getState().editing !== null;
    const unsubscribeUi = useUi.subscribe((state) => {
      const now = state.editing !== null;
      if (now !== editing) {
        editing = now;
        refresher.refresh();
      }
    });
    refresher.start();
    this.refreshers.set(session, {
      refresher,
      stop: () => {
        unsubscribeUi();
        refresher.stop();
      },
    });
  }
  private readonly previewRenderer = createBrowserPreviewRenderer();

  listStorageOptions(): readonly StorageChoice[] {
    return browserStorageChoices(storageEnv());
  }

  async getReconnectOffer(): Promise<ReconnectOffer | null> {
    const last = loadLastConnection();
    const hasHandle = last?.kind === 'local-folder' ? (await loadFolderHandle()) !== null : false;
    return reconnectOffer(last, this.listStorageOptions(), hasHandle);
  }

  async connect(kind: StorageChoice, options: ConnectOptions = {}): Promise<Connection> {
    const reuse = options.takeOver === true && this.busy?.kind === kind ? this.busy.opened : null;
    this.busy = null;
    const opened = reuse ?? (await this.openStorage(kind, options.reconnect === true));
    let rawSession: PhotosLibrarySession;
    try {
      rawSession = await openLibrary({
        adapter: opened.adapter,
        store: opened.store ?? new IndexedDbLocalStore(libraryStoreName(kind, opened.owner)),
        deviceName: describeDevice(navigator.userAgent),
        takeOver: options.takeOver === true,
      });
    } catch (error) {
      if (error instanceof LibraryBusyError) this.busy = { kind, opened };
      throw error;
    }
    // Every storage call the app makes waits for sign-in, and a write is refused while the library may not change (sign-in-adapter.ts).
    const plain = rawSession;
    const library = withStorage(
      plain,
      signInAdapter(opened.adapter, opened.tokenSource, () => writeRefusal(plain)),
      opened.tokenSource,
    );
    const editedHere = new EditedHere();
    const session = guardSession(recordEdits(library, editedHere), (message) => showErrorToast(message));
    const rootId = kind === 'local-folder' ? await opened.adapter.getRoot().then((r) => r.id, () => null) : null;
    const accountId = cacheAccountId(kind, opened.owner, rootId);
    const [caches, staging, queue] = await Promise.all([
      accountId === null ? null : optional(() => openAccountCaches(accountId)),
      optional(() => OpfsStagingStore.open(session.libraryId)),
      optional(() => IndexedDbImportQueueStore.open()),
    ]);
    const stopRenewing = opened.tokenSource ? renewOnClicks(opened.tokenSource) : null;
    const moves = this.startFileMoves(library);
    const uploads = new PreviewUploads({
      store: (versionId, previews) => storeEditPreviews(library, versionId, previews, caches?.previews ?? null),
      isCurrent: (versionId, hash) => {
        const version = library.getView().versions.get(versionId);
        return version !== undefined && !version.deleted && cachedRecipeHash(version.recipe) === hash;
      },
    });
    const onOnline = () => void uploads.retryNow();
    window.addEventListener('online', onOnline);
    const stopOnline = () => window.removeEventListener('online', onOnline);
    this.extras.set(session, {
      kind,
      raw: library,
      owner: opened.owner,
      label: opened.label,
      tokenSource: opened.tokenSource,
      stopRenewing,
      caches,
      staging,
      queue,
      moves,
      uploads,
      stopOnline,
      editedHere,
    });
    if (kind === 'google-drive' && caches) void this.applyKeepOriginals(session, loadKeepOriginals()).catch(() => undefined);
    setPreviewSource(caches ? { read: (s, ref) => caches.previews.readPreview(s.adapter, ref.fileId) } : null);
    saveLastConnection({ kind, label: opened.label, ...(kind === 'google-drive' ? { accountId: opened.owner } : {}) });
    this.current = session;
    this.startPreviewRefresh(session);
    // Opened from the device before sign-in: once the click's sign-in gives a token, sync finds the library in Drive and goes on.
    // Another account than the library's says so; a closed window or no network leaves Reconnect to do it.
    if (opened.signingIn) {
      void opened.signingIn.then(
        () => session.syncNow(),
        (error: unknown) => {
          if (error instanceof AccountMismatchError) showErrorToast(error.message);
        },
      );
    }
    return { session, accountLabel: libraryLabel(kind, opened.label) };
  }

  /** The trash job for a library: carries on with what a closed tab left, guards leaving the page, and says what failed. */
  private startFileMoves(library: PhotosLibrarySession): FileMoves {
    let progressToast: number | null = null;
    const moves = new FileMoves({
      libraryId: library.libraryId,
      adapter: library.adapter,
      store: fileMoveStore(),
      setOriginalStatus: (ids, status) => library.setOriginalStatus(ids, status),
      onReport: (report) => {
        const message = fileMovesMessage(report);
        if (message !== null) showErrorToast(message, null);
      },
      onBusy: (busy) => {
        if (busy) window.addEventListener('beforeunload', holdPage);
        else window.removeEventListener('beforeunload', holdPage);
        if (progressToast !== null) dismissToast(progressToast);
        progressToast = null;
        const progress = moves.getProgress();
        // A few files move in a moment; many take a while, and closing the tab only pauses them.
        if (busy && progress.total >= MOVES_WORTH_SAYING) progressToast = showToast(movingMessage(progress), null);
      },
    });
    void moves.resume().catch((error: unknown) => console.warn('Files a closed tab left to move could not be read', error));
    return moves;
  }

  /** Files on their way into the storage's trash or out of it, for a progress line; null when this backend has none. */
  getFileMoves(session: LibrarySession): { getProgress(): FileMovesProgress; subscribe(listener: () => void): () => void } | null {
    return this.extras.get(session)?.moves ?? null;
  }

  private async openStorage(kind: StorageChoice, reconnect: boolean): Promise<Opened> {
    switch (kind) {
      case 'browser': {
        const adapter = await openBrowserStorage();
        return { adapter, owner: 'opfs', label: adapter.label, tokenSource: null };
      }
      case 'local-folder': {
        let handle = reconnect ? await loadFolderHandle() : null;
        if (handle && !(await ensureReadWrite(handle))) {
          throw new Error(`Photonamous needs permission to use the folder “${handle.name}”.`);
        }
        if (!handle) {
          handle = await pickFolder();
          if (!handle) throw new ConnectCancelled();
          if (!(await ensureReadWrite(handle))) throw new Error(`Photonamous needs permission to change “${handle.name}”.`);
          await saveFolderHandle(handle).catch(() => undefined);
        }
        const adapter = await openPickedFolder(handle);
        return { adapter, owner: handle.name, label: handle.name, tokenSource: null };
      }
      case 'google-drive': {
        const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
        if (!clientId) throw new Error('This build has no Google sign-in.');
        // Owned here so the account can be pinned once known: from then on
        // every grant (refreshes, Reconnect) must be for this library's account.
        const last = reconnect ? loadLastConnection() : null;
        const tokenOptions: { clientId: string; expectedAccountId?: string } = { clientId };
        if (last?.kind === 'google-drive' && last.accountId) tokenOptions.expectedAccountId = last.accountId;
        const tokenSource = new GoogleTokenSource(tokenOptions);
        const known = tokenOptions.expectedAccountId;
        if (known !== undefined) {
          // This device has opened the account's library before: it opens from here at once, online or not,
          // with no token yet (the library's first request finds none, so sync waits as paused). Google's
          // window opens from the same click, in the background; offline, or closed, Reconnect does it later.
          // The token source is pinned to the account, so only the library's own may write to it.
          const store = new IndexedDbLocalStore(libraryStoreName(kind, known));
          if ((await store.lastLayout().catch(() => null)) !== null) {
            const adapter = new GoogleDriveAdapter({ tokenSource, label: DRIVE_LABEL, uploadSessions: new IndexedDbUploadSessionStore(uploadSessionStoreName(known)) });
            const signingIn = tokenSource.requestInteractive();
            signingIn.catch(() => undefined);
            return { adapter, owner: known, label: DRIVE_LABEL, tokenSource, store, signingIn };
          }
        }
        let token: string;
        try {
          token = await tokenSource.requestInteractive();
        } catch (error) {
          if (error instanceof AccountMismatchError) throw error;
          if (isStorageError(error) && error.code === 'auth') {
            throw new Error('Google sign-in did not finish. Photonamous needs access to the files it creates in your Drive.');
          }
          throw error;
        }
        // All the app learns about the account: Drive's opaque ID for it, to keep its data on this device apart.
        const accountId = await fetchDriveAccountId(token);
        tokenOptions.expectedAccountId = accountId;
        const adapter = new GoogleDriveAdapter({
          tokenSource,
          label: DRIVE_LABEL,
          uploadSessions: new IndexedDbUploadSessionStore(uploadSessionStoreName(accountId)),
        });
        return { adapter, owner: accountId, label: DRIVE_LABEL, tokenSource };
      }
    }
  }

  async reauthorize(session: LibrarySession): Promise<void> {
    const extras = this.extras.get(session);
    const tokenSource = extras?.tokenSource;
    if (extras && tokenSource) {
      let token: string;
      try {
        token = await tokenSource.requestInteractive();
      } catch (error) {
        if (error instanceof AccountMismatchError || !isStorageError(error) || error.code !== 'auth') throw error;
        // Google's own words ("Popup window closed") say little: say what did not happen.
        throw new Error('Google Drive was not reconnected: Google’s window closed before you signed in.', { cause: error });
      }
      // The popup lets the user pick any account; only the library's own may write to it.
      const accountId = await fetchDriveAccountId(token);
      try {
        checkSameAccount(extras.owner, accountId);
      } catch (error) {
        tokenSource.invalidate();
        throw error;
      }
    }
    await session.syncNow();
  }

  signInState(session: LibrarySession): SignInState {
    return this.extras.get(session)?.tokenSource?.signInState() ?? 'ok';
  }

  subscribeSignIn(session: LibrarySession, listener: () => void): () => void {
    return this.extras.get(session)?.tokenSource?.subscribeSignIn(listener) ?? (() => {});
  }

  /** Storage work that waits for sign-in instead of failing when Google's token is missing or refused. */
  private withSignIn<T>(session: LibrarySession, run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return withSignIn(this.extras.get(session)?.tokenSource ?? null, run, signal ? { signal } : {});
  }

  startImport(files: readonly File[], session: LibrarySession, options: Partial<ImportOptions> = {}): ImportJob {
    const extras = this.extras.get(session);
    // Its storage calls wait for sign-in in the session's adapter; the job says so while they do.
    const job = startImport(files, {
      session: unguarded(session),
      previewRenderer: this.previewRenderer,
      options,
      ...(extras?.queue ? { queueStore: extras.queue } : {}),
      ...(extras?.staging ? { staging: extras.staging } : {}),
      // A photo just stored is on the device already: a preset at import renders it without downloading it back.
      ...(extras?.caches ? { originalsCache: extras.caches.originals } : {}),
    });
    return flagSignInWait(job, extras?.tokenSource ?? null);
  }

  async resumeImports(session: LibrarySession): Promise<ImportJob | null> {
    const extras = this.extras.get(session);
    if (!extras?.queue) return null;
    const job = await resumeImports({
      session: unguarded(session),
      previewRenderer: this.previewRenderer,
      queueStore: extras.queue,
      ...(extras.staging ? { staging: extras.staging } : {}),
      ...(extras.caches ? { originalsCache: extras.caches.originals } : {}),
    });
    return job ? flagSignInWait(job, extras.tokenSource) : null;
  }

  async getInterruptedImport(session: LibrarySession): Promise<InterruptedImport | null> {
    const queue = this.extras.get(session)?.queue;
    return queue ? readInterruptedImports(queue, session.libraryId, session.getView()) : null;
  }

  async dismissInterruptedImport(session: LibrarySession): Promise<void> {
    const queue = this.extras.get(session)?.queue;
    if (queue) await dismissInterruptedImports(queue, session.libraryId);
  }

  canAddFromDrive(session: LibrarySession): boolean {
    return session.adapter.kind === 'google-drive' && Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  }

  canPickDriveInPage(session: LibrarySession): boolean {
    return this.canAddFromDrive(session) && Boolean(import.meta.env.VITE_GOOGLE_API_KEY) && Boolean(import.meta.env.VITE_GOOGLE_APP_ID);
  }

  async addFromDrive(
    session: LibrarySession,
    options: { readonly move: boolean; readonly picker: DrivePicker; readonly signal?: AbortSignal },
  ): Promise<ImportJob | null> {
    const tokenSource = this.extras.get(session)?.tokenSource;
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    const developerKey = import.meta.env.VITE_GOOGLE_API_KEY;
    const appId = import.meta.env.VITE_GOOGLE_APP_ID;
    if (!tokenSource || !clientId) throw new Error('Adding from Google Drive is not available here.');
    let picking: Promise<string[]>;
    if (options.picker === 'window' || !developerKey || !appId) {
      // Before anything is awaited: Google's window is a pop-up, which a browser allows only straight from the click.
      picking = pickDriveFilesInWindow({ clientId, redirectUri: drivePickRedirectUri(), mimeTypes: IMPORTABLE_MIME_TYPES });
    } else {
      // With no usable token the Picker waits for Reconnect (the header offers it) and then opens.
      picking = this.withSignIn(session, () => tokenSource.getToken(), options.signal).then((oauthToken) =>
        pickDriveFiles({
          developerKey,
          appId,
          oauthToken,
          mimeTypes: IMPORTABLE_MIME_TYPES,
          title: 'Choose photos to add to your library',
          ...(options.signal ? { signal: options.signal } : {}),
        }),
      );
    }
    const ids = await picking;
    const first = ids[0];
    if (first === undefined) return null;
    // Google lets the user choose any account. Picking grants the files to that account's sign-in, so files
    // picked in another account are ones this library's cannot see.
    if (!(await canSee(session.adapter, first))) {
      throw new Error('Those files are in a different Google account than this library. Choose the library’s account in Google’s window.');
    }
    const extras = this.extras.get(session);
    return startImportFromStorage(ids, {
      session: unguarded(session),
      previewRenderer: this.previewRenderer,
      ...(extras?.caches ? { originalsCache: extras.caches.originals } : {}),
      ...(extras?.tokenSource ? { signIn: extras.tokenSource } : {}),
      options: { move: options.move },
    });
  }

  checkLibrary(session: LibrarySession): Promise<RepairReport> {
    const raw = this.extras.get(session)?.raw;
    if (!raw) return Promise.reject(new Error('No library is open'));
    return repairLibrary(raw);
  }

  addOrphans(session: LibrarySession, fileIds: readonly FileId[]): ImportJob {
    const caches = this.extras.get(session)?.caches;
    return startImportFromStorage(fileIds, {
      session: unguarded(session),
      previewRenderer: this.previewRenderer,
      ...(caches ? { originalsCache: caches.originals } : {}),
      // They are already in Originals/.
      options: { move: false },
    });
  }

  async trashLeftovers(session: LibrarySession, fileIds: readonly FileId[]): Promise<number> {
    return trashLeftoverOriginals(session, fileIds);
  }

  async restoreOriginals(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void> {
    const view = session.getView();
    for (const id of assetIds) {
      const asset = view.assets.get(id);
      if (asset) await session.adapter.untrash(asset.fileId);
    }
  }

  async getDeviceInfo(session: LibrarySession): Promise<DeviceInfo> {
    const caches = this.extras.get(session)?.caches;
    const cacheBytes = caches ? (await caches.originals.cache.usage()) + (await caches.previews.cache.usage()) : null;
    return { deviceName: describeDevice(navigator.userAgent), cacheBytes };
  }

  async clearDeviceCache(session: LibrarySession): Promise<void> {
    const caches = this.extras.get(session)?.caches;
    if (!caches) return;
    // Only the caches: the library's own state and its unsaved changes live elsewhere (IndexedDB).
    for (const cache of [caches.originals.cache, caches.previews.cache]) {
      const used = await cache.usage();
      await cache.setBudget(0);
      const budget = cache === caches.originals.cache ? await budgetFor(this.getKeepOriginals(session) ?? 'recent') : PREVIEWS_DEFAULT_BUDGET;
      await cache.setBudget(Number.isFinite(budget) ? Math.max(used, budget) : budget);
    }
    // All keeps every original: start fetching them again.
    void this.keepState.get(session)?.download?.resume();
  }

  /** Keep originals per open Drive library, and its All download. */
  private readonly keepState = new Map<LibrarySession, { mode: KeepOriginals; download: OriginalsDownload | null }>();

  getKeepOriginals(session: LibrarySession): KeepOriginals | null {
    const extras = this.extras.get(session);
    if (!extras?.caches || extras.kind !== 'google-drive') return null;
    return this.keepState.get(session)?.mode ?? loadKeepOriginals();
  }

  async setKeepOriginals(session: LibrarySession, mode: KeepOriginals): Promise<void> {
    saveKeepOriginals(mode);
    await this.applyKeepOriginals(session, mode);
  }

  getOriginalsDownload(session: LibrarySession): OriginalsDownload | null {
    return this.keepState.get(session)?.download ?? null;
  }

  private async applyKeepOriginals(session: LibrarySession, mode: KeepOriginals): Promise<void> {
    const caches = this.extras.get(session)?.caches;
    if (!caches) return;
    const previous = this.keepState.get(session);
    if (previous?.mode === mode) return;
    previous?.download?.stop();
    const download =
      mode === 'all'
        ? new OriginalsDownload({
            originals: caches.originals,
            adapter: session.adapter,
            list: () =>
              [...session.getView().assets.values()]
                .filter((asset) => !asset.deleted && asset.kind === 'original' && asset.originalStatus !== 'missing')
                .map((asset) => ({ fileId: asset.fileId, sha256: asset.sha256, byteSize: asset.byteSize })),
          })
        : null;
    this.keepState.set(session, { mode, download });
    await caches.originals.cache.setBudget(await budgetFor(mode));
    void download?.resume();
  }

  // Storage calls go through the session's adapter, which waits for sign-in (sign-in-adapter.ts): refused for
  // sign-in, a preview or an original waits for Reconnect (the views say so) and then comes by itself.
  readPreview(session: LibrarySession, ref: PreviewRef): Promise<Blob> {
    return getPreviewSource().read(session, ref);
  }

  loadOriginal(session: LibrarySession, asset: Asset, options: LoadOriginalOptions = {}): Promise<Blob> {
    // A Lopsy document develops from its flattened render. The library records no checksum for the
    // render, which the originals cache verifies against, so it is read from storage each time.
    if (asset.kind === 'document') {
      const { signal, onProgress } = options;
      return session.adapter.readContent(developSource(asset).fileId, { ...(signal ? { signal } : {}), ...(onProgress ? { onProgress } : {}) });
    }
    const caches = this.extras.get(session)?.caches;
    if (caches) return caches.originals.readOriginal(session.adapter, asset, options);
    return session.adapter.readContent(asset.fileId, options.signal ? { signal: options.signal } : {});
  }

  pinOriginal(session: LibrarySession, asset: Asset): () => void {
    const caches = this.extras.get(session)?.caches;
    if (!caches) return () => {};
    caches.originals.pin(asset.sha256);
    return () => caches.originals.unpin(asset.sha256);
  }

  /** Stores the previews, or, while storage cannot be reached, keeps them on the device and stores them when it can. */
  async storeEditPreviews(session: LibrarySession, versionId: VersionId, previews: EditPreviews): Promise<void> {
    const uploads = this.extras.get(session)?.uploads;
    if (!uploads) throw new Error('No library is open');
    await uploads.put(versionId, previews);
  }

  addPrintProfile(session: LibrarySession, profile: NewPrintProfile): Promise<PrintProfile> {
    return addPrintProfile(unguarded(session), profile);
  }

  readPrintProfile(session: LibrarySession, profile: PrintProfile): Promise<Blob> {
    return readPrintProfile(session.adapter, profile);
  }

  removePrintProfile(session: LibrarySession, profile: PrintProfile): Promise<void> {
    return removePrintProfile(unguarded(session), profile);
  }

  // Camera profiles are files in the library: refused for sign-in, each waits for Reconnect (the Edit view says so) and goes on (withStorage).
  listCameraProfiles(session: LibrarySession): Promise<readonly CameraProfileRef[]> {
    return session.listCameraProfiles();
  }

  readCameraProfile(session: LibrarySession, ref: CameraProfileRef): Promise<Uint8Array> {
    return session.readCameraProfile(ref);
  }

  addCameraProfile(session: LibrarySession, bytes: Uint8Array, info: { readonly name: string; readonly cameraModel: string }): Promise<CameraProfileRef> {
    return unguarded(session).addCameraProfile(bytes, info);
  }

  removeCameraProfile(session: LibrarySession, ref: CameraProfileRef): Promise<void> {
    return unguarded(session).removeCameraProfile(ref);
  }

  trashAssets(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void> {
    const moves = this.extras.get(session)?.moves;
    if (!moves) return Promise.reject(new Error('No library is open'));
    return trashAssets(session, assetIds, moves);
  }

  untrashAssets(session: LibrarySession, assetIds: readonly AssetId[]): Promise<void> {
    const moves = this.extras.get(session)?.moves;
    if (!moves) return Promise.reject(new Error('No library is open'));
    return untrashAssets(session, assetIds, moves);
  }

  async renderExportPreview(
    session: LibrarySession,
    versionId: VersionId,
    settings: ExportSettings,
    maxLongEdge: number,
    signal: AbortSignal,
    options?: ExportPreviewOptions,
  ): Promise<ExportPreview> {
    const view = session.getView();
    const version = view.versions.get(versionId);
    const asset = version ? view.assets.get(version.assetId) : undefined;
    if (!version || !asset) throw new Error('Photo not in the library');
    return this.getEngineRenderer().renderExportPreview(asset, version, settings, maxLongEdge, signal, options);
  }

  exportVersions(session: LibrarySession, request: ExportRequest): ExportJob {
    const selection = toExportSelection(session.getView(), request.versionIds);
    const listeners = new Set<() => void>();
    let core: { getProgress(): CoreProgress; cancel(): void } | null = null;
    let cancelled = false;
    let lastCore: CoreProgress | null = null;
    let snapshot: ExportProgress = { total: selection.length, done: 0, failures: [], stopped: 0, finished: false };
    const notify = () => {
      for (const l of listeners) l();
    };
    const refresh = () => {
      if (!core) return;
      const p = core.getProgress();
      if (p !== lastCore) {
        lastCore = p;
        snapshot = fromCoreProgress(p);
      }
      notify();
    };
    const fail = (message: string): ExportProgress => {
      // Nothing was made: a file chosen for the zip is not left behind.
      void request.zipTarget?.discard();
      snapshot = {
        total: selection.length,
        done: selection.length,
        failures: selection.map((s) => ({ versionId: s.versionId, error: message })),
        stopped: 0,
        finished: true,
      };
      notify();
      return snapshot;
    };
    /** Stopped before anything was made. */
    const stoppedAtOnce = (): ExportProgress => {
      void request.zipTarget?.discard();
      snapshot = { total: selection.length, done: 0, failures: [], stopped: selection.length, finished: true };
      notify();
      return snapshot;
    };

    const finished: Promise<ExportProgress> = getExportRenderer().then(
      async (renderer) => {
        if (cancelled) return stoppedAtOnce();
        const job = startExport(selection, {
          session: unguarded(session),
          renderer,
          settings: toExportSettings(request),
          destination: toExportDestination(request, today()),
          ...signInOf(this.extras.get(session)?.tokenSource),
          ...(request.zipTarget ? { zipSink: request.zipTarget.sink } : {}),
        });
        core = job;
        const unsubscribe = job.subscribe(refresh);
        refresh();
        const result = await job.finished;
        unsubscribe();
        // An HDR file of a large photo can run out of memory; say so where it is seen, not only in the dialog.
        const hdrFailure = isHdrFormat(request.format) ? result.items.find((item) => item.state === 'failed' && item.error !== CANCELLED) : undefined;
        if (hdrFailure?.error) showErrorToast(hdrFailure.error);
        lastCore = null;
        core = { getProgress: () => result, cancel: () => {} };
        refresh();
        if (request.zipTarget) {
          // The zip written as the photos were made: kept when it holds something, else no file is left.
          const target = request.zipTarget;
          await (result.zipEntries > 0 ? target.close() : target.discard()).catch((error: unknown) => {
            showErrorToast(`The zip could not be finished: ${messageOf(error)}`);
          });
        }
        // The files, or the zip built here; nothing when the zip went to a chosen file, and nothing of a stopped export.
        if (request.destination !== 'library' && !cancelled) await downloadResult(result, request.extras?.zip ?? true);
        if (request.destination !== 'download' && result.folderId !== null) {
          const folderId = result.folderId;
          const webLink = session.adapter.webLink ? await session.adapter.webLink(folderId).catch(() => null) : null;
          snapshot = { ...snapshot, folder: { id: folderId, name: request.name, webLink } };
          notify();
          if (webLink !== null && !cancelled) {
            const where = session.adapter.kind === 'google-drive' ? 'Drive' : 'storage';
            // After the Export dialog, which is still open and says the export is done: a toast now would sit on its Done button.
            afterDialog('export', () =>
              showToast(`Exported to “${request.name}”. Share it from the sync panel.`, 12_000, {
                label: `Show in ${where}`,
                run: () => window.open(webLink, '_blank', 'noopener'),
              }),
            );
          }
        }
        return snapshot;
      },
      (error: unknown) => fail(messageOf(error)),
    );

    return {
      id: `export-${Date.now()}`,
      getProgress: () => snapshot,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      cancel: () => {
        cancelled = true;
        core?.cancel();
      },
      finished,
    };
  }

  getQuota(session: LibrarySession): Promise<StorageQuota> {
    return session.adapter.getQuota();
  }

  async disconnect(session: LibrarySession): Promise<void> {
    this.refreshers.get(session)?.stop();
    this.refreshers.delete(session);
    const tokenSource = this.extras.get(session)?.tokenSource;
    this.extras.get(session)?.stopRenewing?.();
    this.keepState.get(session)?.download?.stop();
    this.keepState.delete(session);
    // What has not moved yet stays saved on this device and carries on at the next open.
    this.extras.get(session)?.moves.stop();
    this.extras.get(session)?.uploads.stop();
    this.extras.get(session)?.stopOnline();
    setPreviewSource(null);
    if (this.current === session) this.current = null;
    try {
      await session.close();
    } finally {
      if (tokenSource) {
        await tokenSource.signOut();
        // Signed out: the next visit asks which account again.
        saveLastConnection(null);
      }
    }
  }
}
