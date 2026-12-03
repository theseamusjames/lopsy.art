import { describe, expect, it } from 'vitest';
import { LOCAL_SCHEMA, MemoryLocalStore, parseStoredLibrary, type StoredLibrary } from './local-store';
import { openLibrary } from './session';
import { TestAdapter } from './test-support/test-adapter';

/** A library as the IndexedDB store keeps it: meta, outbox rows and the state row. */
async function savedRecords(): Promise<{ saved: StoredLibrary; meta: Record<string, unknown>; outbox: Record<string, unknown>[]; state: unknown }> {
  const store = new MemoryLocalStore();
  const s = await openLibrary({ adapter: new TestAdapter(), store, autoSync: false });
  s.setSetting('a', 1);
  s.setSetting('b', 2);
  await s.whenDurable();
  const saved = (await store.load(s.libraryId))!;
  const { libraryId } = s;
  return {
    saved,
    meta: { schema: LOCAL_SCHEMA, libraryId, deviceId: saved.deviceId, nextSeq: saved.nextSeq, sync: saved.sync, layout: saved.layout, layoutSavedAt: 1 },
    outbox: saved.outbox.map((op) => ({ libraryId, seq: op.seq, op })),
    state: { libraryId, state: saved.state },
  };
}

describe('parseStoredLibrary', () => {
  it('reads back what was saved', async () => {
    const { saved, meta, outbox, state } = await savedRecords();
    expect(saved.outbox).toHaveLength(2);
    expect(parseStoredLibrary(meta, [...outbox].reverse(), state)).toEqual(saved);
    expect(parseStoredLibrary({ ...meta, sync: null, layout: undefined }, [], undefined)).toMatchObject({ sync: null, layout: null, state: null });
  });

  it('refuses another schema and damaged records, saying why', async () => {
    const { meta, outbox, state } = await savedRecords();
    const op = outbox[0]!.op as Record<string, unknown>;
    const cases: [unknown, unknown[], unknown, string][] = [
      [{ ...meta, schema: undefined }, outbox, state, 'schema'],
      [{ ...meta, schema: LOCAL_SCHEMA + 1 }, outbox, state, 'schema'],
      [{ ...meta, deviceId: 'bad:id' }, outbox, state, 'deviceId'],
      [{ ...meta, nextSeq: 0 }, outbox, state, 'nextSeq'],
      [{ ...meta, sync: { ...(meta.sync as object), vector: { x: -1 } } }, outbox, state, 'sync.vector'],
      [{ ...meta, sync: { ...(meta.sync as object), flushedSeq: '3' } }, outbox, state, 'sync counts'],
      [{ ...meta, layout: { libraryId: 'x' } }, outbox, state, 'layout'],
      [meta, [{ ...outbox[0], op: { ...op, seq: 'one' } }], state, 'outbox'],
      [meta, [{ ...outbox[0], seq: 99 }], state, 'outbox'],
      [meta, outbox, { state: 'nope' }, 'state'],
      ['meta', outbox, state, 'meta'],
    ];
    for (const [m, o, s, reason] of cases) {
      const parsed = parseStoredLibrary(m, o, s);
      expect(typeof parsed, reason).toBe('string');
      expect(parsed).toContain(reason);
    }
  });
});
