/// <reference lib="webworker" />

/**
 * The export encoders' worker: the 16-bit TIFF and PNG, the PQ PNG and the
 * gain map, off the page's thread. Runs a private instance of the engine's
 * WASM module, instantiated from the module the page compiled
 * (`raw-decode.ts` `compileWasmModule`), and calls only its pure encoders:
 * no engine, no GPU, no canvas.
 *
 * The module is whichever build the page runs, and the JS glue must be that
 * build's: the init message says which, and only that glue is loaded. The
 * glue is imported by its file name (`.js`) so the page's renderer selector
 * (vite.config.ts) does not stand in for it, as in `raw/raw-worker.ts`.
 */

import { runEncodeJob, type EncodeGlue } from './encode-jobs';
import { resultTransferOf, type EncodeWorkerRequest, type EncodeWorkerResponse } from './encode-worker-protocol';
import { checkEngineAbi } from '../engine-abi';

type Glue = EncodeGlue & { engineAbi(): number; initSync(module: { module: WebAssembly.Module }): unknown };

declare const self: DedicatedWorkerGlobalScope;

let glue: Glue | null = null;

async function loadGlue(req: Extract<EncodeWorkerRequest, { kind: 'init' }>): Promise<Glue> {
  const loaded: Glue = req.renderer === 'wgpu' ? await import('@lopsy/engine-pkg-wgpu/lopsy_wasm.js') : await import('@lopsy/engine-pkg/lopsy_wasm.js');
  loaded.initSync({ module: req.module });
  checkEngineAbi(loaded);
  return loaded;
}

function reply(message: EncodeWorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

self.onmessage = (e: MessageEvent<EncodeWorkerRequest>) => {
  const req = e.data;
  if (req.kind === 'init') {
    loadGlue(req).then(
      (loaded) => {
        glue = loaded;
        reply({ kind: 'ready' });
      },
      (err: unknown) => reply({ kind: 'error', id: null, message: messageOf(err) }),
    );
    return;
  }
  if (!glue) {
    reply({ kind: 'error', id: req.id, message: 'The encode worker was given a file before it was ready' });
    return;
  }
  try {
    const result = runEncodeJob(glue, req);
    const transfer = resultTransferOf(result);
    if (result.kind === 'file') reply({ kind: 'file', id: req.id, bytes: result.bytes }, transfer);
    else reply({ kind: 'gain-map', id: req.id, map: result.map }, transfer);
  } catch (err) {
    reply({ kind: 'error', id: req.id, message: messageOf(err), trapped: err instanceof WebAssembly.RuntimeError });
  }
};
