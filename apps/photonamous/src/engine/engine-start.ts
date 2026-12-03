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

/** wgpu engines being started, and whether one ever started, in this page load. */
const wgpuStarts = new Set<Promise<unknown>>();
let hasStartedWgpu = false;

/**
 * Whether the page can change to WebGL after a wgpu engine failed to
 * start, and does. Only while no wgpu engine exists: the WebGL build
 * cannot drive one, and every engine call would go to it from then on.
 */
async function changeToWebgl(): Promise<boolean> {
  markWgpuFailed();
  await Promise.allSettled([...wgpuStarts]);
  if (hasStartedWgpu) return false;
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
    hasStartedWgpu = true;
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
    freeEngine(engine);
  } catch (err) {
    console.warn('Photonamous: an engine that failed to start could not be freed', err);
  }
}
