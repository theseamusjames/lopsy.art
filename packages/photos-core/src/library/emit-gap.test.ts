import { describe, expect, it } from 'vitest';
import { encodeHlc } from './hlc';
import { segmentName } from './journal';
import { MemoryLocalStore } from './local-store';
import { openLibrary } from './session';
import type { SyncEngine } from './sync';
import { TestAdapter } from './test-support/test-adapter';
import type { OpEnvelope } from './types';

describe('emit', () => {
  it('changes nothing when queueing its ops throws', async () => {
    const adapter = new TestAdapter();
    const store = new MemoryLocalStore();
    const s = await openLibrary({ adapter, store, autoSync: false });
    s.setSetting('a', 1);
    const engine = (s as unknown as { syncEngine: SyncEngine }).syncEngine;
    const enqueue = engine.enqueue.bind(engine);
    engine.enqueue = () => {
      throw new RangeError('Maximum call stack size exceeded');
    };
    expect(() => s.setSetting('b', 2)).toThrow(RangeError);
    expect(s.getView().settings.has('b')).toBe(false);
    engine.enqueue = enqueue;
    s.setSetting('c', 3);
    await s.whenDurable();
    expect((await store.load(s.libraryId))?.outbox.map((e) => e.seq)).toEqual([1, 2]);
  });
});

describe('a gap in a device’s seqs', () => {
  it('is closed by its next segment, so other devices’ vectors pass it', async () => {
    const adapter = new TestAdapter();
    const storeA = new MemoryLocalStore();
    const a = await openLibrary({ adapter, store: storeA, autoSync: false });
    a.setSetting('one', 1);
    await a.syncNow();
    const deviceId = a.deviceId;
    const libraryId = a.libraryId;
    await a.close();
    // Seqs 2-4 were spent on nothing (as an emit that threw used to leave them).
    const op: OpEnvelope = {
      id: `${deviceId}:5`,
      device: deviceId,
      seq: 5,
      hlc: encodeHlc({ wall: Date.now(), counter: 0, device: deviceId }),
      v: 1,
      op: { t: 'set', kind: 'setting', id: 'five', fields: { value: 5 } },
    };
    await storeA.write(libraryId, { appendOutbox: [op], nextSeq: 6 });

    const again = await openLibrary({ adapter, store: storeA, autoSync: false });
    await again.syncNow();
    const names = adapter.allFiles().map((f) => f.name);
    expect(names).toContain(segmentName(2, 5));

    const storeB = new MemoryLocalStore();
    const b = await openLibrary({ adapter, store: storeB, autoSync: false });
    await b.syncNow();
    expect(b.getView().settings.get('five')).toBe(5);
    await b.close();
    expect((await storeB.load(libraryId))?.sync?.vector[deviceId]).toBe(5);
    expect((await storeB.load(libraryId))?.sync?.appliedAhead[deviceId]).toBeUndefined();
  });
});
