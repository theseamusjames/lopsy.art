/**
 * Moving a library's files into and out of the storage's trash, as a job
 * that survives the tab (review 2.7). Deleting or restoring photos records
 * the change first; the files then move here: a few at a time, kept on the
 * device until each has moved, so closing the tab carries on at the next
 * open instead of leaving originals outside the trash (or back in the
 * library with their files still in a trash that empties itself).
 *
 * A move asked again for the same file replaces the one waiting (a delete
 * undone at once never trashes the file). A move that has run is safe to
 * run again, so the record is saved now and then, not after every file.
 * What failed is reported once the job is idle; a restored photo whose
 * original stays in the trash is marked `originalStatus: 'trashed'` at
 * once, so the library says so before Check library runs.
 */

import type { AssetId, OriginalStatus } from '@lopsy/photos-core/library/types';
import { isStorageError } from '@lopsy/photos-core/storage/errors';
import type { FileId, StorageAdapter } from '@lopsy/photos-core/storage/types';

export type MoveDirection = 'trash' | 'untrash';

export interface FileMove {
  readonly fileId: FileId;
  readonly to: MoveDirection;
  /** The photo whose original this is; null for its previews and renders. */
  readonly assetId: AssetId | null;
}

/** Where the moves still to make are kept on this device, per library. */
export interface FileMoveStore {
  load(libraryId: string): Promise<readonly FileMove[]>;
  /** Replaces the library's record; an empty list clears it. */
  save(libraryId: string, moves: readonly FileMove[]): Promise<void>;
}

export interface FileMovesProgress {
  /** Moves asked for since the job was last idle. */
  readonly total: number;
  readonly done: number;
  readonly failed: number;
  /** What is being moved: to the trash, or out of it (the latest asked, when both wait). */
  readonly direction: MoveDirection;
  readonly running: boolean;
}

/** What failed once the job went idle: originals left outside the trash, and photos back whose originals stayed in it. */
export interface FileMovesReport {
  readonly notTrashed: number;
  readonly notRestored: number;
}

export interface FileMovesOptions {
  readonly libraryId: string;
  /** The session's adapter: it waits for sign-in and refuses writes the library may not make. */
  readonly adapter: Pick<StorageAdapter, 'trash' | 'untrash'>;
  readonly store: FileMoveStore;
  /** Records what a move found out about a photo's original. */
  readonly setOriginalStatus: (assetIds: readonly AssetId[], status: OriginalStatus) => void;
  /** Told once the job is idle with something failed. */
  readonly onReport: (report: FileMovesReport) => void;
  /** Told true while moves wait or run (the page-leave guard), false when the job is idle. */
  readonly onBusy?: (busy: boolean) => void;
  readonly concurrency?: number;
  /** How long apart the record is saved while moves run. */
  readonly saveEveryMs?: number;
}

const IDLE: FileMovesProgress = { total: 0, done: 0, failed: 0, direction: 'trash', running: false };

export class FileMoves {
  /** Waiting moves by file, in the order asked. */
  private readonly waiting = new Map<FileId, FileMove>();
  private readonly running = new Map<FileId, FileMove>();
  private readonly listeners = new Set<() => void>();
  private progress: FileMovesProgress = IDLE;
  private total = 0;
  private done = 0;
  private notTrashed = 0;
  private notRestored = 0;
  private lastSave = 0;
  private direction: MoveDirection = 'trash';
  private saving: Promise<void> = Promise.resolve();
  private stopped = false;
  private idle: { promise: Promise<void>; resolve: () => void } | null = null;
  private readonly concurrency: number;
  private readonly saveEveryMs: number;

  constructor(private readonly options: FileMovesOptions) {
    this.concurrency = options.concurrency ?? 4;
    this.saveEveryMs = options.saveEveryMs ?? 2000;
  }

  /** Carries on with moves a closed tab left. */
  async resume(): Promise<void> {
    const left = await this.options.store.load(this.options.libraryId);
    if (left.length > 0) await this.add(left);
  }

  /**
   * Adds moves and saves them on this device before resolving: from then on
   * they are made even if the tab closes. A move for a file already waiting
   * replaces it.
   */
  async add(moves: readonly FileMove[]): Promise<void> {
    if (this.stopped || moves.length === 0) return;
    for (const move of moves) {
      this.direction = move.to;
      if (!this.waiting.delete(move.fileId)) this.total += 1;
      this.waiting.set(move.fileId, move);
    }
    await this.save();
    this.pump();
  }

  getProgress(): FileMovesProgress {
    return this.progress;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Resolves when nothing waits or runs (tests; the page-leave guard asks `getProgress`). */
  whenIdle(): Promise<void> {
    if (this.waiting.size === 0 && this.running.size === 0) return Promise.resolve();
    if (this.idle === null) {
      let resolve = () => {};
      const promise = new Promise<void>((r) => (resolve = r));
      this.idle = { promise, resolve };
    }
    return this.idle.promise;
  }

  /** Stops starting moves (the library closes); what waits stays saved for the next open. */
  stop(): void {
    this.stopped = true;
    this.waiting.clear();
    this.update();
    this.idle?.resolve();
    this.idle = null;
  }

  private pending(): FileMove[] {
    return [...this.running.values(), ...this.waiting.values()];
  }

  private save(): Promise<void> {
    // Once stopped, the record keeps what was left for the next open.
    if (this.stopped) return this.saving;
    this.lastSave = Date.now();
    const moves = this.pending();
    this.saving = this.saving
      .then(() => this.options.store.save(this.options.libraryId, moves))
      .catch((error: unknown) => console.warn('The files still to move could not be saved on this device', error));
    return this.saving;
  }

  private pump(): void {
    while (!this.stopped && this.running.size < this.concurrency) {
      const next = this.waiting.values().next();
      if (next.done) break;
      const move = next.value;
      this.waiting.delete(move.fileId);
      this.running.set(move.fileId, move);
      void this.make(move);
    }
    this.update();
  }

  private async make(move: FileMove): Promise<void> {
    let ok = true;
    let gone = false;
    try {
      await (move.to === 'trash' ? this.options.adapter.trash(move.fileId) : this.options.adapter.untrash(move.fileId));
    } catch (error) {
      // Already gone: in the trash for good, or deleted. A file going to the trash is where it should be.
      gone = isStorageError(error) && error.code === 'not-found';
      ok = gone && move.to === 'trash';
      if (!gone) console.warn(`A file could not be moved ${move.to === 'trash' ? 'to' : 'out of'} the trash`, error);
    }
    this.running.delete(move.fileId);
    this.done += 1;
    if (!ok && move.assetId !== null) {
      if (move.to === 'trash') this.notTrashed += 1;
      else {
        this.notRestored += 1;
        this.mark(move.assetId, gone ? 'missing' : 'trashed');
      }
    }
    if (this.waiting.size === 0 && this.running.size === 0) this.finish();
    else {
      if (Date.now() - this.lastSave >= this.saveEveryMs) void this.save();
      this.pump();
    }
  }

  private mark(assetId: AssetId, status: OriginalStatus): void {
    try {
      this.options.setOriginalStatus([assetId], status);
    } catch (error) {
      console.warn('The original’s state could not be recorded', error);
    }
  }

  private finish(): void {
    const report = { notTrashed: this.notTrashed, notRestored: this.notRestored };
    this.total = 0;
    this.done = 0;
    this.notTrashed = 0;
    this.notRestored = 0;
    void this.save();
    this.update();
    if (report.notTrashed > 0 || report.notRestored > 0) this.options.onReport(report);
    this.idle?.resolve();
    this.idle = null;
  }

  private update(): void {
    const busy = this.waiting.size > 0 || this.running.size > 0;
    const wasBusy = this.progress.running;
    const failed = this.notTrashed + this.notRestored;
    const next: FileMovesProgress = busy ? { total: this.total, done: this.done, failed, direction: this.direction, running: true } : IDLE;
    if (
      next.total === this.progress.total &&
      next.done === this.progress.done &&
      next.failed === this.progress.failed &&
      next.direction === this.progress.direction &&
      next.running === this.progress.running
    ) {
      return;
    }
    this.progress = next;
    if (busy !== wasBusy) this.options.onBusy?.(busy);
    for (const listener of this.listeners) listener();
  }
}

/** The moves a closed tab left, in IndexedDB on this device, one record per library. */
export class IndexedDbFileMoveStore implements FileMoveStore {
  private static readonly DB = 'photonamous-file-moves';
  private static readonly STORE = 'moves';

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(IndexedDbFileMoveStore.DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(IndexedDbFileMoveStore.STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'));
    });
  }

  private async run<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(IndexedDbFileMoveStore.STORE, mode);
        const request = body(tx.objectStore(IndexedDbFileMoveStore.STORE));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      });
    } finally {
      db.close();
    }
  }

  async load(libraryId: string): Promise<readonly FileMove[]> {
    const value: unknown = await this.run('readonly', (store) => store.get(libraryId));
    return Array.isArray(value) ? value.filter(isFileMove) : [];
  }

  async save(libraryId: string, moves: readonly FileMove[]): Promise<void> {
    if (moves.length === 0) await this.run('readwrite', (store) => store.delete(libraryId));
    else await this.run('readwrite', (store) => store.put([...moves], libraryId));
  }
}

/** What IndexedDB gave back is a move this build can make; anything else is dropped. */
export function isFileMove(value: unknown): value is FileMove {
  if (typeof value !== 'object' || value === null) return false;
  const fileId: unknown = Reflect.get(value, 'fileId');
  const to: unknown = Reflect.get(value, 'to');
  const assetId: unknown = Reflect.get(value, 'assetId');
  return typeof fileId === 'string' && (to === 'trash' || to === 'untrash') && (assetId === null || typeof assetId === 'string');
}

/** Keeps the moves in memory: tests, and a device whose IndexedDB cannot be opened. */
export class MemoryFileMoveStore implements FileMoveStore {
  readonly records = new Map<string, readonly FileMove[]>();
  async load(libraryId: string): Promise<readonly FileMove[]> {
    return this.records.get(libraryId) ?? [];
  }
  async save(libraryId: string, moves: readonly FileMove[]): Promise<void> {
    if (moves.length === 0) this.records.delete(libraryId);
    else this.records.set(libraryId, [...moves]);
  }
}
