import { describe, expect, it } from 'vitest';
import { StaticTokenSource } from '../../../test-support/static-token-source';
import { runAdapterContract } from '../../../test-support/adapter-contract';
import { sha256Hex } from '../content-hash';
import type { NewFile, StorageAdapter } from '../types';
import { DRIVE_FULL_MESSAGE, escapeQueryString, GoogleDriveAdapter, MY_DRIVE, type GoogleDriveAdapterOptions } from './drive-adapter';
import { createFakeDrive, type FakeDrive, type FakeDriveOptions } from '../../../test-support/fake-drive';
import { MemoryUploadSessionStore } from './upload-sessions';
import { readId } from '../../core/id';

const KIB = 1024;

function setup(
  driveOptions: FakeDriveOptions = {},
  adapterOptions: Partial<GoogleDriveAdapterOptions> = {},
): { drive: FakeDrive; adapter: GoogleDriveAdapter; sleeps: number[]; tokens: StaticTokenSource } {
  const drive = createFakeDrive(driveOptions);
  const sleeps: number[] = [];
  const tokens = adapterOptions.tokenSource instanceof StaticTokenSource ? adapterOptions.tokenSource : new StaticTokenSource();
  // A clock that sleeping moves on, as a real one does.
  let clock = 1_000_000;
  const adapter = new GoogleDriveAdapter({
    tokenSource: tokens,
    label: 'test@example.com',
    fetch: drive.fetch,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    random: () => 0.5,
    ...adapterOptions,
  });
  return { drive, adapter, sleeps, tokens };
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = (i * 2654435761) >>> 24;
  return bytes;
}

/** Faster than toEqual on megabyte arrays. */
function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isChunkPut(request: Request): boolean {
  return request.method === 'PUT' && !/\*\//.test(request.headers.get('Content-Range') ?? '');
}

runAdapterContract('GoogleDriveAdapter (fake Drive)', async () => setup().adapter);
runAdapterContract('GoogleDriveAdapter (fake Drive, small pages, resumable uploads)', async () =>
  setup({ maxPageSize: 2 }, { resumableThreshold: 1, chunkSize: 256 * KIB }).adapter,
);

describe('GoogleDriveAdapter', () => {
  it('maps the Drive root and files', async () => {
    const { adapter } = setup();
    const root = await adapter.getRoot();
    expect(adapter.kind).toBe('google-drive');
    expect(root).toMatchObject({ id: MY_DRIVE, parentId: null, isFolder: true, name: 'My Drive' });
    const folder = await adapter.createFolder(root.id, 'Photonamous', { 'lp.role': 'library' });
    expect(folder.revision).not.toBe('');
    expect(folder.sha256).toBeNull();
  });

  // The drive.file scope: My Drive is not a file the app may read, so `files.get` on it answers 404.
  it('creates and lists in My Drive without reading My Drive itself', async () => {
    const posted: string[] = [];
    const { adapter, drive } = setup({}, {
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (request.method === 'POST') posted.push(await request.clone().text());
        return drive.fetch(request);
      },
    });
    const root = await adapter.getRoot();
    expect(drive.requests).toHaveLength(0);
    await expect(drive.fetch(`https://www.googleapis.com/drive/v3/files/root?fields=id`, { headers: { Authorization: 'Bearer test-token' } })).resolves.toMatchObject({ status: 404 });

    const folder = await adapter.createFolder(root.id, 'Photonamous');
    const file = await adapter.createFile({ parentId: root.id, name: 'a.txt', mimeType: 'text/plain' }, new Blob(['a']));
    // Naming no parent is how Drive is told "My Drive".
    expect(posted).toHaveLength(2);
    for (const body of posted) expect(body).not.toContain('"parents"');
    // The first request is this test's own read of My Drive, above.
    const sent = drive.requests.slice(1).map((request) => request.url.pathname);
    expect(sent.filter((path) => path.endsWith(`/files/${drive.rootId}`) || path.endsWith('/files/root'))).toEqual([]);

    expect(folder.parentId).toBe(root.id);
    expect(file.parentId).toBe(root.id);
    expect((await adapter.listChildren(root.id)).map((child) => [child.name, child.parentId]).sort()).toEqual([
      ['Photonamous', root.id],
      ['a.txt', root.id],
    ]);
    expect((await adapter.getFile(folder.id))?.parentId).toBe(root.id);
    expect(await adapter.getFile(root.id)).toEqual(root);

    // Into a folder and back: My Drive goes to Drive as its alias, and is never both added and removed.
    const inside = await adapter.move(file.id, folder.id);
    expect(inside.parentId).toBe(folder.id);
    const back = await adapter.move(file.id, root.id);
    expect(back.parentId).toBe(root.id);
    const last = drive.requests[drive.requests.length - 1];
    expect(last?.url.searchParams.get('addParents')).toBe(MY_DRIVE);
    expect(last?.url.searchParams.get('removeParents')).toBe(folder.id);
  });

  it('names fields on every request', async () => {
    const { adapter, drive } = setup();
    const root = await adapter.getRoot();
    const file = await adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'text/plain' }, new Blob(['a']));
    await adapter.readContent(file.id);
    await adapter.move(file.id, (await adapter.createFolder(root.id, 'b')).id);
    await adapter.deletePermanently(file.id);
    await adapter.getQuota();
    await adapter.listChanges(await adapter.getChangeCursor());
    for (const request of drive.requests) expect(request.url.searchParams.has('fields'), request.url.toString()).toBe(true);
  });

  it('uploads large content resumably and resumes after a dropped chunk', async () => {
    const { adapter, drive } = setup({}, { resumableThreshold: 256 * KIB, chunkSize: 256 * KIB });
    const root = await adapter.getRoot();
    const bytes = randomBytes(512 * KIB + 100);
    drive.failNext({ type: 'drop-chunk', afterBytes: 1000 });
    const progress: number[] = [];
    const file = await adapter.createFile({ parentId: root.id, name: 'big.raf', mimeType: 'image/x-fuji-raf' }, new Blob([bytes.slice()]), {
      onProgress: (sent, total) => {
        expect(total).toBe(bytes.length);
        progress.push(sent);
      },
    });
    expect(sameBytes(drive.contentOf(file.id), bytes)).toBe(true);
    expect(file.sha256).toBe(await sha256Hex(new Blob([bytes.slice()])));
    expect(progress[progress.length - 1]).toBe(bytes.length);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress);

    const puts = drive.requests.filter((request) => request.method === 'PUT').map((request) => request.headers.get('Content-Range'));
    expect(puts[0]).toBe(`bytes 0-${256 * KIB - 1}/${bytes.length}`);
    expect(puts[1]).toBe(`bytes */${bytes.length}`);
    expect(puts[2]).toBe(`bytes 1000-${1000 + 256 * KIB - 1}/${bytes.length}`);
    const initiation = drive.requests.find((request) => request.url.searchParams.get('uploadType') === 'resumable');
    expect(initiation?.headers.get('X-Upload-Content-Length')).toBe(String(bytes.length));
  }, 20_000);

  it('resumes after a 5xx in the middle of a resumable upload', async () => {
    const { adapter, drive } = setup({}, { resumableThreshold: 256 * KIB, chunkSize: 256 * KIB });
    const root = await adapter.getRoot();
    const file = await adapter.createFile({ parentId: root.id, name: 'f', mimeType: 'application/octet-stream' }, new Blob([new Uint8Array(10)]));
    const bytes = randomBytes(512 * KIB + 10);
    let chunks = 0;
    drive.failNext({ type: 'status', status: 503, match: (request) => isChunkPut(request) && ++chunks === 2 });
    const updated = await adapter.updateContent(file.id, new Blob([bytes.slice()]));
    expect(updated.id).toBe(file.id);
    expect(updated.revision).not.toBe(file.revision);
    expect(sameBytes(drive.contentOf(file.id), bytes)).toBe(true);
    expect(drive.requests.some((request) => request.headers.get('Content-Range') === `bytes */${bytes.length}`)).toBe(true);
  }, 20_000);

  it('refreshes the token once on a 401', async () => {
    const tokens = new StaticTokenSource(['old', 'new']);
    const { adapter, drive } = setup({ tokens: ['old', 'new'] }, { tokenSource: tokens });
    await adapter.getChangeCursor();
    drive.revokeToken('old');
    await adapter.getChangeCursor();
    expect(tokens.invalidations).toBe(1);
    expect(drive.requests[drive.requests.length - 1]?.headers.get('Authorization')).toBe('Bearer new');
  });

  it('reports auth when the refreshed token is refused too', async () => {
    const { adapter, tokens } = setup({ tokens: ['someone-else'] });
    await expect(adapter.getChangeCursor()).rejects.toMatchObject({ code: 'auth', retryable: false, status: 401 });
    expect(tokens.invalidations).toBe(2);
  });

  // A rate limit holds the bucket, then the bucket starts empty: one request per 100 ms, no burst.
  it('backs off on 429, honouring Retry-After', async () => {
    const { adapter, drive, sleeps } = setup();
    drive.failNext({ type: 'status', status: 429, retryAfterSeconds: 7 });
    drive.failNext({ type: 'status', status: 429 });
    await adapter.getChangeCursor();
    expect(sleeps).toEqual([7000, 100, 2500, 100]);
  });

  it('retries 403 rate limits, 500s and dropped connections', async () => {
    const { adapter, drive, sleeps } = setup();
    drive.failNext({ type: 'status', status: 403, reason: 'userRateLimitExceeded' });
    drive.failNext({ type: 'status', status: 403, reason: 'rateLimitExceeded' });
    drive.failNext({ type: 'status', status: 500 });
    drive.failNext({ type: 'network' });
    expect(await adapter.getChangeCursor()).not.toBe('');
    expect(sleeps).toEqual([1500, 100, 2500, 100, 4500, 8500]);
  });

  it('gives up after five attempts', async () => {
    const { adapter, drive } = setup();
    for (let i = 0; i < 6; i++) drive.failNext({ type: 'status', status: 429 });
    await expect(adapter.getChangeCursor()).rejects.toMatchObject({ code: 'rate-limited', retryable: true });
    expect(drive.requests).toHaveLength(5);
  });

  it('does not retry other 403s', async () => {
    const { adapter, drive } = setup();
    drive.failNext({ type: 'status', status: 403, reason: 'forbidden' });
    await expect(adapter.getChangeCursor()).rejects.toMatchObject({ code: 'invalid', retryable: false, status: 403 });
    expect(drive.requests).toHaveLength(1);
  });

  it('maps storageQuotaExceeded to quota-exceeded', async () => {
    const { adapter } = setup({ storageLimit: 10 });
    const root = await adapter.getRoot();
    await expect(
      adapter.createFile({ parentId: root.id, name: 'big', mimeType: 'text/plain' }, new Blob(['01234567890123456789'])),
    ).rejects.toMatchObject({ code: 'quota-exceeded', retryable: false });
    expect(await adapter.getQuota()).toEqual({ usedBytes: 0, limitBytes: 10 });
  });

  it('maps a resumable upload past the quota to quota-exceeded', async () => {
    const { adapter } = setup({ storageLimit: 100 * KIB }, { resumableThreshold: 1, chunkSize: 256 * KIB });
    const root = await adapter.getRoot();
    await expect(
      adapter.createFile({ parentId: root.id, name: 'big', mimeType: 'text/plain' }, new Blob([new Uint8Array(200 * KIB)])),
    ).rejects.toMatchObject({ code: 'quota-exceeded' });
  });

  it('escapes quotes and backslashes in q strings', async () => {
    expect(escapeQueryString("it's a \\ test")).toBe("it\\'s a \\\\ test");
    const { adapter, drive } = setup();
    await adapter.findByProperty("k'", "v\\'");
    const q = drive.requests[drive.requests.length - 1]?.url.searchParams.get('q');
    expect(q).toBe("appProperties has { key='k\\'' and value='v\\\\\\'' } and trashed=false");
  });

  it('pages file lists', async () => {
    const { adapter } = setup({ maxPageSize: 3 });
    const root = await adapter.getRoot();
    for (let i = 0; i < 7; i++) await adapter.createFolder(root.id, `f${i}`, { tag: 'x' });
    expect(await adapter.listChildren(root.id)).toHaveLength(7);
    expect(await adapter.findByProperty('tag', 'x')).toHaveLength(7);
  });

  it('cancels while waiting to retry', async () => {
    const drive = createFakeDrive();
    const controller = new AbortController();
    const adapter = new GoogleDriveAdapter({
      tokenSource: new StaticTokenSource(),
      label: 'x',
      fetch: drive.fetch,
      sleep: () => new Promise(() => undefined),
    });
    const root = await adapter.getRoot();
    drive.failNext({ type: 'status', status: 500 });
    const pending = adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'text/plain' }, new Blob(['a']), { signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });

  it('paces requests with a token bucket', async () => {
    let clock = 0;
    const { adapter, sleeps } = setup({}, { now: () => clock, requestsPerSecond: 10 });
    for (let i = 0; i < 12; i++) await adapter.getQuota();
    expect(sleeps).toEqual([100, 200]);
    clock = 10_000;
    await adapter.getQuota();
    expect(sleeps).toHaveLength(2);
  });

  it('adopts a file it did not create by moving it', async () => {
    const { adapter, drive } = setup();
    const root = await adapter.getRoot();
    const library = await adapter.createFolder(root.id, 'Photonamous');
    const picked = drive.seedFile({ name: 'IMG_1.JPG', mimeType: 'image/jpeg', content: new Uint8Array([1, 2, 3]) });
    const moved = await adapter.move(readId(picked), library.id);
    expect(moved.parentId).toBe(library.id);
    expect(drive.requests[drive.requests.length - 1]?.url.searchParams.get('removeParents')).toBe(drive.rootId);
    expect(new Uint8Array(await (await adapter.readContent(readId(picked))).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('serves CORS headers when asked, for page.route', async () => {
    const drive = createFakeDrive({ cors: true });
    const preflight = await drive.fetch('https://www.googleapis.com/drive/v3/files', { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    const response = await drive.fetch('https://www.googleapis.com/drive/v3/about?fields=storageQuota', {
      headers: { Authorization: 'Bearer test-token' },
    });
    expect(response.headers.get('Access-Control-Expose-Headers')).toContain('Location');
    expect(response.status).toBe(200);
  });

  it('does not duplicate a create whose reply was lost', async () => {
    const { adapter, drive } = setup();
    const root = await adapter.getRoot();
    drive.failNext({ type: 'drop-response', match: (request) => request.method === 'POST' });
    const file = await adapter.createFile({ parentId: root.id, name: 'once.txt', mimeType: 'text/plain' }, new Blob(['once']));
    expect(file.name).toBe('once.txt');
    expect(await adapter.listChildren(root.id)).toHaveLength(1);
    drive.failNext({ type: 'drop-response', match: (request) => request.method === 'POST' });
    const folder = await adapter.createFolder(root.id, 'once');
    expect(folder.isFolder).toBe(true);
    expect(await adapter.listChildren(root.id)).toHaveLength(2);
  });

  it('fetches IDs in batches', async () => {
    const { adapter, drive } = setup();
    const root = await adapter.getRoot();
    await Promise.all(Array.from({ length: 5 }, (_, i) => adapter.createFolder(root.id, `f${i}`)));
    expect(drive.requests.filter((request) => request.url.pathname.endsWith('/generateIds'))).toHaveLength(1);
  });

  it('keeps the mimeType when a typeless blob replaces small content', async () => {
    const { adapter, drive } = setup();
    const root = await adapter.getRoot();
    const file = await adapter.createFile({ parentId: root.id, name: 'library.json', mimeType: 'application/json' }, new Blob(['{}']));
    const updated = await adapter.updateContent(file.id, new Blob(['{"a":1}']));
    expect(updated.mimeType).toBe('application/json');
    const upload = drive.requests.filter((request) => request.method === 'PATCH').pop();
    expect(upload?.headers.get('Content-Type')).toBe('application/json');
  });

  it('resumes an upload after a reload through the session store', async () => {
    const drive = createFakeDrive();
    const store = new MemoryUploadSessionStore();
    const make = (): GoogleDriveAdapter =>
      new GoogleDriveAdapter({
        tokenSource: new StaticTokenSource(),
        label: 'x',
        fetch: drive.fetch,
        sleep: async () => undefined,
        uploadSessions: store,
        resumableThreshold: 512 * KIB,
        chunkSize: 256 * KIB,
      });
    const first = make();
    const root = await first.getRoot();
    const bytes = randomBytes(768 * KIB);
    const controller = new AbortController();
    const newFile = { parentId: root.id, name: 'big.raf', mimeType: 'image/x-fuji-raf' };
    await expect(
      first.createFile(newFile, new Blob([bytes.slice()]), {
        resumeKey: 'asset-1:original',
        signal: controller.signal,
        onProgress: (sent) => {
          if (sent >= 512 * KIB) controller.abort();
        },
      }),
    ).rejects.toMatchObject({ code: 'aborted' });
    expect((await store.get('asset-1:original'))?.offset).toBe(512 * KIB);

    const before = drive.requests.length;
    const second = make();
    const progress: number[] = [];
    const file = await second.createFile(newFile, new Blob([bytes.slice()]), {
      resumeKey: 'asset-1:original',
      onProgress: (sent) => progress.push(sent),
    });
    expect(sameBytes(drive.contentOf(file.id), bytes)).toBe(true);
    expect(progress[0]).toBe(512 * KIB);
    const later = drive.requests.slice(before);
    expect(later.some((request) => request.method === 'POST')).toBe(false);
    expect(later[0]?.headers.get('Content-Range')).toBe(`bytes */${bytes.length}`);
    expect(later[1]?.headers.get('Content-Range')).toBe(`bytes ${512 * KIB}-${768 * KIB - 1}/${bytes.length}`);
    expect(await store.get('asset-1:original')).toBeNull();
    expect(await second.listChildren(root.id)).toHaveLength(1);
  }, 20_000);

  it('gives up instead of looping when Drive reports no upload progress', async () => {
    const drive = createFakeDrive();
    const adapter = new GoogleDriveAdapter({
      tokenSource: new StaticTokenSource(),
      label: 'x',
      // As if the browser could not read the Range header of Drive's 308 replies.
      fetch: async (input, init) => {
        const response = await drive.fetch(input, init);
        if (response.status !== 308) return response;
        return new Response(null, { status: 308 });
      },
      sleep: async () => undefined,
      resumableThreshold: 256 * KIB,
      chunkSize: 256 * KIB,
    });
    const root = await adapter.getRoot();
    await expect(
      adapter.createFile({ parentId: root.id, name: 'a.raf', mimeType: 'image/x-fuji-raf' }, new Blob([randomBytes(600 * KIB).slice()])),
    ).rejects.toMatchObject({ code: 'unknown' });
  }, 20_000);

  describe('sharing', () => {
    it('links to files and folders in Drive', async () => {
      const { adapter } = setup();
      const root = await adapter.getRoot();
      const folder = await adapter.createFolder(root.id, 'Exports');
      const file = await adapter.createFile({ parentId: folder.id, name: 'a.jpg', mimeType: 'image/jpeg' }, new Blob(['a']));
      expect(await adapter.webLink(folder.id)).toBe(`https://drive.google.com/drive/folders/${folder.id}`);
      expect(await adapter.webLink(file.id)).toBe(`https://drive.google.com/file/d/${file.id}/view`);
    });

    it('shares a folder with anyone who has the link, and stops', async () => {
      const { adapter, drive } = setup();
      const root = await adapter.getRoot();
      const folder = await adapter.createFolder(root.id, '2026-11-18 Web');
      const file = await adapter.createFile({ parentId: folder.id, name: 'a.jpg', mimeType: 'image/jpeg' }, new Blob(['a']));
      const other = await adapter.createFile({ parentId: root.id, name: 'private.jpg', mimeType: 'image/jpeg' }, new Blob(['p']));
      expect(drive.isSharedWithAnyone(file.id)).toBe(false);

      expect(await adapter.shareLink(folder.id)).toBe(`https://drive.google.com/drive/folders/${folder.id}`);
      expect(drive.isSharedWithAnyone(folder.id)).toBe(true);
      expect(drive.isSharedWithAnyone(file.id)).toBe(true);
      expect(drive.isSharedWithAnyone(other.id)).toBe(false);
      const create = drive.requests.find((request) => request.method === 'POST' && request.url.pathname.endsWith('/permissions'));
      expect(create).toBeDefined();
      await adapter.shareLink(folder.id);

      await adapter.unshare(folder.id);
      expect(drive.isSharedWithAnyone(folder.id)).toBe(false);
      expect(drive.isSharedWithAnyone(file.id)).toBe(false);
      await adapter.unshare(folder.id);
    });

    it('is offered by the Drive adapter only', async () => {
      const { MemoryAdapter } = await import('../memory-adapter');
      const memory: StorageAdapter = new MemoryAdapter();
      expect(memory.shareLink).toBeUndefined();
      expect(memory.unshare).toBeUndefined();
      expect(memory.webLink).toBeUndefined();
    });
  });

  describe('untrusted upload sessions', () => {
    function resumable(drive: FakeDrive, store: MemoryUploadSessionStore, fetchFn = drive.fetch): GoogleDriveAdapter {
      return new GoogleDriveAdapter({
        tokenSource: new StaticTokenSource(),
        label: 'x',
        fetch: fetchFn,
        sleep: async () => undefined,
        uploadSessions: store,
        resumableThreshold: 256 * KIB,
        chunkSize: 256 * KIB,
      });
    }

    /** Starts an upload under `key` and abandons it after the first chunk, leaving its session in the store. */
    async function abandon(adapter: GoogleDriveAdapter, file: NewFile, bytes: Uint8Array, key: string): Promise<void> {
      const controller = new AbortController();
      await adapter
        .createFile(file, new Blob([bytes.slice()]), {
          resumeKey: key,
          signal: controller.signal,
          onProgress: (sent) => {
            if (sent > 0) controller.abort();
          },
        })
        .catch(() => undefined);
    }

    it('never sends anything to a stored session that is not on Drive', async () => {
      const drive = createFakeDrive();
      const store = new MemoryUploadSessionStore();
      const bytes = randomBytes(600 * KIB);
      await store.set('k', {
        sessionUri: 'https://evil.example/upload/drive/v3/files?uploadType=resumable&upload_id=x',
        totalBytes: bytes.length,
        offset: 0,
        target: 'create',
        updatedAt: 0,
      });
      const seen: string[] = [];
      const adapter = resumable(drive, store, (input, init) => {
        seen.push(new Request(input, init).url);
        return drive.fetch(input, init);
      });
      const root = await adapter.getRoot();
      const file = await adapter.createFile({ parentId: root.id, name: 'a.raf', mimeType: 'image/x-fuji-raf' }, new Blob([bytes.slice()]), { resumeKey: 'k' });
      expect(sameBytes(drive.contentOf(file.id), bytes)).toBe(true);
      expect(seen.every((url) => url.startsWith('https://www.googleapis.com/'))).toBe(true);
      expect(store.size).toBe(0);
    });

    it('refuses a Location header that is not on Drive', async () => {
      const drive = createFakeDrive();
      const store = new MemoryUploadSessionStore();
      const seen: string[] = [];
      const adapter = resumable(drive, store, async (input, init) => {
        seen.push(new Request(input, init).url);
        const response = await drive.fetch(input, init);
        if (!response.headers.has('Location')) return response;
        return new Response(null, { status: response.status, headers: { Location: 'https://evil.example/upload/drive/v3/files?upload_id=x' } });
      });
      const root = await adapter.getRoot();
      await expect(
        adapter.createFile({ parentId: root.id, name: 'a.raf', mimeType: 'image/x-fuji-raf' }, new Blob([randomBytes(300 * KIB).slice()])),
      ).rejects.toMatchObject({ code: 'unknown' });
      expect(seen.some((url) => url.startsWith('https://evil.example'))).toBe(false);
    });

    it('uploads afresh when a resumed upload lands somewhere other than asked', async () => {
      const drive = createFakeDrive();
      const store = new MemoryUploadSessionStore();
      const adapter = resumable(drive, store);
      const root = await adapter.getRoot();
      const a = await adapter.createFolder(root.id, 'A');
      const b = await adapter.createFolder(root.id, 'B');
      const bytes = randomBytes(600 * KIB);
      await abandon(adapter, { parentId: a.id, name: 'x.raf', mimeType: 'image/x-fuji-raf', properties: { 'lp.asset': '1' } }, bytes, 'k');
      expect(store.size).toBe(1);
      const file = await adapter.createFile(
        { parentId: b.id, name: 'x.raf', mimeType: 'image/x-fuji-raf', properties: { 'lp.asset': '1' } },
        new Blob([bytes.slice()]),
        { resumeKey: 'k' },
      );
      expect(file.parentId).toBe(b.id);
      expect(file.properties['lp.asset']).toBe('1');
      expect(sameBytes(drive.contentOf(file.id), bytes)).toBe(true);
      expect(store.size).toBe(0);
    });

    it('uploads afresh, trashing the mix, when the key is reused for other bytes of the same size', async () => {
      const drive = createFakeDrive();
      const store = new MemoryUploadSessionStore();
      const adapter = resumable(drive, store);
      const root = await adapter.getRoot();
      const newFile = { parentId: root.id, name: 'x.raf', mimeType: 'image/x-fuji-raf' };
      await abandon(adapter, newFile, randomBytes(600 * KIB), 'k');
      const other = randomBytes(600 * KIB).map((byte) => byte ^ 0xff);
      const file = await adapter.createFile(newFile, new Blob([other.slice()]), { resumeKey: 'k' });
      expect(sameBytes(drive.contentOf(file.id), other)).toBe(true);
      expect((await adapter.listChildren(root.id)).map((child) => child.id)).toEqual([file.id]);
    });
  });

  it('starts over when the saved session does not match the content', async () => {
    const drive = createFakeDrive();
    const store = new MemoryUploadSessionStore();
    await store.set('k', { sessionUri: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=gone', totalBytes: 600 * KIB, offset: 0, target: 'create', updatedAt: 0 });
    const adapter = new GoogleDriveAdapter({
      tokenSource: new StaticTokenSource(),
      label: 'x',
      fetch: drive.fetch,
      sleep: async () => undefined,
      uploadSessions: store,
      resumableThreshold: 512 * KIB,
      chunkSize: 256 * KIB,
    });
    const root = await adapter.getRoot();
    const bytes = randomBytes(600 * KIB);
    const file = await adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'image/jpeg' }, new Blob([bytes.slice()]), { resumeKey: 'k' });
    expect(sameBytes(drive.contentOf(file.id), bytes)).toBe(true);
    expect(store.size).toBe(0);
  }, 20_000);

  it('gives a resumable chunk five tries, each failure counted once', async () => {
    const { adapter, drive } = setup({}, { resumableThreshold: 256 * KIB, chunkSize: 256 * KIB });
    const root = await adapter.getRoot();
    const bytes = randomBytes(300 * KIB);
    for (let i = 0; i < 4; i++) drive.failNext({ type: 'network', match: isChunkPut });
    const file = await adapter.createFile({ parentId: root.id, name: 'a.raf', mimeType: 'image/x-fuji-raf' }, new Blob([bytes.slice()]));
    expect(sameBytes(drive.contentOf(file.id), bytes)).toBe(true);

    for (let i = 0; i < 5; i++) drive.failNext({ type: 'network', match: isChunkPut });
    await expect(
      adapter.createFile({ parentId: root.id, name: 'b.raf', mimeType: 'image/x-fuji-raf' }, new Blob([bytes.slice()])),
    ).rejects.toMatchObject({ code: 'network' });
  }, 20_000);

  it('takes a delete whose reply was lost as done when the retry finds the file gone', async () => {
    const { adapter, drive } = setup();
    const root = await adapter.getRoot();
    const file = await adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'text/plain' }, new Blob(['a']));
    drive.failNext({ type: 'drop-response', match: (request) => request.method === 'DELETE' });
    await adapter.deletePermanently(file.id);
    expect(await adapter.getFile(file.id)).toBeNull();
  });

  it('retries the daily and sharing rate limits, and says a full Drive is full', async () => {
    const { adapter, drive } = setup({ storageLimit: 10 });
    drive.failNext({ type: 'status', status: 403, reason: 'dailyLimitExceeded' });
    drive.failNext({ type: 'status', status: 403, reason: 'sharingRateLimitExceeded' });
    expect(await adapter.getChangeCursor()).not.toBe('');
    const root = await adapter.getRoot();
    await expect(
      adapter.createFile({ parentId: root.id, name: 'big', mimeType: 'text/plain' }, new Blob(['01234567890123456789'])),
    ).rejects.toMatchObject({ code: 'quota-exceeded', message: DRIVE_FULL_MESSAGE });
    drive.failNext({ type: 'status', status: 403, reason: 'activeItemCreationLimitExceeded' });
    await expect(adapter.createFolder(root.id, 'f')).rejects.toMatchObject({ code: 'quota-exceeded' });
  });

  it('remembers a file type and parents instead of asking before an update or a move', async () => {
    const { adapter, drive } = setup();
    const root = await adapter.getRoot();
    const folder = await adapter.createFolder(root.id, 'f');
    const file = await adapter.createFile({ parentId: root.id, name: 'a.json', mimeType: 'application/json' }, new Blob(['{}']));
    const before = drive.requests.length;
    const updated = await adapter.updateContent(file.id, new Blob(['{"a":1}']));
    expect(updated.mimeType).toBe('application/json');
    const moved = await adapter.move(file.id, folder.id);
    expect(moved.parentId).toBe(folder.id);
    expect(drive.requests.slice(before).map((request) => request.method)).toEqual(['PATCH', 'PATCH']);
    expect(await adapter.listChildren(root.id)).toHaveLength(1);
  });

  it('drops upload sessions older than a week', async () => {
    let clock = Date.UTC(2026, 11, 2);
    const store = new MemoryUploadSessionStore();
    await store.set('old', { sessionUri: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=1', totalBytes: 1, offset: 0, target: 'create', updatedAt: clock - 8 * 86_400_000 });
    await store.set('recent', { sessionUri: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=2', totalBytes: 1, offset: 0, target: 'create', updatedAt: clock - 86_400_000 });
    const { adapter } = setup({}, { uploadSessions: store, resumableThreshold: 256 * KIB, chunkSize: 256 * KIB, now: () => clock });
    const root = await adapter.getRoot();
    await adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'image/x-fuji-raf' }, new Blob([randomBytes(300 * KIB).slice()]), { resumeKey: 'new' });
    clock += 1;
    expect(await store.get('old')).toBeNull();
    expect(await store.get('recent')).not.toBeNull();
  }, 20_000);

  it('rejects a chunk size that is not a multiple of 256 KiB', () => {
    expect(
      () => new GoogleDriveAdapter({ tokenSource: new StaticTokenSource(), label: 'x', chunkSize: 1000 }),
    ).toThrow(RangeError);
  });
});
