/**
 * StorageAdapter over the Google Drive v3 REST API (spec 6.5). The HTTP
 * side (the token bucket, the bearer token, time limits, retries with
 * exponential backoff plus jitter honouring Retry-After, one token refresh
 * on a 401) is the shared transport, `../http-transport.ts`, over an
 * injected `fetch`, so tests run this class unchanged against
 * test-support/fake-drive.ts. What is Drive's own stays here: every
 * request names its `fields`, Drive's error reasons, pre-generated IDs,
 * and resumable uploads: content of 5 MiB or more goes up in chunks that
 * survive a dropped connection by asking Drive how many bytes it holds.
 */

import { sha256Hex } from '../content-hash';
import { DRIVE_FULL_MESSAGE, isStorageError, StorageError, type StorageErrorCode } from '../../core/errors';
import {
  HttpStorageError,
  HttpTransport,
  parseRetryAfter,
  readWithProgress,
  type FetchFunction,
  type HttpCall,
  type Timers,
} from '../http-transport';
import { raceAbort, throwIfAborted } from '../../core/signals';
import type {
  CallOptions,
  ChangePage,
  FileId,
  NewFile,
  ReadOptions,
  StorageAdapter,
  StorageChange,
  StorageQuota,
  StoredFile,
  WriteOptions,
} from '../types';
import type { TokenSource } from '../../auth/types';
import type { UploadSessionRecord, UploadSessionStore } from './upload-sessions';
import { isRecord } from '../../core/json';
import { readId } from '../../core/id';

export const DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
const FILE_FIELDS = 'id,name,parents,mimeType,size,modifiedTime,sha256Checksum,headRevisionId,version,appProperties,trashed';
const KIB = 1024;
const MIB = 1024 * KIB;
/** Drive requires resumable chunks in multiples of 256 KiB (except the last). */
const CHUNK_GRANULARITY = 256 * KIB;
/** IDs fetched per files.generateIds call. */
const ID_BATCH = 100;
/** 403 reasons that mean "slow down": retried after a backoff. */
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded', 'sharingRateLimitExceeded']);
/** 403 reasons that mean the Drive (or a folder in it) can take no more. */
const FULL_REASONS = new Set([
  'storageQuotaExceeded',
  'quotaExceeded',
  'activeItemCreationLimitExceeded',
  'numChildrenInNonRootLimitExceeded',
  'teamDriveFileLimitExceeded',
]);
/** Said for every 'quota-exceeded', whatever Drive's own words: the layers above show it as it is (core/errors.ts). */
export { DRIVE_FULL_MESSAGE };
/** Upload sessions older than this are dropped: Drive keeps a session for a week. */
const UPLOAD_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** File IDs whose mimeType and parents are remembered, newest kept. */
const META_CACHE_SIZE = 10_000;
/** Drive's alias for the user's My Drive folder, accepted wherever a file ID is. */
export const MY_DRIVE = readId<FileId>('root');
const MY_DRIVE_FOLDER: StoredFile = {
  id: MY_DRIVE,
  name: 'My Drive',
  parentId: null,
  isFolder: true,
  size: 0,
  mimeType: DRIVE_FOLDER_MIME_TYPE,
  modifiedTime: new Date(0).toISOString(),
  sha256: null,
  revision: '',
  properties: {},
  trashed: false,
};

export type { FetchFunction } from '../http-transport';

export interface GoogleDriveAdapterOptions {
  readonly tokenSource: TokenSource;
  /** Shown in the UI. */
  readonly label: string;
  readonly fetch?: FetchFunction;
  readonly sleep?: (ms: number) => Promise<void>;
  /** In [0, 1); for backoff jitter. */
  readonly random?: () => number;
  /** Milliseconds; for the token bucket and Retry-After dates. */
  readonly now?: () => number;
  /** Tries per request, the first included. Default 5. */
  readonly maxAttempts?: number;
  /** Token bucket refill rate and burst size. Default 10. */
  readonly requestsPerSecond?: number;
  /** Resumable chunk size; a multiple of 256 KiB. Default 8 MiB. */
  readonly chunkSize?: number;
  /** Content this size or larger is uploaded resumably. Default 5 MiB. */
  readonly resumableThreshold?: number;
  readonly origin?: string;
  /** Keeps resumable sessions across reloads for writes that pass WriteOptions.resumeKey. */
  readonly uploadSessions?: UploadSessionStore;
  /** Each attempt's headers must arrive this soon (plus its upload's time). Default 30 s. */
  readonly responseTimeoutMs?: number;
  /** A body that sends nothing for this long is a dropped connection. Default 30 s. */
  readonly idleTimeoutMs?: number;
  /** For the time limits. */
  readonly timers?: Timers;
}

/** What the adapter remembers of a file to spare a GET: its type (for uploads) and Drive's parents (for moves). */
interface FileMeta {
  readonly mimeType: string;
  readonly parents: readonly FileId[];
}

export class GoogleDriveAdapter implements StorageAdapter {
  readonly kind = 'google-drive' as const;
  readonly label: string;

  private readonly http: HttpTransport;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly maxAttempts: number;
  private readonly chunkSize: number;
  private readonly resumableThreshold: number;
  private readonly api: string;
  private readonly upload: string;
  private readonly sessions: UploadSessionStore | null;
  private sessionsPruned = false;
  private readonly meta = new Map<FileId, FileMeta>();
  /** My Drive's real ID, once a create there has shown it; files there name it as their parent. */
  private myDriveId: string | null = null;
  private readonly idPool: FileId[] = [];
  private idRefill: Promise<void> | null = null;

  constructor(options: GoogleDriveAdapterOptions) {
    this.label = options.label;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.http = new HttpTransport({
      tokenSource: options.tokenSource,
      service: 'Google Drive',
      toError: toStorageError,
      fetch: options.fetch,
      sleep: options.sleep,
      random: this.random,
      now: this.now,
      timers: options.timers,
      maxAttempts: options.maxAttempts,
      requestsPerSecond: options.requestsPerSecond,
      responseTimeoutMs: options.responseTimeoutMs,
      idleTimeoutMs: options.idleTimeoutMs,
    });
    this.maxAttempts = this.http.maxAttempts;
    this.chunkSize = options.chunkSize ?? 8 * MIB;
    if (this.chunkSize <= 0 || this.chunkSize % CHUNK_GRANULARITY !== 0) {
      throw new RangeError('chunkSize must be a positive multiple of 256 KiB');
    }
    this.resumableThreshold = options.resumableThreshold ?? 5 * MIB;
    const origin = options.origin ?? 'https://www.googleapis.com';
    this.api = `${origin}/drive/v3`;
    this.upload = `${origin}/upload/drive/v3`;
    this.sessions = options.uploadSessions ?? null;
  }

  /**
   * My Drive, without asking Drive for it: under the `drive.file` scope the
   * folder itself is not a file the app may read (`files.get` on `root`
   * answers 404), though the app may create in it and list what it made
   * there. Its ID here is Drive's alias, {@link MY_DRIVE}.
   */
  getRoot(options: CallOptions = {}): Promise<StoredFile> {
    throwIfAborted(options.signal);
    return Promise.resolve(MY_DRIVE_FOLDER);
  }

  async createFolder(
    parentId: FileId,
    name: string,
    properties: Readonly<Record<string, string>> = {},
    options: CallOptions = {},
  ): Promise<StoredFile> {
    const signal = options.signal;
    const id = await this.takeId(signal);
    const metadata = { id, name, mimeType: DRIVE_FOLDER_MIME_TYPE, ...parentsOf(parentId), appProperties: properties };
    const created = await this.idempotentCreate(id, signal, async () =>
      this.stored(
        await this.json({
          method: 'POST',
          url: this.url('/files', { fields: FILE_FIELDS }),
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: JSON.stringify(metadata),
          signal,
        }),
      ),
    );
    return this.createdIn(parentId, created);
  }

  async createFile(file: NewFile, content: Blob, options: WriteOptions = {}): Promise<StoredFile> {
    return this.createdIn(file.parentId, await this.createContent(file, content, options));
  }

  private async createContent(file: NewFile, content: Blob, options: WriteOptions): Promise<StoredFile> {
    throwIfAborted(options.signal);
    const resumed = await this.resumeSaved('create', content, options, (stored) => {
      // Until a create has shown this adapter My Drive's real ID, a file there still names it as its parent.
      const sameParent = stored.parentId === file.parentId || (file.parentId === MY_DRIVE && this.myDriveId === null);
      if (!sameParent || stored.name !== file.name) return false;
      return Object.entries(file.properties ?? {}).every(([key, value]) => stored.properties[key] === value);
    });
    if (resumed) return resumed;
    const id = await this.takeId(options.signal);
    const metadata = { id, name: file.name, mimeType: file.mimeType, ...parentsOf(file.parentId), appProperties: file.properties ?? {} };
    if (content.size >= this.resumableThreshold) {
      return this.resumable('POST', `${this.upload}/files`, 'create', metadata, file.mimeType, content, options);
    }
    const boundary = `lopsy-${Math.floor(this.random() * 1e12).toString(36)}-${this.now().toString(36)}`;
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
      content,
      `\r\n--${boundary}--`,
    ]);
    options.onProgress?.(0, content.size);
    const result = await this.idempotentCreate(id, options.signal, async () =>
      this.stored(
        await this.json({
          method: 'POST',
          url: `${this.upload}/files?${query({ uploadType: 'multipart', fields: FILE_FIELDS })}`,
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body,
          signal: options.signal,
        }),
      ),
    );
    options.onProgress?.(content.size, content.size);
    return result;
  }

  async updateContent(id: FileId, content: Blob, options: WriteOptions = {}): Promise<StoredFile> {
    throwIfAborted(options.signal);
    const resumed = await this.resumeSaved(id, content, options, (stored) => stored.id === id);
    if (resumed) return resumed;
    // Drive takes an upload's Content-Type as the file's new mimeType, so send the current one.
    const mimeType = (await this.metaOf(id, options.signal)).mimeType;
    const path = `${this.upload}/files/${encodeURIComponent(id)}`;
    if (content.size >= this.resumableThreshold) {
      return this.resumable('PATCH', path, id, {}, mimeType, content, options);
    }
    options.onProgress?.(0, content.size);
    const result = this.stored(
      await this.json({
        method: 'PATCH',
        url: `${path}?${query({ uploadType: 'media', fields: FILE_FIELDS })}`,
        headers: { 'Content-Type': mimeType },
        body: content.slice(0, content.size, mimeType),
        signal: options.signal,
      }),
    );
    options.onProgress?.(content.size, content.size);
    return result;
  }

  async updateProperties(id: FileId, properties: Readonly<Record<string, string | null>>, options: CallOptions = {}): Promise<StoredFile> {
    return this.patchMetadata(id, { appProperties: properties }, options.signal);
  }

  async move(id: FileId, newParentId: FileId, options: CallOptions = {}): Promise<StoredFile> {
    const parents = (await this.metaOf(id, options.signal)).parents;
    return this.stored(
      await this.json({
        method: 'PATCH',
        url: this.url(`/files/${encodeURIComponent(id)}`, {
          addParents: newParentId,
          removeParents: parents.filter((parent) => parent !== newParentId && this.parentIdOf(parent) !== newParentId).join(','),
          fields: FILE_FIELDS,
        }),
        headers: { 'Content-Type': 'application/json; charset=UTF-8' },
        body: '{}',
        signal: options.signal,
      }),
    );
  }

  async getFile(id: FileId, options: CallOptions = {}): Promise<StoredFile | null> {
    throwIfAborted(options.signal);
    if (id === MY_DRIVE) return MY_DRIVE_FOLDER;
    try {
      return this.stored(
        await this.json({ method: 'GET', url: this.url(`/files/${encodeURIComponent(id)}`, { fields: FILE_FIELDS }), signal: options.signal }),
      );
    } catch (error) {
      if (isStorageError(error) && error.code === 'not-found') return null;
      throw error;
    }
  }

  async readContent(id: FileId, options: ReadOptions = {}): Promise<Blob> {
    const range = options.range;
    throwIfAborted(options.signal);
    if (range && range.end <= range.start) {
      if ((await this.getFile(id, options)) === null) throw new StorageError('not-found', `No file with ID ${id}`);
      options.onProgress?.(0, 0);
      return new Blob([]);
    }
    const headers: Record<string, string> = {};
    if (range) headers.Range = `bytes=${range.start}-${range.end - 1}`;
    return this.http.withRetry(options.signal, async () => {
      const response = await this.http.attempt({
        method: 'GET',
        url: this.url(`/files/${encodeURIComponent(id)}`, { alt: 'media', fields: 'id' }),
        headers,
        accept: [416],
        signal: options.signal,
      });
      if (response.status === 416) {
        await response.body?.cancel().catch(() => undefined);
        options.onProgress?.(0, 0);
        return new Blob([]);
      }
      const onProgress = options.onProgress;
      if (!onProgress) return this.http.readBody(response, options.signal, (r) => r.blob());
      return this.http.readBody(response, options.signal, (r) => readWithProgress(r, onProgress));
    });
  }

  async listChildren(parentId: FileId, options: CallOptions = {}): Promise<StoredFile[]> {
    return this.listAll(`'${escapeQueryString(parentId)}' in parents and trashed=false`, options.signal);
  }

  async findByProperty(key: string, value: string, options: CallOptions = {}): Promise<StoredFile[]> {
    return this.listAll(
      `appProperties has { key='${escapeQueryString(key)}' and value='${escapeQueryString(value)}' } and trashed=false`,
      options.signal,
    );
  }

  async trash(id: FileId, options: CallOptions = {}): Promise<void> {
    await this.patchMetadata(id, { trashed: true }, options.signal);
  }

  async untrash(id: FileId, options: CallOptions = {}): Promise<void> {
    await this.patchMetadata(id, { trashed: false }, options.signal);
  }

  /** A file already gone is success: a retry after a lost reply finds its own delete done. */
  async deletePermanently(id: FileId, options: CallOptions = {}): Promise<void> {
    try {
      await this.http.withRetry(options.signal, async () => {
        const response = await this.http.attempt({
          method: 'DELETE',
          url: this.url(`/files/${encodeURIComponent(id)}`, { fields: 'id' }),
          signal: options.signal,
        });
        await response.body?.cancel().catch(() => undefined);
      });
    } catch (error) {
      if (!isStorageError(error) || error.code !== 'not-found') throw error;
    }
    this.meta.delete(id);
  }

  async getChangeCursor(options: CallOptions = {}): Promise<string> {
    const body = await this.json({ method: 'GET', url: this.url('/changes/startPageToken', { fields: 'startPageToken' }), signal: options.signal });
    if (!isRecord(body) || !isString(body.startPageToken)) throw unexpected('changes.getStartPageToken');
    return body.startPageToken;
  }

  async listChanges(cursor: string, options: CallOptions = {}): Promise<ChangePage> {
    const body = await this.json({
      method: 'GET',
      url: this.url('/changes', {
        pageToken: cursor,
        pageSize: '1000',
        includeRemoved: 'true',
        spaces: 'drive',
        fields: `nextPageToken,newStartPageToken,changes(fileId,removed,file(${FILE_FIELDS}))`,
      }),
      signal: options.signal,
    });
    if (!isRecord(body) || !Array.isArray(body.changes)) throw unexpected('changes.list');
    const changes: StorageChange[] = [];
    for (const raw of body.changes) {
      if (!isRecord(raw) || !isString(raw.fileId)) continue;
      if (raw.removed === true || !isRecord(raw.file)) {
        const fileId = readId<FileId>(raw.fileId);
        this.meta.delete(fileId);
        changes.push({ fileId, file: null });
      } else {
        changes.push({ fileId: readId<FileId>(raw.fileId), file: this.stored(raw.file) });
      }
    }
    const next = isString(body.nextPageToken) ? body.nextPageToken : null;
    const fresh = isString(body.newStartPageToken) ? body.newStartPageToken : null;
    const nextCursor = next ?? fresh;
    if (nextCursor === null) throw unexpected('changes.list');
    return { changes, cursor: nextCursor, hasMore: next !== null };
  }

  /** The file's page in Drive's web UI (`webViewLink`). */
  async webLink(id: FileId, options: CallOptions = {}): Promise<string> {
    const body = await this.json({
      method: 'GET',
      url: this.url(`/files/${encodeURIComponent(id)}`, { fields: 'webViewLink,mimeType' }),
      signal: options.signal,
    });
    if (isRecord(body) && isString(body.webViewLink)) return body.webViewLink;
    const isFolder = isRecord(body) && body.mimeType === DRIVE_FOLDER_MIME_TYPE;
    return isFolder
      ? `https://drive.google.com/drive/folders/${encodeURIComponent(id)}`
      : `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;
  }

  /**
   * Anyone with the link may view: one `anyone` reader permission. On a
   * folder, Drive's inherited permissions cover what is in it. drive.file
   * lets the app share the files it created, which export folders are.
   */
  async shareLink(id: FileId, options: CallOptions = {}): Promise<string> {
    await this.json({
      method: 'POST',
      url: this.url(`/files/${encodeURIComponent(id)}/permissions`, { fields: 'id' }),
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ role: 'reader', type: 'anyone', allowFileDiscovery: false }),
      signal: options.signal,
    });
    return this.webLink(id, options);
  }

  /** Removes every `anyone` permission, so the link stops working. */
  async unshare(id: FileId, options: CallOptions = {}): Promise<void> {
    const body = await this.json({
      method: 'GET',
      url: this.url(`/files/${encodeURIComponent(id)}/permissions`, { fields: 'permissions(id,type)', pageSize: '100' }),
      signal: options.signal,
    });
    const permissions = isRecord(body) && Array.isArray(body.permissions) ? body.permissions : [];
    for (const permission of permissions) {
      if (!isRecord(permission) || permission.type !== 'anyone' || !isString(permission.id)) continue;
      const permissionId = permission.id;
      try {
        await this.http.withRetry(options.signal, async () => {
          const response = await this.http.attempt({
            method: 'DELETE',
            url: this.url(`/files/${encodeURIComponent(id)}/permissions/${encodeURIComponent(permissionId)}`, { fields: 'id' }),
            signal: options.signal,
          });
          await response.body?.cancel().catch(() => undefined);
        });
      } catch (error) {
        // Already gone (another device stopped sharing first) is the outcome wanted.
        if (!isStorageError(error) || error.code !== 'not-found') throw error;
      }
    }
  }

  async getQuota(options: CallOptions = {}): Promise<StorageQuota> {
    const body = await this.json({ method: 'GET', url: this.url('/about', { fields: 'storageQuota(limit,usage)' }), signal: options.signal });
    const quota = isRecord(body) && isRecord(body.storageQuota) ? body.storageQuota : {};
    const limit = quota.limit === undefined ? null : Number(quota.limit);
    return { usedBytes: Number(quota.usage ?? 0), limitBytes: limit === null || Number.isNaN(limit) ? null : limit };
  }

  private url(path: string, params: Readonly<Record<string, string>>): string {
    return `${this.api}${path}?${query(params)}`;
  }

  /**
   * A file resource as a StoredFile, with My Drive as a parent named the
   * way `getRoot` names it. Remembers the file's type and Drive's parents.
   */
  private stored(raw: unknown): StoredFile {
    const file = toStoredFile(raw);
    this.remember(file.id, { mimeType: file.mimeType, parents: isRecord(raw) ? parentsIn(raw.parents) : [] });
    return file.parentId === null ? file : { ...file, parentId: this.parentIdOf(file.parentId) };
  }

  private remember(id: FileId, meta: FileMeta): void {
    this.meta.delete(id);
    this.meta.set(id, meta);
    if (this.meta.size > META_CACHE_SIZE) {
      const oldest = this.meta.keys().next().value;
      if (oldest !== undefined) this.meta.delete(oldest);
    }
  }

  /**
   * A file's type and parents: remembered from the last answer about it,
   * else asked for. Only this adapter changes them (Photonamous creates
   * and moves its own files), and the change feed refreshes them.
   */
  private async metaOf(id: FileId, signal: AbortSignal | undefined): Promise<FileMeta> {
    const known = this.meta.get(id);
    if (known) return known;
    const body = await this.json({ method: 'GET', url: this.url(`/files/${encodeURIComponent(id)}`, { fields: 'mimeType,parents' }), signal });
    const meta: FileMeta = {
      mimeType: isRecord(body) && isString(body.mimeType) ? body.mimeType : 'application/octet-stream',
      parents: isRecord(body) ? parentsIn(body.parents) : [],
    };
    this.remember(id, meta);
    return meta;
  }

  private parentIdOf(driveId: FileId): FileId {
    return driveId === this.myDriveId ? MY_DRIVE : driveId;
  }

  /**
   * A file this adapter has just created in `parentId`. One created in My
   * Drive is how the adapter learns My Drive's real ID, which Drive gives
   * as the parent of everything there.
   */
  private createdIn(parentId: FileId, file: StoredFile): StoredFile {
    if (parentId !== MY_DRIVE || file.parentId === null || file.parentId === MY_DRIVE) return file;
    this.myDriveId = file.parentId;
    return { ...file, parentId: MY_DRIVE };
  }

  private patchMetadata(id: FileId, metadata: Record<string, unknown>, signal: AbortSignal | undefined): Promise<StoredFile> {
    return this.json({
      method: 'PATCH',
      url: this.url(`/files/${encodeURIComponent(id)}`, { fields: FILE_FIELDS }),
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(metadata),
      signal,
    }).then((raw) => this.stored(raw));
  }

  private async listAll(q: string, signal: AbortSignal | undefined): Promise<StoredFile[]> {
    const files: StoredFile[] = [];
    let pageToken: string | null = null;
    do {
      const params: Record<string, string> = { q, pageSize: '1000', spaces: 'drive', fields: `nextPageToken,files(${FILE_FIELDS})` };
      if (pageToken !== null) params.pageToken = pageToken;
      const body = await this.json({ method: 'GET', url: this.url('/files', params), signal });
      if (!isRecord(body) || !Array.isArray(body.files)) throw unexpected('files.list');
      for (const raw of body.files) files.push(this.stored(raw));
      pageToken = isString(body.nextPageToken) ? body.nextPageToken : null;
    } while (pageToken !== null);
    return files;
  }

  private async resumable(
    method: 'POST' | 'PATCH',
    path: string,
    target: string,
    metadata: Record<string, unknown>,
    mimeType: string,
    content: Blob,
    options: WriteOptions,
  ): Promise<StoredFile> {
    const signal = options.signal;
    const initUrl = `${path}?${query({ uploadType: 'resumable', fields: FILE_FIELDS })}`;
    for (let restart = 0; ; restart++) {
      const session = await this.http.withRetry(signal, async () => {
        const response = await this.http.attempt({
          method,
          url: initUrl,
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': mimeType,
            'X-Upload-Content-Length': String(content.size),
          },
          body: JSON.stringify(metadata),
          signal,
        });
        await response.body?.cancel().catch(() => undefined);
        const location = response.headers.get('Location');
        if (!location) throw new StorageError('unknown', 'Drive did not return an upload session');
        if (!this.isUploadSession(location)) throw new StorageError('unknown', 'Drive returned an upload session at an unexpected address');
        return location;
      });
      await this.saveSession(options.resumeKey, { sessionUri: session, totalBytes: content.size, offset: 0, target });
      try {
        return await this.sendChunks(session, target, content, options, 0);
      } catch (error) {
        // A 404 from the session URI means it expired; Drive's guidance is to start over.
        if (restart === 0 && isStorageError(error) && error.code === 'not-found') continue;
        throw error;
      }
    }
  }

  /**
   * Continues an upload saved under options.resumeKey, if one matches this
   * target and size, points at Drive's upload address, and Drive still has
   * it. The stored record is untrusted (anything on this origin can write
   * IndexedDB), so a finished upload is also checked: `matches` (the parent,
   * name and properties the caller asked for, or the file being updated)
   * and the content's checksum. Null means start a new upload.
   */
  private async resumeSaved(
    target: string,
    content: Blob,
    options: WriteOptions,
    matches: (file: StoredFile) => boolean,
  ): Promise<StoredFile | null> {
    const key = options.resumeKey;
    if (!this.sessions || key === undefined || content.size < this.resumableThreshold) return null;
    await this.pruneSessions();
    const saved = await this.sessions.get(key);
    if (!saved) return null;
    if (saved.target !== target || saved.totalBytes !== content.size || !this.isUploadSession(saved.sessionUri)) {
      await this.sessions.delete(key);
      return null;
    }
    let status: Response;
    try {
      status = await this.querySession(saved.sessionUri, content.size, options.signal);
    } catch (error) {
      if (isStorageError(error) && (error.code === 'not-found' || error.code === 'invalid')) {
        await this.sessions.delete(key);
        return null;
      }
      throw error;
    }
    let file: StoredFile;
    if (status.status !== 308) {
      await this.sessions.delete(key);
      file = this.stored(await this.http.readBody(status, options.signal, (r) => r.json()));
    } else {
      file = await this.sendChunks(saved.sessionUri, target, content, options, receivedBytes(status.headers.get('Range')));
    }
    const sameContent = file.sha256 === null || file.sha256 === (await sha256Hex(content));
    if (matches(file) && sameContent) {
      options.onProgress?.(content.size, content.size);
      return file;
    }
    await this.sessions.delete(key);
    // A file this session created with other bytes (the key was reused for new content) is ours and wrong.
    if (target === 'create' && !sameContent && matches(file)) await this.trash(file.id).catch(() => undefined);
    return null;
  }

  /** Once per adapter: forgets upload sessions Drive has expired by now. A failure only leaves them for next time. */
  private async pruneSessions(): Promise<void> {
    if (!this.sessions || this.sessionsPruned) return;
    this.sessionsPruned = true;
    await this.sessions.prune(this.now() - UPLOAD_SESSION_MAX_AGE_MS).catch((error: unknown) => {
      console.warn('Could not prune old upload sessions:', error);
    });
  }

  /** Whether a session URI is on Drive's upload endpoint; a session elsewhere would receive the token and the bytes. */
  private isUploadSession(uri: string): boolean {
    let url: URL;
    try {
      url = new URL(uri);
    } catch {
      return false;
    }
    const upload = new URL(this.upload);
    return url.origin === upload.origin && url.pathname.startsWith(upload.pathname) && url.searchParams.has('upload_id');
  }

  private querySession(session: string, total: number, signal: AbortSignal | undefined): Promise<Response> {
    return this.http.withRetry(signal, () =>
      this.http.attempt({
        method: 'PUT',
        url: session,
        headers: { 'Content-Range': `bytes */${total}` },
        accept: [308],
        signal,
      }),
    );
  }

  private async saveSession(key: string | undefined, record: Omit<UploadSessionRecord, 'updatedAt'>): Promise<void> {
    if (!this.sessions || key === undefined) return;
    await this.pruneSessions();
    await this.sessions.set(key, { ...record, updatedAt: this.now() });
  }

  private async sendChunks(
    session: string,
    target: string,
    content: Blob,
    options: WriteOptions,
    startOffset: number,
  ): Promise<StoredFile> {
    const total = content.size;
    const signal = options.signal;
    let offset = startOffset;
    // Failed tries of the chunk at `offset`; each failure counts once, so a chunk gets `maxAttempts` tries.
    let failures = 0;
    options.onProgress?.(offset, total);
    for (;;) {
      throwIfAborted(signal);
      const end = Math.min(offset + this.chunkSize, total);
      let response: Response;
      let failed = false;
      try {
        response = await this.http.attempt({
          method: 'PUT',
          url: session,
          headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${total}` },
          body: content.slice(offset, end),
          accept: [308],
          signal,
        });
      } catch (error) {
        if (!isStorageError(error) || !error.retryable) throw error;
        failures += 1;
        if (failures >= this.maxAttempts) throw error;
        failed = true;
        await this.http.waitToRetry(failures - 1, error, signal);
        response = await this.querySession(session, total, signal);
      }
      if (response.status === 308) {
        await response.body?.cancel().catch(() => undefined);
        const received = receivedBytes(response.headers.get('Range'));
        if (received > offset) {
          failures = 0;
          await this.saveSession(options.resumeKey, { sessionUri: session, totalBytes: total, offset: received, target });
        } else if (!failed) {
          // No progress (or a Range header the browser may not read): never resend the same chunk for ever.
          failures += 1;
          if (failures >= this.maxAttempts) {
            throw new StorageError('unknown', 'Google Drive is not accepting the upload (no progress reported)');
          }
          await this.http.waitToRetry(failures - 1, new StorageError('unknown', 'no progress'), signal);
        }
        offset = received;
        options.onProgress?.(offset, total);
        continue;
      }
      const file = this.stored(await this.http.readBody(response, signal, (r) => r.json()));
      if (this.sessions && options.resumeKey !== undefined) await this.sessions.delete(options.resumeKey);
      options.onProgress?.(total, total);
      return file;
    }
  }

  /** The next pre-generated file ID; Drive hands them out in batches. */
  private async takeId(signal: AbortSignal | undefined): Promise<FileId> {
    for (;;) {
      const id = this.idPool.pop();
      if (id !== undefined) return id;
      if (!this.idRefill) {
        // Shared by every caller, so no one caller's signal ends it.
        const refill = this.json({
          method: 'GET',
          url: this.url('/files/generateIds', { count: String(ID_BATCH), space: 'drive', type: 'files', fields: 'ids' }),
        })
          .then((body) => {
            if (!isRecord(body) || !Array.isArray(body.ids)) throw unexpected('files.generateIds');
            this.idPool.push(...body.ids.filter(isString).map((id) => readId<FileId>(id)));
          })
          .finally(() => {
            this.idRefill = null;
          });
        // Callers that gave up (aborted) no longer await it; keep its failure from going unhandled.
        refill.catch(() => undefined);
        this.idRefill = refill;
      }
      await raceAbort(this.idRefill, signal);
    }
  }

  /**
   * Runs a create that carries a pre-generated ID. If a retry is told the ID
   * exists (409), the earlier attempt landed after all: return that file.
   */
  private async idempotentCreate(id: FileId, signal: AbortSignal | undefined, create: () => Promise<StoredFile>): Promise<StoredFile> {
    try {
      return await create();
    } catch (error) {
      if (!isStorageError(error) || error.status !== 409) throw error;
      throwIfAborted(signal);
      const existing = await this.getFile(id, { signal });
      if (!existing) throw error;
      return existing;
    }
  }

  private json(call: HttpCall): Promise<unknown> {
    return this.http.json(call);
  }

}

/** Escapes a value for a single-quoted string in a Drive `q` query. */
export function escapeQueryString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function query(params: Readonly<Record<string, string>>): string {
  return new URLSearchParams(params).toString();
}

function receivedBytes(range: string | null): number {
  const match = range === null ? null : /bytes=0-(\d+)/.exec(range);
  return match?.[1] === undefined ? 0 : Number(match[1]) + 1;
}

async function toStorageError(response: Response, now: number): Promise<HttpStorageError> {
  const status = response.status;
  let reason = '';
  let message = `Google Drive returned ${status}`;
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && isRecord(body.error)) {
      if (isString(body.error.message)) message = body.error.message;
      const first: unknown = Array.isArray(body.error.errors) ? body.error.errors[0] : undefined;
      if (isRecord(first) && isString(first.reason)) reason = first.reason;
    }
  } catch {
    // Not every error has a JSON body (proxies, dropped bodies); the status alone decides then.
  }
  const retryAfter = parseRetryAfter(response.headers.get('Retry-After'), now);
  const code = errorCode(status, reason);
  return new HttpStorageError(code, code === 'quota-exceeded' ? DRIVE_FULL_MESSAGE : message, retryAfter, { status });
}

function errorCode(status: number, reason: string): StorageErrorCode {
  if (status === 401) return 'auth';
  if (status === 429) return 'rate-limited';
  if (status === 403) {
    if (RATE_LIMIT_REASONS.has(reason)) return 'rate-limited';
    if (FULL_REASONS.has(reason)) return 'quota-exceeded';
    if (reason === 'appNotAuthorizedToFile') return 'not-found';
    if (reason === 'insufficientPermissions' || reason === 'authError') return 'auth';
    return 'invalid';
  }
  if (status === 404) return 'not-found';
  if (status === 408) return 'network';
  if (status >= 500) return 'unknown';
  if (status >= 400) return 'invalid';
  return 'unknown';
}

/** `parents` for a new file. One for My Drive names none: that is where Drive puts a file without any. */
function parentsOf(parentId: FileId): { parents?: string[] } {
  return parentId === MY_DRIVE ? {} : { parents: [parentId] };
}

/** A file resource's `parents`, as file ids. */
function parentsIn(value: unknown): FileId[] {
  return Array.isArray(value) ? value.filter(isString).map((id) => readId<FileId>(id)) : [];
}

function toStoredFile(raw: unknown): StoredFile {
  if (!isRecord(raw) || !isString(raw.id) || !isString(raw.mimeType)) throw unexpected('file resource');
  const isFolder = raw.mimeType === DRIVE_FOLDER_MIME_TYPE;
  const parents = Array.isArray(raw.parents) ? raw.parents.filter(isString) : [];
  const properties: Record<string, string> = {};
  if (isRecord(raw.appProperties)) {
    for (const [key, value] of Object.entries(raw.appProperties)) if (isString(value)) properties[key] = value;
  }
  return {
    id: readId<FileId>(raw.id),
    name: isString(raw.name) ? raw.name : '',
    parentId: parents[0] === undefined ? null : readId<FileId>(parents[0]),
    isFolder,
    size: isFolder ? 0 : Number(raw.size ?? 0),
    mimeType: raw.mimeType,
    modifiedTime: isString(raw.modifiedTime) ? raw.modifiedTime : new Date(0).toISOString(),
    sha256: isString(raw.sha256Checksum) ? raw.sha256Checksum.toLowerCase() : null,
    revision: isString(raw.headRevisionId) ? raw.headRevisionId : isString(raw.version) ? raw.version : '',
    properties,
    trashed: raw.trashed === true,
  };
}

function unexpected(what: string): StorageError {
  return new StorageError('unknown', `Unexpected response from Google Drive (${what})`);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}
