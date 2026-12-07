/**
 * The playground's storage: a library whose own files (journal,
 * snapshots, previews it renders, library data) live in `inner`, and
 * whose originals and first previews are a fixed set of read-only files
 * on the web, fetched by URL when read.
 *
 * Reads of a remote file go through the browser's HTTP cache (`fetch`),
 * never into the device's storage: an original is downloaded when a photo
 * is opened, and the cache headers the host sends decide how long the
 * browser keeps it. A remote file cannot be written, moved or deleted;
 * trashing one is remembered for this page load only (the library's own
 * record, its tombstone, is what keeps a deleted photo deleted).
 */

import { StorageError } from '../core/errors';
import { abortedError, throwIfAborted } from '../core/signals';
import type {
  CallOptions,
  ChangePage,
  FileId,
  NewFile,
  ReadOptions,
  StorageAdapter,
  StorageQuota,
  StoredFile,
  WriteOptions,
} from './types';

/** One read-only file on the web. */
export interface RemoteFile {
  readonly id: FileId;
  readonly name: string;
  /** Absolute URL. */
  readonly url: string;
  /** Bytes, as the manifest says; the response's own length wins when it gives one. */
  readonly size: number;
  readonly mimeType: string;
  /** Lower-case hex, when known. */
  readonly sha256: string | null;
}

export interface PlaygroundAdapterOptions {
  /** Where the library itself is kept (the browser's private file system, or memory). */
  readonly inner: StorageAdapter;
  readonly remote: readonly RemoteFile[];
  readonly label: string;
  /** The page's fetch; tests pass their own. */
  readonly fetch?: typeof fetch;
}

/** Read-only: the playground's photos belong to the site, not to the visitor. */
function readOnly(id: FileId): StorageError {
  return new StorageError('invalid', `The playground's file ${id} cannot be changed`);
}

const EPOCH = new Date(0).toISOString();

export class PlaygroundAdapter implements StorageAdapter {
  readonly kind = 'playground' as const;
  readonly label: string;

  private readonly inner: StorageAdapter;
  private readonly remote: ReadonlyMap<FileId, RemoteFile>;
  private readonly fetchImpl: typeof fetch;
  /** Remote files trashed in this page load (Delete in the library; Undo takes them out). */
  private readonly trashed = new Set<FileId>();

  constructor(options: PlaygroundAdapterOptions) {
    this.inner = options.inner;
    this.remote = new Map(options.remote.map((file) => [file.id, file]));
    this.label = options.label;
    // Bound: a bare `fetch` called as a method of another object throws "Illegal invocation".
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  /** Whether `id` is one of the site's read-only files. */
  isRemote(id: FileId): boolean {
    return this.remote.has(id);
  }

  private stored(file: RemoteFile): StoredFile {
    return {
      id: file.id,
      name: file.name,
      parentId: null,
      isFolder: false,
      size: file.size,
      mimeType: file.mimeType,
      modifiedTime: EPOCH,
      sha256: file.sha256,
      revision: file.sha256 ?? file.url,
      properties: {},
      trashed: this.trashed.has(file.id),
    };
  }

  getRoot(options?: CallOptions): Promise<StoredFile> {
    return this.inner.getRoot(options);
  }

  createFolder(parentId: FileId, name: string, properties?: Readonly<Record<string, string>>, options?: CallOptions): Promise<StoredFile> {
    if (this.remote.has(parentId)) return Promise.reject(readOnly(parentId));
    return this.inner.createFolder(parentId, name, properties, options);
  }

  createFile(file: NewFile, content: Blob, options?: WriteOptions): Promise<StoredFile> {
    if (this.remote.has(file.parentId)) return Promise.reject(readOnly(file.parentId));
    return this.inner.createFile(file, content, options);
  }

  updateContent(id: FileId, content: Blob, options?: WriteOptions): Promise<StoredFile> {
    if (this.remote.has(id)) return Promise.reject(readOnly(id));
    return this.inner.updateContent(id, content, options);
  }

  updateProperties(id: FileId, properties: Readonly<Record<string, string | null>>, options?: CallOptions): Promise<StoredFile> {
    if (this.remote.has(id)) return Promise.reject(readOnly(id));
    return this.inner.updateProperties(id, properties, options);
  }

  move(id: FileId, newParentId: FileId, options?: CallOptions): Promise<StoredFile> {
    if (this.remote.has(id)) return Promise.reject(readOnly(id));
    return this.inner.move(id, newParentId, options);
  }

  async getFile(id: FileId, options?: CallOptions): Promise<StoredFile | null> {
    const file = this.remote.get(id);
    if (file) {
      throwIfAborted(options?.signal);
      return this.stored(file);
    }
    return this.inner.getFile(id, options);
  }

  readContent(id: FileId, options: ReadOptions = {}): Promise<Blob> {
    const file = this.remote.get(id);
    return file ? this.download(file, options) : this.inner.readContent(id, options);
  }

  /** The file from the web, through the HTTP cache, with progress as it arrives. */
  private async download(file: RemoteFile, options: ReadOptions): Promise<Blob> {
    const { signal, range, onProgress } = options;
    throwIfAborted(signal);
    const headers: Record<string, string> = range ? { Range: `bytes=${range.start}-${range.end - 1}` } : {};
    let response: Response;
    try {
      response = await this.fetchImpl(file.url, { ...(signal ? { signal } : {}), headers, cache: 'default', credentials: 'omit' });
    } catch (error) {
      if (signal?.aborted) throw abortedError(error);
      throw new StorageError('network', 'The photo could not be downloaded: check the connection and try again.', { cause: error });
    }
    if (!response.ok) {
      const code = response.status === 404 ? 'not-found' : response.status === 429 ? 'rate-limited' : response.status >= 500 ? 'unknown' : 'invalid';
      throw new StorageError(code, `The photo could not be downloaded (HTTP ${response.status}).`, { status: response.status });
    }
    const length = Number(response.headers.get('content-length'));
    const whole = range ? range.end - range.start : file.size;
    // A server that ignored the range sends the whole file: the part asked for is cut from it.
    const partial = range !== undefined && response.status === 206;
    const total = Number.isFinite(length) && length > 0 ? length : whole;
    const type = file.mimeType;
    if (!response.body) {
      const blob = await response.blob();
      onProgress?.(blob.size, blob.size);
      return this.cut(new Blob([blob], { type }), range, partial);
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let received = 0;
    onProgress?.(0, total);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value as Uint8Array<ArrayBuffer>);
        received += value.byteLength;
        onProgress?.(received, Math.max(total, received));
      }
    } catch (error) {
      if (signal?.aborted) throw abortedError(error);
      throw new StorageError('network', 'The download stopped: check the connection and try again.', { cause: error });
    }
    onProgress?.(received, received);
    return this.cut(new Blob(chunks, { type }), range, partial);
  }

  private cut(blob: Blob, range: ReadOptions['range'], partial: boolean): Blob {
    return range && !partial ? blob.slice(range.start, range.end, blob.type) : blob;
  }

  listChildren(parentId: FileId, options?: CallOptions): Promise<StoredFile[]> {
    if (this.remote.has(parentId)) return Promise.resolve([]);
    return this.inner.listChildren(parentId, options);
  }

  findByProperty(key: string, value: string, options?: CallOptions): Promise<StoredFile[]> {
    return this.inner.findByProperty(key, value, options);
  }

  async trash(id: FileId, options?: CallOptions): Promise<void> {
    if (this.remote.has(id)) {
      throwIfAborted(options?.signal);
      this.trashed.add(id);
      return;
    }
    return this.inner.trash(id, options);
  }

  async untrash(id: FileId, options?: CallOptions): Promise<void> {
    if (this.remote.has(id)) {
      throwIfAborted(options?.signal);
      this.trashed.delete(id);
      return;
    }
    return this.inner.untrash(id, options);
  }

  deletePermanently(id: FileId, options?: CallOptions): Promise<void> {
    // The library deletes only its own out-of-date files; a remote one is not its to delete, and stays.
    if (this.remote.has(id)) return Promise.resolve();
    return this.inner.deletePermanently(id, options);
  }

  getChangeCursor(options?: CallOptions): Promise<string> {
    return this.inner.getChangeCursor(options);
  }

  listChanges(cursor: string, options?: CallOptions): Promise<ChangePage> {
    return this.inner.listChanges(cursor, options);
  }

  async getQuota(options?: CallOptions): Promise<StorageQuota> {
    const quota = await this.inner.getQuota(options);
    return { usedBytes: quota.usedBytes, limitBytes: quota.limitBytes };
  }
}
