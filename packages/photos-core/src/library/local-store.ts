/**
 * What a device keeps about a library between sessions (spec 6.6, On the
 * device): its device ID and next sequence number, the outbox, the merged
 * state it has applied and the sync bookkeeping. Everything except the
 * outbox can be rebuilt from storage; the outbox cannot, so every write
 * that touches it is atomic with the sequence counter.
 */

import type { SerializedStore } from './merge-store';
import type { VersionVector } from './snapshot';
import type { LibraryLayout, OpEnvelope } from './types';

export interface SyncBookkeeping {
  /** Per device, the last seq applied with no gaps before it. */
  readonly vector: VersionVector;
  /** Per device, segment names applied beyond `vector` (read out of order). */
  readonly appliedAhead: Readonly<Record<string, readonly string[]>>;
  /** Name of the snapshot the state was bootstrapped from, if any. */
  readonly snapshot: string | null;
  /** Ops applied since the newest snapshot this device loaded or wrote. */
  readonly opsSinceSnapshot: number;
  /** The last seq of this device that is in storage. */
  readonly flushedSeq: number;
  readonly lastSyncedAt: string | null;
  /** The storage change feed's cursor after the last pull; absent in data saved before it existed. */
  readonly changeCursor?: string | null;
  /**
   * Journal files that could not be read and were moved past (their ops
   * are missing here), as `<device>/<name>: <reason>`; the newest 20.
   */
  readonly unreadable?: readonly string[];
}

export interface StoredLibrary {
  readonly deviceId: string;
  readonly nextSeq: number;
  /** Ops not yet in storage, by seq. */
  readonly outbox: readonly OpEnvelope[];
  readonly state: SerializedStore | null;
  readonly sync: SyncBookkeeping | null;
  /** The library's folders, so it opens while storage is unreachable. */
  readonly layout: LibraryLayout | null;
}

/** One atomic change to a library's saved data. Absent parts are left as they are. */
export interface LocalStorePatch {
  readonly deviceId?: string;
  readonly nextSeq?: number;
  readonly appendOutbox?: readonly OpEnvelope[];
  /** Removes outbox ops with seq at or below this. */
  readonly removeOutboxThrough?: number;
  readonly state?: SerializedStore;
  readonly sync?: SyncBookkeeping;
  /** Also makes this the library `lastLayout()` returns. */
  readonly layout?: LibraryLayout;
}

export interface LocalStore {
  /** null when this device has never opened the library. */
  load(libraryId: string): Promise<StoredLibrary | null>;
  /** Applies the patch atomically. A patch without `deviceId` needs a library that was saved before. */
  write(libraryId: string, patch: LocalStorePatch): Promise<void>;
  /** The layout most recently saved, for opening without storage; null when none. */
  lastLayout(): Promise<LibraryLayout | null>;
  /** Small device-only markers (crash guards); null when unset. */
  getMarker(key: string): Promise<string | null>;
  /** Sets a marker, or clears it with null. Resolves once it is durable. */
  setMarker(key: string, value: string | null): Promise<void>;
}

export const EMPTY_BOOKKEEPING: SyncBookkeeping = {
  vector: {},
  appliedAhead: {},
  snapshot: null,
  opsSinceSnapshot: 0,
  flushedSeq: 0,
  lastSyncedAt: null,
  changeCursor: null,
};

function applyPatch(current: StoredLibrary | null, patch: LocalStorePatch): StoredLibrary {
  const deviceId = patch.deviceId ?? current?.deviceId;
  if (deviceId === undefined) throw new Error('The first write for a library must set its device ID');
  let outbox = current?.outbox ?? [];
  if (patch.removeOutboxThrough !== undefined) {
    const through = patch.removeOutboxThrough;
    outbox = outbox.filter((op) => op.seq > through);
  }
  if (patch.appendOutbox) outbox = [...outbox, ...patch.appendOutbox];
  return {
    deviceId,
    nextSeq: patch.nextSeq ?? current?.nextSeq ?? 1,
    outbox,
    state: patch.state ?? current?.state ?? null,
    sync: patch.sync ?? current?.sync ?? null,
    layout: patch.layout ?? current?.layout ?? null,
  };
}

/** For tests and for running without persistence. Data is copied in and out, as a real store would. */
export class MemoryLocalStore implements LocalStore {
  private readonly libraries = new Map<string, StoredLibrary>();
  private last: string | null = null;
  private readonly markers = new Map<string, string>();

  async getMarker(key: string): Promise<string | null> {
    return this.markers.get(key) ?? null;
  }

  async setMarker(key: string, value: string | null): Promise<void> {
    if (value === null) this.markers.delete(key);
    else this.markers.set(key, value);
  }

  async load(libraryId: string): Promise<StoredLibrary | null> {
    const saved = this.libraries.get(libraryId);
    return saved ? structuredClone(saved) : null;
  }

  async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    const next = applyPatch(this.libraries.get(libraryId) ?? null, structuredClone(patch));
    this.libraries.set(libraryId, next);
    if (patch.layout) this.last = libraryId;
  }

  async lastLayout(): Promise<LibraryLayout | null> {
    const layout = this.last === null ? null : this.libraries.get(this.last)?.layout;
    return layout ? structuredClone(layout) : null;
  }
}

const DB_VERSION = 1;
const META = 'meta';
const OUTBOX = 'outbox';
const STATE = 'state';

interface MetaRecord {
  readonly libraryId: string;
  readonly deviceId: string;
  readonly nextSeq: number;
  readonly sync: SyncBookkeeping | null;
  readonly layout?: LibraryLayout | null;
  /** When `layout` was last saved (ms), to find the last library opened. */
  readonly layoutSavedAt?: number;
}

/** Markers share the meta store under keys no library ID can take (library IDs are UUIDs). */
const MARKER_PREFIX = 'marker:';

interface MarkerRecord {
  readonly libraryId: string;
  readonly marker: string;
}

interface OutboxRecord {
  readonly libraryId: string;
  readonly seq: number;
  readonly op: OpEnvelope;
}

interface StateRecord {
  readonly libraryId: string;
  readonly state: SerializedStore;
}

function promised<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Browser persistence: one IndexedDB database per account (`photonamous:<sub>`)
 * holding any number of libraries, keyed by library ID.
 */
export class IndexedDbLocalStore implements LocalStore {
  private readonly name: string;
  private db: Promise<IDBDatabase> | null = null;
  /** The open connection, once `db` has resolved. */
  private current: IDBDatabase | null = null;

  constructor(databaseName: string) {
    this.name = databaseName;
  }

  async load(libraryId: string): Promise<StoredLibrary | null> {
    const tx = await this.transaction([META, OUTBOX, STATE], 'readonly');
    const done = completed(tx);
    const range = IDBKeyRange.bound([libraryId, 0], [libraryId, Number.MAX_SAFE_INTEGER]);
    const [metaResult, outboxResult, stateResult] = await Promise.all([
      promised(tx.objectStore(META).get(libraryId)),
      promised(tx.objectStore(OUTBOX).getAll(range)),
      promised(tx.objectStore(STATE).get(libraryId)),
    ]);
    await done;
    const meta = metaResult as MetaRecord | undefined;
    const outbox = outboxResult as OutboxRecord[];
    const state = stateResult as StateRecord | undefined;
    if (!meta) return null;
    return {
      deviceId: meta.deviceId,
      nextSeq: meta.nextSeq,
      outbox: outbox.sort((a, b) => a.seq - b.seq).map((r) => r.op),
      state: state?.state ?? null,
      sync: meta.sync,
      layout: meta.layout ?? null,
    };
  }

  async getMarker(key: string): Promise<string | null> {
    const tx = await this.transaction([META], 'readonly');
    const done = completed(tx);
    const record = (await promised(tx.objectStore(META).get(`${MARKER_PREFIX}${key}`))) as MarkerRecord | undefined;
    await done;
    return record?.marker ?? null;
  }

  async setMarker(key: string, value: string | null): Promise<void> {
    const tx = await this.transaction([META], 'readwrite');
    const done = completed(tx);
    const id = `${MARKER_PREFIX}${key}`;
    if (value === null) tx.objectStore(META).delete(id);
    else tx.objectStore(META).put({ libraryId: id, marker: value } satisfies MarkerRecord);
    await done;
  }

  async lastLayout(): Promise<LibraryLayout | null> {
    const tx = await this.transaction([META], 'readonly');
    const done = completed(tx);
    const all = (await promised(tx.objectStore(META).getAll())) as MetaRecord[];
    await done;
    let best: MetaRecord | null = null;
    for (const m of all) {
      if (m.layout && (best === null || (m.layoutSavedAt ?? 0) > (best.layoutSavedAt ?? 0))) best = m;
    }
    return best?.layout ?? null;
  }

  async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    const tx = await this.transaction([META, OUTBOX, STATE], 'readwrite');
    const done = completed(tx);
    try {
      const metaStore = tx.objectStore(META);
      const current = (await promised(metaStore.get(libraryId))) as MetaRecord | undefined;
      const deviceId = patch.deviceId ?? current?.deviceId;
      if (deviceId === undefined) throw new Error('The first write for a library must set its device ID');
      const meta: MetaRecord = {
        libraryId,
        deviceId,
        nextSeq: patch.nextSeq ?? current?.nextSeq ?? 1,
        sync: patch.sync ?? current?.sync ?? null,
        layout: patch.layout ?? current?.layout ?? null,
        layoutSavedAt: patch.layout ? Date.now() : (current?.layoutSavedAt ?? 0),
      };
      metaStore.put(meta);
      const outbox = tx.objectStore(OUTBOX);
      if (patch.removeOutboxThrough !== undefined && patch.removeOutboxThrough >= 0) {
        outbox.delete(IDBKeyRange.bound([libraryId, 0], [libraryId, patch.removeOutboxThrough]));
      }
      for (const op of patch.appendOutbox ?? []) {
        const record: OutboxRecord = { libraryId, seq: op.seq, op };
        outbox.put(record);
      }
      if (patch.state) {
        const record: StateRecord = { libraryId, state: patch.state };
        tx.objectStore(STATE).put(record);
      }
    } catch (error) {
      // All or nothing: a patch that fails part way must not leave half its writes.
      try {
        tx.abort();
      } catch {
        // Already finished or aborted.
      }
      await done.catch(() => undefined);
      throw error;
    }
    await done;
  }

  /**
   * A transaction on the open database. A connection the browser closed
   * (storage cleared, a newer version opened elsewhere, a crashed backing
   * store) refuses new transactions; the database is then opened again,
   * once, rather than every later write failing for the session.
   */
  private async transaction(stores: string[], mode: IDBTransactionMode): Promise<IDBTransaction> {
    const db = await this.open();
    try {
      return db.transaction(stores, mode);
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== 'InvalidStateError') throw error;
      this.forget(db);
      return (await this.open()).transaction(stores, mode);
    }
  }

  /** Drops a connection that can no longer be used, so the next call opens a new one. */
  private forget(db: IDBDatabase): void {
    if (this.current === db) {
      this.current = null;
      this.db = null;
    }
  }

  private open(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.name, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'libraryId' });
        if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX, { keyPath: ['libraryId', 'seq'] });
        if (!db.objectStoreNames.contains(STATE)) db.createObjectStore(STATE, { keyPath: 'libraryId' });
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab upgrading the database, or the browser closing it: let go, and open afresh next time.
        db.onversionchange = () => {
          db.close();
          this.forget(db);
        };
        db.onclose = () => this.forget(db);
        this.current = db;
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    });
    this.db = opening;
    // A failed open is not kept: the next call tries again.
    opening.catch(() => {
      if (this.db === opening) this.db = null;
    });
    return opening;
  }
}
