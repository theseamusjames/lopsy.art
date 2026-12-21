// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';

/** What the mocked build does: which renderer runs, and whether the next wgpu start fails. */
const state = vi.hoisted(() => ({
  renderer: 'wgpu' as 'wgpu' | 'webgl',
  failNext: false,
  fallBacks: 0,
  freed: [] as unknown[],
}));

vi.mock('@lopsy/engine-web/pkg/lopsy_wasm', () => ({
  default: async () => ({}),
  engineAbi: () => 0,
}));
vi.mock('./engine-abi', () => ({ checkEngineAbi: () => undefined }));
vi.mock('./engine-files', () => ({ wasmUrlFor: (name: string) => `/${name}.wasm` }));
vi.mock('../sw/register', () => ({ keepForOffline: () => undefined }));
vi.mock('./wasm', () => ({
  rendererName: () => state.renderer,
  createEngine: async () => {
    if (state.renderer === 'wgpu' && state.failNext) {
      state.failNext = false;
      throw new Error('WebGPU surface: canvas.getContext() returned null');
    }
    return { renderer: state.renderer };
  },
  freeEngine: (engine: unknown) => {
    state.freed.push(engine);
  },
}));
vi.mock('./renderer-choice', () => ({
  markWgpuFailed: () => undefined,
  fallBackToWebgl: async () => {
    state.fallBacks++;
    state.renderer = 'webgl';
    return true;
  },
}));

async function freshModule() {
  vi.resetModules();
  return import('./engine-start');
}

function canvas(): HTMLCanvasElement {
  return document.createElement('canvas');
}

describe('startEngine on WebGPU', () => {
  beforeEach(() => {
    state.renderer = 'wgpu';
    state.failNext = false;
    state.fallBacks = 0;
    state.freed = [];
  });

  it('changes the page to WebGL when the first wgpu engine fails to start', async () => {
    const m = await freshModule();
    state.failNext = true;
    await expect(m.startEngine(canvas())).rejects.toBeInstanceOf(m.RendererChangedError);
    expect(state.fallBacks).toBe(1);
  });

  it('changes to WebGL after earlier wgpu engines were freed, as when the GPU process is gone (#2056)', async () => {
    const m = await freshModule();
    const screen = await m.startEngine(canvas());
    const hidden = await m.startEngine(canvas());
    // The GPU process went away: every device is lost, and each owner frees its engine.
    m.releaseEngine(screen);
    m.releaseEngine(hidden);
    state.failNext = true;
    await expect(m.startEngine(canvas())).rejects.toBeInstanceOf(m.RendererChangedError);
    expect(state.fallBacks).toBe(1);
    // The next engine is a WebGL one.
    await expect(m.startEngine(canvas())).resolves.toEqual({ renderer: 'webgl' });
  });

  it('waits for a live wgpu engine to be freed before it changes to WebGL', async () => {
    vi.useFakeTimers();
    try {
      const m = await freshModule();
      const screen = await m.startEngine(canvas());
      state.failNext = true;
      const failed = m.startEngine(canvas());
      const settled = vi.fn();
      failed.catch(settled);
      await vi.advanceTimersByTimeAsync(m.WGPU_FREED_WAIT_MS / 2);
      expect(settled).not.toHaveBeenCalled();
      // The Edit view lets its lost engine go.
      m.releaseEngine(screen);
      await expect(failed).rejects.toBeInstanceOf(m.RendererChangedError);
      expect(state.fallBacks).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays on WebGPU, and says to reload, while another wgpu engine is still in use', async () => {
    vi.useFakeTimers();
    try {
      const m = await freshModule();
      const screen: Engine = await m.startEngine(canvas());
      state.failNext = true;
      const failed = m.startEngine(canvas());
      const checked = expect(failed).rejects.toThrow(/Reload the page to use WebGL/);
      await vi.advanceTimersByTimeAsync(m.WGPU_FREED_WAIT_MS + 10);
      await checked;
      expect(state.fallBacks).toBe(0);
      expect(state.freed).not.toContain(screen);
    } finally {
      vi.useRealTimers();
    }
  });
});
