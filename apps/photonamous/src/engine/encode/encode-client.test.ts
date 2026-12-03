import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEncodeClient, type EncodeClientOptions, type EncodeTransport } from './encode-client';
import type { EncodeJob, EncodeResult, EncodeWorkerRequest, EncodeWorkerResponse } from './encode-worker-protocol';

class TestAbortError extends Error {}

type Startup = 'ready' | 'error' | 'crash' | 'throw' | 'silent';

interface FakeWorker extends EncodeTransport {
  readonly posted: { message: EncodeWorkerRequest; transfer: Transferable[] }[];
  isTerminated: boolean;
  /** The jobs posted, with their ids. */
  jobs(): (EncodeJob & { id: number })[];
  reply(message: EncodeWorkerResponse): void;
  fail(message: string): void;
}

/** Workers that answer their start a task after they are made, as `startup` says, and jobs when the test says. */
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
      },
      terminate() {
        this.isTerminated = true;
      },
      jobs() {
        return this.posted.flatMap(({ message }) => (message.kind === 'init' ? [] : [message]));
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

/** The page's encoder: says which job it was given. */
function fakePage() {
  const jobs: EncodeJob[] = [];
  const page = (job: EncodeJob): EncodeResult => {
    jobs.push(job);
    return job.kind === 'gain-map'
      ? { kind: 'gain-map', map: { png: Uint8Array.of(9), metadata: new Float64Array(7), width: 1, height: 1 } }
      : { kind: 'file', bytes: Uint8Array.of(7, job.kind.length) };
  };
  return { jobs, page };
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

function picture(width = 4, height = 2) {
  return { pixels: new Uint16Array(width * height * 4), width, height };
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

function lastJob(worker: FakeWorker | undefined): EncodeJob & { id: number } {
  const job = worker?.jobs().at(-1);
  if (!job) throw new Error('no job was posted');
  return job;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createEncodeClient', () => {
  it('sends a 16-bit job the space its pixels are in only where that is not the file’s, and the abort signal still ends it', async () => {
    const { encoder, workers } = client();
    // sRGB pixels for a Display P3 file (an engine without the working space): the encoder converts.
    const tiff = encoder.encodeTiff16(picture(), 1, undefined, 0);
    await tick();
    const [worker] = workers;
    expect(lastJob(worker)).toMatchObject({ kind: 'tiff16', colorSpace: 1, pixelSpace: 0 });
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(1) });
    await tiff;
    const png = encoder.encodePng16(picture(), 2, undefined, 0);
    await tick();
    expect(lastJob(worker)).toMatchObject({ kind: 'png16', colorSpace: 2, pixelSpace: 0 });
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(2) });
    await png;
    // In the file's own space, or with none given, the job is what it always was.
    for (const pixelSpace of [1, undefined]) {
      const same = encoder.encodeTiff16(picture(), 1, undefined, pixelSpace);
      await tick();
      expect('pixelSpace' in lastJob(worker)).toBe(false);
      worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(3) });
      await same;
    }
    // A converting job is aborted as any other: the worker is ended and the job rejects.
    const abort = new AbortController();
    const aborted = encoder.encodePng16(picture(), 1, abort.signal, 0);
    await tick();
    expect(lastJob(worker)).toMatchObject({ kind: 'png16', pixelSpace: 0 });
    abort.abort();
    await expect(aborted).rejects.toBeInstanceOf(TestAbortError);
    expect(worker?.isTerminated).toBe(true);
  });

  it('runs jobs one at a time, in the order they were asked for', async () => {
    const { encoder, workers, encoded } = client();
    const tiff = encoder.encodeTiff16(picture(), 1);
    const png = encoder.encodePng16(picture(), 2);
    await tick();
    expect(workers).toHaveLength(1);
    const [worker] = workers;
    expect(worker?.jobs().map((job) => job.kind)).toEqual(['tiff16']);
    expect(lastJob(worker)).toMatchObject({ kind: 'tiff16', width: 4, height: 2, colorSpace: 1 });
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(1) });
    expect(await tiff).toEqual(Uint8Array.of(1));
    await tick();
    expect(worker?.jobs().map((job) => job.kind)).toEqual(['tiff16', 'png16']);
    expect(lastJob(worker)).toMatchObject({ kind: 'png16', colorSpace: 2 });
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(2) });
    expect(await png).toEqual(Uint8Array.of(2));
    expect(workers).toHaveLength(1);
    expect(encoded).toEqual(['worker tiff16', 'worker png16']);
  });

  it('transfers each picture and nothing else', async () => {
    const { encoder, workers } = client();
    const pixels = picture();
    void encoder.encodeTiff16(pixels, 0);
    await tick();
    const [worker] = workers;
    expect(worker?.posted.at(-1)?.transfer).toEqual([pixels.pixels.buffer]);
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(1) });
    await tick();

    const hdr = new Float32Array(32);
    void encoder.encodePqPng(hdr, 4, 2, 203);
    await tick();
    expect(worker?.posted.at(-1)?.transfer).toEqual([hdr.buffer]);
    expect(lastJob(worker)).toMatchObject({ kind: 'pq-png', width: 4, height: 2, sdrWhiteNits: 203 });
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(1) });
    await tick();

    const sdr = new Uint8Array(32);
    const gainHdr = new Float32Array(32);
    const map = encoder.computeGainMap(gainHdr, sdr, 4, 2, 0, 2);
    await tick();
    expect(worker?.posted.at(-1)?.transfer).toEqual([gainHdr.buffer, sdr.buffer]);
    expect(lastJob(worker)).toMatchObject({ kind: 'gain-map', sdrSpace: 0, scale: 2 });
    const answer = { png: Uint8Array.of(3), metadata: Float64Array.of(1, 2, 3, 4, 5, 6, 7), width: 2, height: 1 };
    worker?.reply({ kind: 'gain-map', id: lastJob(worker).id, map: answer });
    expect(await map).toEqual(answer);
  });

  it('resolves a job only with its own answer', async () => {
    const { encoder, workers } = client();
    const tiff = encoder.encodeTiff16(picture(), 0);
    await tick();
    const [worker] = workers;
    const { id } = lastJob(worker);
    worker?.reply({ kind: 'file', id: id + 100, bytes: Uint8Array.of(9) });
    worker?.reply({ kind: 'ready' });
    expect(await stateOf(tiff)).toBe('pending');
    worker?.reply({ kind: 'file', id, bytes: Uint8Array.of(1) });
    expect(await tiff).toEqual(Uint8Array.of(1));
  });

  it('rejects with the engine’s message when an encode fails, and the worker takes the next job', async () => {
    const { encoder, workers } = client();
    const tiff = encoder.encodeTiff16(picture(), 0);
    await tick();
    const [worker] = workers;
    worker?.reply({ kind: 'error', id: lastJob(worker).id, message: 'memory allocation failed' });
    await expect(tiff).rejects.toThrow('memory allocation failed');
    const png = encoder.encodePng16(picture(), 0);
    await tick();
    expect(worker?.isTerminated).toBe(false);
    expect(worker?.jobs()).toHaveLength(2);
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(2) });
    expect(await png).toEqual(Uint8Array.of(2));
    expect(workers).toHaveLength(1);
  });

  it('ends a worker whose module trapped, and the next job starts another', async () => {
    const { encoder, workers } = client();
    const tiff = encoder.encodeTiff16(picture(), 0);
    await tick();
    const [worker] = workers;
    worker?.reply({ kind: 'error', id: lastJob(worker).id, message: 'unreachable', trapped: true });
    await expect(tiff).rejects.toThrow('unreachable');
    expect(worker?.isTerminated).toBe(true);
    const png = encoder.encodePng16(picture(), 0);
    await tick();
    expect(workers).toHaveLength(2);
    const second = workers[1];
    second?.reply({ kind: 'file', id: lastJob(second).id, bytes: Uint8Array.of(2) });
    expect(await png).toEqual(Uint8Array.of(2));
  });

  it('ends the worker when a job is aborted while it encodes, and the next job starts another', async () => {
    const { encoder, workers } = client();
    const abort = new AbortController();
    const tiff = encoder.encodeTiff16(picture(), 0, abort.signal);
    await tick();
    expect(workers[0]?.jobs()).toHaveLength(1);
    abort.abort();
    await expect(tiff).rejects.toBeInstanceOf(TestAbortError);
    expect(workers[0]?.isTerminated).toBe(true);
    const png = encoder.encodePng16(picture(), 0);
    await tick();
    expect(workers).toHaveLength(2);
    const second = workers[1];
    second?.reply({ kind: 'file', id: lastJob(second).id, bytes: Uint8Array.of(2) });
    expect(await png).toEqual(Uint8Array.of(2));
  });

  it('rejects a job aborted while it waits its turn at once, and never sends it', async () => {
    const { encoder, workers } = client();
    const first = encoder.encodeTiff16(picture(), 0);
    const abort = new AbortController();
    const waiting = encoder.encodePng16(picture(), 0, abort.signal);
    await tick();
    abort.abort();
    await expect(waiting).rejects.toBeInstanceOf(TestAbortError);
    const [worker] = workers;
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(1) });
    expect(await first).toEqual(Uint8Array.of(1));
    await tick();
    expect(worker?.jobs().map((job) => job.kind)).toEqual(['tiff16']);
    expect(worker?.isTerminated).toBe(false);
    // Aborted before it was asked: never queued.
    const done = new AbortController();
    done.abort();
    await expect(encoder.encodeTiff16(picture(), 0, done.signal)).rejects.toBeInstanceOf(TestAbortError);
  });

  it('ends an idle worker after the idle time, and a later job starts another', async () => {
    vi.useFakeTimers();
    const { encoder, workers } = client();
    const tiff = encoder.encodeTiff16(picture(), 0);
    await tick();
    const [worker] = workers;
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(1) });
    await tiff;
    await vi.advanceTimersByTimeAsync(999);
    expect(worker?.isTerminated).toBe(false);
    // A job within the idle time reuses it, and the time starts again after it.
    const png = encoder.encodePng16(picture(), 0);
    await tick();
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(2) });
    await png;
    await vi.advanceTimersByTimeAsync(999);
    expect(worker?.isTerminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(worker?.isTerminated).toBe(true);
    const again = encoder.encodeTiff16(picture(), 0);
    await tick();
    expect(workers).toHaveLength(2);
    const second = workers[1];
    second?.reply({ kind: 'file', id: lastJob(second).id, bytes: Uint8Array.of(3) });
    expect(await again).toEqual(Uint8Array.of(3));
  });

  it('keeps a worker while a job runs, however long it takes', async () => {
    vi.useFakeTimers();
    const { encoder, workers } = client();
    const tiff = encoder.encodeTiff16(picture(), 0);
    await tick();
    await vi.advanceTimersByTimeAsync(5000);
    const [worker] = workers;
    expect(worker?.isTerminated).toBe(false);
    worker?.reply({ kind: 'file', id: lastJob(worker).id, bytes: Uint8Array.of(1) });
    expect(await tiff).toEqual(Uint8Array.of(1));
  });

  for (const startup of ['error', 'crash', 'throw'] as const) {
    it(`encodes on the page when the worker cannot start (${startup}), and never tries one again`, async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { encoder, workers, page, encoded } = client(startup);
      const pixels = picture();
      const tiff = encoder.encodeTiff16(pixels, 1);
      const map = encoder.computeGainMap(new Float32Array(32), new Uint8Array(32), 4, 2, 0, 2);
      expect(await tiff).toEqual(Uint8Array.of(7, 'tiff16'.length));
      expect((await map).png).toEqual(Uint8Array.of(9));
      // Nothing was transferred: the page encoded the very pictures it was given.
      expect(page.jobs[0]).toMatchObject({ kind: 'tiff16', pixels: pixels.pixels, colorSpace: 1 });
      expect(pixels.pixels.length).toBe(32);
      expect(workers.every((worker) => worker.isTerminated)).toBe(true);
      expect(await encoder.usable()).toBe(false);
      await encoder.encodePng16(picture(), 0);
      expect(workers).toHaveLength(startup === 'throw' ? 0 : 1);
      expect(page.jobs.map((job) => job.kind)).toEqual(['tiff16', 'gain-map', 'png16']);
      expect(encoded).toEqual(['page tiff16', 'page gain-map', 'page png16']);
    });
  }

  it('encodes on the page when a new worker never says it is ready, and never tries one again', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { encoder, workers, page } = client('silent', { startMs: 2000 });
    const pixels = picture();
    const tiff = encoder.encodeTiff16(pixels, 1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(await stateOf(tiff)).toBe('pending');
    expect(workers[0]?.isTerminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await tiff).toEqual(Uint8Array.of(7, 'tiff16'.length));
    // Nothing was transferred while it waited: the page encoded the picture it was given.
    expect(pixels.pixels.length).toBe(32);
    expect(page.jobs).toHaveLength(1);
    expect(workers[0]?.isTerminated).toBe(true);
    expect(await encoder.usable()).toBe(false);
    expect(workers).toHaveLength(1);
  });

  it('never starts a worker when told to encode on the page', async () => {
    const { encoder, workers, page } = client('ready', { pageOnly: true });
    expect(await encoder.usable()).toBe(false);
    expect(await encoder.encodeTiff16(picture(), 0)).toEqual(Uint8Array.of(7, 'tiff16'.length));
    expect(workers).toHaveLength(0);
    expect(page.jobs).toHaveLength(1);
  });

  it('says a started worker is usable, and starts only one', async () => {
    const { encoder, workers } = client();
    const [a, b] = await Promise.all([encoder.usable(), encoder.usable()]);
    expect([a, b]).toEqual([true, true]);
    expect(workers).toHaveLength(1);
  });

  it('rejects the job a worker fails during, and the queue goes on with a new worker', async () => {
    // On the fake clock: on the real one a loaded machine could start the
    // worker after `tick`, so `fail` landed during its start and the job was
    // encoded on the page instead of rejecting (once in CI, #1894).
    vi.useFakeTimers();
    const { encoder, workers } = client();
    const tiff = encoder.encodeTiff16(picture(), 0);
    const png = encoder.encodePng16(picture(), 0);
    await tick();
    expect(workers[0]?.jobs().map((job) => job.kind)).toEqual(['tiff16']);
    workers[0]?.fail('The worker crashed');
    await expect(tiff).rejects.toThrow('The worker crashed');
    expect(workers[0]?.isTerminated).toBe(true);
    await tick();
    expect(workers).toHaveLength(2);
    const second = workers[1];
    expect(second?.jobs().map((job) => job.kind)).toEqual(['png16']);
    second?.reply({ kind: 'file', id: lastJob(second).id, bytes: Uint8Array.of(2) });
    expect(await png).toEqual(Uint8Array.of(2));
  });

  it('starts another worker after one failed while it had nothing to do', async () => {
    const { encoder, workers } = client();
    expect(await encoder.usable()).toBe(true);
    workers[0]?.fail('The worker crashed');
    expect(workers[0]?.isTerminated).toBe(true);
    const tiff = encoder.encodeTiff16(picture(), 0);
    await tick();
    expect(workers).toHaveLength(2);
    const second = workers[1];
    second?.reply({ kind: 'file', id: lastJob(second).id, bytes: Uint8Array.of(1) });
    expect(await tiff).toEqual(Uint8Array.of(1));
  });
});
