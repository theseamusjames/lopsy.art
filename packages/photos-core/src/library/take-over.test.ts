import { afterEach, describe, expect, it } from 'vitest';
import { MemoryLocalStore } from './local-store';
import { LOCK_LOST_MESSAGE, NoopLibraryLock } from './lock';
import { NO_WEB_LOCKS_MESSAGE, openLibrary } from './session';
import { TestAdapter } from './test-support/test-adapter';

afterEach(() => {
  delete (globalThis as { document?: unknown }).document;
});

describe('handing a library over between tabs', () => {
  it("refuses the old tab's writes once the new one has claimed the library, before it hears of the loss", async () => {
    const adapter = new TestAdapter();
    const store = new MemoryLocalStore();
    // A lock that never tells the old tab: the window between a steal and its notice, held open.
    const lock = new NoopLibraryLock();
    const old = await openLibrary({ adapter, store, autoSync: false, lock });
    old.setSetting('before', 1);
    await old.whenDurable();

    const fresh = await openLibrary({ adapter, store, autoSync: false, lock, takeOver: true });
    expect(fresh.getView().settings.get('before')).toBe(1);
    old.setSetting('late', 2);
    await expect(old.whenDurable()).rejects.toThrow();
    expect(old.getSyncStatus()).toMatchObject({ state: 'error', error: { code: 'lock-lost', message: LOCK_LOST_MESSAGE } });

    // The new tab's seqs and outbox are its own: the old tab's late write never landed.
    fresh.setSetting('after', 3);
    await fresh.whenDurable();
    const saved = await store.load(fresh.libraryId);
    expect(saved?.outbox.map((e) => e.seq)).toEqual([1, 2]);
    expect(saved?.outbox.map((e) => e.op.id)).toEqual(['before', 'after']);
    await fresh.syncNow();
    const other = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
    await other.syncNow();
    expect(other.getView().settings.get('after')).toBe(3);
    expect(other.getView().settings.has('late')).toBe(false);
  });

  it('refuses to open in a browser without Web Locks', async () => {
    (globalThis as { document?: unknown }).document = {};
    await expect(openLibrary({ adapter: new TestAdapter(), store: new MemoryLocalStore(), autoSync: false })).rejects.toThrow(
      NO_WEB_LOCKS_MESSAGE,
    );
  });
});
