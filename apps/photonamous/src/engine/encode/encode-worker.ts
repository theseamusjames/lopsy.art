/// <reference lib="webworker" />

/**
 * The export encoders' worker: assembles an export's pictures from the
 * parts the page reads (`encode-worker-protocol.ts`) and encodes the
 * 16-bit TIFF and PNG, the PQ PNG and the gain map from them, off the
 * page's thread and out of the page's memory. Runs a private instance of
 * the engine's WASM module, instantiated from the module the page compiled
 * (`raw-decode.ts` `compileWasmModule`), and calls only its pure encoders
 * (`ExportPicture`): no engine, no GPU, no canvas.
 *
 * The module is whichever build the page runs, and the JS glue must be that
 * build's: the init message says which, and only that glue is loaded. The
 * glue is imported by its file name (`.js`) so the page's renderer selector
 * (vite.config.ts) does not stand in for it, as in `raw/raw-worker.ts`.
 */

import { createPictures, pictureGlue, type PictureGlue, type Pictures } from './encode-jobs';
import { resultTransferOf, type EncodeWorkerRequest, type EncodeWorkerResponse } from './encode-worker-protocol';
import { checkEngineAbi } from '../engine-abi';

type Glue = Parameters<typeof pictureGlue>[0] & { engineAbi(): number; initSync(module: { module: WebAssembly.Module }): unknown };

declare const self: DedicatedWorkerGlobalScope;

let glue: PictureGlue | null = null;
/** The session being assembled, and the first failure of a part written to it. */
let session: { id: number; pictures: Pictures; failure: { message: string; trapped: boolean } | null } | null = null;

async function loadGlue(req: Extract<EncodeWorkerRequest, { kind: 'init' }>): Promise<PictureGlue> {
  const loaded = (req.renderer === 'wgpu' ? await import('@lopsy/engine-web/pkg-wgpu/lopsy_wasm.js') : await import('@lopsy/engine-web/pkg/lopsy_wasm.js')) as unknown as Glue;
  loaded.initSync({ module: req.module });
  checkEngineAbi(loaded);
  return pictureGlue(loaded);
}

function reply(message: EncodeWorkerResponse, transfer: Transferable[] = []): void {
  self.postMessage(message, transfer);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function endSession(): void {
  session?.pictures.free();
  session = null;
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
  if (req.kind === 'drop') {
    if (session?.id === req.id) endSession();
    return;
  }
  if (req.kind === 'write') {
    // A part of a session that failed or ended is dropped: the encode says why.
    if (session?.id !== req.id || session.failure) return;
    try {
      session.pictures.write(req.picture, req.part);
    } catch (err) {
      session.failure = { message: messageOf(err), trapped: err instanceof WebAssembly.RuntimeError };
    }
    return;
  }
  if (!glue) {
    reply({ kind: 'error', id: req.id, message: 'The encode worker was given a picture before it was ready' });
    return;
  }
  if (req.kind === 'begin') {
    endSession();
    try {
      session = { id: req.id, pictures: createPictures(glue, req.pictures), failure: null };
      reply({ kind: 'begun', id: req.id });
    } catch (err) {
      reply({ kind: 'error', id: req.id, message: messageOf(err), trapped: err instanceof WebAssembly.RuntimeError });
    }
    return;
  }
  // encode
  const current = session;
  if (current?.id !== req.id) {
    reply({ kind: 'error', id: req.id, message: 'The encode worker has no such picture' });
    return;
  }
  session = null;
  if (current.failure) {
    current.pictures.free();
    reply({ kind: 'error', id: req.id, ...current.failure });
    return;
  }
  try {
    const result = current.pictures.encode(req.file);
    const transfer = resultTransferOf(result);
    if (result.kind === 'file') reply({ kind: 'file', id: req.id, bytes: result.bytes }, transfer);
    else reply({ kind: 'gain-map', id: req.id, map: result.map }, transfer);
  } catch (err) {
    reply({ kind: 'error', id: req.id, message: messageOf(err), trapped: err instanceof WebAssembly.RuntimeError });
  }
};
