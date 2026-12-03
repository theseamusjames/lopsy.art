import { describe, expect, it } from 'vitest';
import { parseSegmentName } from './journal';
import { MemoryLocalStore, type LocalStorePatch } from './local-store';
import { openLibrary } from './session';
import { DEVICE_WRITE_FAILED_MESSAGE, STORAGE_FULL_MESSAGE, SYNC_INTERVALS, type SyncTimers } from './sync';
import { TestAdapter } from './test-support/test-adapter';

/** Fails the next `failWrites` device writes, or holds the next one until released. */
class FlakyStore extends MemoryLocalStore {
  failWrites = 0;
  hangNext = false;
  override async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    if (this.hangNext) {
      this.hangNext = false;
      return new Promise<void>(() => undefined);
    }
    if (this.failWrites > 0) {
      this.failWrites -= 1;
      throw new Error('disk full');
    }
    await super.write(libraryId, patch);
  }
}

/** Timers that run only when the test fires them. */
class ManualTimers implements SyncTimers {
  private next = 1;
  readonly pending = new Map<number, { callback: () => void; ms: number }>();
  setTimeout(callback: () => void, ms: number): unknown {
    const id = this.next++;
    this.pending.set(id, { callback, ms });
    return id;
  }
  clearTimeout(handle: unknown): void {
    this.pending.delete(handle as number);
  }
  fire(ms: number): void {
    for (const [id, t] of [...this.pending]) {
      if (t.ms !== ms) continue;
      this.pending.delete(id);
      t.callback();
    }
  }
}

describe('sync tells the truth', () => {
  it('records an unreadable segment once, moves past it, and keeps it on the device', async () => {
    const adapter = new TestAdapter();
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
    a.setSetting('first', 1);
    await a.syncNow();
    a.setSetting('second', 2);
    await a.syncNow();
    const first = adapter.allFiles().find((f) => parseSegmentName(f.name)?.firstSeq === 1);
    await adapter.updateContent(first!.id, new Blob(['not gzip']));

    const store = new MemoryLocalStore();
    const b = await openLibrary({ adapter, store, autoSync: false });
    await b.syncNow();
    expect(b.getView().settings.get('second')).toBe(2);
    expect(b.getView().settings.has('first')).toBe(false);
    const problems = b.getSyncStatus().problems ?? [];
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(first!.name);
    expect(b.getSyncStatus()).toMatchObject({ state: 'idle', error: null });

    // Not read again, and still shown after the device opens the library again.
    const reads = adapter.calls.filter((c) => c === 'readContent').length;
    await b.syncNow();
    expect(adapter.calls.filter((c) => c === 'readContent').length).toBe(reads);
    await b.close();
    const again = await openLibrary({ adapter, store, autoSync: false });
    expect(again.getSyncStatus().problems).toEqual(problems);
  });

  it('stays an error while device writes fail, and says whether changes are saved here', async () => {
    const adapter = new TestAdapter();
    const store = new FlakyStore();
    const s = await openLibrary({ adapter, store, autoSync: false });
    expect(s.getSyncStatus().savedOnDevice).toBe(true);
    store.failWrites = 100;
    s.setSetting('a', 1);
    await expect(s.whenDurable()).rejects.toThrow();
    expect(s.getSyncStatus()).toMatchObject({ state: 'error', savedOnDevice: false });
    expect(s.getSyncStatus().error).toContain(DEVICE_WRITE_FAILED_MESSAGE);

    // Storage being reachable does not make the change safe.
    await s.syncNow();
    expect(s.getSyncStatus()).toMatchObject({ state: 'error', savedOnDevice: false });

    store.failWrites = 0;
    await s.syncNow();
    expect(s.getSyncStatus()).toMatchObject({ state: 'idle', error: null, savedOnDevice: true, pendingOps: 0 });
  });

  it('stops on a full Drive and goes on only when asked', async () => {
    const adapter = new TestAdapter();
    const timers = new ManualTimers();
    const s = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: true, timers });
    adapter.failNext('quota-exceeded', { method: 'createFile' });
    s.setSetting('a', 1);
    await s.syncNow();
    expect(s.getSyncStatus()).toMatchObject({ state: 'error', error: STORAGE_FULL_MESSAGE, pendingOps: 1 });
    // No retry, pull or flush waits on a timer, even after another edit.
    s.setSetting('b', 2);
    await s.whenDurable();
    expect([...timers.pending.values()]).toEqual([]);

    await s.syncNow();
    expect(s.getSyncStatus()).toMatchObject({ state: 'idle', error: null, pendingOps: 0 });
    expect(timers.pending.size).toBeGreaterThan(0);
  });

  it('fails a device write that never settles', async () => {
    const adapter = new TestAdapter();
    const store = new FlakyStore();
    const timers = new ManualTimers();
    const s = await openLibrary({ adapter, store, autoSync: false, timers });
    store.hangNext = true;
    s.setSetting('a', 1);
    const durable = s.whenDurable();
    await Promise.resolve();
    expect(s.getSyncStatus().savedOnDevice).toBe(false);
    timers.fire(SYNC_INTERVALS.deviceWriteTimeoutMs);
    // The write that timed out is tried again with the next one, which succeeds.
    await expect(durable).resolves.toBeUndefined();
    expect(s.getSyncStatus().savedOnDevice).toBe(true);
    const saved = await store.load(s.libraryId);
    expect(saved?.outbox.map((e) => e.seq)).toEqual([1]);
  });
});
