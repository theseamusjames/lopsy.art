import { beforeEach, describe, expect, it } from 'vitest';
import { FrameScheduler, type AnimationFrames, type FrameHost } from './frame-scheduler';
import { GpuWork, type WorkSignal } from './gpu-work';
import { renderCounts, resetRenderCounts } from './render-counts';

/** Animation frames stepped by the test. */
function steppedFrames(): AnimationFrames & { pending: number; step(): void } {
  const callbacks = new Map<number, () => void>();
  let next = 1;
  return {
    request(callback) {
      callbacks.set(next, callback);
      return next++;
    },
    cancel(id) {
      callbacks.delete(id);
    },
    get pending() {
      return callbacks.size;
    },
    step() {
      const due = [...callbacks.values()];
      callbacks.clear();
      for (const callback of due) callback();
    },
  };
}

/** A GPU whose work is done when the test says so. */
function gpu(): { signal: WorkSignal; done: boolean } {
  const state: { signal: WorkSignal; done: boolean } = {
    done: true,
    signal: {
      mark: () => ({ isDone: () => state.done, release: () => undefined }),
      maxWaitMs: null,
    },
  };
  return state;
}

interface Calls {
  renders: number;
  pictures: number;
  shown: number;
  catchUps: number;
  resumes: number;
}

function setup(options: { mayAsk?: () => boolean; mayDraw?: () => boolean; renderPicture?: () => boolean; now?: () => number } = {}) {
  const calls: Calls = { renders: 0, pictures: 0, shown: 0, catchUps: 0, resumes: 0 };
  const frames = steppedFrames();
  const device = gpu();
  const work = new GpuWork(device.signal, options.now ?? (() => 0));
  const host: FrameHost = {
    render: () => {
      calls.renders += 1;
      return true;
    },
    renderPicture: () => {
      calls.pictures += 1;
      return options.renderPicture ? options.renderPicture() : true;
    },
    showPicture: () => {
      calls.shown += 1;
      return true;
    },
    beforeRender: () => {
      calls.catchUps += 1;
    },
    mayAsk: options.mayAsk ?? (() => true),
    mayDraw: options.mayDraw ?? (() => true),
    beforeScreenFrame: () => {
      calls.resumes += 1;
    },
  };
  return { scheduler: new FrameScheduler(host, work, frames), frames, device, work, calls };
}

beforeEach(() => resetRenderCounts());

describe('FrameScheduler', () => {
  it('asks for one frame however many changes come before it', () => {
    const { scheduler, frames, calls } = setup();
    scheduler.invalidate();
    scheduler.invalidate();
    scheduler.invalidate();
    expect(frames.pending).toBe(1);
    frames.step();
    expect(calls.renders).toBe(1);
    expect(renderCounts.screen).toBe(1);
    expect(scheduler.isScreenCurrent()).toBe(true);
  });

  it('asks for no frame on a hidden engine, and none while a read holds its own recipe', () => {
    let mayAsk = false;
    const { scheduler, frames } = setup({ mayAsk: () => mayAsk });
    scheduler.invalidate();
    expect(frames.pending).toBe(0);
    expect(scheduler.isScreenCurrent()).toBe(false);
    mayAsk = true;
    scheduler.invalidate();
    expect(frames.pending).toBe(1);
  });

  it('draws nothing in a frame that comes once drawing is no longer allowed', () => {
    let mayDraw = true;
    const { scheduler, frames, calls } = setup({ mayDraw: () => mayDraw });
    scheduler.invalidate();
    mayDraw = false;
    frames.step();
    expect(calls.renders).toBe(0);
  });

  it('brings the layer up to date before every render', () => {
    const { scheduler, calls } = setup();
    scheduler.renderFor('offscreen');
    scheduler.renderFor('restore');
    expect(calls.catchUps).toBe(2);
    expect(renderCounts.offscreen).toBe(1);
    expect(renderCounts.restore).toBe(1);
  });

  it('renders nothing while the GPU is still drawing the last render, and asks again on the next frame', () => {
    const { scheduler, frames, device, calls } = setup();
    scheduler.renderFor('screen');
    device.done = false;
    scheduler.invalidate();
    frames.step();
    expect(calls.renders).toBe(1);
    expect(frames.pending).toBe(1);
    device.done = true;
    frames.step();
    expect(calls.renders).toBe(2);
    expect(calls.resumes).toBe(1);
  });

  it('draws a slow picture apart and shows it on a later frame, the next change on the frame after', () => {
    let time = 0;
    const { scheduler, frames, device, work, calls } = setup({ now: () => time });
    // A picture the GPU took 100 ms over is slow.
    scheduler.renderFor('screen');
    device.done = false;
    time = 100;
    scheduler.invalidate();
    frames.step();
    device.done = true;
    frames.step();
    expect(work.isSlow()).toBe(true);
    expect(calls.pictures).toBe(1);
    expect(calls.renders).toBe(1);
    // The picture waits: a frame is asked for, and the next shows it.
    expect(frames.pending).toBe(1);
    expect(scheduler.isScreenCurrent()).toBe(false);
    frames.step();
    expect(calls.shown).toBe(1);
    expect(scheduler.isScreenCurrent()).toBe(true);
  });

  it('a read takes the frame asked for now rather than on the next frame', () => {
    const { scheduler, frames, calls } = setup();
    scheduler.invalidate();
    scheduler.renderFrameNow();
    expect(calls.renders).toBe(1);
    expect(renderCounts.screen).toBe(1);
    expect(frames.pending).toBe(0);
    // Current: a second read renders nothing.
    scheduler.renderFrameNow();
    expect(calls.renders).toBe(1);
  });

  it('renders for a read when nothing was asked for and the frame is not current', () => {
    const { scheduler, calls } = setup({ mayAsk: () => false });
    scheduler.invalidate();
    scheduler.renderFrameNow();
    expect(calls.renders).toBe(1);
    expect(renderCounts.histogram).toBe(1);
  });

  it('an offscreen render leaves the screen to be drawn again', () => {
    const { scheduler } = setup({ mayAsk: () => false });
    scheduler.renderFor('screen');
    expect(scheduler.isScreenCurrent()).toBe(true);
    scheduler.renderFor('offscreen');
    expect(scheduler.isScreenCurrent()).toBe(false);
  });

  it('a cancel forgets the frame asked for', () => {
    const { scheduler, frames, calls } = setup();
    scheduler.invalidate();
    scheduler.cancel();
    expect(scheduler.hasRequest()).toBe(false);
    frames.step();
    expect(calls.renders).toBe(0);
  });
});
