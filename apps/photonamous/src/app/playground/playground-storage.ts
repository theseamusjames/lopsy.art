/**
 * Where the playground keeps the visitor's changes: its own folder of the
 * browser's private file system and its own IndexedDB database, apart
 * from every other library this browser has (the Drive library's
 * `photonamous:google-drive:<account>`, the test library's OPFS folder
 * `photonamous`). The originals are never copied here: they stay on the
 * site and in the browser's HTTP cache. Where the browser has no private
 * file system (some private windows) the changes are kept in memory, for
 * the tab's life.
 */

import { IndexedDbLocalStore, MemoryLocalStore, type LocalStore } from '@lopsy/photos-core/library/local-store';
import { LocalFolderAdapter } from '@lopsy/photos-core/storage/local-folder-adapter';
import { MemoryAdapter } from '@lopsy/photos-core/storage/memory-adapter';
import type { StorageAdapter } from '@lopsy/photos-core/storage/types';
import { libraryStoreName } from '../real/connection-memory';
import { forgetWelcome } from './welcome';

/** The playground's folder in the browser's private file system. */
export const PLAYGROUND_FOLDER = 'photonamous-playground';
/** The playground's IndexedDB database: `photonamous:playground:sample`. */
export const PLAYGROUND_STORE = libraryStoreName('playground', 'sample');

export interface PlaygroundStorage {
  readonly inner: StorageAdapter;
  readonly store: LocalStore;
  /** False when the changes last only as long as the tab. */
  readonly kept: boolean;
}

/** The part of the browser the playground's storage is opened from; tests pass their own. */
export interface PlaygroundStorageHost {
  /** The private file system's root; rejects where there is none. */
  opfsRoot(): Promise<FileSystemDirectoryHandle>;
  /** Deletes an IndexedDB database. */
  deleteDatabase(name: string): Promise<void>;
  readonly hasIndexedDb: boolean;
}

export function browserStorageHost(): PlaygroundStorageHost {
  return {
    opfsRoot: () => navigator.storage.getDirectory(),
    deleteDatabase: (name) =>
      new Promise<void>((resolve) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
        // Another tab still has it open: it is deleted once that closes; the next open starts afresh either way.
        request.onblocked = () => resolve();
      }),
    hasIndexedDb: typeof indexedDB !== 'undefined',
  };
}

/** Opens the playground's storage: kept in this browser where it can be, else in memory. */
export async function openPlaygroundStorage(host: PlaygroundStorageHost = browserStorageHost()): Promise<PlaygroundStorage> {
  try {
    if (!host.hasIndexedDb) throw new Error('No IndexedDB');
    const root = await host.opfsRoot();
    const folder = await root.getDirectoryHandle(PLAYGROUND_FOLDER, { create: true });
    const inner = await LocalFolderAdapter.open(folder, { kind: 'browser', label: 'This browser' });
    return { inner, store: new IndexedDbLocalStore(PLAYGROUND_STORE), kept: true };
  } catch (error) {
    console.warn('The playground cannot keep changes in this browser; they last until the tab closes', error);
    return { inner: new MemoryAdapter({ label: 'This tab' }), store: new MemoryLocalStore(), kept: false };
  }
}

/** Start over: deletes the playground's folder and database, and nothing else. Call with its library closed. */
export async function clearPlaygroundStorage(host: PlaygroundStorageHost = browserStorageHost()): Promise<void> {
  // The welcome too: the playground opens as a new visitor finds it.
  forgetWelcome();
  const root = await host.opfsRoot().catch(() => null);
  await root?.removeEntry(PLAYGROUND_FOLDER, { recursive: true }).catch(() => undefined);
  if (host.hasIndexedDb) await host.deleteDatabase(PLAYGROUND_STORE);
}
