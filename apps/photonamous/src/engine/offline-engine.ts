/**
 * Naming the engine build this page load will run to the service worker,
 * at start-up, without starting the engine (review 5.11). The install
 * leaves both builds' wasm out (scripts/vite-plugin-service-worker.ts), so
 * without this a new version activated while the user stays on the
 * library has no engine to start the Edit view with once offline. A light
 * module: it imports the renderer choice and the files' URLs, not the
 * engine, and asks once the page is idle.
 */

import { keepForOffline } from '../sw/register';
import { wasmUrlFor } from './engine-files';
import { canUseWebGpu, requestedRenderer, runningRenderer, type Renderer } from './renderer-choice';

/**
 * The build a page load runs when nothing else asks (vite.config.ts
 * `defaultRenderer` with PHOTONAMOUS_RENDERER unset, as production is
 * built). A build made with another default names this one until the
 * engine starts, which then names its own (`develop-engine.ts` `ensureWasm`).
 */
const DEFAULT_RENDERER: Renderer = 'wgpu';

/** The build the engine runs, or will: the one running, else the renderer selector's choice made the same way, without loading it. */
export async function chosenRenderer(): Promise<Renderer> {
  const running = runningRenderer();
  if (running) return running;
  const requested = requestedRenderer(DEFAULT_RENDERER, true);
  return requested === 'wgpu' && (await canUseWebGpu()) ? 'wgpu' : 'webgl';
}

function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 5000 });
    else setTimeout(resolve, 1000);
  });
}

/** Asks the service worker, once the page is idle, to keep the wasm of the build this page runs. Production builds only. */
export function prepareEngineForOffline(): Promise<void> {
  if (!import.meta.env.PROD) return Promise.resolve();
  return whenIdle()
    .then(chosenRenderer)
    .then((renderer) => keepForOffline(wasmUrlFor(renderer)))
    .catch((err: unknown) => console.warn('Photonamous: the engine could not be prepared for offline use', err));
}
