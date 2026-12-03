/**
 * A BlobCache in a File System Access directory (an OPFS folder in the
 * browser): one file per key plus a small JSON index of sizes and use
 * times. A missing or damaged index is rebuilt from the directory listing;
 * on open the index and the listing are reconciled, so losing the index
 * loses nothing but the use times.
 *
 * Bookkeeping stays off the read path: `get` and `has` take no lock and
 * write nothing, use times live in memory, and the index is written a few
 * seconds after a change, on `flush`, and when the page is hidden. A put
 * writes its file before it takes the lock, which it holds only to update
 * the books and evict. Waits for the lock are limited in time.
 *
 * A download in progress is kept in part files (`<name>.part<n>`), outside
 * the books, so a later try continues from them; parts nobody resumed in a
 * week are deleted at open.
 */

import { sha256Hex } from '../storage/content-hash';
import { Mutex } from '../storage/mutex';
import type { DirectoryHandle, FileHandle } from '../storage/local-folder-adapter';
import { LruBook, type BlobCache, type BlobCacheOptions, type PartialWrite } from './blob-cache';

export const CACHE_INDEX_FILE = '.cache-index.json';
/** Keys that are already safe file names (sha256 hex, Drive IDs) are used as-is. */
const SAFE_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/;
const HASHED_PREFIX = 'h-';
const PART_NAME = /\.part(\d+)$/;
const PART_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Said when this browser cannot keep files on the device. */
export const DEVICE_CACHE_UNAVAILABLE_MESSAGE =
  'This browser cannot keep photos on this device, so each one is downloaded again whenever it is opened.';

/** The directory cannot hold the cache: no writable files (an older Safari, some private windows). */
export class CacheUnavailableError extends Error {
  constructor(cause?: unknown) {
    super(DEVICE_CACHE_UNAVAILABLE_MESSAGE, { cause });
    this.name = 'CacheUnavailableError';
  }
}

export interface OpfsBlobCacheOptions extends BlobCacheOptions {
  /** How long after a change the index is written. Default 5 s. */
  readonly indexDelayMs?: number;
  /** How long a change waits for the lock before it gives up. Default 30 s. */
  readonly lockTimeoutMs?: number;
}

interface IndexRecord {
  readonly key: string;
  readonly file: string;
  readonly size: number;
  readonly lastUsed: number;
}

export class OpfsBlobCache implements BlobCache {
  private readonly mutex = new Mutex();
  /** Key to file name. */
  private readonly files = new Map<string, string>();
  private readonly indexDelayMs: number;
  private readonly lockTimeoutMs: number;
  private indexTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  /** Index writes, one at a time, so an older snapshot never lands after a newer one. */
  private indexWrites: Promise<void> = Promise.resolve();
  private readonly onHide = (): void => {
    if (typeof document === 'undefined' || document.visibilityState === 'hidden') void this.flush();
  };

  private constructor(
    private readonly dir: DirectoryHandle,
    private readonly book: LruBook,
    options: OpfsBlobCacheOptions,
  ) {
    this.indexDelayMs = options.indexDelayMs ?? 5000;
    this.lockTimeoutMs = options.lockTimeoutMs ?? 30_000;
  }

  /** Throws CacheUnavailableError when the directory cannot hold writable files. */
  static async open(dir: DirectoryHandle, options: OpfsBlobCacheOptions = {}): Promise<OpfsBlobCache> {
    const now = options.now ?? Date.now;
    const cache = new OpfsBlobCache(dir, new LruBook(options.budget ?? Number.POSITIVE_INFINITY, now), options);
    let probe: FileHandle;
    try {
      probe = await dir.getFileHandle(CACHE_INDEX_FILE, { create: true });
    } catch (error) {
      throw new CacheUnavailableError(error);
    }
    // Typed as always there, but older browsers' handles lack it.
    if (typeof (probe as Partial<FileHandle>).createWritable !== 'function') throw new CacheUnavailableError();
    await cache.mutex.run(async () => {
      for (const record of await readIndex(dir)) {
        cache.files.set(record.key, record.file);
        cache.book.set({ key: record.key, size: record.size, lastUsed: record.lastUsed });
      }
      await cache.reconcile(now());
      await cache.evictLocked();
    });
    await cache.writeIndex();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', cache.onHide);
      globalThis.addEventListener?.('pagehide', cache.onHide);
    }
    return cache;
  }

  /** Never locks and never writes: a file that has gone is forgotten in memory, a use is noted in memory. */
  async get(key: string): Promise<Blob | null> {
    const entry = this.book.get(key);
    const name = this.files.get(key);
    if (!entry || name === undefined) return null;
    let file: File;
    try {
      file = await (await this.dir.getFileHandle(name)).getFile();
    } catch {
      if (this.files.get(key) === name) this.forget(key);
      this.changed();
      return null;
    }
    entry.lastUsed = this.book.stamp();
    this.changed();
    return file;
  }

  async has(key: string): Promise<boolean> {
    return this.book.get(key) !== undefined && this.files.has(key);
  }

  async put(key: string, blob: Blob): Promise<void> {
    const name = await fileNameFor(key);
    await writeFile(this.dir, name, blob);
    await this.locked(async () => this.adopt(key, name, blob.size));
  }

  delete(key: string): Promise<void> {
    return this.locked(async () => {
      await this.removeFile(key);
      this.changed();
    });
  }

  async usage(): Promise<number> {
    return this.book.usage();
  }

  setBudget(bytes: number): Promise<void> {
    return this.locked(async () => {
      this.book.budget = bytes;
      await this.evictLocked();
      this.changed();
    });
  }

  pin(key: string): void {
    this.book.pin(key);
  }

  unpin(key: string): void {
    this.book.unpin(key);
    void this.locked(async () => {
      await this.evictLocked();
      this.changed();
    }).catch(() => undefined);
  }

  async partial(key: string): Promise<PartialWrite> {
    const name = await fileNameFor(key);
    const dir = this.dir;
    const held: File[] = [];
    for (let n = 0; ; n++) {
      const file = await readFile(dir, partName(name, n));
      if (!file) break;
      held.push(file);
    }
    const removeParts = async (): Promise<void> => {
      for (let n = 0; n < held.length; n++) await dir.removeEntry(partName(name, n)).catch(() => undefined);
      held.length = 0;
    };
    return {
      parts: async () => [...held],
      append: async (chunk) => {
        const part = partName(name, held.length);
        await writeFile(dir, part, chunk);
        const file = await readFile(dir, part);
        if (!file) throw new Error(`The part ${part} was not kept`);
        held.push(file);
      },
      commit: async () => {
        await writeFile(dir, name, new Blob(held));
        const size = held.reduce((total, part) => total + part.size, 0);
        await this.locked(async () => this.adopt(key, name, size));
        const file = await readFile(dir, name);
        await removeParts();
        if (!file) throw new Error(`The cached file ${name} was not kept`);
        return file;
      },
      discard: removeParts,
    };
  }

  /** Writes the index now if anything changed since it was last written. */
  async flush(): Promise<void> {
    if (this.indexTimer !== null) clearTimeout(this.indexTimer);
    this.indexTimer = null;
    if (!this.dirty) return this.indexWrites;
    return this.writeIndex();
  }

  /** Writes the index and stops listening for the page being hidden. */
  async close(): Promise<void> {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onHide);
      globalThis.removeEventListener?.('pagehide', this.onHide);
    }
    await this.flush();
  }

  private locked<T>(task: () => Promise<T>): Promise<T> {
    return this.mutex.run(task, { timeoutMs: this.lockTimeoutMs });
  }

  /** Books a file already written under `name`, then evicts past the budget. Holds the lock. */
  private async adopt(key: string, name: string, size: number): Promise<void> {
    this.files.set(key, name);
    this.book.set({ key, size, lastUsed: this.book.stamp() });
    await this.evictLocked(key);
    this.changed();
  }

  /** Notes that the index is out of date and writes it a little later. */
  private changed(): void {
    this.dirty = true;
    if (this.indexTimer !== null) return;
    this.indexTimer = setTimeout(() => {
      this.indexTimer = null;
      void this.writeIndex();
    }, this.indexDelayMs);
  }

  private forget(key: string): void {
    this.files.delete(key);
    this.book.remove(key);
  }

  private async removeFile(key: string): Promise<void> {
    const name = this.files.get(key);
    this.forget(key);
    if (name === undefined) return;
    try {
      await this.dir.removeEntry(name);
    } catch {
      // Already gone; the index no longer lists it either way.
    }
  }

  private async evictLocked(keep?: string): Promise<void> {
    for (const key of this.book.victims(keep)) await this.removeFile(key);
  }

  /** Best effort: a failure (a full device) leaves the index for the next try; open rebuilds it if it is lost. */
  private writeIndex(): Promise<void> {
    this.dirty = false;
    const records: IndexRecord[] = this.book.all().map((entry) => ({
      key: entry.key,
      file: this.files.get(entry.key) ?? '',
      size: entry.size,
      lastUsed: entry.lastUsed,
    }));
    const text = JSON.stringify({ version: 1, entries: records });
    this.indexWrites = this.indexWrites
      .then(() => writeFile(this.dir, CACHE_INDEX_FILE, new Blob([text], { type: 'application/json' })))
      .catch((error: unknown) => {
        this.dirty = true;
        console.warn('Could not write the device cache index:', error);
      });
    return this.indexWrites;
  }

  /**
   * Matches the index to the files present: drops entries without files,
   * adopts or deletes stray files, and deletes part files older than a week.
   */
  private async reconcile(now: number): Promise<void> {
    const listing = await listFiles(this.dir);
    if (listing === null) return;
    const present = new Set(listing);
    for (const [key, name] of [...this.files]) if (!present.has(name)) this.forget(key);
    const known = new Set(this.files.values());
    for (const name of listing) {
      if (name === CACHE_INDEX_FILE || known.has(name)) continue;
      if (PART_NAME.test(name)) {
        const file = await readFile(this.dir, name);
        if (file && now - file.lastModified > PART_MAX_AGE_MS) await this.dir.removeEntry(name).catch(() => undefined);
        continue;
      }
      // A hashed name cannot be turned back into its key; the bytes can be fetched again.
      if (name.startsWith(HASHED_PREFIX) || !SAFE_NAME.test(name)) {
        await this.dir.removeEntry(name).catch(() => undefined);
        continue;
      }
      const file = await (await this.dir.getFileHandle(name)).getFile();
      this.files.set(name, name);
      this.book.set({ key: name, size: file.size, lastUsed: file.lastModified });
    }
  }
}

function partName(name: string, n: number): string {
  return `${name}.part${n}`;
}

async function fileNameFor(key: string): Promise<string> {
  if (SAFE_NAME.test(key) && !key.startsWith(HASHED_PREFIX) && key !== CACHE_INDEX_FILE && !PART_NAME.test(key)) return key;
  return `${HASHED_PREFIX}${await sha256Hex(new Blob([key]))}`;
}

/** Writes a whole file; the browser replaces the old content only when the write completes. */
async function writeFile(dir: DirectoryHandle, name: string, blob: Blob): Promise<void> {
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await writable.write(blob);
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
  await writable.close();
}

async function readFile(dir: DirectoryHandle, name: string): Promise<File | null> {
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

async function readIndex(dir: DirectoryHandle): Promise<IndexRecord[]> {
  let text: string;
  try {
    text = await (await (await dir.getFileHandle(CACHE_INDEX_FILE)).getFile()).text();
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null) return [];
  const entries: unknown = Reflect.get(parsed, 'entries');
  if (!Array.isArray(entries)) return [];
  return entries.filter(isIndexRecord);
}

function isIndexRecord(value: unknown): value is IndexRecord {
  if (typeof value !== 'object' || value === null) return false;
  return (
    typeof Reflect.get(value, 'key') === 'string' &&
    typeof Reflect.get(value, 'file') === 'string' &&
    typeof Reflect.get(value, 'size') === 'number' &&
    typeof Reflect.get(value, 'lastUsed') === 'number'
  );
}

/**
 * The names of the files in `dir`, or null when the handle cannot list
 * (TypeScript's DOM types omit the async iterators, so they are found at runtime).
 */
async function listFiles(dir: DirectoryHandle): Promise<string[] | null> {
  const entries: unknown = Reflect.get(dir, 'entries');
  if (typeof entries !== 'function') return null;
  const iterator: unknown = Reflect.apply(entries, dir, []);
  if (!isAsyncIterable(iterator)) return null;
  const names: string[] = [];
  for await (const item of iterator) {
    if (!Array.isArray(item)) continue;
    const [name, handle]: unknown[] = item;
    if (typeof name === 'string' && typeof handle === 'object' && handle !== null && Reflect.get(handle, 'kind') === 'file') {
      names.push(name);
    }
  }
  return names;
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return typeof value === 'object' && value !== null && typeof Reflect.get(value, Symbol.asyncIterator) === 'function';
}
