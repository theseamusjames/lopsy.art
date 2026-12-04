import { describe, expect, it } from 'vitest';
import { FAST_PICTURE_MS, GpuWork, MAX_WORK_WAIT_MS, SLOW_PICTURE_MS, workSignalFor, type EngineWork, type WorkSignal } from './gpu-work';

/** A GPU that finishes what it was given when the test says so, and a clock the test moves. */
function fakeGpu(maxWaitMs: number | null = MAX_WORK_WAIT_MS) {
  const marks: { isDone: boolean; isReleased: boolean }[] = [];
  let time = 0;
  const signal: WorkSignal = {
    maxWaitMs,
    mark() {
      const mark = { isDone: false, isReleased: false };
      marks.push(mark);
      return { isDone: () => mark.isDone, release: () => (mark.isReleased = true) };
    },
  };
  return {
    signal,
    marks,
    now: () => time,
    pass: (ms: number) => (time += ms),
    finish: () => {
      const last = marks.at(-1);
      if (last) last.isDone = true;
    },
  };
}

/** One picture that takes the GPU `ms`: submitted, waited for, found done. */
function picture(work: GpuWork, gpu: ReturnType<typeof fakeGpu>, ms: number): void {
  work.submitted(true);
  gpu.pass(ms);
  gpu.finish();
  expect(work.isPending()).toBe(false);
}

describe('GpuWork', () => {
  it('has nothing pending before a render, or without a signal', () => {
    const gpu = fakeGpu();
    expect(new GpuWork(gpu.signal, gpu.now).isPending()).toBe(false);
    const none = new GpuWork(null, gpu.now);
    none.submitted(true);
    expect(none.isPending()).toBe(false);
    expect(none.isSlow()).toBe(false);
  });

  it('is pending from a render until the GPU has finished it', () => {
    const gpu = fakeGpu();
    const work = new GpuWork(gpu.signal, gpu.now);
    work.submitted(true);
    expect(work.isPending()).toBe(true);
    gpu.pass(50);
    expect(work.isPending()).toBe(true);
    gpu.finish();
    expect(work.isPending()).toBe(false);
    expect(gpu.marks[0]?.isReleased).toBe(true);
    // Asked again, with nothing new given: still nothing.
    expect(work.isPending()).toBe(false);
  });

  it('waits for the newest work when more is given, and frees the mark it replaces', () => {
    const gpu = fakeGpu();
    const work = new GpuWork(gpu.signal, gpu.now);
    work.submitted(true);
    work.submitted(false);
    expect(gpu.marks[0]?.isReleased).toBe(true);
    expect(work.isPending()).toBe(true);
    gpu.finish();
    expect(work.isPending()).toBe(false);
  });

  it('stops waiting for a mark that never answers', () => {
    const gpu = fakeGpu();
    const work = new GpuWork(gpu.signal, gpu.now);
    work.submitted(true);
    gpu.pass(MAX_WORK_WAIT_MS - 1);
    expect(work.isPending()).toBe(true);
    gpu.pass(1);
    expect(work.isPending()).toBe(false);
    expect(gpu.marks[0]?.isReleased).toBe(true);
  });

  it('waits as long as it takes where the signal has no cap (WebGPU)', () => {
    const gpu = fakeGpu(null);
    const work = new GpuWork(gpu.signal, gpu.now);
    work.submitted(true);
    gpu.pass(MAX_WORK_WAIT_MS * 5);
    expect(work.isPending()).toBe(true);
    gpu.finish();
    expect(work.isPending()).toBe(false);
    expect(work.isSlow()).toBe(true);
  });

  it('calls a picture slow once the GPU takes longer than the line over it, and fast again only well below', () => {
    const gpu = fakeGpu();
    const work = new GpuWork(gpu.signal, gpu.now);
    expect(work.isSlow()).toBe(false);
    picture(work, gpu, SLOW_PICTURE_MS);
    expect(work.isSlow()).toBe(false);
    picture(work, gpu, SLOW_PICTURE_MS + 1);
    expect(work.isSlow()).toBe(true);
    // Between the two lines it stays what it was.
    picture(work, gpu, FAST_PICTURE_MS + 1);
    expect(work.isSlow()).toBe(true);
    picture(work, gpu, FAST_PICTURE_MS);
    expect(work.isSlow()).toBe(false);
    picture(work, gpu, FAST_PICTURE_MS + 1);
    expect(work.isSlow()).toBe(false);
  });

  it('takes the time of pictures only: showing one, or a render for something else, does not change the answer', () => {
    const gpu = fakeGpu();
    const work = new GpuWork(gpu.signal, gpu.now);
    picture(work, gpu, 80);
    expect(work.isSlow()).toBe(true);
    work.submitted(false);
    gpu.pass(1);
    gpu.finish();
    expect(work.isPending()).toBe(false);
    expect(work.isSlow()).toBe(true);
  });

  it('held, counts every picture as slow and never done; let go, takes the GPU’s answer again', () => {
    const gpu = fakeGpu();
    const work = new GpuWork(gpu.signal, gpu.now);
    work.submitted(true);
    work.hold(true);
    // What was drawn before the hold is not waited for.
    expect(work.isPending()).toBe(false);
    expect(work.isSlow()).toBe(true);
    work.submitted(true);
    gpu.finish();
    gpu.pass(MAX_WORK_WAIT_MS * 3);
    expect(work.isPending()).toBe(true);
    work.hold(false);
    expect(work.isPending()).toBe(false);
  });

  it('frees its mark when disposed', () => {
    const gpu = fakeGpu();
    const work = new GpuWork(gpu.signal, gpu.now);
    work.submitted(true);
    work.dispose();
    expect(gpu.marks[0]?.isReleased).toBe(true);
    expect(work.isPending()).toBe(false);
  });
});

describe('workSignalFor', () => {
  /** The engine's marks as `markGpuWork` and its peers give them, with no GPU. */
  function engineWork(canMark = true) {
    const pending = new Set<number>();
    const released: number[] = [];
    let next = 0;
    const work: EngineWork = {
      mark: () => {
        if (!canMark) return 0;
        next += 1;
        pending.add(next);
        return next;
      },
      isDone: (id) => !pending.has(id),
      release: (id) => {
        pending.delete(id);
        released.push(id);
      },
    };
    return { work, pending, released };
  }

  it('asks the engine, and answers done once the engine does', () => {
    const engine = engineWork();
    const mark = workSignalFor(engine.work, 'webgl').mark();
    expect(mark?.isDone()).toBe(false);
    engine.pending.clear();
    expect(mark?.isDone()).toBe(true);
  });

  it('releases a mark dropped before it is done', () => {
    const engine = engineWork();
    workSignalFor(engine.work, 'wgpu').mark()?.release();
    expect(engine.released).toEqual([1]);
    expect(engine.pending.size).toBe(0);
  });

  it('has no mark where the engine cannot make one', () => {
    expect(workSignalFor(engineWork(false).work, 'webgl').mark()).toBeNull();
  });

  it('caps the wait on WebGL only', () => {
    expect(workSignalFor(engineWork().work, 'webgl').maxWaitMs).toBe(MAX_WORK_WAIT_MS);
    expect(workSignalFor(engineWork().work, 'wgpu').maxWaitMs).toBeNull();
  });
});
