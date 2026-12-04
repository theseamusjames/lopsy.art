import { abortedError } from '../core/signals';

/** A wait for the lock that ran out of time (`MutexOptions.timeoutMs`). */
export class MutexTimeoutError extends Error {
  constructor(ms: number) {
    super(`Waited ${Math.round(ms / 1000)} s for a lock`);
    this.name = 'MutexTimeoutError';
  }
}

export interface MutexOptions {
  /** Gives up waiting for the lock when it fires: the task does not run, and the call rejects 'aborted'. */
  readonly signal?: AbortSignal | undefined;
  /** Gives up waiting for the lock after this long: the task does not run, and the call rejects with MutexTimeoutError. */
  readonly timeoutMs?: number | undefined;
}

/**
 * Runs tasks one at a time, in call order. A failed task does not block the
 * ones after it. A caller may stop waiting for its turn (a signal or a time
 * limit); the callers after it still wait for the task before it, never for
 * one that gave up. A task that has started runs to its end.
 */
export class Mutex {
  private tail: Promise<void> = Promise.resolve();

  run<T>(task: () => Promise<T>, options: MutexOptions = {}): Promise<T> {
    const before = this.tail;
    let finished!: () => void;
    this.tail = new Promise<void>((resolve) => {
      finished = resolve;
    });
    const { signal, timeoutMs } = options;
    return new Promise<T>((resolve, reject) => {
      // 'waiting' until the turn comes; 'gave-up' or 'started' after.
      let state: 'waiting' | 'gave-up' | 'started' = 'waiting';
      let timer: ReturnType<typeof setTimeout> | null = null;
      const giveUp = (error: Error): void => {
        if (state !== 'waiting') return;
        state = 'gave-up';
        cleanUp();
        reject(error);
      };
      const onAbort = (): void => giveUp(abortedError());
      const cleanUp = (): void => {
        if (timer !== null) clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      };
      if (signal?.aborted) {
        giveUp(abortedError());
      } else {
        signal?.addEventListener('abort', onAbort, { once: true });
        if (timeoutMs !== undefined) timer = setTimeout(() => giveUp(new MutexTimeoutError(timeoutMs)), timeoutMs);
      }
      void before.then(async () => {
        if (state === 'gave-up') {
          finished();
          return;
        }
        state = 'started';
        cleanUp();
        try {
          resolve(await task());
        } catch (error) {
          reject(error);
        } finally {
          finished();
        }
      });
    });
  }
}
