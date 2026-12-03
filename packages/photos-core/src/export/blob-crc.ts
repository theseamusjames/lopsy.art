/**
 * A Blob's CRC-32 for the zip writer (zip.ts). A large Blob's is worked out
 * in a module worker (crc-worker.ts), so a batch export's zip does not
 * stall the page for half a second per large file; a small one's, and any
 * where no worker can be made (Node, a worker that fails), on the calling
 * thread. The worker ends after 10 s with nothing to do.
 */

import { crc32 } from './crc32';

/** The worker and the page read a Blob this much at a time. */
export const CRC_CHUNK = 16 * 1024 * 1024;

/** Below this a Blob's CRC is cheaper here than a message to the worker (about 2 ms). */
const WORKER_FROM = 1024 * 1024;

const IDLE_MS = 10_000;

export interface CrcRequest {
  readonly id: number;
  readonly blob: Blob;
}

export type CrcResponse = { readonly id: number; readonly crc: number } | { readonly id: number; readonly error: string };

/** The CRC-32 of `blob`, read on the calling thread a chunk at a time. */
export async function blobCrcHere(blob: Blob): Promise<number> {
  let crc = 0;
  for (let at = 0; at < blob.size; at += CRC_CHUNK) {
    crc = crc32(new Uint8Array(await blob.slice(at, at + CRC_CHUNK).arrayBuffer()), crc);
  }
  return crc;
}

interface Pending {
  resolve(crc: number): void;
  reject(error: Error): void;
}

let worker: Worker | null = null;
/** Set once a worker could not be made or failed: every later CRC is worked out here. */
let noWorker = typeof Worker === 'undefined';
let nextId = 1;
let idle: ReturnType<typeof setTimeout> | null = null;
const pending = new Map<number, Pending>();

function stopWorker(error: Error | null): void {
  worker?.terminate();
  worker = null;
  if (idle !== null) clearTimeout(idle);
  idle = null;
  for (const p of pending.values()) p.reject(error ?? new Error('The CRC worker stopped'));
  pending.clear();
}

function crcWorker(): Worker | null {
  if (worker || noWorker) return worker;
  try {
    worker = new Worker(new URL('./crc-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    noWorker = true;
    return null;
  }
  worker.onmessage = (event: MessageEvent<CrcResponse>) => {
    const reply = event.data;
    const waiting = pending.get(reply.id);
    pending.delete(reply.id);
    if ('crc' in reply) waiting?.resolve(reply.crc);
    else waiting?.reject(new Error(reply.error));
    if (pending.size === 0) idle = setTimeout(() => stopWorker(null), IDLE_MS);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    noWorker = true;
    stopWorker(new Error(event.message || 'The CRC worker failed'));
  };
  return worker;
}

/** The CRC-32 of `blob`: a large one's in the worker, falling back to this thread if the worker cannot answer. */
export function blobCrc(blob: Blob): Promise<number> {
  const w = blob.size >= WORKER_FROM ? crcWorker() : null;
  if (!w) return blobCrcHere(blob);
  if (idle !== null) clearTimeout(idle);
  idle = null;
  const id = nextId++;
  const answer = new Promise<number>((resolve, reject) => pending.set(id, { resolve, reject }));
  const request: CrcRequest = { id, blob };
  w.postMessage(request);
  return answer.catch(() => blobCrcHere(blob));
}
