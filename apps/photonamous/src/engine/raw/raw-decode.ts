/**
 * Parallel decode of a RAW file of any format, through the engine's RAW
 * interface. One worker runs the whole-frame stage (`rawPrepare`: parse,
 * decompress, describe); then the plane is cut into row bands, planned by
 * the format (`rawPlanBands`), that every worker renders concurrently.
 * Bands carry enough overlapping context rows that stitching them is
 * exact, which the engine's tests prove for every format.
 *
 * Workers are spawned per decode and terminated afterwards, which also
 * hands their never-shrinking WASM memory back to the browser. Aborting
 * terminates them at once.
 */

import { rawPlanBands, rawPlanScaledBands, rawPlanWindowBands } from '@lopsy/engine-pkg/lopsy_wasm';
import { wasmUrlFor } from '../engine-files';
import { rendererName } from '../wasm';
import { RAW_BANDS_PER_WORKER, rawWorkerCount } from './raw-decode-plan';
import { parseRawDescription, type RawDescription } from './raw-format';
import type { RawBandPixels, RawWorkerRequest, RawWorkerResponse } from './raw-worker-protocol';

/** A width and height in pixels. */
export interface FrameSize {
  readonly width: number;
  readonly height: number;
}

export interface RawDecodeProgress {
  readonly stage: 'preparing' | 'rendering';
  /** Bands delivered so far, of `bandCount`. */
  readonly bandsDone: number;
  readonly bandCount: number;
}

export class DecodeAbortedError extends Error {
  constructor() {
    super('The decode was cancelled');
    this.name = 'DecodeAbortedError';
  }
}

/**
 * `rawPrepare` refused the file: its message is the engine's sentence, and
 * `code` the engine's `RawError` code where it gave one (review 9.8).
 */
export class RawPrepareError extends Error {
  readonly code: string | null;
  constructor(message: string, code: string | null = null) {
    super(message);
    this.name = 'RawPrepareError';
    this.code = code;
  }

  /**
   * Whether the engine says the file opens through the baked decode
   * instead (`RawError::UseBaked`): the only refusal the page retries in
   * its own engine (review 3.3). Without a code (an engine from before
   * 9.8), the sentence that said so then.
   */
  get isUseBaked(): boolean {
    if (this.code !== null) return this.code.replace(/[-_\s]/g, '').toLowerCase() === 'usebaked';
    return this.message.startsWith('DNG cannot open as RAW');
  }
}

/**
 * A RAW worker that failed rather than refused: it could not start, ran
 * out of memory, or its module trapped. The load fails; the file is never
 * tried again in the page's own engine, where a trap would end the
 * session (review 3.3).
 */
export class RawWorkerFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RawWorkerFailedError';
  }
}

/** The engine's baked decode (`decodeAndUploadRawBaked`) refused the file: its message is the engine's sentence. */
export class RawRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RawRefusedError';
  }
}

interface CompiledEngine {
  readonly module: WebAssembly.Module;
  readonly renderer: 'webgl' | 'wgpu';
}

let modulePromise: Promise<CompiledEngine> | null = null;
let moduleRenderer: 'webgl' | 'wgpu' = 'webgl';

/**
 * Compiles the engine module once; workers instantiate it without
 * recompiling. It is the build the page runs (the page's engine has
 * started by the time a RAW file is decoded), so the browser fetches one
 * wasm, not both. The workers call only its pure decode functions, which
 * are the same on either build.
 */
export function compileWasmModule(): Promise<CompiledEngine> {
  const renderer = rendererName();
  if (modulePromise && moduleRenderer !== renderer) modulePromise = null;
  if (!modulePromise) {
    moduleRenderer = renderer;
    const wasmUrl = wasmUrlFor(renderer);
    modulePromise = WebAssembly.compileStreaming(fetch(wasmUrl))
      .catch(() =>
        fetch(wasmUrl)
          .then((r) => r.arrayBuffer())
          .then((b) => WebAssembly.compile(b)),
      )
      .then((module) => ({ module, renderer }))
      .catch((err: unknown) => {
        modulePromise = null;
        throw err;
      });
  }
  return modulePromise;
}

/** A request without its id, which `RawWorker.request` gives it. */
type RawCall = RawWorkerRequest extends infer R ? (R extends { kind: 'init' } ? never : Omit<R, 'id'>) : never;

interface Waiting {
  readonly resolve: (response: RawWorkerResponse) => void;
  readonly reject: (err: unknown) => void;
}

/**
 * One RAW decode worker, its replies routed by request id (review 1.15):
 * any number of requests may be under way, an abandoned one's reply is
 * dropped, and a worker that fails (an error event, an unreadable message,
 * a trapped module) is ended and fails everything it was asked (3.3).
 */
class RawWorker {
  private readonly worker: Worker;
  private nextId = 1;
  private readonly waiting = new Map<number, Waiting>();
  private failure: Error | null = null;

  constructor({ module, renderer }: CompiledEngine) {
    this.worker = new Worker(new URL('./raw-worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<RawWorkerResponse>) => this.receive(e.data);
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.fail(new RawWorkerFailedError(e.message || 'A RAW decode worker failed'));
    };
    this.worker.onmessageerror = () => this.fail(new RawWorkerFailedError('A RAW decode worker’s message could not be read'));
    const init: RawWorkerRequest = { kind: 'init', module, renderer };
    this.worker.postMessage(init);
  }

  /** Sends `req`; resolves with its reply, rejects with the engine's refusal, the worker's failure or an abort. */
  request(req: RawCall, transfer: Transferable[], signal: AbortSignal | undefined): Promise<RawWorkerResponse> {
    if (this.failure) return Promise.reject(this.failure);
    if (signal?.aborted) return Promise.reject(new DecodeAbortedError());
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        // The reply, when it comes, finds no one waiting and is dropped.
        this.waiting.delete(id);
        reject(new DecodeAbortedError());
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const done = () => signal?.removeEventListener('abort', onAbort);
      this.waiting.set(id, {
        resolve: (response) => {
          done();
          resolve(response);
        },
        reject: (err) => {
          done();
          reject(err);
        },
      });
      this.worker.postMessage({ ...req, id } as RawWorkerRequest, transfer);
    });
  }

  private receive(response: RawWorkerResponse): void {
    const id = response.id;
    if (id === null || (response.kind === 'error' && response.trapped)) {
      // The worker could not start, or its module trapped (it has closed itself): nothing more is asked of it.
      const err = new RawWorkerFailedError(response.kind === 'error' ? response.message : 'A RAW decode worker failed');
      if (id !== null) this.take(id)?.reject(err);
      this.fail(err);
      return;
    }
    const waiting = this.take(id);
    if (!waiting) return;
    if (response.kind === 'error') waiting.reject(new RawEngineError(response.message, response.code));
    else waiting.resolve(response);
  }

  private take(id: number): Waiting | undefined {
    const waiting = this.waiting.get(id);
    this.waiting.delete(id);
    return waiting;
  }

  private fail(err: Error): void {
    if (this.failure) return;
    this.failure = err;
    this.worker.terminate();
    for (const waiting of this.waiting.values()) waiting.reject(err);
    this.waiting.clear();
  }

  /** Ends the worker; what it was asked and has not answered fails with an abort. */
  terminate(): void {
    this.fail(new DecodeAbortedError());
  }
}

/** The engine refused a request in a worker (its sentence, and its code where it gave one). */
class RawEngineError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
  ) {
    super(message);
    this.name = 'RawEngineError';
  }
}

function spawnWorkers(compiled: CompiledEngine, count: number): RawWorker[] {
  return Array.from({ length: Math.max(0, count) }, () => new RawWorker(compiled));
}

/** The frame prepared by `worker`: a refusal as `RawPrepareError`, a failed worker or an abort as it is. */
async function prepareIn(worker: RawWorker, data: Uint8Array, binnedLongEdge: number | null, signal: AbortSignal | undefined): Promise<Extract<RawWorkerResponse, { kind: 'prepared' }>> {
  let prepared: RawWorkerResponse;
  try {
    prepared = await worker.request({ kind: 'prepare', data, binnedLongEdge }, [], signal);
  } catch (err) {
    if (err instanceof RawEngineError) throw new RawPrepareError(err.message, err.code);
    throw err;
  }
  if (prepared.kind !== 'prepared') throw new Error(`RAW worker sent ${prepared.kind} instead of the prepared frame`);
  return prepared;
}

/** One band's render in `worker`. */
async function renderBand(worker: RawWorker, req: Extract<RawCall, { kind: 'band' }>, signal: AbortSignal | undefined): Promise<RawBandPixels> {
  const res = await worker.request(req, [req.src.buffer], signal);
  if (res.kind !== 'band') throw new Error(`RAW worker sent ${res.kind} for band ${req.index}`);
  return res;
}

interface PreparedPlane {
  readonly format: string;
  readonly description: RawDescription;
  readonly paramsJson: string;
  readonly plane: Float32Array;
}

/**
 * The frame reduced to `frame`, which is smaller than its own size: bands
 * of destination rows (or columns), each rendering the plane rows it reads
 * and reducing them by area in the worker (`rawPlanScaledBands`,
 * `rawRenderScaledBand`), so the frame is never whole at its own size.
 */
async function renderScaledBands(
  workers: RawWorker[],
  prepared: PreparedPlane,
  linear: boolean,
  frame: FrameSize,
  onBand: (band: RawBandPixels, done: number, count: number) => void,
  signal: AbortSignal | undefined,
): Promise<void> {
  const { format, description, paramsJson, plane } = prepared;
  const plan = rawPlanScaledBands(format, paramsJson, frame.width, frame.height, workers.length * RAW_BANDS_PER_WORKER);
  const bandCount = plan.length / 6;
  const rowLength = description.planeWidth * description.samplesPerPixel;
  let next = 0;
  let done = 0;

  const drain = async (worker: RawWorker): Promise<void> => {
    while (next < bandCount) {
      const index = next++;
      const [y0 = 0, y1 = 0, srcY0 = 0, srcY1 = 0, d0 = 0, d1 = 0] = plan.subarray(index * 6, index * 6 + 6);
      const src = plane.slice(srcY0 * rowLength, srcY1 * rowLength);
      const scaled = { dstWidth: frame.width, dstHeight: frame.height, d0, d1 };
      const res = await renderBand(worker, { kind: 'band', index, format, src, paramsJson, y0, y1, srcY0, srcY1, linear, scaled }, signal);
      done++;
      onBand(res, done, bandCount);
    }
  };

  await Promise.all(workers.map(drain));
}

async function renderBands(
  workers: RawWorker[],
  prepared: PreparedPlane,
  linear: boolean,
  onBand: (band: RawBandPixels, done: number, count: number) => void,
  signal: AbortSignal | undefined,
): Promise<void> {
  const { format, description, paramsJson, plane } = prepared;
  const plan = rawPlanBands(format, paramsJson, workers.length * RAW_BANDS_PER_WORKER);
  const bandCount = plan.length / 4;
  // A plane row holds every sample of each pixel: one for a mosaic, three for linear RGB.
  const rowLength = description.planeWidth * description.samplesPerPixel;
  let next = 0;
  let done = 0;

  const drain = async (worker: RawWorker): Promise<void> => {
    while (next < bandCount) {
      const index = next++;
      const [y0 = 0, y1 = 0, srcY0 = 0, srcY1 = 0] = plan.subarray(index * 4, index * 4 + 4);
      const src = plane.slice(srcY0 * rowLength, srcY1 * rowLength);
      const res = await renderBand(worker, { kind: 'band', index, format, src, paramsJson, y0, y1, srcY0, srcY1, linear, scaled: null }, signal);
      done++;
      onBand(res, done, bandCount);
    }
  };

  await Promise.all(workers.map(drain));
}

export interface RawPrepared {
  /** The format's own render parameters, as the engine wrote them. */
  readonly paramsJson: string;
  readonly binned: RawBandPixels | null;
  readonly autoWbRatio: [number, number, number] | null;
}

export interface RawDecodeOptions {
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: RawDecodeProgress) => void;
  /** Linear camera RGB for the develop stage rather than the finished look. */
  readonly linear?: boolean;
  /** With `linear`: also bin the whole frame to at least this long edge for a first view. */
  readonly binnedLongEdge?: number;
  /** Once the frame is prepared, before any band: its description, the binned first view (if asked for) and Auto's answer. */
  readonly onPrepared?: (description: RawDescription, prepared: RawPrepared) => void;
  /** False stops after the prepared frame (and its binned view): no full-size bands. */
  readonly renderBands?: boolean;
  /**
   * The size to render the frame at, once its description is known; the
   * frame's own size when omitted or when it answers that. A smaller size
   * renders the frame reduced by area, band by band.
   */
  readonly frameSize?: (description: RawDescription) => FrameSize;
}

/**
 * Decodes a RAW file across a pool of workers. `onBand` receives each
 * finished band (already oriented, positioned in the frame, whose size is
 * `frame`) as soon as it is ready, in no particular order. Resolves with
 * the file's description once every band has been delivered. Without
 * `linear` the bands are the format's finished look, which only a format
 * whose description has `finishedBands` renders.
 */
export async function decodeRawInWorkers(
  data: Uint8Array,
  onBand: (description: RawDescription, band: RawBandPixels, frame: FrameSize) => void,
  options: RawDecodeOptions = {},
): Promise<RawDescription> {
  const { signal, onProgress, onPrepared } = options;
  const linear = options.linear === true;
  const compiled = await compileWasmModule();
  if (signal?.aborted) throw new DecodeAbortedError();
  // One worker prepares; the rest start beside it, ready for the bands, unless none are asked for (a first view alone).
  const first = new RawWorker(compiled);
  const count = options.renderBands === false ? 1 : rawWorkerCount(navigator.hardwareConcurrency);
  const workers: RawWorker[] = [first, ...spawnWorkers(compiled, count - 1)];
  try {
    onProgress?.({ stage: 'preparing', bandsDone: 0, bandCount: 0 });
    const binnedLongEdge = linear && options.binnedLongEdge ? options.binnedLongEdge : null;
    const prepared = await prepareIn(first, data, binnedLongEdge, signal);
    const description = parseRawDescription(prepared.describeJson);
    onPrepared?.(description, { paramsJson: prepared.paramsJson, binned: prepared.binned, autoWbRatio: prepared.autoWbRatio });
    if (options.renderBands === false) return description;
    if (!linear && !description.finishedBands) throw new Error(`${prepared.format.toUpperCase()} has no finished look in bands`);
    const own: FrameSize = { width: description.width, height: description.height };
    const frame = options.frameSize ? options.frameSize(description) : own;
    const preparedPlane = { format: prepared.format, description, paramsJson: prepared.paramsJson, plane: prepared.plane };
    if (frame.width !== own.width || frame.height !== own.height) {
      await renderScaledBands(
        workers,
        preparedPlane,
        linear,
        frame,
        (band, done, count) => {
          onBand(description, band, frame);
          onProgress?.({ stage: 'rendering', bandsDone: done, bandCount: count });
        },
        signal,
      );
      return description;
    }
    await renderBands(
      workers,
      { format: prepared.format, description, paramsJson: prepared.paramsJson, plane: prepared.plane },
      linear,
      (band, done, count) => {
        onBand(description, band, own);
        onProgress?.({ stage: 'rendering', bandsDone: done, bandCount: count });
      },
      signal,
    );
    return description;
  } finally {
    for (const worker of workers) worker.terminate();
  }
}

/** A rectangle of the oriented frame, in its own pixels. */
export interface FrameWindow {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * A RAW file prepared once and kept, with its workers, so windows of its
 * frame can be rendered at the frame's own size one after another: the
 * tiles of an export larger than the GPU's textures (tile-plan.ts). The
 * plane stays on this thread between windows; each band is cut from it and
 * handed to a worker, as `decodeRawInWorkers` does.
 */
export interface RawFrame {
  readonly description: RawDescription;
  /**
   * Renders the bands that cover `window` (`rawPlanWindowBands`) and hands
   * each to `onBand` as it is ready, oriented and placed in the frame:
   * whole rows, or whole columns for a frame turned a quarter, of which
   * only the part inside `window` belongs to it. Linear camera RGB.
   * `onProgress` hears the bands delivered so far, of how many, after each.
   */
  renderWindow(
    window: FrameWindow,
    onBand: (band: RawBandPixels) => void,
    signal?: AbortSignal,
    onProgress?: (bandsDone: number, bandCount: number) => void,
  ): Promise<void>;
  /** Ends the workers and lets go of the plane. */
  close(): void;
}

/** Prepares `data` for `RawFrame.renderWindow`. Rejects with `RawPrepareError` when the RAW interface refuses the file. */
export async function openRawFrame(data: Uint8Array, signal?: AbortSignal): Promise<RawFrame> {
  const compiled = await compileWasmModule();
  if (signal?.aborted) throw new DecodeAbortedError();
  let workers: RawWorker[] = spawnWorkers(compiled, rawWorkerCount(navigator.hardwareConcurrency));
  const close = () => {
    for (const worker of workers) worker.terminate();
    workers = [];
  };
  try {
    const [first] = workers;
    if (!first) throw new Error('No RAW decode workers');
    const prepared = await prepareIn(first, data, null, signal);
    const description = parseRawDescription(prepared.describeJson);
    const { format, paramsJson, plane } = prepared;
    const rowLength = description.planeWidth * description.samplesPerPixel;
    const renderOne: RawFrame['renderWindow'] = async (window, onBand, windowSignal, onProgress) => {
      if (workers.length === 0) throw new Error('The RAW frame was closed');
      if (windowSignal?.aborted) throw new DecodeAbortedError();
      const plan = rawPlanWindowBands(format, paramsJson, window.x, window.y, window.width, window.height, workers.length * RAW_BANDS_PER_WORKER);
      const bandCount = plan.length / 4;
      let next = 0;
      let done = 0;
      const drain = async (worker: RawWorker): Promise<void> => {
        while (next < bandCount) {
          const index = next++;
          const [y0 = 0, y1 = 0, srcY0 = 0, srcY1 = 0] = plan.subarray(index * 4, index * 4 + 4);
          const src = plane.slice(srcY0 * rowLength, srcY1 * rowLength);
          const res = await renderBand(worker, { kind: 'band', index, format, src, paramsJson, y0, y1, srcY0, srcY1, linear: true, scaled: null }, windowSignal);
          onBand(res);
          done += 1;
          onProgress?.(done, bandCount);
        }
      };
      await Promise.all(workers.map(drain));
    };
    // One window at a time (review 1.15): a pan that settles while a tile renders waits for it, or for its abort.
    let queue: Promise<unknown> = Promise.resolve();
    const renderWindow: RawFrame['renderWindow'] = (window, onBand, windowSignal, onProgress) => {
      const run = () => renderOne(window, onBand, windowSignal, onProgress);
      const out = queue.then(run, run);
      queue = out.catch(() => undefined);
      return out;
    };
    return { description, renderWindow, close };
  } catch (err) {
    close();
    throw err;
  }
}
