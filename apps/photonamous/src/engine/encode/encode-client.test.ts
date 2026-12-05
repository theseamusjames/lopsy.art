import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEncodeClient, encodedFile, encodedGainMap, type EncodeClient, type EncodeClientOptions, type EncodeTransport } from './encode-client';
import type { Pictures } from './encode-jobs';
import { PICTURE_16, PICTURE_8, PICTURE_HDR, type AssembledFile, type EncodeWorkerRequest, type EncodeWorkerResponse, type PictureSpec } from './encode-worker-protocol';

class TestAbortError extends Error {}

type Startup = 'ready' | 'error' | 'crash' | 'throw' | 'silent';
type Session = Exclude<EncodeWorkerRequest, { kind: 'init' }>;

interface FakeWorker extends EncodeTransport {
  readonly posted: { message: EncodeWorkerRequest; transfer: Transferable[] }[];
  isTerminated: boolean;
  /** The session messages posted. */
  sent(): Session[];
  /** The kinds of the session messages posted, in order. */
  kinds(): string[];
  /** The last `encode` posted. */
  lastEncode(): Extract<Session, { kind: 'encode' }>;
  reply(message: EncodeWorkerResponse): void;
  fail(message: string): void;
}

/** Workers that answer their start a task after they are made, as `startup` says, every `begin` at once, and encodes when the test says. */
function fakeWorkers(startup: Startup = 'ready') {
  const workers: FakeWorker[] = [];
  const spawn = (): EncodeTransport => {
    if (startup === 'throw') throw new Error('Workers are not allowed here');
    const worker: FakeWorker = {
      posted: [],
      isTerminated: false,
      onmessage: null,
      onerror: null,
      postMessage(message, transfer) {
        if (this.isTerminated) throw new Error('posted to a terminated worker');
        this.posted.push({ message, transfer });
        if (message.kind === 'begin') queueMicrotask(() => this.reply({ kind: 'begun', id: message.id }));
      },
      terminate() {
        this.isTerminated = true;
      },
      sent() {
        return this.posted.flatMap(({ message }) => (message.kind === 'init' ? [] : [message]));
      },
      kinds() {
        return this.sent().map((message) => message.kind);
      },
      lastEncode() {
        const found = this.sent().filter((message) => message.kind === 'encode').at(-1);
        if (found?.kind !== 'encode') throw new Error('no encode was posted');
        return found;
      },
      reply(message) {
        this.onmessage?.(message);
      },
      fail(message) {
        this.onerror?.(message);
      },
    };
    workers.push(worker);
    setTimeout(() => {
      if (startup === 'silent') return;
      if (startup === 'ready') worker.reply({ kind: 'ready' });
      else if (startup === 'error') worker.reply({ kind: 'error', id: null, message: 'The glue did not load' });
      else worker.fail('The worker script failed');
    }, 0);
    return worker;
  };
  return { workers, spawn };
}

/** The page's pictures: record what they were given, and answer an encode with its kind's length. */
function fakePage() {
  const sessions: { specs: readonly PictureSpec[]; writes: unknown[]; files: AssembledFile[]; isFreed: boolean }[] = [];
  const page = (specs: readonly PictureSpec[]): Pictures => {
    const session = { specs, writes: [] as unknown[], files: [] as AssembledFile[], isFreed: false };
    sessions.push(session);
    return {
      write: (picture, part) => session.writes.push({ picture, part }),
      encode(file) {
        session.files.push(file);
        session.isFreed = true;
        return file.kind === 'gain-map'
          ? { kind: 'gain-map', map: { jpeg: Uint8Array.of(9), metadata: new Float64Array(7), width: 1, height: 1 } }
          : { kind: 'file', bytes: Uint8Array.of(7, file.kind.length) };
      },
      free: () => {
        session.isFreed = true;
      },
    };
  };
  return { sessions, page };
}

function client(startup: Startup = 'ready', extra: Partial<EncodeClientOptions> = {}) {
  const fakes = fakeWorkers(startup);
  const page = fakePage();
  const encoded: string[] = [];
  const encoder = createEncodeClient({
    spawn: fakes.spawn,
    page: page.page,
    abortError: () => new TestAbortError('cancelled'),
    idleMs: 1000,
    onEncoded: (where, kind) => encoded.push(`${where} ${kind}`),
    ...extra,
  });
  return { encoder, ...fakes, page, encoded };
}

const SIXTEEN: PictureSpec = { kind: PICTURE_16, width: 4, height: 2 };

/** A 16-bit file of a 4 × 2 picture written in two strips: `file` 'tiff16' or 'png16'. */
async function export16(encoder: EncodeClient, file: 'tiff16' | 'png16' = 'tiff16', colorSpace = 0, signal?: AbortSignal, pixelSpace = colorSpace): Promise<Uint8Array> {
  const assembly = await encoder.assemble([SIXTEEN], signal);
  assembly.write(0, { x: 0, y: 0, width: 4, height: 1, pixels: new Uint16Array(16) });
  assembly.write(0, { x: 0, y: 1, width: 4, height: 1, pixels: new Uint16Array(16) });
  return encodedFile(assembly, { kind: file, picture: 0, colorSpace, pixelSpace });
}

/** Lets the fake workers start and the client's promises run. */
async function tick(): Promise<void> {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
  else await new Promise((resolve) => setTimeout(resolve, 5));
}

/** A promise's state now, without waiting for it. */
async function stateOf(promise: Promise<unknown>): Promise<'pending' | 'resolved' | 'rejected'> {
  const pending = {};
  try {
    return (await Promise.race([promise, Promise.resolve(pending)])) === pending ? 'pending' : 'resolved';
  } catch {
    return 'rejected';
  }
}

/** Answers `worker`'s last encode with a file of `bytes`. */
function answer(worker: FakeWorker | undefined, ...bytes: number[]): void {
  if (!worker) throw new Error('no worker');
  worker.reply({ kind: 'file', id: worker.lastEncode().id, bytes: Uint8Array.from(bytes) });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createEncodeClient', () => {
  it('begins the pictures, writes each part transferred, then asks for the file with the space its pixels are in', async () => {
    const { encoder, workers, encoded } = client();
    const assembly = await encoder.assemble([{ kind: PICTURE_HDR, width: 4, height: 2 }, { kind: PICTURE_8, width: 4, height: 2 }]);
    expect(assembly.where).toBe('worker');
    const [worker] = workers;
    const hdr = new Float32Array(32);
    const sdr = new Uint8Array(32);
    assembly.write(0, { x: 0, y: 0, width: 4, height: 2, pixels: hdr });
    assembly.write(1, { x: 0, y: 0, width: 4, height: 2, pixels: sdr });
    // Each part's pixels are transferred, and nothing else.
    expect(worker?.posted.slice(-2).map((p) => p.transfer)).toEqual([[hdr.buffer], [sdr.buffer]]);
    const map = encodedGainMap(assembly, { kind: 'gain-map', hdr: 0, sdr: 1, sdrSpace: 0, scale: 2, quality: 90 });
    await tick();
    expect(worker?.kinds()).toEqual(['begin', 'write', 'write', 'encode']);
    expect(worker?.sent()[0]).toMatchObject({ kind: 'begin', pictures: [{ kind: PICTURE_HDR, width: 4, height: 2 }, { kind: PICTURE_8, width: 4, height: 2 }] });
    const result = { jpeg: Uint8Array.of(3), metadata: Float64Array.of(1, 2, 3, 4, 5, 6, 7), width: 2, height: 1 };
    worker?.reply({ kind: 'gain-map', id: worker.lastEncode().id, map: result });
    expect(await map).toEqual(result);
    // sRGB pixels for a Display P3 file (an engine without the working space): the encoder converts.
    const tiff = export16(encoder, 'tiff16', 1, undefined, 0);
    await tick();
    expect(worker?.lastEncode().file).toEqual({ kind: 'tiff16', picture: 0, colorSpace: 1, pixelSpace: 0 });
    answer(worker, 1);
    expect(await tiff).toEqual(Uint8Array.of(1));
    expect(encoded).toEqual(['worker gain-map', 'worker tiff16']);
  });

  it('runs sessions one at a time, in the order they were asked for', async () => {
    const { encoder, workers, encoded } = client();
    const tiff = export16(encoder, 'tiff16', 1);
    const png = export16(encoder, 'png16', 2);
    await tick();
    expect(workers).toHaveLength(1);
    const [worker] = workers;
    expect(worker?.kinds()).toEqual(['begin', 'write', 'write', 'encode']);
    expect(worker?.lastEncode().file).toMatchObject({ kind: 'tiff16', colorSpace: 1 });
    answer(worker, 1);
    expect(await tiff).toEqual(Uint8Array.of(1));
    await tick();
    expect(worker?.kinds()).toEqual(['begin', 'write', 'write', 'encode', 'begin', 'write', 'write', 'encode']);
    expect(worker?.lastEncode().file).toMatchObject({ kind: 'png16', colorSpace: 2 });
    answer(worker, 2);
    expect(await png).toEqual(Uint8Array.of(2));
    expect(workers).toHaveLength(1);
    expect(encoded).toEqual(['worker tiff16', 'worker png16']);
  });

  it('starts the next session when one is closed without a file, and tells the worker to drop it', async () => {
    const { encoder, workers } = client();
    const first = await encoder.assemble([SIXTEEN]);
    const second = export16(encoder);
    await tick();
    const [worker] = workers;
    expect(worker?.kinds()).toEqual(['begin']);
    first.close();
    first.close();
    await tick();
    expect(worker?.kinds()).toEqual(['begin', 'drop', 'begin', 'write', 'write', 'encode']);
    expect(() => first.write(0, { x: 0, y: 0, width: 1, height: 1, pixels: new Uint16Array(4) })).toThrow();
    answer(worker, 2);
    expect(await second).toEqual(Uint8Array.of(2));
  });

  it('resolves a session only with its own answer', async () => {
    const { encoder, workers } = client();
    const tiff = export16(encoder);
    await tick();
    const [worker] = workers;
    const { id } = worker?.lastEncode() ?? { id: 0 };
    worker?.reply({ kind: 'file', id: id + 100, bytes: Uint8Array.of(9) });
    worker?.reply({ kind: 'ready' });
    expect(await stateOf(tiff)).toBe('pending');
    worker?.reply({ kind: 'file', id, bytes: Uint8Array.of(1) });
    expect(await tiff).toEqual(Uint8Array.of(1));
  });

  it('rejects with the engine’s message when an encode fails, and the worker takes the next session', async () => {
    const { encoder, workers } = client();
    const tiff = export16(encoder);
    await tick();
    const [worker] = workers;
    worker?.reply({ kind: 'error', id: worker.lastEncode().id, message: 'memory allocation failed' });
    await expect(tiff).rejects.toThrow('memory allocation failed');
    const png = export16(encoder, 'png16');
    await tick();
    expect(worker?.isTerminated).toBe(false);
    answer(worker, 2);
    expect(await png).toEqual(Uint8Array.of(2));
    expect(workers).toHaveLength(1);
  });

  it('rejects a session whose pictures could not be made', async () => {
    const { encoder, workers } = client();
    expect(await encoder.usable()).toBe(true);
    const [worker] = workers;
    if (!worker) throw new Error('no worker');
    worker.postMessage = function (message, transfer) {
      this.posted.push({ message, transfer });
      if (message.kind === 'begin') queueMicrotask(() => this.reply({ kind: 'error', id: message.id, message: 'There is not enough memory to assemble a 4×2 picture' }));
    };
    await expect(encoder.assemble([SIXTEEN])).rejects.toThrow('not enough memory');
    // The queue goes on.
    worker.postMessage = function (message, transfer) {
      this.posted.push({ message, transfer });
      if (message.kind === 'begin') queueMicrotask(() => this.reply({ kind: 'begun', id: message.id }));
    };
    const tiff = export16(encoder);
    await tick();
    answer(worker, 1);
    expect(await tiff).toEqual(Uint8Array.of(1));
  });

  it('ends a worker whose module trapped, and the next session starts another', async () => {
    const { encoder, workers } = client();
    const tiff = export16(encoder);
    await tick();
    const [worker] = workers;
    worker?.reply({ kind: 'error', id: worker.lastEncode().id, message: 'unreachable', trapped: true });
    await expect(tiff).rejects.toThrow('unreachable');
    expect(worker?.isTerminated).toBe(true);
    const png = export16(encoder, 'png16');
    await tick();
    expect(workers).toHaveLength(2);
    answer(workers[1], 2);
    expect(await png).toEqual(Uint8Array.of(2));
  });

  it('ends the worker, which holds the pictures, when a session is aborted, and the next starts another', async () => {
    const { encoder, workers } = client();
    const abort = new AbortController();
    const assembly = await encoder.assemble([SIXTEEN], abort.signal);
    assembly.write(0, { x: 0, y: 0, width: 4, height: 1, pixels: new Uint16Array(16) });
    abort.abort();
    expect(workers[0]?.isTerminated).toBe(true);
    expect(() => assembly.write(0, { x: 0, y: 1, width: 4, height: 1, pixels: new Uint16Array(16) })).toThrow(TestAbortError);
    await expect(assembly.encode({ kind: 'tiff16', picture: 0, colorSpace: 0, pixelSpace: 0 })).rejects.toBeInstanceOf(TestAbortError);
    // Aborted while it encodes, too.
    const encoding = new AbortController();
    const tiff = export16(encoder, 'tiff16', 0, encoding.signal);
    await tick();
    expect(workers).toHaveLength(2);
    encoding.abort();
    await expect(tiff).rejects.toBeInstanceOf(TestAbortError);
    expect(workers[1]?.isTerminated).toBe(true);
    const png = export16(encoder, 'png16');
    await tick();
    expect(workers).toHaveLength(3);
    answer(workers[2], 2);
    expect(await png).toEqual(Uint8Array.of(2));
  });

  it('rejects a session aborted while it waits its turn at once, and never sends it', async () => {
    const { encoder, workers } = client();
    const first = export16(encoder);
    const abort = new AbortController();
    const waiting = encoder.assemble([SIXTEEN], abort.signal);
    await tick();
    abort.abort();
    await expect(waiting).rejects.toBeInstanceOf(TestAbortError);
    const [worker] = workers;
    answer(worker, 1);
    expect(await first).toEqual(Uint8Array.of(1));
    await tick();
    expect(worker?.kinds().filter((kind) => kind === 'begin')).toHaveLength(1);
    expect(worker?.isTerminated).toBe(false);
    // Aborted before it was asked: never sent either.
    const done = new AbortController();
    done.abort();
    await expect(export16(encoder, 'tiff16', 0, done.signal)).rejects.toBeInstanceOf(TestAbortError);
    expect(worker?.kinds().filter((kind) => kind === 'begin')).toHaveLength(1);
  });

  it('ends an idle worker after the idle time, and a later session starts another', async () => {
    vi.useFakeTimers();
    const { encoder, workers } = client();
    const tiff = export16(encoder);
    await tick();
    const [worker] = workers;
    answer(worker, 1);
    await tiff;
    await vi.advanceTimersByTimeAsync(999);
    expect(worker?.isTerminated).toBe(false);
    // A session within the idle time reuses it, and the time starts again after it.
    const png = export16(encoder, 'png16');
    await tick();
    answer(worker, 2);
    await png;
    await vi.advanceTimersByTimeAsync(999);
    expect(worker?.isTerminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(worker?.isTerminated).toBe(true);
    const again = export16(encoder);
    await tick();
    expect(workers).toHaveLength(2);
    answer(workers[1], 3);
    expect(await again).toEqual(Uint8Array.of(3));
  });

  it('keeps a worker while a session is open, however long it takes', async () => {
    vi.useFakeTimers();
    const { encoder, workers } = client();
    const opening = encoder.assemble([SIXTEEN]);
    await tick();
    const assembly = await opening;
    await vi.advanceTimersByTimeAsync(5000);
    expect(workers[0]?.isTerminated).toBe(false);
    const tiff = encodedFile(assembly, { kind: 'tiff16', picture: 0, colorSpace: 0, pixelSpace: 0 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(workers[0]?.isTerminated).toBe(false);
    answer(workers[0], 1);
    expect(await tiff).toEqual(Uint8Array.of(1));
  });

  for (const startup of ['error', 'crash', 'throw'] as const) {
    it(`assembles on the page when the worker cannot start (${startup}), and never tries one again`, async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { encoder, workers, page, encoded } = client(startup);
      const assembly = await encoder.assemble([SIXTEEN]);
      expect(assembly.where).toBe('page');
      const pixels = new Uint16Array(32);
      assembly.write(0, { x: 0, y: 0, width: 4, height: 2, pixels });
      expect(await encodedFile(assembly, { kind: 'tiff16', picture: 0, colorSpace: 1, pixelSpace: 1 })).toEqual(Uint8Array.of(7, 'tiff16'.length));
      // Nothing was transferred: the page took the very part it was given.
      expect(page.sessions[0]?.writes).toEqual([{ picture: 0, part: { x: 0, y: 0, width: 4, height: 2, pixels } }]);
      expect(pixels.length).toBe(32);
      expect(workers.every((worker) => worker.isTerminated)).toBe(true);
      expect(await encoder.usable()).toBe(false);
      await export16(encoder, 'png16');
      expect(workers).toHaveLength(startup === 'throw' ? 0 : 1);
      expect(page.sessions.map((s) => s.files.map((f) => f.kind))).toEqual([['tiff16'], ['png16']]);
      expect(encoded).toEqual(['page tiff16', 'page png16']);
    });
  }

  it('frees a page session that is closed or aborted, and goes on to the next', async () => {
    const { encoder, page } = client('ready', { pageOnly: true });
    const closed = await encoder.assemble([SIXTEEN]);
    closed.close();
    expect(page.sessions[0]?.isFreed).toBe(true);
    const abort = new AbortController();
    const aborted = await encoder.assemble([SIXTEEN], abort.signal);
    abort.abort();
    expect(page.sessions[1]?.isFreed).toBe(true);
    await expect(aborted.encode({ kind: 'png16', picture: 0, colorSpace: 0, pixelSpace: 0 })).rejects.toBeInstanceOf(TestAbortError);
    expect(await export16(encoder)).toEqual(Uint8Array.of(7, 'tiff16'.length));
  });

  it('assembles on the page when a new worker never says it is ready, and never tries one again', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { encoder, workers, page } = client('silent', { startMs: 2000 });
    const tiff = export16(encoder, 'tiff16', 1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(await stateOf(tiff)).toBe('pending');
    expect(workers[0]?.isTerminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await tiff).toEqual(Uint8Array.of(7, 'tiff16'.length));
    // Nothing was sent to the worker while it waited.
    expect(workers[0]?.sent()).toEqual([]);
    expect(page.sessions).toHaveLength(1);
    expect(workers[0]?.isTerminated).toBe(true);
    expect(await encoder.usable()).toBe(false);
    expect(workers).toHaveLength(1);
  });

  it('never starts a worker when told to assemble on the page', async () => {
    const { encoder, workers, page } = client('ready', { pageOnly: true });
    expect(await encoder.usable()).toBe(false);
    expect(await export16(encoder)).toEqual(Uint8Array.of(7, 'tiff16'.length));
    expect(workers).toHaveLength(0);
    expect(page.sessions).toHaveLength(1);
  });

  it('says a started worker is usable, and starts only one', async () => {
    const { encoder, workers } = client();
    const [a, b] = await Promise.all([encoder.usable(), encoder.usable()]);
    expect([a, b]).toEqual([true, true]);
    expect(workers).toHaveLength(1);
  });

  it('rejects the session a worker fails during, and the queue goes on with a new worker', async () => {
    // On the fake clock: on the real one a loaded machine could start the
    // worker after `tick`, so `fail` landed during its start and the session
    // was assembled on the page instead of rejecting (once in CI, #1894).
    vi.useFakeTimers();
    const { encoder, workers } = client();
    const opening = encoder.assemble([SIXTEEN]);
    await tick();
    const assembly = await opening;
    const png = export16(encoder, 'png16');
    await tick();
    workers[0]?.fail('The worker crashed');
    expect(workers[0]?.isTerminated).toBe(true);
    expect(() => assembly.write(0, { x: 0, y: 0, width: 4, height: 2, pixels: new Uint16Array(32) })).toThrow('The worker crashed');
    await expect(assembly.encode({ kind: 'tiff16', picture: 0, colorSpace: 0, pixelSpace: 0 })).rejects.toThrow('The worker crashed');
    await tick();
    expect(workers).toHaveLength(2);
    expect(workers[1]?.kinds()).toEqual(['begin', 'write', 'write', 'encode']);
    answer(workers[1], 2);
    expect(await png).toEqual(Uint8Array.of(2));
  });

  it('starts another worker after one failed while it had nothing to do', async () => {
    const { encoder, workers } = client();
    expect(await encoder.usable()).toBe(true);
    workers[0]?.fail('The worker crashed');
    expect(workers[0]?.isTerminated).toBe(true);
    const tiff = export16(encoder);
    await tick();
    expect(workers).toHaveLength(2);
    answer(workers[1], 1);
    expect(await tiff).toEqual(Uint8Array.of(1));
  });
});
