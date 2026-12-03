import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryLocalStore } from './local-store';
import { NoopLibraryLock } from './lock';
import { openLibrary } from './session';
import { SYNC_INTERVALS } from './sync';
import { ManualTimers } from './test-support/manual-timers';
import { TestAdapter } from './test-support/test-adapter';

/** This page has a document but no Web Locks, which openLibrary refuses unless given a lock. */
const lock = new NoopLibraryLock();

/** A page for the engine's default environment: a window that goes online, a document that hides. */
let page: { window: EventTarget; document: EventTarget & { visibilityState: 'visible' | 'hidden' } };

beforeEach(() => {
  page = { window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: 'visible' as const }) };
  Object.assign(globalThis, page);
});

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
  delete (globalThis as { document?: unknown }).document;
});

describe('sync and the page', () => {
  it('tries again as soon as the network comes back', async () => {
    const adapter = new TestAdapter();
    const timers = new ManualTimers();
    const s = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: true, timers, lock });
    adapter.failNext('network', { method: 'createFile' });
    s.setSetting('a', 1);
    await s.syncNow();
    expect(s.getSyncStatus().state).toBe('offline');

    page.window.dispatchEvent(new Event('online'));
    // No timer fired: the online event alone saved the change.
    await vi.waitFor(() => expect(s.getSyncStatus()).toMatchObject({ state: 'idle', pendingOps: 0 }));
    await s.close();
    page.window.dispatchEvent(new Event('online'));
  });

  it('pulls every five minutes while hidden, and on the visible interval once shown', async () => {
    const adapter = new TestAdapter();
    const timers = new ManualTimers();
    let now = 1_000_000;
    const s = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: true, timers, now: () => now, lock });
    page.document.visibilityState = 'hidden';
    // The first pull, scheduled at open; it sets the next one.
    timers.fire(0);
    await vi.waitFor(() => expect(s.getSyncStatus().lastSyncedAt).not.toBeNull());
    await s.whenDurable();
    expect(timers.delays()).toEqual([SYNC_INTERVALS.hiddenPullEveryMs]);

    now += 10_000;
    page.document.visibilityState = 'visible';
    page.document.dispatchEvent(new Event('visibilitychange'));
    expect(timers.delays()).toEqual([SYNC_INTERVALS.pullEveryMs - 10_000]);
  });
});
