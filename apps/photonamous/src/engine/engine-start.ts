/**
 * Starting an engine on a canvas: the module loaded once (its ABI checked,
 * its file kept for offline use), a wgpu engine that fails to start
 * recorded and the page changed to WebGL, and the errors every develop
 * engine's caller may meet (`RendererChangedError`, `EngineLostError`,
 * the lost-device event).
 */

import initWasm, { engineAbi, type Engine } from '@lopsy/engine-web/pkg/lopsy_wasm';
import { checkEngineAbi } from './engine-abi';
import { createEngine, freeEngine, rendererName } from './wasm';
import { fallBackToWebgl, markWgpuFailed } from './renderer-choice';
import { wasmUrlFor } from './engine-files';
import { keepForOffline } from '../sw/register';

/**
 * The window event the wgpu engine raises when its device is lost
 * (engine/hosts/wasm/src/lib.rs). Its `detail.engineId` says which
 * engine's (`engineId`); an event without one is taken by every wgpu
 * engine as its own. A WebGL canvas fires `webglcontextlost` itself.
 */
export const GPU_LOST_EVENT = 'lopsy-gpu-lost';

/** The engine a lost-device event names; null when it names none. */
export function lostEngineId(event: Event): number | null {
  if (!(event instanceof CustomEvent)) return null;
  const detail: unknown = event.detail;
  if (typeof detail !== 'object' || detail === null || !('engineId' in detail)) return null;
  const id: unknown = detail.engineId;
  return typeof id === 'number' ? id : null;
}

let wasmReady: Promise<unknown> | null = null;

function ensureWasm(): Promise<unknown> {
  if (!wasmReady) {
    wasmReady = initWasm().then(
      (output) => {
        checkEngineAbi({ engineAbi });
        keepForOffline(wasmUrlFor(rendererName()));
        return output;
      },
      (err: unknown) => {
        wasmReady = null;
        throw err;
      },
    );
  }
  return wasmReady;
}

/**
 * The wgpu engine could not start, and the page now runs the WebGL build
 * (renderer-choice.ts `fallBackToWebgl`). The canvas it was given may hold
 * a WebGPU context, which a WebGL engine cannot draw into: start again on a
 * new canvas.
 */
export class RendererChangedError extends Error {
  constructor(cause: unknown) {
    super(`WebGPU could not start (${cause instanceof Error ? cause.message : String(cause)}); the editor now uses WebGL`);
    this.name = 'RendererChangedError';
  }
}

/**
 * What every read, export and full-size or detail load of an engine whose
 * GPU was lost (`isLost`) fails with, before it calls the engine: one
 * error, whatever the call, until the engine is disposed and a new one made.
 */
export class EngineLostError extends Error {
  constructor() {
    super('The graphics device was lost');
    this.name = 'EngineLostError';
  }
}

/** wgpu engines being started, and those started and not yet freed (`releaseEngine`), in this page load. */
const wgpuStarts = new Set<Promise<unknown>>();
const liveWgpu = new Set<Engine>();
/** Told each time `liveWgpu` empties. */
const freedWaiters = new Set<() => void>();

/**
 * How long a wgpu engine that fails to start waits for the page's other
 * wgpu engines to be freed before it gives up on changing to WebGL. When
 * the browser's GPU process is gone (on iOS, WebKit's can end, likely
 * under memory pressure, and the page then gets no WebGPU canvas context
 * until it is reloaded: `getContext()` returns null), every device is lost at once and each engine's owner frees
 * it on the loss: the Edit view's at once, an export renderer's when no
 * render of it is under way.
 */
export const WGPU_FREED_WAIT_MS = 3000;

/** Resolves true once no wgpu engine is live, false when one still is after `ms`. */
function whenWgpuFreed(ms: number): Promise<boolean> {
  if (liveWgpu.size === 0) return Promise.resolve(true);
  return new Promise((resolve) => {
    const done = (freed: boolean) => {
      clearTimeout(timer);
      freedWaiters.delete(onFreed);
      resolve(freed);
    };
    const onFreed = () => done(true);
    const timer = setTimeout(() => done(liveWgpu.size === 0), ms);
    freedWaiters.add(onFreed);
  });
}

/**
 * Frees an engine (wasm.ts `freeEngine`) and stops counting it as a live
 * wgpu engine. Every engine `startEngine` made is freed through this.
 */
export function releaseEngine(engine: Engine): void {
  try {
    freeEngine(engine);
  } finally {
    if (liveWgpu.delete(engine) && liveWgpu.size === 0) {
      for (const waiter of [...freedWaiters]) waiter();
    }
  }
}

/**
 * Whether the page can change to WebGL after a wgpu engine failed to
 * start, and does. Only once no wgpu engine is live: the WebGL build
 * cannot drive one, and every engine call would go to it from then on.
 * An engine started earlier and freed since is no obstacle, which is how
 * a page whose GPU process went away recovers on WebGL (issue #2056).
 */
async function changeToWebgl(): Promise<boolean> {
  markWgpuFailed();
  await Promise.allSettled([...wgpuStarts]);
  if (!(await whenWgpuFreed(WGPU_FREED_WAIT_MS))) return false;
  // An engine that started while this waited would be driven by the wrong build.
  await Promise.allSettled([...wgpuStarts]);
  if (liveWgpu.size > 0) return false;
  const changed = await fallBackToWebgl();
  // The page runs the WebGL build from now on: that one's wasm is what offline use needs.
  if (changed) keepForOffline(wasmUrlFor(rendererName()));
  return changed;
}

/**
 * An engine on `canvas`. A wgpu engine that fails to start is recorded for
 * the tab, so a reload runs WebGL; the adapter probe that let wgpu be
 * chosen cannot tell that the device will fail.
 */
export async function startEngine(canvas: HTMLCanvasElement): Promise<Engine> {
  await ensureWasm();
  if (rendererName() !== 'wgpu') return createEngine(canvas);
  const start = createEngine(canvas);
  wgpuStarts.add(start);
  try {
    const engine = await start;
    liveWgpu.add(engine);
    return engine;
  } catch (err) {
    wgpuStarts.delete(start);
    if (await changeToWebgl()) throw new RendererChangedError(err);
    throw new Error(`WebGPU could not start (${err instanceof Error ? err.message : String(err)}). Reload the page to use WebGL.`);
  } finally {
    wgpuStarts.delete(start);
  }
}

/** Frees an engine whose start failed; a second failure while freeing it must not hide the first. */
export function freeQuietly(engine: Engine): void {
  try {
    releaseEngine(engine);
  } catch (err) {
    console.warn('Photonamous: an engine that failed to start could not be freed', err);
  }
}
