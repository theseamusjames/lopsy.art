import { describe, expect, it } from 'vitest';
import { StaticTokenSource } from '../../test-support/static-token-source';
import type { TokenSource } from '../auth/types';
import { StorageError } from '../core/errors';
import { HttpTransport, TokenBucket, type FetchFunction } from './http-transport';

function transport(fetch: FetchFunction, options: { maxAttempts?: number; responseTimeoutMs?: number; idleTimeoutMs?: number } = {}): HttpTransport {
  return new HttpTransport({
    tokenSource: new StaticTokenSource(),
    service: 'Test',
    toError: async (response) => new StorageError('unknown', `status ${response.status}`, { status: response.status }),
    fetch,
    sleep: async () => undefined,
    requestsPerSecond: Number.POSITIVE_INFINITY,
    maxAttempts: options.maxAttempts ?? 2,
    responseTimeoutMs: options.responseTimeoutMs ?? 20,
    idleTimeoutMs: options.idleTimeoutMs ?? 20,
  });
}

/** A fetch that answers only when its signal aborts, as a connection that stopped answering. */
const silent: FetchFunction = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  });

/** A response whose body sends one chunk, then nothing. */
function stalling(): Response {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"a":'));
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('HttpTransport', () => {
  it('times out an attempt whose headers never come, as a retryable network error, and tries again', async () => {
    let calls = 0;
    const http = transport((input, init) => {
      calls++;
      return silent(input, init);
    });
    await expect(http.json({ method: 'GET', url: 'https://example.test/a' })).rejects.toMatchObject({
      code: 'network',
      retryable: true,
      message: expect.stringContaining('did not answer') as unknown,
    });
    expect(calls).toBe(2);
  });

  it('times out a body that stops sending', async () => {
    let calls = 0;
    const http = transport(async () => {
      calls++;
      return stalling();
    });
    await expect(http.json({ method: 'GET', url: 'https://example.test/a' })).rejects.toMatchObject({ code: 'network', retryable: true });
    expect(calls).toBe(2);
  });

  it('allows an upload its time on top of the wait for headers', async () => {
    let elapsed = 0;
    const http = transport(async () => {
      const started = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 60));
      elapsed = Date.now() - started;
      return new Response('{}', { status: 200 });
    });
    // 4 KiB at 32 KiB/s is 125 ms more than the 20 ms for headers.
    await expect(http.json({ method: 'PUT', url: 'https://example.test/a', body: new Blob([new Uint8Array(4096)]) })).resolves.toEqual({});
    expect(elapsed).toBeGreaterThanOrEqual(50);
  });

  it('ends a body read with aborted when the caller gives up', async () => {
    const controller = new AbortController();
    const http = transport(async () => stalling(), { idleTimeoutMs: 10_000 });
    const pending = http.json({ method: 'GET', url: 'https://example.test/a', signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });

  it('ends a wait for headers with aborted when the caller gives up', async () => {
    const controller = new AbortController();
    const http = transport(silent, { responseTimeoutMs: 10_000 });
    const pending = http.json({ method: 'GET', url: 'https://example.test/a', signal: controller.signal });
    setTimeout(() => controller.abort(), 5);
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });

  it('keeps a token taken while a request was out, when the old one it carried is refused', async () => {
    // Google's token as a page holds it: a click renews it while an upload is out with the old one.
    let current: string | null = 'old';
    const tokens: TokenSource = {
      getToken: async () => {
        if (current === null) throw new StorageError('auth', 'needs reconnecting');
        return current;
      },
      requestInteractive: async () => 'interactive',
      invalidate: (refused?: string) => {
        if (refused === undefined || refused === current) current = null;
      },
    };
    const sent: string[] = [];
    const http = new HttpTransport({
      tokenSource: tokens,
      service: 'Test',
      toError: async (response) => new StorageError(response.status === 401 ? 'auth' : 'unknown', `status ${response.status}`),
      fetch: async (_input, init) => {
        const token = new Headers(init?.headers).get('Authorization') ?? '';
        sent.push(token);
        if (token === 'Bearer old') {
          current = 'new';
          return new Response(null, { status: 401 });
        }
        return new Response('{"ok":true}', { status: 200 });
      },
      sleep: async () => undefined,
      requestsPerSecond: Number.POSITIVE_INFINITY,
    });
    await expect(http.json({ method: 'POST', url: 'https://example.test/upload' })).resolves.toEqual({ ok: true });
    expect(sent).toEqual(['Bearer old', 'Bearer new']);
    expect(current).toBe('new');
  });
});

describe('TokenBucket', () => {
  it('gives an aborted waiter its turn back', async () => {
    const sleeps: number[] = [];
    const bucket = new TokenBucket(10, () => 0, async (ms) => {
      sleeps.push(ms);
    });
    for (let i = 0; i < 10; i++) await bucket.take(undefined);
    // Sixty callers queue and give up: the next one still waits for one turn, not sixty-one.
    for (let i = 0; i < 60; i++) {
      const gaveUp = new AbortController();
      const pending = bucket.take(gaveUp.signal);
      gaveUp.abort();
      await expect(pending).rejects.toMatchObject({ code: 'aborted' });
    }
    sleeps.length = 0;
    await bucket.take(undefined);
    expect(sleeps).toEqual([100]);
  });

  it('holds every caller after a rate limit, then starts empty', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const bucket = new TokenBucket(10, () => clock, async (ms) => {
      sleeps.push(ms);
      clock += ms;
    });
    bucket.hold(5000);
    await bucket.take(undefined);
    await bucket.take(undefined);
    expect(sleeps).toEqual([5000, 100, 100]);
  });
});
