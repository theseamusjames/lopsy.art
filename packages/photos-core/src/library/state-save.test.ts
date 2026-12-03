import { describe, expect, it, vi } from 'vitest';
import { MemoryLocalStore, type LocalStorePatch } from './local-store';
import { openLibrary } from './session';
import { STATE_SAVE_OPS } from './sync';
import { ManualTimers } from './test-support/manual-timers';
import { TestAdapter } from './test-support/test-adapter';

/** Counts the device writes that carry the whole merged state. */
class StateCountingStore extends MemoryLocalStore {
  stateWrites = 0;
  override async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    if (patch.state) this.stateWrites += 1;
    await super.write(libraryId, patch);
  }
}

describe('saving the merged state on the device', () => {
  it('is not done by the pull timer until thousands of ops wait, and is done when asked', async () => {
    const adapter = new TestAdapter();
    const store = new StateCountingStore();
    const timers = new ManualTimers();
    const s = await openLibrary({ adapter, store, autoSync: true, timers });
    const pull = async () => {
      const before = s.getSyncStatus().lastSyncedAt;
      timers.fire(0);
      timers.fire(30_000);
      await vi.waitFor(() => expect(s.getSyncStatus().lastSyncedAt).not.toBe(before));
      await s.whenDurable();
    };
    const atOpen = store.stateWrites;

    s.setSetting('a', 1);
    await new Promise((r) => setTimeout(r, 2));
    await pull();
    expect(store.stateWrites).toBe(atOpen);
    // The change is safe meanwhile: it is in the saved outbox.
    expect((await store.load(s.libraryId))?.outbox.length).toBe(1);

    // Settings, because commands on photos write nothing for ids the library lacks.
    for (let i = 0; i < STATE_SAVE_OPS; i += 1) s.setSetting(`many-${i}`, 2);
    await new Promise((r) => setTimeout(r, 2));
    await pull();
    expect(store.stateWrites).toBe(atOpen + 1);
    expect((await store.load(s.libraryId))?.outbox.length).toBe(0);

    s.setSetting('b', 2);
    await s.syncNow();
    expect(store.stateWrites).toBe(atOpen + 2);
    s.setSetting('c', 3);
    await s.close();
    expect(store.stateWrites).toBe(atOpen + 3);
  });
});
