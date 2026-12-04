import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToolSettings } from './tool-settings';

const clean = (n: number) => Math.max(0, Math.min(10, n));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createToolSettings', () => {
  it('saves once the settings have settled, not what they started as nor each step on the way', () => {
    const save = vi.fn();
    const store = createToolSettings(1, clean, save, 300);
    for (const v of [2, 3, 4]) {
      store.change(v, true);
      vi.advanceTimersByTime(50);
    }
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(save.mock.calls).toEqual([[4]]);
  });

  it('cleans what it is given, and tells its readers', () => {
    const store = createToolSettings(1, clean, vi.fn(), 300);
    const listener = vi.fn();
    store.subscribe(listener);
    store.change(40, true);
    expect(store.get()).toEqual({ settings: 10, isSliding: true });
    store.update((n) => n - 3);
    expect(store.get()).toEqual({ settings: 7, isSliding: true });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('writes a save still due when flushed, and only once', () => {
    const save = vi.fn();
    const store = createToolSettings(1, clean, save, 300);
    store.flush();
    expect(save).not.toHaveBeenCalled();
    store.change(7, false);
    store.flush();
    vi.advanceTimersByTime(400);
    expect(save.mock.calls).toEqual([[7]]);
  });
});
