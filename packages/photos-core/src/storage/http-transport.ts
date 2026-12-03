/**
 * The HTTP side of an adapter that talks to a web API (Google Drive today,
 * a second provider later): pacing through a token bucket, the bearer
 * token and one refresh on a 401, a time limit on every attempt, retries
 * with backoff, and the mapping of transport failures to StorageError.
 * What a provider's answers mean (its error bodies, its upload protocol)
 * stays in its adapter, which passes `toError`.
 *
 * Time limits, per attempt: the response's headers must arrive within
 * `responseTimeoutMs`, plus the time the request's own body takes at
 * `MIN_UPLOAD_BYTES_PER_SECOND`; after that, the body may go
 * `idleTimeoutMs` without a byte. Either is a retryable 'network' error,
 * so a connection that stops answering is retried, then reported, never
 * waited on for ever.
 *
 * Rate limits hold the bucket: after a 'rate-limited' answer no caller
 * sends until the backoff is over, rather than one caller backing off
 * while the others keep going at full rate.
 */

import type { TokenSource } from '../auth/types';
import { isStorageError, StorageError, type StorageErrorCode } from '../core/errors';
import { abortableDelay, abortedError, raceAbort, realSleep, throwIfAborted } from '../core/signals';

export type FetchFunction = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const DEFAULT_TIMERS: Timers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Headers must arrive this soon (plus the upload's own time). */
export const RESPONSE_TIMEOUT_MS = 30_000;
/** A body that sends nothing for this long has stalled. */
export const IDLE_TIMEOUT_MS = 30_000;
/** The slowest upload a request's time limit allows for: 32 KiB/s, about 256 kbit/s. */
export const MIN_UPLOAD_BYTES_PER_SECOND = 32 * 1024;

/** A StorageError that also carries the server's Retry-After, when it sent one. */
export class HttpStorageError extends StorageError {
  constructor(
    code: StorageErrorCode,
    message: string,
    readonly retryAfterMs: number | null,
    options?: { status?: number; cause?: unknown },
  ) {
    super(code, message, options);
  }
}

export interface HttpCall {
  readonly method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Blob | string;
  readonly signal?: AbortSignal | undefined;
  /** Statuses that are not errors for this call (308 during resumable uploads). */
  readonly accept?: readonly number[];
}

export interface HttpTransportOptions {
  readonly tokenSource: TokenSource;
  /** The service's name, for messages: "Google Drive". */
  readonly service: string;
  /** Maps a response that is not OK (and not accepted) to the error callers see. */
  readonly toError: (response: Response, now: number) => Promise<StorageError>;
  readonly fetch?: FetchFunction | undefined;
  readonly sleep?: ((ms: number) => Promise<void>) | undefined;
  /** In [0, 1); for backoff jitter. */
  readonly random?: (() => number) | undefined;
  /** Milliseconds; for the token bucket and Retry-After dates. */
  readonly now?: (() => number) | undefined;
  /** For the time limits. */
  readonly timers?: Timers | undefined;
  /** Tries per request, the first included. Default 5. */
  readonly maxAttempts?: number | undefined;
  /** Token bucket refill rate and burst size. Default 10. */
  readonly requestsPerSecond?: number | undefined;
  readonly responseTimeoutMs?: number | undefined;
  readonly idleTimeoutMs?: number | undefined;
}

export class HttpTransport {
  readonly maxAttempts: number;
  readonly now: () => number;
  private readonly tokens: TokenSource;
  private readonly service: string;
  private readonly toError: (response: Response, now: number) => Promise<StorageError>;
  private readonly fetchFn: FetchFunction;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly timers: Timers;
  private readonly responseTimeoutMs: number;
  private readonly idleTimeoutMs: number;
  private readonly bucket: TokenBucket;

  constructor(options: HttpTransportOptions) {
    this.tokens = options.tokenSource;
    this.service = options.service;
    this.toError = options.toError;
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.sleep = options.sleep ?? realSleep;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.timers = options.timers ?? DEFAULT_TIMERS;
    this.maxAttempts = options.maxAttempts ?? 5;
    this.responseTimeoutMs = options.responseTimeoutMs ?? RESPONSE_TIMEOUT_MS;
    this.idleTimeoutMs = options.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
    this.bucket = new TokenBucket(options.requestsPerSecond ?? 10, this.now, this.sleep);
  }

  /** One call with retries, its body read as JSON. */
  json(call: HttpCall): Promise<unknown> {
    return this.withRetry(call.signal, async () => {
      const response = await this.attempt(call);
      return this.readBody(response, call.signal, (r) => r.json() as Promise<unknown>);
    });
  }

  /** Runs `task` again while it fails with a retryable error, up to `maxAttempts` tries. */
  async withRetry<T>(signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await task();
      } catch (error) {
        if (!isStorageError(error) || !error.retryable || attempt + 1 >= this.maxAttempts) throw error;
        await this.waitToRetry(attempt, error, signal);
      }
    }
  }

  /**
   * Waits before try `attempt + 1` after `error`. A rate limit holds the
   * bucket for everyone instead, and the next attempt waits in it.
   */
  async waitToRetry(attempt: number, error: StorageError, signal: AbortSignal | undefined): Promise<void> {
    const delay = this.backoff(attempt, error);
    if (error.code === 'rate-limited') {
      this.bucket.hold(delay);
      throwIfAborted(signal);
      return;
    }
    await abortableDelay(this.sleep, delay, signal);
  }

  /** Exponential backoff from 1 s, capped at 32 s, plus up to 1 s of jitter; Retry-After wins when longer. */
  backoff(attempt: number, error: StorageError): number {
    const computed = Math.min(32_000, 1000 * 2 ** attempt) + Math.floor(this.random() * 1000);
    const retryAfter = error instanceof HttpStorageError ? error.retryAfterMs : null;
    return retryAfter === null ? computed : Math.max(retryAfter, computed);
  }

  /**
   * One HTTP exchange: paced, authorized, refreshed once on 401, limited
   * in time, errors mapped. The body of the response it returns is
   * watched for stalls as it is read.
   */
  async attempt(call: HttpCall): Promise<Response> {
    throwIfAborted(call.signal);
    await this.bucket.take(call.signal);
    let token = await raceAbort(this.tokens.getToken(), call.signal);
    for (let authTry = 0; ; authTry++) {
      throwIfAborted(call.signal);
      const response = await this.exchange(call, token);
      if (response.status === 401 && authTry === 0) {
        await response.body?.cancel().catch(() => undefined);
        // Only the token this request carried: one taken while it was out (a click's renewal) is the one to retry with.
        this.tokens.invalidate(token);
        token = await raceAbort(this.tokens.getToken(), call.signal);
        continue;
      }
      if (response.ok || call.accept?.includes(response.status)) return response;
      if (response.status === 401) this.tokens.invalidate(token);
      throw await this.toError(response, this.now());
    }
  }

  /** Reads a response's body, mapping a dropped or stalled connection to a StorageError. */
  async readBody<T>(response: Response, signal: AbortSignal | undefined, read: (response: Response) => Promise<T>): Promise<T> {
    try {
      return await read(response);
    } catch (error) {
      throw this.transportError(error, signal);
    }
  }

  transportError(error: unknown, signal: AbortSignal | undefined): StorageError {
    if (isStorageError(error)) return error;
    if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) return abortedError(error);
    if (error instanceof TypeError) return new StorageError('network', `The connection to ${this.service} failed`, { cause: error });
    return new StorageError('unknown', error instanceof Error ? error.message : `${this.service} request failed`, { cause: error });
  }

  /** The fetch itself, with its own controller: the caller's signal and the time limit abort it. */
  private async exchange(call: HttpCall, token: string): Promise<Response> {
    const controller = new AbortController();
    let timedOut = false;
    const onAbort = (): void => controller.abort();
    call.signal?.addEventListener('abort', onAbort, { once: true });
    const limit = this.responseTimeoutMs + (bodySize(call.body) / MIN_UPLOAD_BYTES_PER_SECOND) * 1000;
    const timer = this.timers.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, limit);
    let response: Response;
    try {
      response = await this.fetchFn(call.url, {
        method: call.method,
        headers: { ...call.headers, Authorization: `Bearer ${token}` },
        ...(call.body === undefined ? {} : { body: call.body }),
        signal: controller.signal,
      });
    } catch (error) {
      if (timedOut && !call.signal?.aborted) throw this.timeout(limit, error);
      throw this.transportError(error, call.signal);
    } finally {
      this.timers.clearTimeout(timer);
      call.signal?.removeEventListener('abort', onAbort);
    }
    return this.watchBody(response, controller, call.signal);
  }

  private timeout(ms: number, cause?: unknown): StorageError {
    return new StorageError('network', `${this.service} did not answer within ${Math.round(ms / 1000)} s`, { cause });
  }

  /**
   * The same response, with a body that fails as a retryable timeout once
   * it goes `idleTimeoutMs` without a byte, and as 'aborted' when the
   * caller's signal fires while it is read. Listeners and timers live only
   * while a read is waiting, so a long-lived signal collects none.
   */
  private watchBody(response: Response, controller: AbortController, signal: AbortSignal | undefined): Response {
    const body = response.body;
    if (!body || NULL_BODY_STATUSES.has(response.status)) return response;
    const reader = body.getReader();
    const idleMs = this.idleTimeoutMs;
    const timers = this.timers;
    const watched = new ReadableStream<Uint8Array>({
      pull: async (stream) => {
        let timer: unknown = null;
        let onAbort: (() => void) | null = null;
        try {
          const result = await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
            if (signal?.aborted) {
              reject(abortedError());
              return;
            }
            timer = timers.setTimeout(() => reject(this.timeout(idleMs)), idleMs);
            onAbort = () => reject(abortedError());
            signal?.addEventListener('abort', onAbort, { once: true });
            reader.read().then(resolve, reject);
          });
          if (result.done) stream.close();
          else stream.enqueue(result.value);
        } catch (error) {
          controller.abort();
          reader.cancel().catch(() => undefined);
          stream.error(this.transportError(error, signal));
        } finally {
          if (timer !== null) timers.clearTimeout(timer);
          if (onAbort) signal?.removeEventListener('abort', onAbort);
        }
      },
      cancel: (reason) => {
        controller.abort();
        return reader.cancel(reason).catch(() => undefined);
      },
    });
    return new Response(watched, { status: response.status, statusText: response.statusText, headers: response.headers });
  }
}

/** Statuses whose responses may not carry a body (the Response constructor refuses one). */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

function bodySize(body: Blob | string | undefined): number {
  if (body === undefined) return 0;
  return typeof body === 'string' ? body.length : body.size;
}

/**
 * A token bucket: `rate` requests per second, bursting to `rate`. Callers
 * past it wait their turn; one that gives up while waiting gives its turn
 * back. `hold` stops every caller until a time, then starts from an empty
 * bucket, so a rate limit is not followed by a burst.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;
  private holdUntil = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly rate: number,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>,
  ) {
    this.tokens = rate;
    this.last = now();
  }

  hold(ms: number): void {
    if (!Number.isFinite(this.rate)) return;
    this.refill();
    this.holdUntil = Math.max(this.holdUntil, this.now() + ms);
    this.tokens = Math.min(this.tokens, 0);
    this.last = Math.max(this.last, this.holdUntil);
  }

  async take(signal: AbortSignal | undefined): Promise<void> {
    if (!Number.isFinite(this.rate)) return;
    await this.waitForHold(signal);
    this.refill();
    this.tokens -= 1;
    // A negative balance is a queue: each caller waits for the tokens owed before it.
    if (this.tokens < 0) {
      try {
        await abortableDelay(this.sleep, (-this.tokens * 1000) / this.rate, signal);
      } catch (error) {
        // Gave up while queued: its turn goes back, so the callers after it do not wait for it.
        this.tokens += 1;
        throw error;
      }
      // A hold that began while this caller queued applies to it too.
      await this.waitForHold(signal);
    }
  }

  /** Adds the tokens earned since `last` (none during a hold, which moves `last` to its end). */
  private refill(): void {
    const now = this.now();
    if (now <= this.last) return;
    this.tokens = Math.min(this.rate, this.tokens + ((now - this.last) * this.rate) / 1000);
    this.last = now;
  }

  private async waitForHold(signal: AbortSignal | undefined): Promise<void> {
    const held = this.holdUntil - this.now();
    if (held > 0) await abortableDelay(this.sleep, held, signal);
  }
}

/** Reads a body chunk by chunk, reporting bytes so far against Content-Length when the server sends it. */
export async function readWithProgress(response: Response, onProgress: (received: number, total: number | null) => void): Promise<Blob> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const type = response.headers.get('Content-Type') ?? '';
  await streamBody(response, onProgress, (chunk) => {
    chunks.push(chunk);
  });
  return new Blob(chunks, { type });
}

/**
 * Hands each chunk of a body to `sink` as it arrives (awaiting it, so a
 * slow sink slows the read), reporting progress against Content-Length.
 * Returns the bytes received.
 */
export async function streamBody(
  response: Response,
  onProgress: ((received: number, total: number | null) => void) | undefined,
  sink: (chunk: Uint8Array<ArrayBuffer>) => void | Promise<void>,
): Promise<number> {
  const length = Number(response.headers.get('Content-Length') ?? Number.NaN);
  const total = Number.isFinite(length) ? length : null;
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 0) await sink(bytes);
    onProgress?.(bytes.byteLength, bytes.byteLength);
    return bytes.byteLength;
  }
  const reader = response.body.getReader();
  let received = 0;
  onProgress?.(0, total);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    await sink(value as Uint8Array<ArrayBuffer>);
    received += value.byteLength;
    onProgress?.(received, total);
  }
  if (total !== received) onProgress?.(received, received);
  return received;
}

/** Milliseconds from a Retry-After header (seconds or an HTTP date), or null. */
export function parseRetryAfter(value: string | null, now: number): number | null {
  if (value === null) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}
