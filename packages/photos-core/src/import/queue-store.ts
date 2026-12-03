/**
 * The import queue (spec 6.7, 6.8): what an import job must remember to
 * carry on after a reload. The file content itself is in staging.
 *
 * Stored as one small header row per job and one row per item, so the
 * many updates an item gets as it moves (seven a file, and a heartbeat)
 * each write one small row, not the whole job. What comes back is parsed,
 * never trusted by cast: a row of another shape, or another `schema`, is
 * left out. The job's starting recipe is stored as its paths, read back
 * with `recipeFromPaths` as every stored recipe is.
 */

import { recipeFromPaths, recipeToPaths, type Recipe } from '../library/recipe';
import type { AlbumId, AssetId } from '../library/types';
import type { ImportItemState, ImportOptions } from './types';

/** The stored rows' shape. A row of another schema is not read (there are no users to keep older rows for). */
export const QUEUE_SCHEMA = 2;

export interface ImportItemRecord {
  readonly index: number;
  readonly fileName: string;
  readonly byteSize: number;
  readonly lastModified: number;
  /** Chosen when the job starts; carried by the original's tags and previews. */
  readonly plannedAssetId: AssetId;
  readonly sha256: string | null;
  readonly state: ImportItemState;
  readonly assetId: AssetId | null;
  readonly error: string | null;
  /** Where the file's copy is staged (importer.ts `itemStagingKey`); null until it is. */
  readonly stagingKey: string | null;
  /** True once the photo's `.xmp` sidecar is staged too, under `sidecarStagingKey(stagingKey)`. */
  readonly sidecarStaged?: boolean;
  /** The pair partner, settled before the file is staged. */
  readonly pairedWith: AssetId | null;
  /** Where the original goes under `Originals/`, once chosen. */
  readonly folderSegments: readonly string[] | null;
  readonly destinationName: string | null;
  /**
   * In an interrupted record: the file was never staged on this device (or
   * its copy is gone), so only choosing it again can finish it.
   */
  readonly needsFile?: boolean;
  /** Its upload began: if the job is stopped before it reaches the library, Drive may hold part of it, to trash. */
  readonly uploadStarted?: boolean;
}

export interface ImportJobRecord {
  readonly id: string;
  readonly libraryId: string;
  /** ISO 8601. */
  readonly createdAt: string;
  readonly options: ImportOptions;
  readonly recipe: Recipe | null;
  readonly keywords: readonly string[] | null;
  readonly albumId: AlbumId | null;
  readonly items: readonly ImportItemRecord[];
  /** The tab running the job; null once it stopped. Another tab resumes it only when the lease expired. */
  readonly owner?: string | null;
  /** ISO 8601; the owner renews it while the job runs. */
  readonly heartbeatAt?: string | null;
  /**
   * Not a job to run: what a reload left of one (import/interrupted.ts).
   * Its items are every file the job had, so choosing the same files again
   * can be matched against them; `resumeImports` leaves it alone.
   */
  readonly interrupted?: boolean;
  /** Stop was pressed: never resumed; what it half did is cleared away (`resumeImports` finishes that after a reload). */
  readonly stopped?: boolean;
}

export interface ImportQueueStore {
  saveJob(job: ImportJobRecord): Promise<void>;
  /** Merges `patch` into one item; no-op when the job or item is gone. */
  updateItem(jobId: string, index: number, patch: Partial<ImportItemRecord>): Promise<void>;
  listJobs(libraryId: string): Promise<ImportJobRecord[]>;
  deleteJob(jobId: string): Promise<void>;
  /** Sets the job's owner and heartbeat (null owner releases it); no-op when the job is gone. */
  heartbeat(jobId: string, owner: string | null, at: string): Promise<void>;
  /**
   * Atomically saves `job` in place of `replaces`, but only if each of them
   * is still stored as it was read: false, changing nothing, when one is
   * gone (claimed by someone else) or its header changed (its owner renewed
   * it). Only the headers are read.
   */
  claimJobs(job: ImportJobRecord, replaces: readonly ImportJobRecord[]): Promise<boolean>;
}

/** A job's header row: everything but its items. */
export interface JobRow {
  readonly schema: number;
  readonly id: string;
  readonly libraryId: string;
  readonly createdAt: string;
  readonly options: ImportOptions;
  readonly recipePaths: Readonly<Record<string, unknown>> | null;
  readonly keywords: readonly string[] | null;
  readonly albumId: AlbumId | null;
  readonly owner: string | null;
  readonly heartbeatAt: string | null;
  readonly interrupted: boolean;
  readonly stopped: boolean;
}

/** One item's row, keyed by its job and index. */
export interface ItemRow extends ImportItemRecord {
  readonly schema: number;
  readonly jobId: string;
}

export function jobRow(job: ImportJobRecord): JobRow {
  return {
    schema: QUEUE_SCHEMA,
    id: job.id,
    libraryId: job.libraryId,
    createdAt: job.createdAt,
    options: job.options,
    recipePaths: job.recipe ? { ...recipeToPaths(job.recipe) } : null,
    keywords: job.keywords,
    albumId: job.albumId,
    owner: job.owner ?? null,
    heartbeatAt: job.heartbeatAt ?? null,
    interrupted: job.interrupted === true,
    stopped: job.stopped === true,
  };
}

export function itemRows(job: ImportJobRecord): ItemRow[] {
  return job.items.map((item) => ({ ...item, schema: QUEUE_SCHEMA, jobId: job.id }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isString = (v: unknown): v is string => typeof v === 'string';
const isStringOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString);
const ITEM_STATES: ReadonlySet<string> = new Set<ImportItemState>([
  'queued',
  'reading',
  'staged',
  'uploading',
  'verifying',
  'duplicate',
  'unsupported',
  'done',
  'failed',
  'skipped',
  'stopped',
]);

function parseOptions(value: unknown): ImportOptions | null {
  if (!isRecord(value)) return null;
  const { skipDuplicates, rawPlusJpeg, concurrency, applySidecars, presetId } = value;
  if (typeof skipDuplicates !== 'boolean' || (rawPlusJpeg !== 'both' && rawPlusJpeg !== 'raw-only') || typeof concurrency !== 'number') return null;
  return {
    skipDuplicates,
    rawPlusJpeg,
    concurrency,
    ...(typeof applySidecars === 'boolean' ? { applySidecars } : {}),
    ...(isString(presetId) ? { presetId } : {}),
  };
}

/** A stored header row, or null when it is not one this build wrote. */
export function parseJobRow(value: unknown): JobRow | null {
  if (!isRecord(value) || value.schema !== QUEUE_SCHEMA) return null;
  const options = parseOptions(value.options);
  const { id, libraryId, createdAt, recipePaths, keywords, albumId, owner, heartbeatAt, interrupted, stopped } = value;
  if (!isString(id) || !isString(libraryId) || !isString(createdAt) || !options) return null;
  if (recipePaths !== null && !isRecord(recipePaths)) return null;
  if (keywords !== null && !isStrings(keywords)) return null;
  if (!isStringOrNull(albumId) || !isStringOrNull(owner) || !isStringOrNull(heartbeatAt)) return null;
  if (typeof interrupted !== 'boolean' || typeof stopped !== 'boolean') return null;
  return { schema: QUEUE_SCHEMA, id, libraryId, createdAt, options, recipePaths, keywords, albumId, owner, heartbeatAt, interrupted, stopped };
}

/** A stored item row, or null when it is not one this build wrote. */
export function parseItemRow(value: unknown): ItemRow | null {
  if (!isRecord(value) || value.schema !== QUEUE_SCHEMA) return null;
  const v = value;
  if (!isString(v.jobId) || !isCount(v.index) || !isString(v.fileName) || !isCount(v.byteSize) || typeof v.lastModified !== 'number') return null;
  if (!isString(v.plannedAssetId) || !isStringOrNull(v.sha256) || !isString(v.state) || !ITEM_STATES.has(v.state)) return null;
  if (!isStringOrNull(v.assetId) || !isStringOrNull(v.error) || !isStringOrNull(v.stagingKey) || !isStringOrNull(v.pairedWith)) return null;
  if (v.folderSegments !== null && !isStrings(v.folderSegments)) return null;
  if (!isStringOrNull(v.destinationName)) return null;
  return {
    schema: QUEUE_SCHEMA,
    jobId: v.jobId,
    index: v.index,
    fileName: v.fileName,
    byteSize: v.byteSize,
    lastModified: v.lastModified,
    plannedAssetId: v.plannedAssetId,
    sha256: v.sha256,
    state: v.state as ImportItemState,
    assetId: v.assetId,
    error: v.error,
    stagingKey: v.stagingKey,
    pairedWith: v.pairedWith,
    folderSegments: v.folderSegments,
    destinationName: v.destinationName,
    ...(v.sidecarStaged === true ? { sidecarStaged: true } : {}),
    ...(v.needsFile === true ? { needsFile: true } : {}),
    ...(v.uploadStarted === true ? { uploadStarted: true } : {}),
  };
}

/** The job a header and its item rows make, its items in index order. */
export function jobFromRows(header: JobRow, items: readonly ItemRow[]): ImportJobRecord {
  return {
    id: header.id,
    libraryId: header.libraryId,
    createdAt: header.createdAt,
    options: header.options,
    recipe: header.recipePaths ? recipeFromPaths(header.recipePaths) : null,
    keywords: header.keywords,
    albumId: header.albumId,
    items: [...items]
      .sort((a, b) => a.index - b.index)
      .map(({ schema: _schema, jobId: _jobId, ...item }) => item),
    owner: header.owner,
    heartbeatAt: header.heartbeatAt,
    ...(header.interrupted ? { interrupted: true } : {}),
    ...(header.stopped ? { stopped: true } : {}),
  };
}

/** Whether a stored header is still as `read` was: what changes after a job is saved is its lease and its stop. */
function sameHeader(stored: JobRow | null, read: ImportJobRecord): boolean {
  return stored !== null && stored.owner === (read.owner ?? null) && stored.heartbeatAt === (read.heartbeatAt ?? null) && stored.stopped === (read.stopped === true);
}

function warnDropped(what: string): void {
  console.warn(`Import queue: a stored ${what} of another shape was left out`);
}

/** The queue in memory, through the same rows and parsers as IndexedDB. */
export class MemoryImportQueueStore implements ImportQueueStore {
  private readonly headers = new Map<string, unknown>();
  /** Keyed `${jobId}\u0000${index}`. */
  private readonly items = new Map<string, unknown>();

  /** Every stored job, parsed, by id (for tests). */
  get jobs(): ReadonlyMap<string, ImportJobRecord> {
    const out = new Map<string, ImportJobRecord>();
    for (const id of this.headers.keys()) {
      const job = this.read(id);
      if (job) out.set(id, job);
    }
    return out;
  }

  private itemKey(jobId: string, index: number): string {
    return `${jobId}\u0000${index}`;
  }

  private read(id: string): ImportJobRecord | null {
    const header = parseJobRow(this.headers.get(id));
    if (!header) return null;
    const rows: ItemRow[] = [];
    for (const [key, value] of this.items) {
      if (!key.startsWith(`${id}\u0000`)) continue;
      const row = parseItemRow(value);
      if (row) rows.push(row);
      else warnDropped('item');
    }
    return jobFromRows(header, rows);
  }

  private dropItems(jobId: string): void {
    for (const key of [...this.items.keys()]) if (key.startsWith(`${jobId}\u0000`)) this.items.delete(key);
  }

  private write(job: ImportJobRecord): void {
    this.dropItems(job.id);
    this.headers.set(job.id, structuredClone(jobRow(job)));
    for (const row of itemRows(job)) this.items.set(this.itemKey(job.id, row.index), structuredClone(row));
  }

  async saveJob(job: ImportJobRecord): Promise<void> {
    this.write(job);
  }

  async updateItem(jobId: string, index: number, patch: Partial<ImportItemRecord>): Promise<void> {
    const key = this.itemKey(jobId, index);
    const row = parseItemRow(this.items.get(key));
    if (row) this.items.set(key, structuredClone({ ...row, ...patch, index, jobId, schema: QUEUE_SCHEMA }));
  }

  async listJobs(libraryId: string): Promise<ImportJobRecord[]> {
    const out: ImportJobRecord[] = [];
    for (const id of this.headers.keys()) {
      const job = this.read(id);
      if (job && job.libraryId === libraryId) out.push(job);
    }
    return out;
  }

  async deleteJob(jobId: string): Promise<void> {
    this.headers.delete(jobId);
    this.dropItems(jobId);
  }

  async heartbeat(jobId: string, owner: string | null, at: string): Promise<void> {
    const header = parseJobRow(this.headers.get(jobId));
    if (header) this.headers.set(jobId, { ...header, owner, heartbeatAt: at });
  }

  async claimJobs(job: ImportJobRecord, replaces: readonly ImportJobRecord[]): Promise<boolean> {
    if (!replaces.every((read) => sameHeader(parseJobRow(this.headers.get(read.id)), read))) return false;
    for (const read of replaces) await this.deleteJob(read.id);
    this.write(job);
    return true;
  }
}

const JOBS = 'jobs';
const ITEMS = 'items';
const DB_VERSION = 2;

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** Every item row of a job: its key range. */
function jobItems(jobId: string): IDBKeyRange {
  return IDBKeyRange.bound([jobId, 0], [jobId, Number.MAX_SAFE_INTEGER]);
}

/**
 * Browser-only: a store of job headers (by id, indexed by library) and a
 * store of item rows (by job and index). An item update reads and writes
 * that one row; a heartbeat, the header alone.
 */
export class IndexedDbImportQueueStore implements ImportQueueStore {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(name = 'photonamous-import-queue'): Promise<IndexedDbImportQueueStore> {
    const req = indexedDB.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Before version 2 a job was one row with its items: those are not read now (no users to keep them for).
      for (const store of [...db.objectStoreNames]) db.deleteObjectStore(store);
      db.createObjectStore(JOBS, { keyPath: 'id' }).createIndex('libraryId', 'libraryId');
      db.createObjectStore(ITEMS, { keyPath: ['jobId', 'index'] });
    };
    return new IndexedDbImportQueueStore(await request(req));
  }

  private putJob(tx: IDBTransaction, job: ImportJobRecord): void {
    const items = tx.objectStore(ITEMS);
    items.delete(jobItems(job.id));
    tx.objectStore(JOBS).put(jobRow(job));
    for (const row of itemRows(job)) items.put(row);
  }

  private deleteIn(tx: IDBTransaction, jobId: string): void {
    tx.objectStore(JOBS).delete(jobId);
    tx.objectStore(ITEMS).delete(jobItems(jobId));
  }

  async saveJob(job: ImportJobRecord): Promise<void> {
    const tx = this.db.transaction([JOBS, ITEMS], 'readwrite');
    this.putJob(tx, job);
    await done(tx);
  }

  async updateItem(jobId: string, index: number, patch: Partial<ImportItemRecord>): Promise<void> {
    const tx = this.db.transaction(ITEMS, 'readwrite');
    const store = tx.objectStore(ITEMS);
    const row = parseItemRow(await request(store.get([jobId, index])));
    if (row) store.put({ ...row, ...patch, index, jobId, schema: QUEUE_SCHEMA });
    await done(tx);
  }

  async listJobs(libraryId: string): Promise<ImportJobRecord[]> {
    const tx = this.db.transaction([JOBS, ITEMS], 'readonly');
    const headers = await request(tx.objectStore(JOBS).index('libraryId').getAll(libraryId));
    const out: ImportJobRecord[] = [];
    for (const value of headers) {
      const header = parseJobRow(value);
      if (!header) {
        warnDropped('job');
        continue;
      }
      const rows: ItemRow[] = [];
      for (const item of await request(tx.objectStore(ITEMS).getAll(jobItems(header.id)))) {
        const row = parseItemRow(item);
        if (row) rows.push(row);
        else warnDropped('item');
      }
      out.push(jobFromRows(header, rows));
    }
    return out;
  }

  async deleteJob(jobId: string): Promise<void> {
    const tx = this.db.transaction([JOBS, ITEMS], 'readwrite');
    this.deleteIn(tx, jobId);
    await done(tx);
  }

  async heartbeat(jobId: string, owner: string | null, at: string): Promise<void> {
    const tx = this.db.transaction(JOBS, 'readwrite');
    const store = tx.objectStore(JOBS);
    const header = parseJobRow(await request(store.get(jobId)));
    if (header) store.put({ ...header, owner, heartbeatAt: at });
    await done(tx);
  }

  /** One read-write transaction over the headers and items, so overlapping claims from any tab are serialized. */
  async claimJobs(job: ImportJobRecord, replaces: readonly ImportJobRecord[]): Promise<boolean> {
    const tx = this.db.transaction([JOBS, ITEMS], 'readwrite');
    const jobs = tx.objectStore(JOBS);
    let claimed = true;
    for (const read of replaces) {
      if (!sameHeader(parseJobRow(await request(jobs.get(read.id))), read)) {
        claimed = false;
        break;
      }
    }
    if (claimed) {
      for (const read of replaces) this.deleteIn(tx, read.id);
      this.putJob(tx, job);
    }
    await done(tx);
    return claimed;
  }

  close(): void {
    this.db.close();
  }
}
