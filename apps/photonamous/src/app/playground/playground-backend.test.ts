// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Asset } from '@lopsy/photos-core/library/types';
import { playgroundAsset } from '@lopsy/photos-core/playground/seed';
import type { BackendHost } from '../backend';
import { LAST_CONNECTION_KEY, libraryStoreName } from '../real/connection-memory';
import { BACKGROUND_ORIGINAL_LIMIT, LARGE_ORIGINAL_REASON, NoPlaygroundError, PlaygroundBackend } from './playground-backend';
import { clearPlaygroundStorage, openPlaygroundStorage, PLAYGROUND_FOLDER, PLAYGROUND_STORE, type PlaygroundStorageHost } from './playground-storage';
import { playgroundStart } from './open-playground';

const host: BackendHost = {
  isEditing: () => false,
  onEditingChange: () => () => {},
  notify: () => () => {},
  fileError: () => {},
  download: () => {},
  openLink: () => {},
  isPhone: () => false,
};

const MANIFEST_URL = 'https://files.example.test/playground/manifest.json';

function photo(id: string, byteSize = 1000) {
  return {
    id,
    fileName: `${id}.jpg`,
    format: 'jpeg',
    byteSize,
    sha256: 'a'.repeat(64),
    width: 30,
    height: 20,
    orientation: 1,
    capturedAt: null,
    camera: null,
    lens: null,
    exposure: null,
    original: `originals/${id}.jpg`,
    thumb: { url: `previews/${id}-thumb.jpg`, width: 30, height: 20, byteSize: 10 },
    screen: { url: `previews/${id}-screen.jpg`, width: 30, height: 20, byteSize: 10 },
  };
}

/** A site that serves the manifest and, for anything else, a few bytes; and records what it was asked for. */
function site(ids: readonly string[]) {
  const asked: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    asked.push(url);
    if (url === MANIFEST_URL) return new Response(JSON.stringify({ version: 1, id: 'set', photos: ids.map((id) => photo(id)) }), { status: 200 });
    return new Response(new Uint8Array(10), { status: 200 });
  };
  return { fetchImpl, asked };
}

/** A browser without a private file system: the playground keeps its changes in memory. */
const noOpfs: PlaygroundStorageHost = {
  opfsRoot: () => Promise.reject(new Error('No OPFS here')),
  deleteDatabase: () => Promise.resolve(),
  hasIndexedDb: false,
};

// jsdom has no Web Locks: one that always grants, as a browser with one tab does.
Object.defineProperty(navigator, 'locks', {
  configurable: true,
  value: { request: (_name: string, _options: unknown, callback: (lock: object) => Promise<void>) => callback({}) },
});

describe('the playground backend', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('opens the set in its order, without a sign-in, and leaves the start screen’s memory alone', async () => {
    localStorage.setItem(LAST_CONNECTION_KEY, JSON.stringify({ kind: 'google-drive', label: 'Google Drive', driveAccountId: '42' }));
    const { fetchImpl, asked } = site(['one', 'two']);
    const backend = new PlaygroundBackend(host, MANIFEST_URL, noOpfs, fetchImpl);
    const { session, accountLabel } = await backend.connect();
    expect(accountLabel).toBe('Playground');
    expect(session.adapter.kind).toBe('playground');
    expect(backend.signInState(session)).toBe('ok');
    expect(backend.playground()?.kept).toBe(false);
    const info = backend.playground()!;
    expect(playgroundStart(session, info.manifest, null)).toEqual(playgroundAsset(session, 'one'));
    expect(playgroundStart(session, info.manifest, 'two')).toEqual(playgroundAsset(session, 'two'));
    // Only the manifest was fetched: no original, no Google host.
    expect(asked).toEqual([MANIFEST_URL]);
    expect(JSON.parse(localStorage.getItem(LAST_CONNECTION_KEY) ?? 'null')).toMatchObject({ kind: 'google-drive', driveAccountId: '42' });
    await backend.disconnect(session);
    expect(JSON.parse(localStorage.getItem(LAST_CONNECTION_KEY) ?? 'null')).toMatchObject({ kind: 'google-drive' });
  });

  it('offers no storage, no reconnect, no import and nothing to repair', async () => {
    const { fetchImpl } = site(['one']);
    const backend = new PlaygroundBackend(host, MANIFEST_URL, noOpfs, fetchImpl);
    expect(backend.listStorageOptions()).toEqual([]);
    expect(await backend.getReconnectOffer()).toBeNull();
    const { session } = await backend.connect();
    expect(() => backend.startImport()).toThrow(/Connect Google Drive/);
    expect(backend.canAddFromDrive(session)).toBe(false);
    const report = await backend.checkLibrary(session);
    expect(report.missing).toEqual([]);
    expect(report.assetsChecked).toBe(1);
    await backend.disconnect(session);
  });

  it('downloads a large original for the Edit view, never for a background render', async () => {
    const { fetchImpl } = site(['big']);
    const backend = new PlaygroundBackend(host, MANIFEST_URL, noOpfs, fetchImpl);
    const { session } = await backend.connect();
    const target = playgroundAsset(session, 'big')!;
    const asset = { ...session.getView().assets.get(target.assetId)!, byteSize: BACKGROUND_ORIGINAL_LIMIT + 1 } as Asset;
    await expect(backend.loadOriginal(session, asset, { waitForSignIn: false })).rejects.toThrow(LARGE_ORIGINAL_REASON);
    const progress: number[] = [];
    const blob = await backend.loadOriginal(session, asset, { onProgress: (loaded) => progress.push(loaded) });
    expect(blob.size).toBe(10);
    expect(progress.at(-1)).toBe(10);
    await backend.disconnect(session);
  });

  it('says when the build has no playground, and when its list cannot be read', async () => {
    await expect(new PlaygroundBackend(host, null, noOpfs).connect()).rejects.toBeInstanceOf(NoPlaygroundError);
    const broken: typeof fetch = async () => new Response('not json', { status: 200 });
    await expect(new PlaygroundBackend(host, MANIFEST_URL, noOpfs, broken).connect()).rejects.toThrow(/could not be read/);
  });
});

describe('the playground’s storage in this browser', () => {
  it('has its own folder and database, apart from every other library', () => {
    expect(PLAYGROUND_STORE).toBe('photonamous:playground:sample');
    expect(PLAYGROUND_STORE).not.toBe(libraryStoreName('browser', 'opfs'));
    expect(PLAYGROUND_STORE.startsWith('photonamous:google-drive:')).toBe(false);
    // The test library in this browser is OPFS `photonamous`.
    expect(PLAYGROUND_FOLDER).not.toBe('photonamous');
  });

  it('keeps changes in memory where the browser has no private file system', async () => {
    const storage = await openPlaygroundStorage(noOpfs);
    expect(storage.kept).toBe(false);
    expect(storage.inner.kind).toBe('memory');
  });

  it('Start over deletes the playground’s folder and database and nothing else', async () => {
    const removed: string[] = [];
    const deleted: string[] = [];
    const storageHost: PlaygroundStorageHost = {
      opfsRoot: async () => ({ removeEntry: async (name: string) => void removed.push(name) }) as unknown as FileSystemDirectoryHandle,
      deleteDatabase: async (name) => void deleted.push(name),
      hasIndexedDb: true,
    };
    await clearPlaygroundStorage(storageHost);
    expect(removed).toEqual([PLAYGROUND_FOLDER]);
    expect(deleted).toEqual([PLAYGROUND_STORE]);
  });

  it('Start over on the backend closes the library before clearing', async () => {
    const order: string[] = [];
    const { fetchImpl } = site(['one']);
    const storageHost: PlaygroundStorageHost = {
      ...noOpfs,
      opfsRoot: async () => ({ removeEntry: async () => void order.push('cleared') }) as unknown as FileSystemDirectoryHandle,
    };
    const backend = new PlaygroundBackend(host, MANIFEST_URL, noOpfs, fetchImpl);
    const { session } = await backend.connect();
    const close = session.close.bind(session);
    vi.spyOn(session, 'close').mockImplementation(async () => {
      order.push('closed');
      await close();
    });
    Reflect.set(backend, 'storageHost', storageHost);
    await backend.startOver(session);
    expect(order).toEqual(['closed', 'cleared']);
  });
});
