import { describe, expect, it } from 'vitest';
import type { SignInGate, SignInState } from '@lopsy/photos-core/auth/types';
import type { ImportJob, ImportProgress } from '@lopsy/photos-core/import/types';
import { MemoryAdapter } from '@lopsy/photos-core/storage/memory-adapter';
import { StorageError } from '@lopsy/photos-core/core/errors';
import { MemoryLocalStore } from '@lopsy/photos-core/library/local-store';
import { openLibrary } from '@lopsy/photos-core/library/session';
import { NoopLibraryLock } from '@lopsy/photos-core/library/lock';
import { flagSignInWait, signInAdapter, withStorage, WriteRefusedError } from './sign-in-adapter';

/** A sign-in gate whose next token the test hands out. */
function testGate(): SignInGate & { give(): void; needed: number } {
  let count = 0;
  let waiters: (() => void)[] = [];
  const gate = {
    needed: 0,
    get tokenCount() {
      return count;
    },
    whenTokenAfter(after: number, signal?: AbortSignal): Promise<void> {
      if (count > after) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        waiters.push(resolve);
        signal?.addEventListener('abort', () => reject(new StorageError('aborted', 'Aborted')), { once: true });
      });
    },
    markSignInNeeded() {
      gate.needed += 1;
    },
    give() {
      count += 1;
      const now = waiters;
      waiters = [];
      for (const w of now) w();
    },
  };
  return gate;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('signInAdapter', () => {
  it('waits for a token when a call is refused for sign-in, then runs it again', async () => {
    const adapter = new MemoryAdapter();
    const root = await adapter.getRoot();
    const gate = testGate();
    const storage = signInAdapter(adapter, gate, () => null);
    adapter.failNext('createFolder', new StorageError('auth', 'Token expired'));
    let done = false;
    const making = storage.createFolder(root.id, 'A').then((f) => ((done = true), f));
    await tick();
    expect(done).toBe(false);
    expect(gate.needed).toBe(1);
    gate.give();
    const folder = await making;
    expect(folder.name).toBe('A');
  });

  it('refuses a write before it reaches storage while the library may not change, and lets reads through', async () => {
    const adapter = new MemoryAdapter();
    const root = await adapter.getRoot();
    let refusal: string | null = 'Another tab has this library.';
    const storage = signInAdapter(adapter, null, () => refusal);
    await expect(storage.createFolder(root.id, 'A')).rejects.toBeInstanceOf(WriteRefusedError);
    expect(await adapter.listChildren(root.id)).toHaveLength(0);
    expect(await storage.listChildren(root.id)).toHaveLength(0);
    refusal = null;
    await storage.createFolder(root.id, 'A');
    expect(await adapter.listChildren(root.id)).toHaveLength(1);
  });

  it('ends the wait with the call’s own signal', async () => {
    const adapter = new MemoryAdapter();
    const root = await adapter.getRoot();
    const file = await adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'text/plain' }, new Blob(['a']));
    const gate = testGate();
    const storage = signInAdapter(adapter, gate, () => null);
    adapter.failNext('readContent', new StorageError('auth', 'Token expired'));
    const controller = new AbortController();
    const reading = storage.readContent(file.id, { signal: controller.signal });
    await tick();
    controller.abort();
    await expect(reading).rejects.toMatchObject({ code: 'aborted' });
  });

  it('without waiting for sign-in, throws a refusal at once and still asks for Reconnect', async () => {
    const adapter = new MemoryAdapter();
    const root = await adapter.getRoot();
    const file = await adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'text/plain' }, new Blob(['a']));
    const gate = testGate();
    const storage = signInAdapter(adapter, gate, () => null, { waitForSignIn: false });
    adapter.failNext('readContent', new StorageError('auth', 'Token expired'));
    await expect(storage.readContent(file.id)).rejects.toMatchObject({ code: 'auth' });
    expect(gate.needed).toBe(1);
    // Signed in again, the same call goes through; writes are still refused while the library may not change.
    gate.give();
    expect(await (await storage.readContent(file.id)).text()).toBe('a');
    const refusing = signInAdapter(adapter, gate, () => 'Read only', { waitForSignIn: false });
    await expect(refusing.createFolder(root.id, 'A')).rejects.toBeInstanceOf(WriteRefusedError);
  });

  it('keeps optional methods optional', () => {
    const storage = signInAdapter(new MemoryAdapter(), null, () => null);
    // The UI offers sharing only where the storage has it (ExportShare).
    expect(storage.shareLink).toBeUndefined();
  });
});

describe('withStorage', () => {
  it('hands the proxy out as the session’s adapter and keeps the rest', async () => {
    const adapter = new MemoryAdapter();
    const session = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, lock: new NoopLibraryLock() });
    const storage = signInAdapter(adapter, null, () => null);
    const wrapped = withStorage(session, storage, null);
    expect(wrapped.adapter).toBe(storage);
    expect(wrapped.libraryId).toBe(session.libraryId);
    expect(wrapped.getView()).toBe(session.getView());
  });
});

describe('flagSignInWait', () => {
  function stillJob(progress: ImportProgress): ImportJob {
    return { id: 'j', getProgress: () => progress, subscribe: () => () => {}, cancel: () => {}, pause: () => {}, finished: new Promise(() => {}) };
  }

  it('says the job waits for sign-in while the storage does, with one object per state', () => {
    let state: SignInState = 'ok';
    const listeners = new Set<() => void>();
    const watch = { signInState: () => state, subscribeSignIn: (l: () => void) => (listeners.add(l), () => listeners.delete(l)) };
    const progress: ImportProgress = { items: [], finished: false };
    const job = flagSignInWait(stillJob(progress), watch);
    expect(job.getProgress()).toBe(progress);
    let heard = 0;
    const off = job.subscribe(() => (heard += 1));
    state = 'needed';
    for (const l of listeners) l();
    expect(heard).toBe(1);
    const waiting = job.getProgress();
    expect(waiting.needsSignIn).toBe(true);
    expect(job.getProgress()).toBe(waiting);
    off();
    expect(listeners.size).toBe(0);
  });

  it('never flags a finished job', () => {
    const watch = { signInState: (): SignInState => 'needed', subscribeSignIn: () => () => {} };
    const progress: ImportProgress = { items: [], finished: true };
    expect(flagSignInWait(stillJob(progress), watch).getProgress()).toBe(progress);
  });
});
