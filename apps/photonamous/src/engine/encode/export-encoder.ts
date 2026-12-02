/**
 * The page's export encoders (`encode-client.ts`): a module worker
 * (`encode-worker.ts`) instantiating the module the page already compiled
 * for the RAW workers (`raw-decode.ts` `compileWasmModule`), the page's
 * own instance of the module when that worker cannot start, and the error
 * an aborted export throws everywhere else (`DecodeAbortedError`).
 */

import { computeGainMap, encodePng16, encodePng16To, encodePqPng, encodeTiff16, encodeTiff16To } from '@lopsy/engine-pkg/lopsy_wasm';
import { encodeWorkerOff } from '../develop-override';
import { compileWasmModule, DecodeAbortedError } from '../raw/raw-decode';
import { createEncodeClient, type EncodeTransport } from './encode-client';
import { runEncodeJob } from './encode-jobs';
import type { EncodeWorkerRequest, EncodeWorkerResponse } from './encode-worker-protocol';

function workerTransport(worker: Worker): EncodeTransport {
  const transport: EncodeTransport = {
    postMessage: (message, transfer) => worker.postMessage(message, transfer),
    terminate: () => worker.terminate(),
    onmessage: null,
    onerror: null,
  };
  worker.onmessage = (e: MessageEvent<EncodeWorkerResponse>) => transport.onmessage?.(e.data);
  worker.onerror = (e) => {
    e.preventDefault();
    transport.onerror?.(e.message || 'The export encoder worker failed');
  };
  worker.onmessageerror = () => transport.onerror?.('A message from the export encoder worker could not be read');
  return transport;
}

async function spawnEncodeWorker(): Promise<EncodeTransport> {
  const { module, renderer } = await compileWasmModule();
  const worker = new Worker(new URL('./encode-worker.ts', import.meta.url), { type: 'module' });
  const transport = workerTransport(worker);
  const init: EncodeWorkerRequest = { kind: 'init', module, renderer };
  worker.postMessage(init);
  return transport;
}

/** Development builds: how many files each way has encoded, for e2e tests. */
export interface EncodeCounts {
  worker: number;
  page: number;
}

declare global {
  interface Window {
    /** Development builds: the export encoders' file counts (`EncodeCounts`). */
    __photonamousEncodes?: EncodeCounts;
  }
}

const counts: EncodeCounts | null = import.meta.env.DEV && typeof window !== 'undefined' ? (window.__photonamousEncodes = { worker: 0, page: 0 }) : null;

export const exportEncoder = createEncodeClient({
  spawn: spawnEncodeWorker,
  page: (job) => runEncodeJob({ computeGainMap, encodePng16, encodePng16To, encodePqPng, encodeTiff16, encodeTiff16To }, job),
  abortError: () => new DecodeAbortedError(),
  pageOnly: encodeWorkerOff,
  onEncoded: (where) => {
    if (counts) counts[where] += 1;
  },
});
