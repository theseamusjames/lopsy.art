/**
 * Messages between the export encoders' client (main thread,
 * `encode-client.ts`) and their worker (`encode-worker.ts`). The worker
 * runs its own instance of the engine's WASM module and calls only its
 * pure encoders: no engine, no GPU, no canvas. Every picture crosses
 * as an opaque typed array and is transferred, never copied: a 40 MP
 * picture is 320 MB at 16 bits and 640 MB as f32.
 */

/** Which build of the engine a module was compiled from. */
export type EncodeRenderer = 'webgl' | 'wgpu';

/** The 16-bit RGBA picture of a TIFF or PNG (`readExportU16`): `width × height × 4` values, rows from the top. */
export interface Picture16 {
  readonly pixels: Uint16Array;
  readonly width: number;
  readonly height: number;
}

/** One file to encode, as the engine's encoder of the same name takes it. */
export type EncodeJob =
  /**
   * `encodeTiff16`, or with `pixelSpace` (the space the pixels' numbers
   * are in, where it is not the file's) `encodeTiff16To`, which converts
   * them to `colorSpace` first. `pixels` is transferred.
   */
  | { kind: 'tiff16'; pixels: Uint16Array; width: number; height: number; colorSpace: number; pixelSpace?: number }
  /** `encodePng16`, or with `pixelSpace` `encodePng16To`, as `tiff16`. `pixels` is transferred. */
  | { kind: 'png16'; pixels: Uint16Array; width: number; height: number; colorSpace: number; pixelSpace?: number }
  /** `encodePqPng`. `hdr` (linear Rec. 2020 RGBA f32) is transferred. */
  | { kind: 'pq-png'; hdr: Float32Array; width: number; height: number; sdrWhiteNits: number }
  /** `computeGainMap`. `hdr` and `sdr` (RGBA8 in `sdrSpace`) are both transferred. */
  | { kind: 'gain-map'; hdr: Float32Array; sdr: Uint8Array; width: number; height: number; sdrSpace: number; scale: number };

/** `computeGainMap`'s result as the export needs it: the map's grey PNG, its seven numbers and its size. */
export interface EncodedGainMap {
  readonly png: Uint8Array;
  readonly metadata: Float64Array;
  readonly width: number;
  readonly height: number;
}

/** What a job makes. */
export type EncodeResult = { kind: 'file'; bytes: Uint8Array } | { kind: 'gain-map'; map: EncodedGainMap };

export type EncodeWorkerRequest =
  /** `renderer`: which build `module` was compiled from, so the worker loads that build's glue. */
  | { kind: 'init'; module: WebAssembly.Module; renderer: EncodeRenderer }
  /** A job, sent only once the worker is `ready`, one at a time. */
  | (EncodeJob & { id: number });

export type EncodeWorkerResponse =
  /** The glue has loaded: the worker takes jobs. */
  | { kind: 'ready' }
  /** A TIFF, PNG or PQ PNG. `bytes` is transferred. */
  | { kind: 'file'; id: number; bytes: Uint8Array }
  /** A gain map. `map.png` and `map.metadata` are transferred. */
  | { kind: 'gain-map'; id: number; map: EncodedGainMap }
  /** The job `id` failed with the engine's message; `id` null: the worker could not start. */
  | {
      kind: 'error';
      id: number | null;
      message: string;
      /** The module trapped (`WebAssembly.RuntimeError`): its instance is not trusted again, and the client ends the worker. */
      trapped?: boolean;
    };

/** The buffers a job hands to the worker: its pictures, whole. */
export function transferOf(job: EncodeJob): ArrayBuffer[] {
  const views = job.kind === 'gain-map' ? [job.hdr, job.sdr] : job.kind === 'pq-png' ? [job.hdr] : [job.pixels];
  return views.map((view) => view.buffer).filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}

/** The buffers a result hands back. */
export function resultTransferOf(result: EncodeResult): ArrayBuffer[] {
  const views = result.kind === 'file' ? [result.bytes] : [result.map.png, result.map.metadata];
  return views.map((view) => view.buffer).filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}
