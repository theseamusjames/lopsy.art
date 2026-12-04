import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../storage/content-hash';
import { MemoryAdapter } from '../storage/memory-adapter';
import { MemoryBlobCache } from './blob-cache';
import { StorageError } from '../core/errors';
import { budgetFor, MAX_TRIES, OriginalsDownload, parseKeepOriginals } from './keep-originals';
import { OriginalsCache, type OriginalRef } from './originals-cache';
import { readId } from '../core/id';
import type { FileId } from '../storage/types';

async function waitFor(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 2));
  expect(condition()).toBe(true);
}

async function library(count: number, size = 100): Promise<{ adapter: MemoryAdapter; refs: OriginalRef[] }> {
  const adapter = new MemoryAdapter({ latencyMs: 2 });
  const root = await adapter.getRoot();
  const refs: OriginalRef[] = [];
  for (let i = 0; i < count; i++) {
    const content = new Blob([new Uint8Array(size).fill(i + 1)]);
    const file = await adapter.createFile({ parentId: root.id, name: `${i}.raf`, mimeType: 'image/x-fuji-raf' }, content);
    refs.push({ fileId: file.id, sha256: await sha256Hex(content), byteSize: size });
  }
  return { adapter, refs };
}

describe('Keep originals', () => {
  it('reads the saved choice, defaulting to Recent', () => {
    expect(parseKeepOriginals('all')).toBe('all');
    expect(parseKeepOriginals('none')).toBe('none');
    expect(parseKeepOriginals(null)).toBe('recent');
    expect(parseKeepOriginals('everything')).toBe('recent');
  });

  it('gives each choice its budget', async () => {
    const estimate = async () => ({ usage: 0, quota: 100_000_000_000 });
    expect(await budgetFor('none', estimate)).toBe(0);
    expect(await budgetFor('recent', estimate)).toBe(20_000_000_000);
    expect(await budgetFor('recent', async () => ({ quota: 10_000_000_000 }))).toBe(3_000_000_000);
    expect(await budgetFor('all', estimate)).toBe(Number.POSITIVE_INFINITY);
  });

  it('All downloads every original not yet on the device', async () => {
    const { adapter, refs } = await library(4);
    const originals = new OriginalsCache(new MemoryBlobCache());
    await originals.readOriginal(adapter, refs[0] as OriginalRef);
    const download = new OriginalsDownload({ originals, adapter, list: () => refs, estimate: null });
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'done', total: 4, done: 4, failed: 0, downloadedBytes: 300 });
    expect(adapter.callCount('readContent')).toBe(4);
    for (const ref of refs) expect(await originals.cache.has(ref.sha256)).toBe(true);
  });

  it('pauses and resumes where it left off', async () => {
    const { adapter, refs } = await library(6);
    const originals = new OriginalsCache(new MemoryBlobCache());
    const download = new OriginalsDownload({ originals, adapter, list: () => refs, estimate: null });
    const unsubscribe = download.subscribe(() => {
      if (download.getProgress().done === 2) download.pause();
    });
    await download.resume();
    unsubscribe();
    expect(download.getProgress()).toMatchObject({ state: 'paused', done: 2 });
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'done', total: 6, done: 6 });
  });

  it('stops before the storage quota', async () => {
    const { adapter, refs } = await library(5, 100);
    const cache = new MemoryBlobCache();
    const originals = new OriginalsCache(cache);
    const download = new OriginalsDownload({
      originals,
      adapter,
      list: () => refs,
      estimate: async () => ({ usage: await cache.usage(), quota: 300 }),
    });
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'full', done: 2 });
  });

  it('trusts the storage size over a synced record, and gives up on an original after repeated failures', async () => {
    const { adapter, refs } = await library(2, 100);
    const root = await adapter.getRoot();
    const huge = await adapter.createFile({ parentId: root.id, name: 'huge.raf', mimeType: 'image/x-fuji-raf' }, new Blob([new Uint8Array(5000)]));
    const lying = { fileId: huge.id, sha256: 'cd'.repeat(32), byteSize: 1 };
    const cache = new MemoryBlobCache();
    const originals = new OriginalsCache(cache);
    const download = new OriginalsDownload({ originals, adapter, list: () => [...refs, lying], estimate: async () => ({ usage: await cache.usage(), quota: 1000 }) });
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'done', done: 2, failed: 1 });
    const reads = adapter.callCount('readContent');
    expect(reads).toBe(2);
    await download.resume();
    await download.resume();
    expect(adapter.callCount('getFile')).toBeLessThanOrEqual(4);
    expect(adapter.callCount('readContent')).toBe(reads);
    expect(download.getProgress()).toMatchObject({ state: 'done', failed: 1 });
  });

  it('refuses an original larger than its record', async () => {
    const { adapter, refs } = await library(1, 100);
    const originals = new OriginalsCache(new MemoryBlobCache());
    const ref = refs[0] as OriginalRef;
    await expect(originals.readOriginal(adapter, { ...ref, byteSize: 10 })).rejects.toMatchObject({ code: 'invalid' });
    expect(await originals.cache.usage()).toBe(0);
  });

  it('does not count a dropped connection against an original, and goes on once sync is idle again', async () => {
    const { adapter, refs } = await library(3);
    const originals = new OriginalsCache(new MemoryBlobCache());
    let state = 'idle';
    const listeners = new Set<() => void>();
    const sync = {
      getSyncStatus: () => ({ state }),
      subscribeSync: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const setSync = (next: string): void => {
      state = next;
      for (const listener of [...listeners]) listener();
    };
    const download = new OriginalsDownload({ originals, adapter, list: () => refs, estimate: null, sync });
    for (let i = 0; i < MAX_TRIES + 1; i++) adapter.failNext('readContent', new StorageError('network', 'offline'));
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'running', waitingFor: 'connection', failed: 0, done: 0 });
    // Sync still idle from before is not a return: nothing starts until it has tried again.
    setSync('idle');
    expect(download.getProgress().waitingFor).toBe('connection');
    // Each later round meets one more failure of the same original, never counted.
    for (let round = 0; round < MAX_TRIES; round++) {
      setSync('offline');
      setSync('idle');
      // The watcher started the round; resume() hands back the one running.
      await download.resume();
      expect(download.getProgress()).toMatchObject({ waitingFor: 'connection', failed: 0 });
    }
    setSync('syncing');
    setSync('idle');
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'done', done: 3, failed: 0, waitingFor: null });
    expect(listeners.size).toBe(0);
  });

  it('pauses after a dropped connection when it has no sync to watch', async () => {
    const { adapter, refs } = await library(1);
    const download = new OriginalsDownload({ originals: new OriginalsCache(new MemoryBlobCache()), adapter, list: () => refs, estimate: null });
    adapter.failNext('readContent', new StorageError('rate-limited', 'slow down'));
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'paused', failed: 0 });
  });

  it('waits for sign-in instead of failing', async () => {
    const { adapter, refs } = await library(2);
    let tokens = 0;
    let grant: () => void = () => undefined;
    const gate = {
      get tokenCount() {
        return tokens;
      },
      whenTokenAfter: (count: number) =>
        new Promise<void>((resolve) => {
          if (tokens > count) resolve();
          else grant = resolve;
        }),
      markSignInNeeded: () => undefined,
    };
    const download = new OriginalsDownload({ originals: new OriginalsCache(new MemoryBlobCache()), adapter, list: () => refs, estimate: null, gate });
    adapter.failNext('readContent', new StorageError('auth', 'signed out'));
    const round = download.resume();
    await waitFor(() => download.getProgress().waitingFor === 'sign-in');
    tokens += 1;
    grant();
    await round;
    expect(download.getProgress()).toMatchObject({ state: 'done', done: 2, failed: 0, waitingFor: null });
  });

  it('counts failures and carries on', async () => {
    const { adapter, refs } = await library(3);
    const originals = new OriginalsCache(new MemoryBlobCache());
    const broken = [...refs, { fileId: readId<FileId>('gone'), sha256: 'ab'.repeat(32), byteSize: 1 }];
    const download = new OriginalsDownload({ originals, adapter, list: () => broken, estimate: null });
    await download.resume();
    expect(download.getProgress()).toMatchObject({ state: 'done', total: 4, done: 3, failed: 1 });
  });
});
