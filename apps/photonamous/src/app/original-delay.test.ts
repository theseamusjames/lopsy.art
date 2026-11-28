import { describe, expect, it, vi } from 'vitest';
import { MAX_ORIGINAL_DELAY_MS, originalDelayFrom, waitOriginalDelay } from './original-delay';

describe('originalDelayFrom', () => {
  it('reads ?original-delay=N in a development build', () => {
    expect(originalDelayFrom('?original-delay=4000', true)).toBe(4000);
    expect(originalDelayFrom('?renderer=webgl&original-delay=10', true)).toBe(10);
  });

  it('ignores the query in a production build', () => {
    expect(originalDelayFrom('?original-delay=4000', false)).toBeNull();
  });

  it('ignores a value that is not a whole number of milliseconds in range', () => {
    expect(originalDelayFrom('', true)).toBeNull();
    expect(originalDelayFrom('?original-delay=0', true)).toBeNull();
    expect(originalDelayFrom('?original-delay=-5', true)).toBeNull();
    expect(originalDelayFrom('?original-delay=1.5', true)).toBeNull();
    expect(originalDelayFrom('?original-delay=soon', true)).toBeNull();
    expect(originalDelayFrom(`?original-delay=${MAX_ORIGINAL_DELAY_MS + 1}`, true)).toBeNull();
  });
});

describe('waitOriginalDelay', () => {
  it('resolves at once without a delay', async () => {
    await expect(waitOriginalDelay(new AbortController().signal, null)).resolves.toBeUndefined();
  });

  it('waits the delay, or until the read is cancelled', async () => {
    vi.useFakeTimers();
    try {
      let isDone = false;
      void waitOriginalDelay(new AbortController().signal, 1000).then(() => (isDone = true));
      await vi.advanceTimersByTimeAsync(999);
      expect(isDone).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(isDone).toBe(true);

      const abort = new AbortController();
      let isCancelledDone = false;
      void waitOriginalDelay(abort.signal, 1000).then(() => (isCancelledDone = true));
      abort.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(isCancelledDone).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
