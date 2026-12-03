/**
 * The export encoders, in a worker (`encode-worker.ts`): what
 * `develop-engine.ts` calls to turn pixels it has read from the engine into
 * a file. Pure: the worker, the page's own encoder and the error an abort
 * throws are passed in (`export-encoder.ts` passes the real ones; the tests
 * fakes).
 *
 * - The worker starts with the first job (or `usable`) and ends after
 *   `idleMs` with nothing to do, which gives its WASM memory, which never
 *   shrinks, back to the browser; jobs close together, a batch export's,
 *   share one.
 * - Jobs run one at a time, in the order they were asked for. A job's
 *   pictures are transferred to the worker, never copied: the caller's
 *   arrays are detached once its turn comes.
 * - A worker that cannot be made, fails before it is ready, or does not
 *   say it is ready within `startMs`, is not asked again for the page load: its jobs, and every later one, run on
 *   the page (`page`). Nothing is transferred before the worker is ready,
 *   so the pictures are still there to do that with. An encode that fails
 *   in a ready worker (out of memory, say) rejects with the engine's
 *   message, and the worker takes the next job; one whose module trapped
 *   is ended, and the next job starts another.
 * - An abort rejects the job with `abortError()`. While the worker is
 *   encoding it, the worker is ended, and the next job starts another.
 */

import { transferOf, type EncodedGainMap, type EncodeJob, type EncodeResult, type EncodeWorkerRequest, type EncodeWorkerResponse, type Picture16 } from './encode-worker-protocol';

/** A worker as the client uses it: `Worker`'s calls, with plain callbacks (`export-encoder.ts` adapts one). */
export interface EncodeTransport {
  postMessage(message: EncodeWorkerRequest, transfer: Transferable[]): void;
  /** Each message the worker sends. */
  onmessage: ((message: EncodeWorkerResponse) => void) | null;
  /** The worker failed outside a job's own error: its script, a crash, a message that could not be read. */
  onerror: ((message: string) => void) | null;
  terminate(): void;
}

export interface EncodeClientOptions {
  /** A new worker, already sent its `init`. May throw or reject: the worker cannot be made. */
  readonly spawn: () => EncodeTransport | Promise<EncodeTransport>;
  /** The job on the page: the same encoders on the page's instance of the module. */
  readonly page: (job: EncodeJob) => EncodeResult;
  /** The error an aborted job rejects with. */
  readonly abortError: () => Error;
  /** How long a worker with nothing to do is kept, in milliseconds. */
  readonly idleMs?: number;
  /** How long a new worker has to say it is ready, in milliseconds, before it counts as one that cannot start. */
  readonly startMs?: number;
  /** Never start a worker: every job runs on the page (a development build's override). */
  readonly pageOnly?: boolean;
  /** Told where each job that made its file ran. */
  readonly onEncoded?: (where: 'worker' | 'page', kind: EncodeJob['kind']) => void;
}

export interface EncodeClient {
  /**
   * Whether jobs go to a worker: starts one if none is running and waits
   * until it is ready or has failed. False once a worker has failed to
   * start (or with `pageOnly`), for the rest of the page load.
   */
  usable(): Promise<boolean>;
  /**
   * `readExportU16`'s picture as `exportTiff16(colorSpace)`'s file. With
   * `pixelSpace`, the space the picture's numbers are in where it is not
   * the file's (an engine without the working space, whose picture is
   * sRGB), as `exportTiff16To(pixelSpace, colorSpace)`'s: converted, then
   * encoded. `picture.pixels` is transferred.
   */
  encodeTiff16(picture: Picture16, colorSpace: number, signal?: AbortSignal, pixelSpace?: number): Promise<Uint8Array>;
  /** `readExportU16`'s picture as `exportPng16(colorSpace)`'s file, or with `pixelSpace` `exportPng16To`'s, as `encodeTiff16`. `picture.pixels` is transferred. */
  encodePng16(picture: Picture16, colorSpace: number, signal?: AbortSignal, pixelSpace?: number): Promise<Uint8Array>;
  /** The engine's `encodePqPng`. `hdr` is transferred. */
  encodePqPng(hdr: Float32Array, width: number, height: number, sdrWhiteNits: number, signal?: AbortSignal): Promise<Uint8Array>;
  /** The engine's `computeGainMap`, with its PNG, metadata and size taken. `hdr` and `sdr` are transferred. */
  computeGainMap(hdr: Float32Array, sdr: Uint8Array, width: number, height: number, sdrSpace: number, scale: number, signal?: AbortSignal): Promise<EncodedGainMap>;
}

/** A 16-bit job's `pixelSpace`, only where the pixels are in another space than the file's: a job without one is what it always was. */
function converting(pixelSpace: number | undefined, colorSpace: number): { pixelSpace?: number } {
  return pixelSpace === undefined || pixelSpace === colorSpace ? {} : { pixelSpace };
}

/** Long enough for the next photo of a batch export to load and render, short enough not to hold the memory for long. */
export const ENCODE_WORKER_IDLE_MS = 10_000;
/** A worker instantiates a module the page has already compiled: one that has not answered by now never will. */
export const ENCODE_WORKER_START_MS = 15_000;

export function createEncodeClient(options: EncodeClientOptions): EncodeClient {
  const idleMs = options.idleMs ?? ENCODE_WORKER_IDLE_MS;
  const startMs = options.startMs ?? ENCODE_WORKER_START_MS;
  /** No worker for the rest of the page load. */
  let isPageOnly = options.pageOnly === true;
  /** The worker being started or running: its transport once ready, null if it failed to start. */
  let starting: Promise<EncodeTransport | null> | null = null;
  /** The ready worker, while it runs. */
  let live: EncodeTransport | null = null;
  /** Jobs asked for and not yet settled. */
  let pending = 0;
  /** Settles when the last job asked for has. */
  let tail: Promise<unknown> = Promise.resolve();
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let nextId = 1;

  function clearIdle(): void {
    if (idleTimer !== null) clearTimeout(idleTimer);
    idleTimer = null;
  }

  function end(transport: EncodeTransport): void {
    transport.onmessage = null;
    transport.onerror = null;
    transport.terminate();
    if (live === transport) {
      live = null;
      starting = null;
    }
  }

  function scheduleIdle(): void {
    clearIdle();
    if (pending > 0 || !live) return;
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (pending === 0 && live) end(live);
    }, idleMs);
  }

  function goPageOnly(transport: EncodeTransport | null, reason: unknown): null {
    if (transport) {
      transport.onmessage = null;
      transport.onerror = null;
      transport.terminate();
    }
    isPageOnly = true;
    starting = null;
    console.warn('Photonamous: the export encoder worker could not start; files are encoded on the page', reason);
    return null;
  }

  async function start(): Promise<EncodeTransport | null> {
    let transport: EncodeTransport;
    try {
      transport = await options.spawn();
    } catch (err) {
      return goPageOnly(null, err);
    }
    let startTimer: ReturnType<typeof setTimeout> | null = null;
    const failure = await new Promise<string | null>((resolve) => {
      transport.onmessage = (message) => {
        if (message.kind === 'ready') resolve(null);
        else if (message.kind === 'error') resolve(message.message);
      };
      transport.onerror = (message) => resolve(message);
      // A worker that never answers would leave every export waiting.
      startTimer = setTimeout(() => resolve('it did not say it was ready'), startMs);
    });
    if (startTimer !== null) clearTimeout(startTimer);
    if (failure !== null) return goPageOnly(transport, failure);
    // A worker that fails while it waits for a job is ended; the next job starts another.
    transport.onmessage = null;
    transport.onerror = () => end(transport);
    live = transport;
    return transport;
  }

  function worker(): Promise<EncodeTransport | null> {
    if (isPageOnly) return Promise.resolve(null);
    starting ??= start();
    return starting;
  }

  function inWorker(transport: EncodeTransport, job: EncodeJob, signal: AbortSignal | undefined): Promise<EncodeResult> {
    return new Promise<EncodeResult>((resolve, reject) => {
      const id = nextId++;
      const done = (): void => {
        signal?.removeEventListener('abort', onAbort);
        transport.onmessage = null;
        transport.onerror = () => end(transport);
      };
      const onAbort = (): void => {
        done();
        end(transport);
        reject(options.abortError());
      };
      transport.onmessage = (message) => {
        if (message.kind === 'ready' || message.id !== id) return;
        done();
        if (message.kind === 'error') {
          // A module that trapped is not used again (review 3.3): this worker ends, and the next job starts another.
          if (message.trapped === true) end(transport);
          reject(new Error(message.message));
        } else if (message.kind === 'file') resolve({ kind: 'file', bytes: message.bytes });
        else resolve({ kind: 'gain-map', map: message.map });
      };
      transport.onerror = (message) => {
        done();
        end(transport);
        reject(new Error(message));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        transport.postMessage({ ...job, id }, transferOf(job));
      } catch (err) {
        done();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  /** One job, in its turn. */
  async function runJob(job: EncodeJob, signal: AbortSignal | undefined): Promise<EncodeResult> {
    if (signal?.aborted) throw options.abortError();
    clearIdle();
    const transport = await worker();
    if (signal?.aborted) throw options.abortError();
    if (!transport) {
      const result = options.page(job);
      options.onEncoded?.('page', job.kind);
      return result;
    }
    clearIdle();
    const result = await inWorker(transport, job, signal);
    options.onEncoded?.('worker', job.kind);
    return result;
  }

  function run(job: EncodeJob, signal: AbortSignal | undefined): Promise<EncodeResult> {
    pending++;
    const turn = tail.then(() => runJob(job, signal));
    tail = turn.catch(() => undefined);
    // An abort while the job waits its turn rejects at once; its turn then does nothing.
    const settled = new Promise<EncodeResult>((resolve, reject) => {
      const onAbort = (): void => reject(options.abortError());
      signal?.addEventListener('abort', onAbort, { once: true });
      turn.then(resolve, reject).finally(() => signal?.removeEventListener('abort', onAbort));
    });
    void turn
      .catch(() => undefined)
      .then(() => {
        pending--;
        scheduleIdle();
      });
    return settled;
  }

  async function file(job: EncodeJob, signal: AbortSignal | undefined): Promise<Uint8Array> {
    const result = await run(job, signal);
    if (result.kind !== 'file') throw new Error(`The encoder answered a ${job.kind} with a gain map`);
    return result.bytes;
  }

  return {
    async usable(): Promise<boolean> {
      const transport = await worker();
      scheduleIdle();
      return transport !== null;
    },
    encodeTiff16: (picture, colorSpace, signal, pixelSpace) => file({ kind: 'tiff16', pixels: picture.pixels, width: picture.width, height: picture.height, colorSpace, ...converting(pixelSpace, colorSpace) }, signal),
    encodePng16: (picture, colorSpace, signal, pixelSpace) => file({ kind: 'png16', pixels: picture.pixels, width: picture.width, height: picture.height, colorSpace, ...converting(pixelSpace, colorSpace) }, signal),
    encodePqPng: (hdr, width, height, sdrWhiteNits, signal) => file({ kind: 'pq-png', hdr, width, height, sdrWhiteNits }, signal),
    async computeGainMap(hdr, sdr, width, height, sdrSpace, scale, signal) {
      const result = await run({ kind: 'gain-map', hdr, sdr, width, height, sdrSpace, scale }, signal);
      if (result.kind !== 'gain-map') throw new Error('The encoder answered a gain map with a file');
      return result.map;
    },
  };
}
