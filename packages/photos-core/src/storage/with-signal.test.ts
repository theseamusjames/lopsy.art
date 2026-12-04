import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from './memory-adapter';
import { abortedError } from '../core/signals';
import type { CallOptions, StoredFile } from './types';
import { withSignal } from './with-signal';
import { readId } from '../core/id';

/** A memory adapter whose getFile waits until its signal fires, as a call on a connection that stopped answering. */
function hangingAdapter(): MemoryAdapter {
  const adapter = new MemoryAdapter();
  adapter.getFile = (_id: string, options: CallOptions = {}): Promise<StoredFile | null> =>
    new Promise((_resolve, reject) => {
      const signal = options.signal;
      if (!signal) return;
      if (signal.aborted) reject(abortedError());
      signal.addEventListener('abort', () => reject(abortedError()), { once: true });
    });
  return adapter;
}

describe('withSignal', () => {
  it('ends a call in flight when the bound signal fires', async () => {
    const controller = new AbortController();
    const adapter = withSignal(hangingAdapter(), controller.signal);
    const pending = adapter.getFile(readId('x'));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });

  it("ends a call when the call's own signal fires, the bound one still live", async () => {
    const bound = new AbortController();
    const own = new AbortController();
    const adapter = withSignal(hangingAdapter(), bound.signal);
    const pending = adapter.getFile(readId('x'), { signal: own.signal });
    own.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
    expect(bound.signal.aborted).toBe(false);
  });

  it('passes the other options through', async () => {
    const adapter = withSignal(new MemoryAdapter(), new AbortController().signal);
    const root = await adapter.getRoot();
    const sent: number[] = [];
    await adapter.createFile({ parentId: root.id, name: 'a', mimeType: 'text/plain' }, new Blob(['abc']), {
      onProgress: (bytes) => sent.push(bytes),
    });
    expect(sent.at(-1)).toBe(3);
  });
});
