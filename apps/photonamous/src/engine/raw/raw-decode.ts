/**
 * Parallel decode of a RAW file of any format, through the engine's RAW
 * interface. One worker runs the whole-frame stage (`rawPrepare`: parse,
 * decompress, describe); then the plane is cut into row bands, planned by
 * the format (`rawPlanBands`), that every worker renders concurrently.
 * Bands carry enough overlapping context rows that stitching them is
 * exact, which the engine's tests prove for every format.
 *
 * A prepared file is kept (`PreparedRaw`, review 6.5) for whatever renders
 * of it follow; its band workers start when bands are first asked for and
 * are ended when it goes idle, which hands their never-shrinking WASM
 * memory back to the browser. An abort stops a render's bands; a worker
 * that fails is ended and replaced (review 3.3). Bands come as half floats
 * where the page's textures are float (`halves`, review 6.11), and a
 * tile's bands only as the part inside its window (review 6.10).
 *
 * The whole-picture decodes the page would otherwise run on its own thread
 * run in a worker of their own, ended once it has answered (review 6.12):
 * the baked decode of a RAW file (`decodeBakedOffPage`) and a PNG at its
 * own depth (`decodePngOffPage`).
 */

import { rawPlanBands, rawPlanScaledBands, rawPlanWindowBands } from '@lopsy/engine-web/pkg/lopsy_wasm';
import { wasmUrlFor } from '../engine-files';
import { rendererName } from '../wasm';
import { isMobileNow } from '../../app/mobile';
import { rawBandCount, rawWorkerCount, type RawPoolDevice } from './raw-decode-plan';
import { parseRawDescription, type RawDescription } from './raw-format';
import type { DecodedPixels, RawBandPixels, RawWindow, RawWorkerRequest, RawWorkerResponse } from './raw-worker-protocol';

export type { DecodedPixels, RawBandPixels, RawPixels } from './raw-worker-protocol';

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

/** The engine's baked decode (`decodeRawBaked`, run by `decodeBakedOffPage`) refused the file: its message is the engine's sentence. */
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

  /** Whether the worker failed or was ended: it is asked nothing more. */
  get isFailed(): boolean {
    return this.failure !== null;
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

/** What the pool is sized by besides the cores (review 6.10): the device's memory, where the browser says, and a phone-sized window. */
function poolDevice(): RawPoolDevice {
  const memory = (navigator as Navigator & { readonly deviceMemory?: number }).deviceMemory;
  return { deviceMemory: memory, isSmallWindow: isMobileNow() };
}

function spawnWorkers(compiled: CompiledEngine, count: number): RawWorker[] {
  return Array.from({ length: Math.max(0, count) }, () => new RawWorker(compiled));
}

/** The frame prepared by `worker`: a refusal as `RawPrepareError`, a failed worker or an abort as it is. */
async function prepareIn(
  worker: RawWorker,
  data: Uint8Array,
  binnedLongEdge: number | null,
  halves: boolean,
  signal: AbortSignal | undefined,
): Promise<Extract<RawWorkerResponse, { kind: 'prepared' }>> {
  let prepared: RawWorkerResponse;
  try {
    prepared = await worker.request({ kind: 'prepare', data, binnedLongEdge, halves }, [], signal);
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
  /** Bands as half floats rather than floats. */
  readonly halves: boolean;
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
  const { format, description, paramsJson, plane, halves } = prepared;
  const plan = rawPlanScaledBands(format, paramsJson, frame.width, frame.height, rawBandCount(workers.length, poolDevice()));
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
      const res = await renderBand(worker, { kind: 'band', index, format, src, paramsJson, y0, y1, srcY0, srcY1, linear, scaled, window: null, halves }, signal);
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
  const { format, description, paramsJson, plane, halves } = prepared;
  const plan = rawPlanBands(format, paramsJson, rawBandCount(workers.length, poolDevice()));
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
      const res = await renderBand(worker, { kind: 'band', index, format, src, paramsJson, y0, y1, srcY0, srcY1, linear, scaled: null, window: null, halves }, signal);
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

/** A rectangle of the oriented frame, in its own pixels. */
export type FrameWindow = RawWindow;

/**
 * A RAW file prepared once (`prepareRaw`) and kept (review 6.5): its plane
 * on this thread, and workers that render bands of it, started when bands
 * are first asked for and ended by `idle`. The Edit view's working image,
 * its full size and its detail tiles, and an export engine's tiles, all
 * render from one prepare. Renders run one at a time, in the order asked
 * (review 1.15). Each band is cut from the plane and handed to a worker.
 */
export interface PreparedRaw {
  readonly format: string;
  readonly description: RawDescription;
  /** The format's own render parameters, as the engine wrote them. */
  readonly paramsJson: string;
  /**
   * Renders the whole frame at `frame` (its own size, or smaller: reduced
   * by area, band by band in the workers, `rawPlanScaledBands`) and hands
   * each band to `onBand` as it is ready, oriented and placed in the frame,
   * in no particular order. Without `linear` the bands are the format's
   * finished look, which only a format whose description has
   * `finishedBands` renders.
   */
  renderFrame(
    frame: FrameSize,
    linear: boolean,
    onBand: (band: RawBandPixels) => void,
    signal?: AbortSignal,
    onProgress?: (bandsDone: number, bandCount: number) => void,
  ): Promise<void>;
  /**
   * Renders the bands that cover `window` (`rawPlanWindowBands`) and hands
   * each to `onBand` as it is ready: the part of the band inside `window`
   * (the worker renders whole rows, or whole columns for a frame turned a
   * quarter, and sends only that part, review 6.10), placed in the frame.
   * A band with nothing inside `window` is not handed on. Linear camera
   * RGB. `onProgress` hears the bands done so far, of how many, after each.
   */
  renderWindow(
    window: FrameWindow,
    onBand: (band: RawBandPixels) => void,
    signal?: AbortSignal,
    onProgress?: (bandsDone: number, bandCount: number) => void,
  ): Promise<void>;
  /** Ends the workers (their WASM memory goes back to the browser); the plane stays, and the next render starts others. */
  idle(): void;
  /** Ends the workers and lets go of the plane: every later render rejects. */
  close(): void;
  readonly isClosed: boolean;
  /** Whether a render is asked for and not yet settled: an owner's idle timer waits for it. */
  readonly isBusy: boolean;
}

export interface PrepareRawOptions {
  readonly signal?: AbortSignal;
  /** Also bin the whole frame to linear camera RGB with at least this long edge, for a first view. */
  readonly binnedLongEdge?: number | null;
  /**
   * Every band (and the binned view) as half floats, which a float texture
   * stores as they are (review 6.11): for a page whose textures are float.
   * Floats otherwise.
   */
  readonly halves?: boolean;
}

/**
 * Prepares `data` in one worker (`rawPrepare`): the kept frame, and what the
 * prepare gave once (`first`: the binned view if asked for, and Auto white
 * balance's answer from it). Rejects with `RawPrepareError` when the engine
 * refuses the file, `RawWorkerFailedError` when the worker fails.
 */
export async function prepareRaw(data: Uint8Array, options: PrepareRawOptions = {}): Promise<{ raw: PreparedRaw; first: RawPrepared }> {
  const { signal } = options;
  const halves = options.halves === true;
  const compiled = await compileWasmModule();
  if (signal?.aborted) throw new DecodeAbortedError();
  const preparer = new RawWorker(compiled);
  let prepared: Extract<RawWorkerResponse, { kind: 'prepared' }>;
  try {
    prepared = await prepareIn(preparer, data, options.binnedLongEdge ?? null, halves, signal);
  } catch (err) {
    preparer.terminate();
    throw err;
  }
  const description = parseRawDescription(prepared.describeJson);
  const { format, paramsJson } = prepared;
  const rowLength = description.planeWidth * description.samplesPerPixel;
  // Let go of on close: the plane is the frame's whole camera data (160 MB at 40 MP).
  let plane: Float32Array | null = prepared.plane;
  // The worker that prepared is warm: it renders bands too, and the rest start when bands are first asked for.
  let workers: RawWorker[] = [preparer];
  let isClosed = false;

  const planeOf = (): PreparedPlane => {
    if (!plane) throw new Error('The RAW frame was closed');
    return { format, description, paramsJson, plane, halves };
  };

  const pool = (): RawWorker[] => {
    if (isClosed) throw new Error('The RAW frame was closed');
    workers = workers.filter((worker) => !worker.isFailed);
    const missing = rawWorkerCount(navigator.hardwareConcurrency, poolDevice()) - workers.length;
    if (missing > 0) workers.push(...spawnWorkers(compiled, missing));
    return workers;
  };

  // One render at a time (review 1.15): a pan that settles while a tile renders waits for it, or for its abort.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = (work: () => Promise<void>): Promise<void> => {
    const out = queue.then(work, work);
    queue = out.catch(() => undefined);
    return out;
  };
  // Renders asked for and not yet settled: the owner does not drop the frame under them (`isBusy`).
  let renders = 0;
  const rendering = (work: () => Promise<void>): Promise<void> => {
    renders += 1;
    const out = inTurn(work);
    void out.then(
      () => (renders -= 1),
      () => (renders -= 1),
    );
    return out;
  };

  const raw: PreparedRaw = {
    format,
    description,
    paramsJson,
    get isClosed() {
      return isClosed;
    },
    get isBusy() {
      return renders > 0;
    },
    renderFrame: (frame, linear, onBand, frameSignal, onProgress) =>
      rendering(async () => {
        if (frameSignal?.aborted) throw new DecodeAbortedError();
        if (!linear && !description.finishedBands) throw new Error(`${format.toUpperCase()} has no finished look in bands`);
        const isOwn = frame.width === description.width && frame.height === description.height;
        const report = (band: RawBandPixels, done: number, count: number) => {
          onBand(band);
          onProgress?.(done, count);
        };
        if (isOwn) await renderBands(pool(), planeOf(), linear, report, frameSignal);
        else await renderScaledBands(pool(), planeOf(), linear, frame, report, frameSignal);
      }),
    renderWindow: (window, onBand, windowSignal, onProgress) =>
      rendering(async () => {
        if (windowSignal?.aborted) throw new DecodeAbortedError();
        const { plane: frame } = planeOf();
        const running = pool();
        const plan = rawPlanWindowBands(format, paramsJson, window.x, window.y, window.width, window.height, rawBandCount(running.length, poolDevice()));
        const bandCount = plan.length / 4;
        let next = 0;
        let done = 0;
        const drain = async (worker: RawWorker): Promise<void> => {
          while (next < bandCount) {
            const index = next++;
            const [y0 = 0, y1 = 0, srcY0 = 0, srcY1 = 0] = plan.subarray(index * 4, index * 4 + 4);
            const src = frame.slice(srcY0 * rowLength, srcY1 * rowLength);
            const res = await renderBand(
              worker,
              { kind: 'band', index, format, src, paramsJson, y0, y1, srcY0, srcY1, linear: true, scaled: null, window, halves },
              windowSignal,
            );
            if (res.width > 0 && res.height > 0) onBand(res);
            done += 1;
            onProgress?.(done, bandCount);
          }
        };
        await Promise.all(running.map(drain));
      }),
    // After the renders already asked for: a render asked for later starts new workers.
    idle: () => {
      void inTurn(async () => {
        for (const worker of workers) worker.terminate();
        workers = [];
      });
    },
    // At once: what is under way rejects.
    close: () => {
      isClosed = true;
      plane = null;
      for (const worker of workers) worker.terminate();
      workers = [];
    },
  };
  return { raw, first: { paramsJson, binned: prepared.binned, autoWbRatio: prepared.autoWbRatio } };
}

/**
 * `call` in a worker of its own, ended once it has answered: its WASM
 * memory, which grows to the whole decoded picture and never shrinks,
 * goes back to the browser with it. `data` is handed over, not copied.
 */
async function decodeInWorker(call: Extract<RawCall, { kind: 'baked' | 'png' }>, signal: AbortSignal | undefined): Promise<DecodedPixels | null> {
  const compiled = await compileWasmModule();
  if (signal?.aborted) throw new DecodeAbortedError();
  const worker = new RawWorker(compiled);
  try {
    const res = await worker.request(call, [call.data.buffer], signal);
    if (res.kind !== 'picture') throw new Error(`The decode worker sent ${res.kind} instead of the picture`);
    return res.picture;
  } finally {
    worker.terminate();
  }
}

export interface OffPageDecodeOptions {
  /** As half floats, for a page whose textures are float (review 6.11); floats otherwise. */
  readonly halves: boolean;
  readonly signal?: AbortSignal;
}

/**
 * A RAW file as the finished picture the engine's baked decode makes of it
 * (`decodeRawBaked`), in a worker (review 6.12), reduced to `maxSide` on a
 * side when larger. Rejects with `RawRefusedError` (the engine's sentence)
 * when the engine refuses it, `RawWorkerFailedError` when the worker fails
 * or its module traps: the page's own engine is never at risk.
 */
export async function decodeBakedOffPage(data: Uint8Array, maxSide: number, options: OffPageDecodeOptions): Promise<DecodedPixels> {
  let picture: DecodedPixels | null;
  try {
    picture = await decodeInWorker({ kind: 'baked', data, maxSide, halves: options.halves }, options.signal);
  } catch (err) {
    if (err instanceof RawEngineError) throw new RawRefusedError(err.message);
    throw err;
  }
  if (!picture || !picture.metaJson) throw new Error('The decode worker sent no picture for the RAW file');
  return picture;
}

/**
 * A PNG at its own size and depth (16 bits stay 16 bits;
 * `decodePngPicture`), in a worker (review 6.12); null when the engine's
 * decoder cannot read it (the browser's decode then can).
 */
export async function decodePngOffPage(data: Uint8Array, options: OffPageDecodeOptions): Promise<DecodedPixels | null> {
  try {
    return await decodeInWorker({ kind: 'png', data, halves: options.halves }, options.signal);
  } catch (err) {
    // A PNG the decoder failed on rather than refused: the browser's decode reads it.
    if (err instanceof RawEngineError) return null;
    throw err;
  }
}
