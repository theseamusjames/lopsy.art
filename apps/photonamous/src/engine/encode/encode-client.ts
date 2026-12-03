/**
 * The export encoders, in a worker (`encode-worker.ts`): what
 * `develop-engine.ts` hands the pixels it reads from the engine, a part at
 * a time, to be assembled into whole pictures and made into a file. Pure:
 * the worker, the page's own encoder and the error an abort throws are
 * passed in (`export-encoder.ts` passes the real ones; the tests fakes).
 *
 * - An export is a session (`assemble`): its pictures are made at their
 *   whole size, parts are written into them (`write`, transferred, never
 *   copied: the caller's arrays are detached at once), and one file is
 *   encoded (`encode`), which ends it; `close` ends it without one. So the
 *   page holds one part at a time, and the whole pictures live in the
 *   worker (review 6.8, 6.9).
 * - The worker starts with the first session (or `usable`) and ends after
 *   `idleMs` with nothing to do, which gives its WASM memory, which never
 *   shrinks, back to the browser; exports close together, a batch
 *   export's, share one.
 * - Sessions run one at a time, in the order they were asked for: the next
 *   is given its pictures once the one before has ended.
 * - A worker that cannot be made, fails before it is ready, or does not
 *   say it is ready within `startMs`, is not asked again for the page
 *   load: its session, and every later one, is assembled on the page
 *   (`page`). A session that fails in a ready worker (out of memory, say)
 *   rejects with the engine's message, and the worker takes the next; one
 *   whose module trapped is ended, and the next session starts another.
 * - An abort rejects the session with `abortError()`. While the worker
 *   holds the session's pictures, the worker is ended, which frees them,
 *   and the next session starts another.
 */

import {
  transferOf,
  type AssembledFile,
  type EncodedGainMap,
  type EncodeResult,
  type EncodeWorkerRequest,
  type EncodeWorkerResponse,
  type PicturePart,
  type PictureSpec,
} from './encode-worker-protocol';
import type { Pictures } from './encode-jobs';

/** A worker as the client uses it: `Worker`'s calls, with plain callbacks (`export-encoder.ts` adapts one). */
export interface EncodeTransport {
  postMessage(message: EncodeWorkerRequest, transfer: Transferable[]): void;
  /** Each message the worker sends. */
  onmessage: ((message: EncodeWorkerResponse) => void) | null;
  /** The worker failed outside a session's own error: its script, a crash, a message that could not be read. */
  onerror: ((message: string) => void) | null;
  terminate(): void;
}

export interface EncodeClientOptions {
  /** A new worker, already sent its `init`. May throw or reject: the worker cannot be made. */
  readonly spawn: () => EncodeTransport | Promise<EncodeTransport>;
  /** A session's pictures on the page: the same encoders on the page's instance of the module. May throw (no memory). */
  readonly page: (pictures: readonly PictureSpec[]) => Pictures;
  /** The error an aborted session rejects with. */
  readonly abortError: () => Error;
  /** How long a worker with nothing to do is kept, in milliseconds. */
  readonly idleMs?: number;
  /** How long a new worker has to say it is ready, in milliseconds, before it counts as one that cannot start. */
  readonly startMs?: number;
  /** Never start a worker: every session runs on the page (a development build's override). */
  readonly pageOnly?: boolean;
  /** Told where each session that made its file ran. */
  readonly onEncoded?: (where: 'worker' | 'page', kind: AssembledFile['kind']) => void;
}

/** An export's pictures being assembled (`EncodeClient.assemble`). */
export interface PictureAssembly {
  /** Where the pictures are. */
  readonly where: 'worker' | 'page';
  /** Writes `part` into picture `picture` (its index in the session); `part.pixels` is transferred. Throws once the session has ended. */
  write(picture: number, part: PicturePart): void;
  /** The file, which ends the session. A part that failed fails it. */
  encode(file: AssembledFile): Promise<EncodeResult>;
  /** Ends the session without a file, freeing its pictures. Nothing once it has ended. */
  close(): void;
}

export interface EncodeClient {
  /**
   * Whether sessions go to a worker: starts one if none is running and
   * waits until it is ready or has failed. False once a worker has failed
   * to start (or with `pageOnly`), for the rest of the page load.
   */
  usable(): Promise<boolean>;
  /**
   * A session of `pictures`, in its turn: answered once the sessions asked
   * for before it have ended and its pictures are made. The caller ends it
   * (`encode` or `close`) however its export ends, or no later session
   * starts. `signal` ends it, whenever it comes.
   */
  assemble(pictures: readonly PictureSpec[], signal?: AbortSignal): Promise<PictureAssembly>;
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
  /** Sessions asked for and not yet ended. */
  let pending = 0;
  /** Settles when the last session asked for has ended. */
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
    // A worker that fails while it waits for a session is ended; the next session starts another.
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

  /** A session on the page's instance of the module. */
  function onPage(specs: readonly PictureSpec[], signal: AbortSignal | undefined, finish: () => void): PictureAssembly {
    const pictures = options.page(specs);
    let isEnded = false;
    const stop = (): void => {
      if (isEnded) return;
      isEnded = true;
      signal?.removeEventListener('abort', stop);
      pictures.free();
      finish();
    };
    signal?.addEventListener('abort', stop, { once: true });
    return {
      where: 'page',
      write(index, part) {
        if (isEnded) throw signal?.aborted ? options.abortError() : new Error('The export’s pictures were already encoded');
        pictures.write(index, part);
      },
      encode(file) {
        if (isEnded) return Promise.reject(signal?.aborted ? options.abortError() : new Error('The export’s pictures were already encoded'));
        isEnded = true;
        signal?.removeEventListener('abort', stop);
        try {
          const result = pictures.encode(file);
          options.onEncoded?.('page', file.kind);
          return Promise.resolve(result);
        } catch (err) {
          return Promise.reject(err instanceof Error ? err : new Error(String(err)));
        } finally {
          finish();
        }
      },
      close: stop,
    };
  }

  /** A session in `transport`, whose pictures have been asked for under `id`. */
  async function inWorker(transport: EncodeTransport, specs: readonly PictureSpec[], signal: AbortSignal | undefined, finish: () => void): Promise<PictureAssembly> {
    const id = nextId++;
    let isEnded = false;
    /** Why the session cannot make its file: the worker failed or was ended. */
    let failure: Error | null = null;
    /** The answer being waited for: `begun`, then the file. */
    let waiting: { resolve: (message: EncodeWorkerResponse) => void; reject: (err: Error) => void } | null = null;
    const fail = (err: Error): void => {
      failure ??= err;
      const w = waiting;
      waiting = null;
      w?.reject(err);
    };
    const stop = (): void => {
      if (isEnded) return;
      isEnded = true;
      signal?.removeEventListener('abort', onAbort);
      if (transport.onmessage === onMessage) transport.onmessage = null;
      if (transport.onerror === onError) transport.onerror = () => end(transport);
      finish();
    };
    const onAbort = (): void => {
      // The worker holds the pictures: ending it frees them.
      end(transport);
      fail(options.abortError());
      stop();
    };
    const onMessage = (message: EncodeWorkerResponse): void => {
      if (message.kind === 'ready' || message.id !== id) return;
      if (message.kind === 'error') {
        // A module that trapped is not used again (review 3.3): this worker ends, and the next session starts another.
        if (message.trapped === true) end(transport);
        fail(new Error(message.message));
        return;
      }
      const w = waiting;
      waiting = null;
      w?.resolve(message);
    };
    const onError = (message: string): void => {
      end(transport);
      fail(new Error(message));
    };
    const answer = (): Promise<EncodeWorkerResponse> =>
      failure ? Promise.reject(failure) : new Promise((resolve, reject) => (waiting = { resolve, reject }));
    const post = (message: EncodeWorkerRequest, transfer: Transferable[] = []): void => {
      try {
        transport.postMessage(message, transfer);
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)));
      }
    };

    transport.onmessage = onMessage;
    transport.onerror = onError;
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const begun = answer();
      post({ kind: 'begin', id, pictures: specs });
      await begun;
    } catch (err) {
      stop();
      throw err;
    }
    return {
      where: 'worker',
      write(index, part) {
        if (failure) throw failure;
        if (isEnded) throw new Error('The export’s pictures were already encoded');
        post({ kind: 'write', id, picture: index, part }, transferOf(part));
        if (failure) throw failure;
      },
      async encode(file) {
        if (isEnded) throw failure ?? new Error('The export’s pictures were already encoded');
        try {
          const answered = answer();
          post({ kind: 'encode', id, file });
          const message = await answered;
          options.onEncoded?.('worker', file.kind);
          if (message.kind === 'file') return { kind: 'file', bytes: message.bytes };
          if (message.kind === 'gain-map') return { kind: 'gain-map', map: message.map };
          throw new Error(`The encoder answered a ${file.kind} with ${message.kind}`);
        } finally {
          stop();
        }
      },
      close() {
        if (isEnded) return;
        if (!failure) post({ kind: 'drop', id });
        stop();
      },
    };
  }

  /** The session's pictures, once its turn has come. */
  async function open(specs: readonly PictureSpec[], signal: AbortSignal | undefined, finish: () => void): Promise<PictureAssembly> {
    if (signal?.aborted) throw options.abortError();
    clearIdle();
    const transport = await worker();
    if (signal?.aborted) throw options.abortError();
    clearIdle();
    return transport ? inWorker(transport, specs, signal, finish) : onPage(specs, signal, finish);
  }

  return {
    async usable(): Promise<boolean> {
      const transport = await worker();
      scheduleIdle();
      return transport !== null;
    },
    assemble(specs, signal) {
      pending++;
      let isFinished = false;
      let endTurn: () => void = () => undefined;
      const turnEnded = new Promise<void>((resolve) => (endTurn = resolve));
      const finish = (): void => {
        if (isFinished) return;
        isFinished = true;
        endTurn();
        pending--;
        scheduleIdle();
      };
      const previous = tail;
      // The next session waits for this one's end, which comes after the one before it.
      tail = previous.then(() => turnEnded);
      return new Promise<PictureAssembly>((resolve, reject) => {
        // An abort while the session waits its turn rejects at once; its turn then does nothing.
        const onAbort = (): void => reject(options.abortError());
        signal?.addEventListener('abort', onAbort, { once: true });
        void previous.then(async () => {
          signal?.removeEventListener('abort', onAbort);
          try {
            resolve(await open(specs, signal, finish));
          } catch (err) {
            finish();
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
      });
    },
  };
}

/** A session's file as bytes: a TIFF, PNG or PQ PNG. */
export async function encodedFile(assembly: PictureAssembly, file: Exclude<AssembledFile, { kind: 'gain-map' }>): Promise<Uint8Array> {
  const result = await assembly.encode(file);
  if (result.kind !== 'file') throw new Error(`The encoder answered a ${file.kind} with a gain map`);
  return result.bytes;
}

/** A session's gain map. */
export async function encodedGainMap(assembly: PictureAssembly, file: Extract<AssembledFile, { kind: 'gain-map' }>): Promise<EncodedGainMap> {
  const result = await assembly.encode(file);
  if (result.kind !== 'gain-map') throw new Error('The encoder answered a gain map with a file');
  return result.map;
}
