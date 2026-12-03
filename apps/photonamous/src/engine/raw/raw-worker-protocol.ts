/**
 * Messages between the page (`raw-decode.ts`) and its decode workers
 * (`raw-worker.ts`). For every format on the engine's RAW interface
 * (`rawPrepare` and the `raw…` band renders) each worker runs its own
 * instance of the WASM module: one prepares the whole frame (`prepare`),
 * then every worker renders row bands of its plane (`band`). A worker also
 * makes a whole picture the page would otherwise decode on its own thread
 * (review 6.12): the baked decode of a RAW file (`baked`) and a PNG at its
 * own depth (`png`). Every request but `init` carries an `id` its reply
 * repeats, and replies are routed by it (review 1.15): a reply to a
 * request its caller gave up on is dropped, never taken as the next one's.
 *
 * Pixels go to the page as half floats where its textures are float
 * (`halves`, review 6.11): what the texture stores, so the page copies them
 * in without converting, and half the bytes of floats. Floats otherwise:
 * a GPU whose textures are 8-bit quantizes them as it always has.
 */

export type RawWorkerRequest =
  /** `renderer`: which build `module` was compiled from, so the worker loads that build's glue. */
  | { kind: 'init'; module: WebAssembly.Module; renderer: 'webgl' | 'wgpu' }
  | {
      kind: 'prepare';
      id: number;
      data: Uint8Array;
      /**
       * Also bin the whole frame to linear camera RGB with at least this long
       * edge (`binnedLinear`), for a first view; null for none.
       */
      binnedLongEdge: number | null;
      /** The binned view as half floats rather than floats. */
      halves: boolean;
    }
  | {
      kind: 'band';
      id: number;
      index: number;
      /** The format id `rawPrepare` gave, passed to every `raw…` call. */
      format: string;
      /** Plane rows `[srcY0, srcY1)`, each `planeWidth × samplesPerPixel` values. */
      src: Float32Array;
      paramsJson: string;
      y0: number;
      y1: number;
      srcY0: number;
      srcY1: number;
      /** Linear camera RGB for the develop stage (`rawRenderLinearBand`) rather than the finished look (`rawRenderFinishedBand`). */
      linear: boolean;
      /**
       * The frame reduced to `dstWidth`×`dstHeight`, and the destination
       * rows (or columns) `[d0, d1)` this band makes (`rawRenderScaledBand`);
       * null at the frame's own size.
       */
      scaled: RawScaledBand | null;
      /**
       * A tile's window of the frame: only the band's part inside it is sent
       * (`cropTo`, review 6.10); null for the whole band.
       */
      window: RawWindow | null;
      /** The pixels as half floats rather than floats. */
      halves: boolean;
    }
  | {
      kind: 'baked';
      id: number;
      data: Uint8Array;
      /** The longest side the picture may have (an editable layer's limit): a larger one is reduced by area. */
      maxSide: number;
      halves: boolean;
    }
  | { kind: 'png'; id: number; data: Uint8Array; halves: boolean };

/** A band of the frame reduced for a GPU whose textures are smaller than it (`rawPlanScaledBands`). */
export interface RawScaledBand {
  readonly dstWidth: number;
  readonly dstHeight: number;
  readonly d0: number;
  readonly d1: number;
}

/** A rectangle of the oriented frame, in its own pixels. */
export interface RawWindow {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** RGBA values: half floats (IEEE 754 bits) or floats. */
export type RawPixels = Uint16Array | Float32Array;

export type RawWorkerResponse =
  | {
      kind: 'prepared';
      id: number;
      /** The format id: `"raf"`, `"dng"`, `"arw"`, `"cr2"`, `"nef"`. */
      format: string;
      /** The engine's `RawDescription`, as JSON (`parseRawDescription`). */
      describeJson: string;
      /** The format's own render parameters, as the engine wrote them. */
      paramsJson: string;
      plane: Float32Array;
      binned: RawBandPixels | null;
      /** Auto white balance of the binned frame: camera-space multipliers, green 1. */
      autoWbRatio: [number, number, number] | null;
    }
  | ({ kind: 'band'; id: number; index: number } & RawBandPixels)
  | {
      kind: 'picture';
      id: number;
      /** Null when the file could not be read that way (a PNG the engine's decoder does not read). */
      picture: DecodedPixels | null;
    }
  | {
      kind: 'error';
      /** The request's; null when the worker could not start (its glue did not load). */
      id: number | null;
      message: string;
      /** The engine's error code where the thrown error had one (review 9.8: `RawError`), else null. */
      code: string | null;
      /**
       * The module trapped (`WebAssembly.RuntimeError`: a panic, an
       * out-of-bounds access, memory it could not grow): its instance is
       * not to be trusted again, and the worker closes itself after this.
       */
      trapped: boolean;
    };

export interface RawBandPixels {
  /** Where the band lands in the final (oriented) image; a band cropped to a window it misses is 0 × 0. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** RGBA, `width`×`height`. */
  pixels: RawPixels;
}

/** A whole decoded picture (`decodeRawBaked`, `decodePngPicture`), at the size it goes to the GPU at. */
export interface DecodedPixels {
  width: number;
  height: number;
  /** The baked decode's meta (`parseBakedMeta`); null for a PNG. */
  metaJson: string | null;
  /** RGBA, `width`×`height`. */
  pixels: RawPixels;
}
