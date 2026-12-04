import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DETAIL_SOURCE_IDLE_MS, IdleKept, KEPT_RAW_AFTER_OPEN_MS, KEPT_RAW_IDLE_MS, KEPT_RAW_WORKERS_IDLE_MS, KeptRaw, type KeepableRaw } from './kept-sources';

class DecodeAbortedError extends Error {}
const aborted = () => new DecodeAbortedError('aborted');

class FakeRaw implements KeepableRaw {
  isBusy = false;
  idled = 0;
  closed = 0;
  idle(): void {
    this.idled += 1;
  }
  close(): void {
    this.closed += 1;
  }
}

/** Lets the promise callbacks the timers started run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('KeptRaw', () => {
  function setup() {
    const made: FakeRaw[] = [];
    const kept = new KeptRaw<FakeRaw>(() => {
      const raw = new FakeRaw();
      made.push(raw);
      return Promise.resolve(raw);
    }, aborted);
    return { kept, made };
  }

  it('prepares a file once and serves the next asks from the kept prepare', async () => {
    const { kept, made } = setup();
    const file = new Blob(['a']);
    const first = await kept.rawFor(file);
    const second = await kept.rawFor(file);
    expect(second).toBe(first);
    expect(made).toHaveLength(1);
  });

  it('keeps one file at a time: another closes the first', async () => {
    const { kept, made } = setup();
    await kept.rawFor(new Blob(['a']));
    await kept.rawFor(new Blob(['b']));
    await settle();
    expect(made).toHaveLength(2);
    expect(made[0]?.closed).toBe(1);
    expect(made[1]?.closed).toBe(0);
  });

  it('ends the workers soon after the last use and drops the plane after the idle time', async () => {
    const { kept, made } = setup();
    const file = new Blob(['a']);
    await kept.rawFor(file);
    const raw = made[0];
    vi.advanceTimersByTime(KEPT_RAW_WORKERS_IDLE_MS);
    await settle();
    expect(raw?.idled).toBe(1);
    expect(raw?.closed).toBe(0);
    vi.advanceTimersByTime(KEPT_RAW_IDLE_MS);
    await settle();
    expect(raw?.closed).toBe(1);
    // Dropped: the next ask prepares again.
    await kept.rawFor(file);
    expect(made).toHaveLength(2);
  });

  it('keeps a file a load prepared for the time it is given, and a use extends it', async () => {
    const { kept } = setup();
    const file = new Blob(['a']);
    const raw = new FakeRaw();
    kept.keep(file, Promise.resolve(raw), KEPT_RAW_AFTER_OPEN_MS);
    vi.advanceTimersByTime(KEPT_RAW_AFTER_OPEN_MS - 1);
    kept.touch(file);
    vi.advanceTimersByTime(KEPT_RAW_AFTER_OPEN_MS);
    await settle();
    expect(raw.closed).toBe(0);
    vi.advanceTimersByTime(KEPT_RAW_IDLE_MS);
    await settle();
    expect(raw.closed).toBe(1);
  });

  it('never drops a plane under a render, and asks again after', async () => {
    const { kept } = setup();
    const file = new Blob(['a']);
    const raw = new FakeRaw();
    raw.isBusy = true;
    kept.keep(file, Promise.resolve(raw), 1000);
    vi.advanceTimersByTime(1000);
    await settle();
    expect(raw.closed).toBe(0);
    raw.isBusy = false;
    vi.advanceTimersByTime(1000);
    await settle();
    expect(raw.closed).toBe(1);
  });

  it('keeps no prepare that failed', async () => {
    let calls = 0;
    const kept = new KeptRaw<FakeRaw>(() => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error('refused')) : Promise.resolve(new FakeRaw());
    }, aborted);
    const file = new Blob(['a']);
    await expect(kept.rawFor(file)).rejects.toThrow('refused');
    await settle();
    await expect(kept.rawFor(file)).resolves.toBeInstanceOf(FakeRaw);
    expect(calls).toBe(2);
  });

  it('an abort ends the caller’s wait, not the shared prepare', async () => {
    let resolve: (raw: FakeRaw) => void = () => undefined;
    const kept = new KeptRaw<FakeRaw>(() => new Promise((r) => (resolve = r)), aborted);
    const file = new Blob(['a']);
    const abort = new AbortController();
    const waiting = kept.rawFor(file, abort.signal);
    abort.abort();
    await expect(waiting).rejects.toBeInstanceOf(DecodeAbortedError);
    const raw = new FakeRaw();
    resolve(raw);
    await expect(kept.rawFor(file)).resolves.toBe(raw);
    const done = new AbortController();
    done.abort();
    await expect(kept.rawFor(file, done.signal)).rejects.toBeInstanceOf(DecodeAbortedError);
  });

  it('drops the file with the photo', async () => {
    const { kept, made } = setup();
    await kept.rawFor(new Blob(['a']));
    kept.drop();
    await settle();
    expect(made[0]?.closed).toBe(1);
    // No timer left to close it again.
    vi.advanceTimersByTime(KEPT_RAW_IDLE_MS * 2);
    await settle();
    expect(made[0]?.closed).toBe(1);
  });
});

describe('IdleKept', () => {
  class Source {
    closed = 0;
    close(): void {
      this.closed += 1;
    }
  }

  it('opens once and closes when idle', async () => {
    const kept = new IdleKept<Source>();
    let opens = 0;
    const open = () => {
      opens += 1;
      return Promise.resolve(new Source());
    };
    const source = await kept.get(open);
    expect(await kept.get(open)).toBe(source);
    expect(opens).toBe(1);
    vi.advanceTimersByTime(DETAIL_SOURCE_IDLE_MS - 1);
    kept.touch();
    vi.advanceTimersByTime(DETAIL_SOURCE_IDLE_MS - 1);
    await settle();
    expect(source.closed).toBe(0);
    vi.advanceTimersByTime(1);
    await settle();
    expect(source.closed).toBe(1);
    await kept.get(open);
    expect(opens).toBe(2);
  });

  it('keeps no source that failed to open', async () => {
    const kept = new IdleKept<Source>(10);
    await expect(kept.get(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    await settle();
    await expect(kept.get(() => Promise.resolve(new Source()))).resolves.toBeInstanceOf(Source);
  });

  it('closes at once when asked', async () => {
    const kept = new IdleKept<Source>(10);
    const source = await kept.get(() => Promise.resolve(new Source()));
    kept.close();
    await settle();
    expect(source.closed).toBe(1);
    kept.close();
    vi.advanceTimersByTime(100);
    await settle();
    expect(source.closed).toBe(1);
  });
});
