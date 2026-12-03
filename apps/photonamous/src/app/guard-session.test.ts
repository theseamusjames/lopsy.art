import { describe, expect, it } from 'vitest';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import { LibraryLockLostError, LOCK_LOST_MESSAGE } from '@lopsy/photos-core/library/lock';
import { LibraryReadOnlyError } from '@lopsy/photos-core/library/session';
import { NEWER_PIPELINE_MESSAGE, NewerPipelineError } from '@lopsy/photos-core/library/pipeline';
import { FakeSession } from './fake/fake-session';
import { attempt, attemptAsync, guardSession, READ_ONLY_MESSAGE, WriteRefused } from './guard-session';
import { readId } from '@lopsy/photos-core/core/id';

function throwing(error: Error): LibrarySession {
  const session = new FakeSession('memory', 'Test');
  void session.close();
  session.setMarks = () => {
    throw error;
  };
  return session;
}

describe('guardSession', () => {
  it('turns a lost lock into a message', () => {
    const messages: string[] = [];
    const guarded = guardSession(throwing(new LibraryLockLostError()), (m) => messages.push(m));
    expect(() => guarded.setMarks([readId('a')], { rating: 1 })).toThrow(WriteRefused);
    expect(messages).toEqual([LOCK_LOST_MESSAGE]);
  });

  it('turns a read-only library into a message', () => {
    const messages: string[] = [];
    const guarded = guardSession(throwing(new LibraryReadOnlyError()), (m) => messages.push(m));
    // A command that says what it did catches the refusal once and says nothing more.
    expect(attempt(() => guarded.setMarks([readId('a')], { rating: 1 }))).toBe(false);
    expect(messages).toEqual([READ_ONLY_MESSAGE]);
  });

  it('turns a version from a newer pipeline into a message', () => {
    const messages: string[] = [];
    const guarded = guardSession(throwing(new NewerPipelineError()), (m) => messages.push(m));
    expect(() => guarded.setMarks([readId('a')], { rating: 1 })).toThrow(NEWER_PIPELINE_MESSAGE);
    expect(messages).toEqual([NEWER_PIPELINE_MESSAGE]);
  });

  it('refuses a batch refused part of the way through, saying so once', async () => {
    const messages: string[] = [];
    const session = new FakeSession('memory', 'Test');
    void session.close();
    session.batch = () => Promise.reject(new LibraryLockLostError());
    const guarded = guardSession(session, (m) => messages.push(m));
    expect(await attemptAsync(() => guarded.batch(['a'], () => {}))).toBe(false);
    expect(messages).toEqual([LOCK_LOST_MESSAGE]);
  });

  it('lets other errors through and leaves reads alone', () => {
    const guarded = guardSession(throwing(new Error('boom')), () => {});
    expect(() => guarded.setMarks([readId('a')], { rating: 1 })).toThrow('boom');
    expect(() => attempt(() => guarded.setMarks([readId('a')], { rating: 1 }))).toThrow('boom');
    expect(guarded.getView().assets.size).toBe(0);
    expect(guarded.libraryId).toMatch(/^library-/);
  });
});
