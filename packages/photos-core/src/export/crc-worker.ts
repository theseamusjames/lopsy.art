/**
 * The zip writer's CRC-32 off the page (blob-crc.ts): a Blob comes in,
 * is read 16 MiB at a time, and its CRC goes back. About 32 ms per 16 MiB,
 * so half a second for a large TIFF the page no longer spends.
 */

import { crc32 } from './crc32';
import { CRC_CHUNK, type CrcRequest, type CrcResponse } from './blob-crc';

interface WorkerScope {
  onmessage: ((event: MessageEvent<CrcRequest>) => void) | null;
  postMessage(message: CrcResponse): void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { id, blob } = event.data;
  void (async () => {
    try {
      let crc = 0;
      for (let at = 0; at < blob.size; at += CRC_CHUNK) {
        crc = crc32(new Uint8Array(await blob.slice(at, at + CRC_CHUNK).arrayBuffer()), crc);
      }
      scope.postMessage({ id, crc });
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  })();
};
