/**
 * What a device keeps about a library between sessions (spec 6.6, On the
 * device): its device ID and next sequence number, the outbox, the merged
 * state it has applied and the sync bookkeeping. Everything except the
 * outbox can be rebuilt from storage; the outbox cannot, so every write
 * that touches it is atomic with the sequence counter. The merged state is
 * one row per entity and per version history (`StateRow`), so a save
 * writes what changed, not the whole store (2.4).
 */

import { isHlc } from './hlc';
import { isDeviceId } from './ids';
import type { StateRow } from './merge-store';
import { isVersionVector, type VersionVector } from './snapshot';
import type { LibraryLayout, OpEnvelope } from './types';
import { validateEnvelope } from './validate';
import { isRecord } from '../core/json';
import { LibraryError } from '../core/errors';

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
  /** The saved merged state; null when none is complete (never saved, or a rewrite was cut short). */
  readonly state: SavedState | null;
  readonly sync: SyncBookkeeping | null;
  /** The library's folders, so it opens while storage is unreachable. */
  readonly layout: LibraryLayout | null;
}

/** The merged state as saved: its rows, unchecked (`MergeStore.fromRows` checks them), and the clock bound. */
export interface SavedState {
  readonly maxHlc: string | null;
  readonly rows: readonly unknown[];
}

/** Marks the saved rows as a whole state, held up to `maxHlc`. */
export interface StateMark {
  readonly maxHlc: string | null;
}

/** One atomic change to a library's saved data. Absent parts are left as they are. */
export interface LocalStorePatch {
  readonly deviceId?: string;
  readonly nextSeq?: number;
  readonly appendOutbox?: readonly OpEnvelope[];
  /** Removes outbox ops with seq at or below this. */
  readonly removeOutboxThrough?: number;
  /**
   * Deletes every saved state row first, and marks the saved state as not
   * complete until a patch with `stateComplete` lands (a state rebuilt from
   * storage is written in several transactions).
   */
  readonly clearRows?: boolean;
  /** State rows to put, each replacing the row of its key. */
  readonly rows?: readonly StateRow[];
  /** The rows saved now make a whole state. */
  readonly stateComplete?: StateMark;
  readonly sync?: SyncBookkeeping;
  /** Also makes this the library `lastLayout()` returns. */
  readonly layout?: LibraryLayout;
  /**
   * The session writing. When set, the write is refused (`LibraryTakenOverError`)
   * unless this session's claim is still the library's owner marker
   * (`ownerMarker`): a tab that took the library over has claimed it since.
   */
  readonly owner?: string;
}

/** The marker naming the session that owns a library on this device (set with `setMarker` at open). */
export function ownerMarker(libraryId: string): string {
  return `owner:${libraryId}`;
}

/** A write by a session whose library another tab has since claimed. */
export class LibraryTakenOverError extends LibraryError {
  constructor() {
    super('taken-over', 'The library was opened in another tab');
    this.name = 'LibraryTakenOverError';
  }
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

interface MemoryLibrary {
  readonly saved: Omit<StoredLibrary, 'state'>;
  readonly mark: StateMark | null;
  readonly rows: Map<string, StateRow>;
}

function applyPatch(current: Omit<StoredLibrary, 'state'> | null, patch: LocalStorePatch): Omit<StoredLibrary, 'state'> {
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
    sync: patch.sync ?? current?.sync ?? null,
    layout: patch.layout ?? current?.layout ?? null,
  };
}

/** For tests and for running without persistence. Data is copied in and out, as a real store would. */
export class MemoryLocalStore implements LocalStore {
  private readonly libraries = new Map<string, MemoryLibrary>();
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
    const library = this.libraries.get(libraryId);
    if (!library) return null;
    const state: SavedState | null = library.mark ? { maxHlc: library.mark.maxHlc, rows: [...library.rows.values()] } : null;
    return structuredClone({ ...library.saved, state });
  }

  async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    if (patch.owner !== undefined && this.markers.get(ownerMarker(libraryId)) !== patch.owner) {
      throw new LibraryTakenOverError();
    }
    const copy = structuredClone(patch);
    const current = this.libraries.get(libraryId);
    const saved = applyPatch(current?.saved ?? null, copy);
    const rows = current?.rows ?? new Map<string, StateRow>();
    let mark = current?.mark ?? null;
    if (copy.clearRows) {
      rows.clear();
      mark = null;
    }
    for (const row of copy.rows ?? []) rows.set(row.key, row);
    if (copy.stateComplete) mark = copy.stateComplete;
    this.libraries.set(libraryId, { saved, mark, rows });
    if (patch.layout) this.last = libraryId;
  }

  async lastLayout(): Promise<LibraryLayout | null> {
    const layout = this.last === null ? null : this.libraries.get(this.last)?.saved.layout;
    return layout ? structuredClone(layout) : null;
  }
}

/**
 * The shape of a library's records on the device. A record of any other
 * schema is not migrated: it is discarded and the library read again from
 * storage (its unsent outbox is lost with it).
 */
export const LOCAL_SCHEMA = 2;

const LAYOUT_KEYS = [
  'libraryId',
  'rootId',
  'originalsId',
  'documentsId',
  'exportsId',
  'dataId',
  'journalId',
  'snapshotsId',
  'previewsId',
  'devicesId',
] as const satisfies readonly (keyof LibraryLayout)[];

function isCount(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

export function isLibraryLayout(value: unknown): value is LibraryLayout {
  return isRecord(value) && LAYOUT_KEYS.every((k) => typeof value[k] === 'string' && value[k] !== '');
}

function parseBookkeeping(value: unknown): SyncBookkeeping | string {
  if (!isRecord(value)) return 'sync is not an object';
  const { vector, appliedAhead, snapshot, opsSinceSnapshot, flushedSeq, lastSyncedAt, changeCursor, unreadable } = value;
  if (!isVersionVector(vector)) return 'sync.vector is invalid';
  if (!isRecord(appliedAhead) || !Object.entries(appliedAhead).every(([d, names]) => isDeviceId(d) && isStringList(names))) {
    return 'sync.appliedAhead is invalid';
  }
  if (!isStringOrNull(snapshot)) return 'sync.snapshot is invalid';
  if (!isCount(opsSinceSnapshot, 0) || !isCount(flushedSeq, 0)) return 'sync counts are invalid';
  if (!isStringOrNull(lastSyncedAt)) return 'sync.lastSyncedAt is invalid';
  if (changeCursor !== undefined && !isStringOrNull(changeCursor)) return 'sync.changeCursor is invalid';
  if (unreadable !== undefined && !isStringList(unreadable)) return 'sync.unreadable is invalid';
  return {
    vector,
    appliedAhead: appliedAhead as Record<string, string[]>,
    snapshot,
    opsSinceSnapshot,
    flushedSeq,
    lastSyncedAt,
    changeCursor: changeCursor ?? null,
    ...(unreadable !== undefined ? { unreadable } : {}),
  };
}

/**
 * Checks a library's records as read back from IndexedDB, which another
 * version of the app (or a damaged disk) may have written: the reason it
 * is refused, or the library. The state rows are checked when they are
 * loaded (`MergeStore.fromRows`, which falls back to storage).
 */
export function parseStoredLibrary(meta: unknown, outbox: readonly unknown[], rows: readonly unknown[]): StoredLibrary | string {
  if (!isRecord(meta)) return 'meta is not an object';
  if (meta.schema !== LOCAL_SCHEMA) return `schema ${String(meta.schema)} is not ${LOCAL_SCHEMA}`;
  const { deviceId, nextSeq } = meta;
  if (!isDeviceId(deviceId)) return 'deviceId is invalid';
  if (!isCount(nextSeq, 1)) return 'nextSeq is invalid';
  let sync: SyncBookkeeping | null = null;
  if (meta.sync !== null && meta.sync !== undefined) {
    const parsed = parseBookkeeping(meta.sync);
    if (typeof parsed === 'string') return parsed;
    sync = parsed;
  }
  const layout = meta.layout ?? null;
  if (layout !== null && !isLibraryLayout(layout)) return 'layout is invalid';
  const ops: OpEnvelope[] = [];
  for (const record of outbox) {
    const op = isRecord(record) ? validateEnvelope(record.op) : 'outbox record is not an object';
    if (typeof op === 'string') return `outbox: ${op}`;
    if (op.device !== deviceId || (record as { seq?: unknown }).seq !== op.seq) return 'outbox: op belongs to another device or seq';
    ops.push(op);
  }
  let state: SavedState | null = null;
  const mark = meta.state ?? null;
  if (mark !== null) {
    if (!isRecord(mark) || (mark.maxHlc !== null && !isHlc(mark.maxHlc))) return 'state mark is invalid';
    const saved: unknown[] = [];
    for (const record of rows) {
      if (!isRecord(record) || !isRecord(record.row)) return 'state row is not an object';
      saved.push(record.row);
    }
    state = { maxHlc: mark.maxHlc, rows: saved };
  }
  return { deviceId, nextSeq, outbox: ops.sort((a, b) => a.seq - b.seq), state, sync, layout };
}

const DB_VERSION = 2;
const META = 'meta';
const OUTBOX = 'outbox';
/** One row per entity and per version history, keyed [libraryId, StateRow.key]. */
const ROWS = 'rows';
/** The single-row state of database version 1; deleted on upgrade (no data is carried over). */
const OLD_STATE = 'state';

interface MetaRecord {
  /** `LOCAL_SCHEMA` when written. */
  readonly schema: number;
  readonly libraryId: string;
  readonly deviceId: string;
  readonly nextSeq: number;
  readonly sync: SyncBookkeeping | null;
  readonly layout?: LibraryLayout | null;
  /** When `layout` was last saved (ms), to find the last library opened. */
  readonly layoutSavedAt?: number;
  /** Set when the saved rows make a whole state; null while none is complete. */
  readonly state?: StateMark | null;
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

interface RowRecord {
  readonly libraryId: string;
  readonly key: string;
  readonly row: StateRow;
}

/** Every state row of a library. */
function rowRange(libraryId: string): IDBKeyRange {
  // Array keys sort after strings, so [id, []] is above every [id, key].
  return IDBKeyRange.bound([libraryId, ''], [libraryId, []]);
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
    const tx = await this.transaction([META, OUTBOX, ROWS], 'readonly');
    const done = completed(tx);
    const range = IDBKeyRange.bound([libraryId, 0], [libraryId, Number.MAX_SAFE_INTEGER]);
    const [metaResult, outboxResult, rowResults] = await Promise.all([
      promised(tx.objectStore(META).get(libraryId)),
      promised(tx.objectStore(OUTBOX).getAll(range)),
      promised(tx.objectStore(ROWS).getAll(rowRange(libraryId))),
    ]);
    await done;
    if (metaResult === undefined) return null;
    const parsed = parseStoredLibrary(metaResult, outboxResult as unknown[], rowResults as unknown[]);
    if (typeof parsed !== 'string') return parsed;
    console.warn(`Discarding the library saved on this device (${parsed}); reading it again from storage`);
    await this.discard(libraryId);
    return null;
  }

  /** Deletes everything saved for a library, so a fresh copy is made from storage. */
  private async discard(libraryId: string): Promise<void> {
    const tx = await this.transaction([META, OUTBOX, ROWS], 'readwrite');
    const done = completed(tx);
    tx.objectStore(META).delete(libraryId);
    tx.objectStore(OUTBOX).delete(IDBKeyRange.bound([libraryId, 0], [libraryId, Number.MAX_SAFE_INTEGER]));
    tx.objectStore(ROWS).delete(rowRange(libraryId));
    await done;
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
    const all = (await promised(tx.objectStore(META).getAll())) as unknown[];
    await done;
    let best: { layout: LibraryLayout; at: number } | null = null;
    for (const m of all) {
      // Markers have no layout; a record of another schema is discarded when its library loads.
      if (!isRecord(m) || m.schema !== LOCAL_SCHEMA || !isLibraryLayout(m.layout)) continue;
      const at = typeof m.layoutSavedAt === 'number' ? m.layoutSavedAt : 0;
      if (best === null || at > best.at) best = { layout: m.layout, at };
    }
    return best?.layout ?? null;
  }

  async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    const tx = await this.transaction([META, OUTBOX, ROWS], 'readwrite');
    const done = completed(tx);
    try {
      const metaStore = tx.objectStore(META);
      const [currentResult, ownerResult] = await Promise.all([
        promised(metaStore.get(libraryId)),
        patch.owner === undefined ? undefined : promised(metaStore.get(`${MARKER_PREFIX}${ownerMarker(libraryId)}`)),
      ]);
      // Checked inside the transaction: a claim made after it was created waits for it, and one made before is seen.
      if (patch.owner !== undefined && (ownerResult as MarkerRecord | undefined)?.marker !== patch.owner) {
        throw new LibraryTakenOverError();
      }
      const current = currentResult as MetaRecord | undefined;
      const deviceId = patch.deviceId ?? current?.deviceId;
      if (deviceId === undefined) throw new Error('The first write for a library must set its device ID');
      const meta: MetaRecord = {
        schema: LOCAL_SCHEMA,
        libraryId,
        deviceId,
        nextSeq: patch.nextSeq ?? current?.nextSeq ?? 1,
        sync: patch.sync ?? current?.sync ?? null,
        layout: patch.layout ?? current?.layout ?? null,
        layoutSavedAt: patch.layout ? Date.now() : (current?.layoutSavedAt ?? 0),
        state: patch.stateComplete ?? (patch.clearRows ? null : (current?.state ?? null)),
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
      const rows = tx.objectStore(ROWS);
      if (patch.clearRows) rows.delete(rowRange(libraryId));
      for (const row of patch.rows ?? []) {
        const record: RowRecord = { libraryId, key: row.key, row };
        rows.put(record);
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
        if (db.objectStoreNames.contains(OLD_STATE)) db.deleteObjectStore(OLD_STATE);
        if (!db.objectStoreNames.contains(ROWS)) db.createObjectStore(ROWS, { keyPath: ['libraryId', 'key'] });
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
