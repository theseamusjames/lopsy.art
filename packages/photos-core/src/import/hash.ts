/**
 * Hashing a file too large to hold whole, at import. `sha256OfBlob` reads
 * it a chunk at a time into an incremental SHA-256 (storage/sha256.ts) in
 * a module worker (hash-worker.ts), so a gigabyte neither sits in memory
 * nor stalls the page; where no worker can be made (Node, a worker that
 * fails) on the calling thread. The worker ends after 10 s with nothing
 * to do. What is already in memory is hashed by `sha256Hex`
 * (storage/content-hash.ts); the two give the same digest.
 */

import { Sha256 } from '../storage/sha256';

/** The worker and the page read a Blob this much at a time. */
export const HASH_CHUNK = 8 * 1024 * 1024;

const IDLE_MS = 10_000;

export interface HashRequest {
  readonly id: number;
  readonly blob: Blob;
}

export type HashResponse = { readonly id: number; readonly sha: string } | { readonly id: number; readonly error: string };

/** The SHA-256 of `blob`, read on the calling thread a chunk at a time. */
export async function sha256OfBlobHere(blob: Blob, signal?: AbortSignal): Promise<string> {
  const hash = new Sha256();
  for (let at = 0; at < blob.size; at += HASH_CHUNK) {
    signal?.throwIfAborted();
    hash.update(new Uint8Array(await blob.slice(at, at + HASH_CHUNK).arrayBuffer()));
  }
  return hash.hex();
}

interface Pending {
  resolve(sha: string): void;
  reject(error: Error): void;
}

let worker: Worker | null = null;
/** Set once a worker could not be made or failed: every later hash is worked out here. */
let noWorker = typeof Worker === 'undefined';
let nextId = 1;
let idle: ReturnType<typeof setTimeout> | null = null;
const pending = new Map<number, Pending>();

function stopWorker(error: Error | null): void {
  worker?.terminate();
  worker = null;
  if (idle !== null) clearTimeout(idle);
  idle = null;
  for (const p of pending.values()) p.reject(error ?? new Error('The hash worker stopped'));
  pending.clear();
}

function hashWorker(): Worker | null {
  if (worker || noWorker) return worker;
  try {
    worker = new Worker(new URL('./hash-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    noWorker = true;
    return null;
  }
  worker.onmessage = (event: MessageEvent<HashResponse>) => {
    const reply = event.data;
    const waiting = pending.get(reply.id);
    pending.delete(reply.id);
    if ('sha' in reply) waiting?.resolve(reply.sha);
    else waiting?.reject(new Error(reply.error));
    if (pending.size === 0) idle = setTimeout(() => stopWorker(null), IDLE_MS);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    noWorker = true;
    stopWorker(new Error(event.message || 'The hash worker failed'));
  };
  return worker;
}

/** The SHA-256 of `blob`, streamed: in the worker, falling back to this thread if the worker cannot answer. */
export function sha256OfBlob(blob: Blob): Promise<string> {
  const w = hashWorker();
  if (!w) return sha256OfBlobHere(blob);
  if (idle !== null) clearTimeout(idle);
  idle = null;
  const id = nextId++;
  const answer = new Promise<string>((resolve, reject) => pending.set(id, { resolve, reject }));
  const request: HashRequest = { id, blob };
  w.postMessage(request);
  return answer.catch(() => sha256OfBlobHere(blob));
}
