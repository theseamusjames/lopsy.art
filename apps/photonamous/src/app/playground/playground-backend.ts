/**
 * The playground's backend: the real one (exports, the engine's renders,
 * previews, versions, history), opened on the sample photos instead of a
 * storage the visitor chose. It never signs in, never loads Google's
 * scripts, never imports, and never touches the start screen's memory of
 * the last library.
 */

import type { Asset, LibrarySession } from '@lopsy/photos-core/library/types';
import type { ImportJob } from '@lopsy/photos-core/import/types';
import type { RepairReport } from '@lopsy/photos-core/library/repair';
import type { FileId } from '@lopsy/photos-core/storage/types';
import { PlaygroundAdapter } from '@lopsy/photos-core/storage/playground-adapter';
import { parsePlaygroundManifest, PlaygroundManifestError, type PlaygroundManifest } from '@lopsy/photos-core/playground/manifest';
import { remoteFilesOf, seedPlayground } from '@lopsy/photos-core/playground/seed';
import type { BackendHost, Connection, ConnectOptions, LoadOriginalOptions, ReconnectOffer, StorageChoice } from '../backend';
import { RealBackend } from '../real/real-backend';
import { clearPlaygroundStorage, openPlaygroundStorage, type PlaygroundStorageHost } from './playground-storage';

/** What the header calls the playground's library. */
export const PLAYGROUND_LABEL = 'Playground';

/**
 * The largest original a background render downloads (the previews of an
 * edit made outside the Edit view: a paste, a preset, a reset in the
 * grid). A RAW of 50 to 85 MB is downloaded only when the visitor opens
 * it, never forty at a time behind their back.
 */
export const BACKGROUND_ORIGINAL_LIMIT = 25 * 1024 * 1024;

export const LARGE_ORIGINAL_REASON = 'Open this photo to update its thumbnail: its original is a large download.';

export class NoPlaygroundError extends Error {
  constructor() {
    super('This build has no playground photos.');
    this.name = 'NoPlaygroundError';
  }
}

/** What the playground's connection adds to a library's: the set, and whether changes outlive the tab. */
export interface PlaygroundInfo {
  readonly manifest: PlaygroundManifest;
  /** False where the browser cannot keep them (some private windows): they last until the tab closes. */
  readonly kept: boolean;
}

export class PlaygroundBackend extends RealBackend {
  private info: PlaygroundInfo | null = null;

  constructor(
    host: BackendHost,
    private readonly manifestUrl: string | null,
    private readonly storageHost?: PlaygroundStorageHost,
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
  ) {
    super(host);
  }

  /** The set and how changes are kept, once open; null before. */
  playground(): PlaygroundInfo | null {
    return this.info;
  }

  override listStorageOptions(): readonly StorageChoice[] {
    return [];
  }

  override async getReconnectOffer(): Promise<ReconnectOffer | null> {
    return null;
  }

  /** Opens the playground, whatever `kind` says: the set from its manifest, the visitor's changes from this browser. */
  override async connect(_kind?: StorageChoice, options: ConnectOptions = {}): Promise<Connection> {
    const busy = options.takeOver === true ? this.busyStorage('playground') : null;
    if (busy && this.info) return this.openWith('playground', busy, { takeOver: true, remember: false });
    const manifest = await this.loadManifest();
    const storage = await openPlaygroundStorage(this.storageHost);
    const adapter = new PlaygroundAdapter({ inner: storage.inner, remote: remoteFilesOf(manifest), label: 'photonamous.com', fetch: this.fetchImpl });
    this.info = { manifest, kept: storage.kept };
    const connection = await this.openWith(
      'playground',
      { adapter, owner: 'sample', label: PLAYGROUND_LABEL, tokenSource: null, store: storage.store },
      { takeOver: options.takeOver === true, remember: false },
    );
    seedPlayground(connection.session, manifest);
    return connection;
  }

  private async loadManifest(): Promise<PlaygroundManifest> {
    if (this.manifestUrl === null) throw new NoPlaygroundError();
    let response: Response;
    try {
      // Revalidated each visit, so a new set reaches a returning visitor; the photos themselves are cached for good.
      response = await this.fetchImpl(this.manifestUrl, { cache: 'no-cache', credentials: 'omit' });
    } catch {
      throw new Error('The playground’s photos could not be reached. Check the connection and try again.');
    }
    if (!response.ok) throw new Error(`The playground’s photos could not be reached (HTTP ${response.status}).`);
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new PlaygroundManifestError('it is not JSON');
    }
    return parsePlaygroundManifest(json, response.url || this.manifestUrl);
  }

  override loadOriginal(session: LibrarySession, asset: Asset, options: LoadOriginalOptions = {}): Promise<Blob> {
    // Only background renders read without waiting for sign-in (real-backend.ts `makeRenderer`); the playground has none.
    if (options.waitForSignIn === false && asset.byteSize > BACKGROUND_ORIGINAL_LIMIT) return Promise.reject(new Error(LARGE_ORIGINAL_REASON));
    return super.loadOriginal(session, asset, options);
  }

  override startImport(): ImportJob {
    throw new Error('The playground cannot import photos. Connect Google Drive to use your own.');
  }

  override addOrphans(): ImportJob {
    throw new Error('The playground cannot import photos.');
  }

  /** The site's photos are always there: nothing to check, and listing storage would call them missing. */
  override async checkLibrary(session: LibrarySession): Promise<RepairReport> {
    const live = [...session.getView().assets.values()].filter((asset) => !asset.deleted);
    return { originalsFound: live.length, assetsChecked: live.length, orphans: [], leftovers: [], missing: [], trashed: [], changed: [], restored: [] };
  }

  override async trashLeftovers(_session: LibrarySession, _fileIds: readonly FileId[]): Promise<number> {
    return 0;
  }

  /** Start over: closes the playground, deletes what this browser kept of it, and nothing else. The page then reloads. */
  async startOver(session: LibrarySession): Promise<void> {
    await this.disconnect(session).catch((error: unknown) => console.warn('The playground did not close cleanly', error));
    await clearPlaygroundStorage(this.storageHost);
  }
}
