import { describe, expect, it } from 'vitest';
import { MemoryLocalStore, type LocalStorePatch } from './local-store';
import { openLibrary } from './session';
import { MAX_OPS_PER_DEVICE_WRITE } from './sync';
import { TestAdapter } from './test-support/test-adapter';

/** Counts the outbox ops in each device write, and can fail the next ones. */
class CountingStore extends MemoryLocalStore {
  readonly appends: number[] = [];
  failWrites = 0;
  override async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    if (this.failWrites > 0) {
      this.failWrites -= 1;
      throw new Error('disk full');
    }
    this.appends.push(patch.appendOutbox?.length ?? 0);
    await super.write(libraryId, patch);
  }
}

const BURST = 300_000;

describe('the device-write queue', () => {
  it(
    'saves and uploads 300,000 ops queued at once, and the edits after them',
    async () => {
      const adapter = new TestAdapter();
      const store = new CountingStore();
      const s = await openLibrary({ adapter, store, autoSync: false });
      // Past every engine's argument-spread limit (Node 109,619; Chromium 123,637), all queued in
      // one task. Settings, because commands on photos write nothing for ids the library lacks.
      for (let i = 0; i < BURST; i += 1) s.setSetting(`burst-${i}`, 3);
      s.setSetting('after', 'burst');
      await s.whenDurable();
      for (const n of store.appends) expect(n).toBeLessThanOrEqual(MAX_OPS_PER_DEVICE_WRITE);
      const saved = await store.load(s.libraryId);
      expect(saved?.outbox.length).toBe(BURST + 1);
      expect(saved?.nextSeq).toBe(BURST + 2);

      await s.syncNow();
      expect(s.getSyncStatus()).toMatchObject({ state: 'idle', pendingOps: 0, error: null });
      const other = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
      await other.syncNow();
      expect(other.getView().settings.get('after')).toBe('burst');
    },
    120_000,
  );

  it('keeps writing after a write fails, and saves what failed with the next one', async () => {
    const adapter = new TestAdapter();
    const store = new CountingStore();
    const s = await openLibrary({ adapter, store, autoSync: false });
    store.failWrites = 1;
    s.setSetting('a', 1);
    await expect(s.whenDurable()).resolves.toBeUndefined();
    s.setSetting('b', 2);
    await s.whenDurable();
    const saved = await store.load(s.libraryId);
    expect(saved?.outbox.map((e) => e.seq)).toEqual([1, 2]);
  });
});
