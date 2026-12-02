/**
 * A job run on an instance of the engine's module: the worker's
 * (`encode-worker.ts`), or the page's when the worker cannot start
 * (`export-encoder.ts`). The same calls either way, so the file is the same.
 */

import type { EncodeJob, EncodeResult } from './encode-worker-protocol';

/** What a job calls: the engine's pure encoders, the same on both builds. */
export type EncodeGlue = Pick<
  typeof import('@lopsy/engine-pkg/lopsy_wasm.js'),
  'computeGainMap' | 'encodePng16' | 'encodePng16To' | 'encodePqPng' | 'encodeTiff16' | 'encodeTiff16To'
>;

export function runEncodeJob(wasm: EncodeGlue, job: EncodeJob): EncodeResult {
  switch (job.kind) {
    // Pixels in another space than the file's are converted by the encoder; in the file's, they are encoded as they are.
    case 'tiff16':
      if (job.pixelSpace !== undefined && job.pixelSpace !== job.colorSpace) {
        return { kind: 'file', bytes: wasm.encodeTiff16To(job.pixels, job.width, job.height, job.pixelSpace, job.colorSpace) };
      }
      return { kind: 'file', bytes: wasm.encodeTiff16(job.pixels, job.width, job.height, job.colorSpace) };
    case 'png16':
      if (job.pixelSpace !== undefined && job.pixelSpace !== job.colorSpace) {
        return { kind: 'file', bytes: wasm.encodePng16To(job.pixels, job.width, job.height, job.pixelSpace, job.colorSpace) };
      }
      return { kind: 'file', bytes: wasm.encodePng16(job.pixels, job.width, job.height, job.colorSpace) };
    case 'pq-png':
      return { kind: 'file', bytes: wasm.encodePqPng(job.hdr, job.width, job.height, job.sdrWhiteNits) };
    case 'gain-map': {
      const map = wasm.computeGainMap(job.hdr, job.sdr, job.width, job.height, job.sdrSpace, job.scale);
      try {
        return { kind: 'gain-map', map: { png: map.toPng(), metadata: Float64Array.from(map.metadata), width: map.width, height: map.height } };
      } finally {
        map.free();
      }
    }
  }
}
