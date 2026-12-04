/**
 * The import's streamed SHA-256 off the page (hash.ts `sha256OfBlob`): a
 * Blob comes in, is read 8 MiB at a time into the incremental hash, and
 * its hex digest goes back. Only the chunk being hashed is in memory.
 */

import { Sha256 } from '../storage/sha256';
import { HASH_CHUNK, type HashRequest, type HashResponse } from './hash';

interface WorkerScope {
  onmessage: ((event: MessageEvent<HashRequest>) => void) | null;
  postMessage(message: HashResponse): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { id, blob } = event.data;
  void (async () => {
    try {
      const hash = new Sha256();
      for (let at = 0; at < blob.size; at += HASH_CHUNK) hash.update(new Uint8Array(await blob.slice(at, at + HASH_CHUNK).arrayBuffer()));
      scope.postMessage({ id, sha: hash.hex() });
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  })();
};
