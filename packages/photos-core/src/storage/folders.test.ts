import { describe, expect, it } from 'vitest';
import { ensureFolderPath, TakenNames } from './folders';
import type { FolderCache } from './folders';
import { TestMemoryAdapter } from '../import/test-support/memory-adapter';
import { readId } from '../core/id';

describe('TakenNames', () => {
  it('adds (2), (3) before the extension', () => {
    expect(new TakenNames().take('DSCF1234.RAF')).toBe('DSCF1234.RAF');
    expect(new TakenNames(['DSCF1234.RAF']).take('DSCF1234.RAF')).toBe('DSCF1234 (2).RAF');
    expect(new TakenNames(['dscf1234.raf', 'DSCF1234 (2).RAF']).take('DSCF1234.RAF')).toBe('DSCF1234 (3).RAF');
    expect(new TakenNames(['README']).take('README')).toBe('README (2)');
    expect(new TakenNames(['.hidden']).take('.hidden')).toBe('.hidden (2)');
    expect(new TakenNames(['a.tar.gz']).take('a.tar.gz')).toBe('a.tar (2).gz');
    // What it chose is taken: the next copy of the same name goes on counting.
    const job = new TakenNames();
    expect([job.take('A.jpg'), job.take('a.JPG'), job.take('A.jpg')]).toEqual(['A.jpg', 'a (2).JPG', 'A (3).jpg']);
  });
});

describe('ensureFolderPath', () => {
  it('finds or creates each level once, even when called concurrently', async () => {
    const adapter = new TestMemoryAdapter();
    const root = await adapter.getRoot();
    const existing = await adapter.createFolder(root.id, '2026');
    const cache: FolderCache = new Map();
    adapter.createFolderCalls = 0;
    const [a, b] = await Promise.all([
      ensureFolderPath(adapter, root.id, ['2026', '2026-11-14'], cache),
      ensureFolderPath(adapter, root.id, ['2026', '2026-11-14'], cache),
    ]);
    expect(a).toBe(b);
    expect(adapter.createFolderCalls).toBe(1);
    expect((await adapter.getFile(a))?.parentId).toBe(existing.id);
    expect(await ensureFolderPath(adapter, root.id, ['2026', '2026-11-14'], new Map())).toBe(a);
  });

  it('forgets a failed lookup so the next call retries', async () => {
    const adapter = new TestMemoryAdapter();
    const root = await adapter.getRoot();
    const cache: FolderCache = new Map();
    await expect(ensureFolderPath(adapter, readId('missing'), ['2026'], cache)).rejects.toThrow();
    expect(cache.size).toBe(0);
    expect(await ensureFolderPath(adapter, root.id, ['2026'], cache)).toBeTruthy();
  });
});
