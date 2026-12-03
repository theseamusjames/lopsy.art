import { describe, expect, it } from 'vitest';
import { StorageError } from '@lopsy/photos-core/core/errors';
import type { EditPreviews } from '../backend';
import { PreviewUploads } from './preview-uploads';
import { readId } from '@lopsy/photos-core/core/id';

function pair(hash: string): EditPreviews {
  return { thumb: new Blob(['t']), screen: new Blob(['s']), recipeHash: hash };
}

function uploads(options: { fail: () => Error | null; current?: (id: string, hash: string) => boolean; limit?: number }) {
  const stored: { versionId: string; hash: string }[] = [];
  const timers: { task: () => void; ms: number }[] = [];
  const queue = new PreviewUploads({
    store: async (versionId, previews) => {
      const error = options.fail();
      if (error) throw error;
      stored.push({ versionId, hash: previews.recipeHash });
    },
    isCurrent: options.current ?? (() => true),
    backoffMs: [10, 20],
    ...(options.limit === undefined ? {} : { limit: options.limit }),
    setTimer: (task, ms) => {
      timers.push({ task, ms });
      return () => {
        const i = timers.findIndex((t) => t.task === task);
        if (i >= 0) timers.splice(i, 1);
      };
    },
  });
  return { queue, stored, timers };
}

describe('PreviewUploads', () => {
  it('keeps previews on the device while storage cannot be reached and stores them when it can', async () => {
    let offline: Error | null = new StorageError('network', 'offline');
    const { queue, stored, timers } = uploads({ fail: () => offline });
    expect(await queue.put(readId('v1'), pair('h1'))).toBe('queued');
    expect(queue.isWaiting(readId('v1'), 'h1')).toBe(true);
    expect(timers.map((t) => t.ms)).toEqual([10]);
    // Still offline at the first try: the next waits longer.
    timers.shift()?.task();
    await new Promise((r) => setTimeout(r, 0));
    expect(timers.map((t) => t.ms)).toEqual([20]);
    offline = null;
    await queue.retryNow();
    expect(stored).toEqual([{ versionId: 'v1', hash: 'h1' }]);
    expect(queue.size).toBe(0);
    expect(timers).toHaveLength(0);
  });

  it('keeps only the newest pair per version, and drops one its version moved on from', async () => {
    let offline: Error | null = new StorageError('network', 'offline');
    const current = new Map([['v1', 'h2']]);
    const { queue, stored } = uploads({ fail: () => offline, current: (id, hash) => current.get(id) === hash });
    await queue.put(readId('v1'), pair('h1'));
    await queue.put(readId('v1'), pair('h2'));
    await queue.put(readId('v2'), pair('h9'));
    expect(queue.size).toBe(2);
    offline = null;
    await queue.retryNow();
    expect(stored).toEqual([{ versionId: 'v1', hash: 'h2' }]);
    expect(queue.size).toBe(0);
  });

  it('passes on a failure that will not pass, and holds at most its limit', async () => {
    const { queue } = uploads({ fail: () => new StorageError('invalid', 'bad request') });
    await expect(queue.put(readId('v1'), pair('h'))).rejects.toThrow('bad request');
    const offline = uploads({ fail: () => new StorageError('network', 'offline'), limit: 2 });
    for (const id of ['a', 'b', 'c']) await offline.queue.put(readId(id), pair('h'));
    expect(offline.queue.size).toBe(2);
    expect(offline.queue.isWaiting(readId('a'), 'h')).toBe(false);
  });
});
