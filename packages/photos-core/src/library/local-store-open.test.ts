import { afterEach, describe, expect, it } from 'vitest';
import { IndexedDbLocalStore } from './local-store';

/** Just enough of IndexedDB for `getMarker`: opens that can fail, and connections that can be closed. */
class FakeConnection {
  closed = false;
  onversionchange: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly objectStoreNames = { contains: () => true };
  transaction(): unknown {
    if (this.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
    const tx: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; objectStore: () => unknown } = {
      objectStore: () => ({
        get: () => {
          const request: { result: undefined; onsuccess?: () => void; onerror?: () => void } = { result: undefined };
          setTimeout(() => {
            request.onsuccess?.();
            setTimeout(() => tx.oncomplete?.(), 0);
          }, 0);
          return request;
        },
      }),
    };
    return tx;
  }
  close(): void {
    this.closed = true;
  }
}

function installFakeIndexedDb(failOpens: number): { opens: number; connections: FakeConnection[] } {
  const seen = { opens: 0, connections: [] as FakeConnection[] };
  let failures = failOpens;
  (globalThis as { indexedDB?: unknown }).indexedDB = {
    open: () => {
      seen.opens += 1;
      const request: { result?: FakeConnection; error?: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void } = {};
      setTimeout(() => {
        if (failures > 0) {
          failures -= 1;
          request.error = new DOMException('Internal error opening backing store', 'UnknownError');
          request.onerror?.();
          return;
        }
        const db = new FakeConnection();
        seen.connections.push(db);
        request.result = db;
        request.onsuccess?.();
      }, 0);
      return request;
    },
  };
  return seen;
}

afterEach(() => {
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

describe('IndexedDbLocalStore opening', () => {
  it('tries to open again after an open failed, instead of keeping the failure', async () => {
    const idb = installFakeIndexedDb(1);
    const store = new IndexedDbLocalStore('photonamous:test');
    await expect(store.getMarker('m')).rejects.toThrow('backing store');
    await expect(store.getMarker('m')).resolves.toBeNull();
    expect(idb.opens).toBe(2);
  });

  it('opens again once when the browser closed the connection', async () => {
    const idb = installFakeIndexedDb(0);
    const store = new IndexedDbLocalStore('photonamous:test');
    await store.getMarker('m');
    idb.connections[0]!.close();
    await expect(store.getMarker('m')).resolves.toBeNull();
    expect(idb.opens).toBe(2);
  });

  it('lets go of the connection when another tab upgrades the database', async () => {
    const idb = installFakeIndexedDb(0);
    const store = new IndexedDbLocalStore('photonamous:test');
    await store.getMarker('m');
    idb.connections[0]!.onversionchange?.();
    expect(idb.connections[0]!.closed).toBe(true);
    await store.getMarker('m');
    expect(idb.opens).toBe(2);
  });
});
