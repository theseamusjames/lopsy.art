import { describe, expect, it } from 'vitest';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import type { BackendHost } from '../backend';
import { cacheAccountId, checkSameAccount, RealBackend } from './real-backend';

describe('device cache partition', () => {
  it('keeps every picked folder apart by its root id', () => {
    expect(cacheAccountId('local-folder', 'Pictures', 'root:4f3a')).toBe('local-root_4f3a');
    expect(cacheAccountId('local-folder', 'Pictures', 'root:9c1b')).not.toBe(cacheAccountId('local-folder', 'Pictures', 'root:4f3a'));
    expect(cacheAccountId('local-folder', 'Pictures', null)).toBeNull();
  });
  it('uses the Google account for Drive and nothing for the browser', () => {
    expect(cacheAccountId('google-drive', '1234567890')).toBe('1234567890');
    expect(cacheAccountId('google-drive', 'not ok!')).toBeNull();
    expect(cacheAccountId('browser', 'opfs')).toBeNull();
  });
});

describe('checkSameAccount', () => {
  it('accepts the same account', () => {
    expect(() => checkSameAccount('1', '1')).not.toThrow();
  });
  it('refuses another account', () => {
    expect(() => checkSameAccount('1', '2')).toThrow(/different Google account/);
  });
});

describe('closing a library (review 10.2)', () => {
  const quietHost: BackendHost = {
    isEditing: () => false,
    onEditingChange: () => () => {},
    notify: () => () => {},
    fileError: () => {},
    download: () => {},
    openLink: () => {},
    isPhone: () => false,
  };

  it('stops its jobs, closes what it owns and its stores, and closes later handoffs at once', async () => {
    const backend = new RealBackend(quietHost);
    const done: string[] = [];
    let closed = false;
    const session = { close: async () => void (closed = true) } as unknown as LibrarySession;
    let finishJob: () => void = () => {};
    const finished = new Promise<void>((resolve) => (finishJob = resolve));
    const extras: unknown = Reflect.get(backend, 'extras');
    if (!(extras instanceof WeakMap)) throw new Error('RealBackend keeps no per-session record');
    extras.set(session, {
      tokenSource: null,
      stopRenewing: null,
      moves: { stop: () => done.push('moves') },
      uploads: { stop: () => done.push('uploads') },
      stopOnline: () => done.push('online'),
      renderer: { dispose: () => done.push('renderer') },
      queue: { close: () => done.push('queue') },
      jobs: new Set([{ stop: () => (done.push('job'), finishJob()), finished }]),
      owned: new Set(),
    });
    backend.closeWith(session, { close: () => done.push('handoff') });
    await backend.disconnect(session);
    expect(done).toEqual(['job', 'handoff', 'moves', 'uploads', 'online', 'renderer', 'queue']);
    expect(closed).toBe(true);
    let late = false;
    backend.closeWith(session, { close: () => (late = true) });
    expect(late).toBe(true);
  });
});
