/**
 * Messages between the export encoders' client (main thread,
 * `encode-client.ts`) and their worker (`encode-worker.ts`). The worker
 * runs its own instance of the engine's WASM module and calls only its
 * pure encoders (`ExportPicture`): no engine, no GPU, no canvas.
 *
 * An export is a session: the pictures it needs are begun at their whole
 * size, the parts the page reads from the engine (strips of a whole
 * export, the kept parts of tiles) are written into them as they come, and
 * one file is encoded from them, which ends the session. Every part
 * crosses as a typed array and is transferred, never copied, so the page
 * holds one part at a time and the whole pictures live in the worker,
 * whose memory goes back to the browser when it ends (review 6.8, 6.9).
 */

/** Which build of the engine a module was compiled from. */
export type EncodeRenderer = 'webgl' | 'wgpu';

/** A picture's kind, numbered as the engine's `holdExport` and `ExportPicture` number them. */
export const PICTURE_16 = 0;
export const PICTURE_HDR = 1;
export const PICTURE_8 = 2;
export type PictureKind = typeof PICTURE_16 | typeof PICTURE_HDR | typeof PICTURE_8;

/** A picture a session assembles: RGBA, `width × height`, of `kind`'s values. */
export interface PictureSpec {
  readonly kind: PictureKind;
  readonly width: number;
  readonly height: number;
}

/** A part of a picture at (`x`, `y`): `width × height × 4` values, rows from the top. 16-bit parts are `Uint16Array`s, HDR `Float32Array`s, 8-bit `Uint8Array`s. */
export interface PicturePart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint16Array | Float32Array | Uint8Array;
}

/** The file a session's pictures are encoded as, by their index in the session. */
export type AssembledFile =
  /**
   * `exportTiff16(colorSpace)`'s or `exportPng16(colorSpace)`'s file from a
   * 16-bit picture whose numbers are in `pixelSpace`: where that is not the
   * file's space (an engine without the working space), converted first,
   * as `exportTiff16To(pixelSpace, colorSpace)`.
   */
  | { kind: 'tiff16' | 'png16'; picture: number; colorSpace: number; pixelSpace: number }
  /** `encodePqPng`'s file from an HDR picture. */
  | { kind: 'pq-png'; picture: number; sdrWhiteNits: number }
  /** `computeGainMap` of the HDR picture `hdr` over the 8-bit one `sdr` (in `sdrSpace`), its JPEG at `quality` (1 to 100). */
  | { kind: 'gain-map'; hdr: number; sdr: number; sdrSpace: number; scale: number; quality: number };

/** `computeGainMap`'s result as the export needs it: the map's JPEG (a gain per colour channel, `GainMapResult.toJpeg`), its seventeen numbers and its size. */
export interface EncodedGainMap {
  readonly jpeg: Uint8Array;
  readonly metadata: Float64Array;
  readonly width: number;
  readonly height: number;
}

/** What a session's file is. */
export type EncodeResult = { kind: 'file'; bytes: Uint8Array } | { kind: 'gain-map'; map: EncodedGainMap };

export type EncodeWorkerRequest =
  /** `renderer`: which build `module` was compiled from, so the worker loads that build's glue. */
  | { kind: 'init'; module: WebAssembly.Module; renderer: EncodeRenderer }
  /** A session's pictures, made at once: answered `begun` or `error`. Sent only once the worker is `ready`, one session at a time. */
  | { kind: 'begin'; id: number; pictures: readonly PictureSpec[] }
  /** A part of picture `picture`, transferred. Not answered: a part that fails fails the session's `encode`. */
  | { kind: 'write'; id: number; picture: number; part: PicturePart }
  /** The session's file: answered `file`, `gain-map` or `error`, and the session ends. */
  | { kind: 'encode'; id: number; file: AssembledFile }
  /** Ends the session without a file. Not answered. */
  | { kind: 'drop'; id: number };

export type EncodeWorkerResponse =
  /** The glue has loaded: the worker takes sessions. */
  | { kind: 'ready' }
  /** The session's pictures were made. */
  | { kind: 'begun'; id: number }
  /** A TIFF, PNG or PQ PNG. `bytes` is transferred. */
  | { kind: 'file'; id: number; bytes: Uint8Array }
  /** A gain map. `map.jpeg` and `map.metadata` are transferred. */
  | { kind: 'gain-map'; id: number; map: EncodedGainMap }
  /** The session `id` failed with the engine's message (its pictures are freed); `id` null: the worker could not start. */
  | {
      kind: 'error';
      id: number | null;
      message: string;
      /** The module trapped (`WebAssembly.RuntimeError`): its instance is not trusted again, and the client ends the worker. */
      trapped?: boolean;
    };

/** The buffer a part hands to the worker. */
export function transferOf(part: PicturePart): ArrayBuffer[] {
  return part.pixels.buffer instanceof ArrayBuffer ? [part.pixels.buffer] : [];
}

/** The buffers a result hands back. */
export function resultTransferOf(result: EncodeResult): ArrayBuffer[] {
  const views = result.kind === 'file' ? [result.bytes] : [result.map.jpeg, result.map.metadata];
  return views.map((view) => view.buffer).filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}
