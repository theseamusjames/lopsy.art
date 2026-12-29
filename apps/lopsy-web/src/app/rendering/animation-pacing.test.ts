import { describe, expect, it } from 'vitest';
import { createAnimationPacing, MAX_ANIMATION_WAIT_MS, type GpuWorkMarks } from './animation-pacing';

/** A GPU that takes `costMs` for each frame it is given, one after another. */
function fakeGpu(costMs: number, canMark = true) {
  let time = 0;
  let busyUntil = 0;
  const doneAt = new Map<number, number>();
  const released: number[] = [];
  let nextId = 1;
  const work: GpuWorkMarks = {
    mark() {
      if (!canMark) return 0;
      doneAt.set(nextId, busyUntil);
      return nextId++;
    },
    isDone: (id) => (doneAt.get(id) ?? 0) <= time,
    release: (id) => { released.push(id); },
  };
  return {
    work,
    released,
    now: () => time,
    advance: (ms: number) => { time += ms; },
    draw: () => { busyUntil = Math.max(busyUntil, time) + costMs; },
    backlogMs: () => Math.max(0, busyUntil - time),
  };
}

/** Run the loop for `frames` frames of a 60 Hz display; the frames drawn and the worst backlog. */
function animate(gpu: ReturnType<typeof fakeGpu>, frames: number): { drawn: number; worstBacklogMs: number } {
  const pacing = createAnimationPacing(gpu.work, gpu.now);
  let drawn = 0;
  let worstBacklogMs = 0;
  for (let i = 0; i < frames; i++) {
    if (pacing.isReady()) {
      gpu.draw();
      pacing.drew();
      drawn++;
    }
    worstBacklogMs = Math.max(worstBacklogMs, gpu.backlogMs());
    gpu.advance(1000 / 60);
  }
  return { drawn, worstBacklogMs };
}

describe('createAnimationPacing', () => {
  it('draws every frame while the GPU keeps up', () => {
    expect(animate(fakeGpu(5), 600).drawn).toBe(600);
  });

  it('never queues more than one frame on a GPU slower than the display', () => {
    const { drawn, worstBacklogMs } = animate(fakeGpu(40), 600);
    expect(worstBacklogMs).toBe(40);
    // 40 ms is three frames of the display: a third of them are drawn.
    expect(drawn).toBe(200);
  });

  it('draws every frame where the GPU cannot say when it is done', () => {
    expect(animate(fakeGpu(40, false), 60).drawn).toBe(60);
  });

  it('gives up on a mark that is never answered, and releases it', () => {
    const gpu = fakeGpu(Infinity);
    const pacing = createAnimationPacing(gpu.work, gpu.now);
    gpu.draw();
    pacing.drew();
    gpu.advance(MAX_ANIMATION_WAIT_MS - 1);
    expect(pacing.isReady()).toBe(false);
    gpu.advance(1);
    expect(pacing.isReady()).toBe(true);
    expect(gpu.released).toEqual([1]);
  });
});
