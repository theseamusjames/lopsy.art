import { describe, expect, it } from 'vitest';
import { HybridClock } from './hlc';
import { MergeStore, stampOpId } from './merge-store';
import { canonicalView } from './test-support/canonical';
import { pickOne, seededRandom, shuffled } from './test-support/random';
import type { Json, Op, OpEnvelope } from './types';
import { ViewCache } from './view';
import { readId } from '../core/id';

/** The fields that make an asset record one the view shows, besides its file (its checksum too). */
const CREATING = { kind: 'original', format: 'jpeg', primaryVersionId: 'v', sha256: 'h' } as const;

class Device {
  readonly store = new MergeStore();
  readonly cache = new ViewCache(this.store);
  readonly clock: HybridClock;
  readonly made: OpEnvelope[] = [];
  private seq = 0;

  constructor(
    readonly id: string,
    physical: () => number,
  ) {
    this.clock = new HybridClock(id, physical);
  }

  make(op: Op, step?: { id: string; label: string }): OpEnvelope {
    this.seq += 1;
    const env: OpEnvelope = {
      id: `${this.id}:${this.seq}`,
      device: this.id,
      seq: this.seq,
      hlc: this.clock.now(),
      v: 1,
      ...(step ? { step } : {}),
      op,
    };
    this.made.push(env);
    this.receive([env]);
    return env;
  }

  receive(envs: readonly OpEnvelope[]): void {
    for (const e of envs) this.clock.receive(e.hlc);
    this.cache.update(this.store.applyOps(envs));
  }
}

const ASSETS = ['a1', 'a2', 'a3'];
const VERSIONS = ['v1', 'v2'];
const KEYWORDS = ['cat', 'dog', 'sea', 'sky'];

function randomOp(random: () => number): Op {
  const roll = random();
  if (roll < 0.25) {
    const fields: Record<string, Json> = {};
    const count = 1 + Math.floor(random() * 3);
    for (let i = 0; i < count; i++) {
      const field = pickOne(random, ['rating', 'title', 'label', 'setAside']);
      fields[field] =
        field === 'rating'
          ? Math.floor(random() * 6)
          : field === 'title'
            ? pickOne(random, ['', 'Sunset', 'Harbour'])
            : field === 'label'
              ? pickOne(random, [null, 'red', 'blue'])
              : random() < 0.5;
    }
    return { t: 'set', kind: 'asset', id: pickOne(random, ASSETS), fields };
  }
  if (roll < 0.4) {
    return { t: 'set', kind: 'asset', id: pickOne(random, ASSETS), fields: { deleted: random() < 0.5 } };
  }
  if (roll < 0.6) {
    return {
      t: 'member',
      kind: 'asset',
      id: pickOne(random, ASSETS),
      set: 'keywords',
      member: pickOne(random, KEYWORDS),
      present: random() < 0.6,
    };
  }
  if (roll < 0.85) {
    const path = pickOne(random, ['recipe.tone.exposure', 'recipe.tone.contrast', 'recipe.color.vibrance']);
    return {
      t: 'set',
      kind: 'version',
      id: pickOne(random, VERSIONS),
      fields: { [path]: Math.round((random() * 4 - 2) * 100) / 100 },
    };
  }
  if (roll < 0.95) {
    return {
      t: 'member',
      kind: 'album',
      id: 'al1',
      set: 'assets',
      member: pickOne(random, ASSETS),
      present: random() < 0.5,
    };
  }
  return { t: 'set', kind: 'setting', id: pickOne(random, ['theme', 'grid']), fields: { value: pickOne(random, [1, 'x', null, true]) } };
}

function runScenario(seed: number): { views: unknown[]; serialized: unknown[] } {
  const random = seededRandom(seed);
  let wall = 1_000_000;
  // Skewed clocks: one ahead, one behind, one that jumps backwards now and then.
  const devices = [
    new Device('dev-a', () => wall + 60_000),
    new Device('dev-b', () => wall - 45_000),
    new Device('dev-c', () => (random() < 0.2 ? wall - 100_000 : wall)),
  ];
  const [first] = devices;
  for (const id of ASSETS) first!.make({ t: 'set', kind: 'asset', id, fields: { fileId: `file-${id}`, rating: 0 } });
  for (const [i, id] of VERSIONS.entries()) {
    first!.make({ t: 'set', kind: 'version', id, fields: { assetId: ASSETS[i]!, name: 'Original' } });
  }
  first!.make({ t: 'set', kind: 'album', id: 'al1', fields: { name: 'Trip' } });

  for (let step = 0; step < 400; step++) {
    wall += Math.floor(random() * 50);
    const device = pickOne(random, devices);
    if (random() < 0.2) {
      // Partial, out-of-order gossip so later edits are causally after earlier ones elsewhere.
      const other = pickOne(random, devices);
      const some = other.made.filter(() => random() < 0.5);
      device.receive(shuffled(random, some));
    } else {
      device.make(randomOp(random));
    }
  }

  const all = devices.flatMap((d) => d.made);
  for (const device of devices) {
    const delivery = shuffled(random, [...all, ...all.filter(() => random() < 0.3)]);
    // Deliver in random batch sizes, as segments would arrive.
    while (delivery.length > 0) device.receive(delivery.splice(0, 1 + Math.floor(random() * 40)));
  }
  return {
    views: devices.map((d) => canonicalView(d.cache.view)),
    serialized: devices.map((d) => {
      const out: unknown[] = [];
      for (const kind of ['asset', 'version', 'album', 'setting'] as const) {
        for (const id of [...d.store.ids(kind)].sort()) {
          const r = d.store.get(kind, id)!;
          out.push([
            kind,
            id,
            [...r.fields].sort(([a], [b]) => (a < b ? -1 : 1)),
            [...r.sets].sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, m]) => [n, [...m].sort(([a], [b]) => (a < b ? -1 : 1))]),
          ]);
        }
      }
      return out;
    }),
  };
}

describe('MergeStore', () => {
  it('converges for any delivery order, with duplicates (seeded property test)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { views, serialized } = runScenario(seed);
      expect(views[1], `seed ${seed}`).toEqual(views[0]);
      expect(views[2], `seed ${seed}`).toEqual(views[0]);
      expect(serialized[1], `seed ${seed}`).toEqual(serialized[0]);
      expect(serialized[2], `seed ${seed}`).toEqual(serialized[0]);
    }
  });

  it('is idempotent', () => {
    const d = new Device('dev', () => 10);
    const env = d.make({ t: 'set', kind: 'asset', id: 'x', fields: { fileId: 'f', rating: 3 } });
    expect(d.store.applyOps([env])).toEqual([]);
  });

  it('breaks equal-HLC ties by op id', () => {
    const fields = (rating: number): Op => ({ t: 'set', kind: 'asset', id: 'x', fields: { fileId: 'f', rating } });
    const hlc = '000000000000010-00000-dev';
    const a: OpEnvelope = { id: 'dev:1', device: 'dev', seq: 1, hlc, v: 1, op: fields(1) };
    const b: OpEnvelope = { id: 'dev:2', device: 'dev', seq: 2, hlc, v: 1, op: fields(2) };
    const s1 = new MergeStore();
    s1.applyOps([a, b]);
    const s2 = new MergeStore();
    s2.applyOps([b, a]);
    expect(s1.get('asset', 'x')?.fields.get('rating')?.value).toBe(2);
    expect(s2.get('asset', 'x')?.fields.get('rating')?.value).toBe(2);
  });

  it('round trips through serialize', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { fileId: 'f', title: 'T' } });
    d.make({ t: 'member', kind: 'asset', id: 'x', set: 'keywords', member: 'k', present: true });
    d.make({ t: 'set', kind: 'version', id: 'v', fields: { assetId: 'x', 'recipe.tone.exposure': 1 } }, { id: 's', label: 'L' });
    const copy = MergeStore.deserialize(JSON.parse(JSON.stringify(d.store.serialize())));
    expect(canonicalView(new ViewCache(copy).view)).toEqual(canonicalView(d.cache.view));
    expect(copy.recipeWrites('v')).toEqual(d.store.recipeWrites('v'));
    expect(copy.maxHlc).toBe(d.store.maxHlc);
  });

  it('keeps the creating write whole and later writes beside it, in any order', () => {
    const env = (seq: number, hlc: string, fields: Record<string, Json>): OpEnvelope => ({
      id: `dev:${seq}`,
      device: 'dev',
      seq,
      hlc: `00000000000000${hlc}-00000-dev`,
      v: 1,
      op: { t: 'set', kind: 'asset', id: 'x', fields },
    });
    const create = env(1, '1', { fileId: 'f', rating: 0, title: '' });
    const rate = env(2, '3', { rating: 4 });
    const stale = env(3, '2', { rating: 1, title: 'Old' });
    for (const order of [
      [create, rate, stale],
      [stale, rate, create],
      [rate, create, stale],
    ]) {
      const s = new MergeStore();
      s.applyOps(order);
      const r = s.get('asset', 'x')!;
      expect(r.fields.value('rating')).toBe(4);
      expect(r.fields.value('title')).toBe('Old');
      expect(stampOpId(r.fields.get('fileId')!.stamp)).toBe('dev:1');
      expect(Object.fromEntries([...r.fields].map(([p, reg]) => [p, reg.value]))).toEqual({ fileId: 'f', rating: 4, title: 'Old' });
      const values: Record<string, Json> = {};
      r.fields.forEachValue((v, p) => (values[p] = v));
      expect(values).toEqual({ fileId: 'f', rating: 4, title: 'Old' });
      // The serialized form holds each path once, with the write that set it.
      const copy = MergeStore.deserialize(JSON.parse(JSON.stringify(s.serialize())));
      expect([...copy.get('asset', 'x')!.fields].sort()).toEqual([...r.fields].sort());
    }
    // The op's own fields object is never changed.
    expect(create.op).toEqual({ t: 'set', kind: 'asset', id: 'x', fields: { fileId: 'f', rating: 0, title: '' } });
  });

  it('folds a replayed or late recipe write into the base, not back into the log', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'version', id: 'v', fields: { assetId: 'x' } });
    for (let i = 0; i < 260; i++) {
      d.make({ t: 'set', kind: 'version', id: 'v', fields: { 'recipe.tone.exposure': i / 100 } }, { id: `s${i}`, label: 'Exposure' });
    }
    const log = d.store.recipeWrites('v');
    const kept = log.length;
    expect(kept).toBeLessThan(250);
    const firstKept = log[0]!;
    // A segment read again: the folded writes do not come back into the log.
    d.receive(d.made.slice(1, 40));
    expect(d.store.recipeWrites('v').length).toBe(kept);
    expect(d.store.recipeWrites('v')[0]).toBe(firstKept);
    // The watermark survives a round trip.
    const copy = MergeStore.deserialize(JSON.parse(JSON.stringify(d.store.serialize())));
    copy.applyOps(d.made.slice(1, 40));
    expect(copy.recipeWrites('v').length).toBe(kept);
    expect(copy.foldedRecipeValue('v', 'tone.exposure')).toBe(d.store.foldedRecipeValue('v', 'tone.exposure'));
  });

  it('gives the rows of what changed, which rebuild the same store', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { ...CREATING, fileId: 'f', primaryVersionId: 'v' } });
    d.make({ t: 'set', kind: 'asset', id: 'y', fields: { ...CREATING, fileId: 'g', primaryVersionId: 'w' } });
    d.make({ t: 'set', kind: 'version', id: 'v', fields: { assetId: 'x', 'recipe.tone.exposure': 1 } }, { id: 's', label: 'L' });
    const all = d.store.takeRows();
    expect(all.map((r) => r.key).sort()).toEqual(['asset/x', 'asset/y', 'history/v', 'version/v']);
    expect(d.store.takeRows()).toEqual([]);

    d.make({ t: 'member', kind: 'asset', id: 'y', set: 'keywords', member: 'k', present: true });
    const changed = d.store.takeRows();
    expect(changed.map((r) => r.key)).toEqual(['asset/y']);
    // A failed save puts its rows back.
    d.store.markDirty(['asset/y', 'history/v']);
    expect(d.store.takeRows().map((r) => r.key).sort()).toEqual(['asset/y', 'history/v']);

    const byKey = new Map([...all, ...changed].map((r) => [r.key, r]));
    const copy = MergeStore.fromRows(JSON.parse(JSON.stringify([...byKey.values()])), null);
    expect(canonicalView(new ViewCache(copy).view)).toEqual(canonicalView(d.cache.view));
    expect(copy.recipeWrites('v')).toEqual(d.store.recipeWrites('v'));
    // Rows can be saved ahead of the clock mark; the bound is the newest stamp in them.
    expect(copy.maxHlc).toBe(d.store.maxHlc);

    copy.markAllDirty();
    expect(copy.takeRows().length).toBe(4);
    expect(() => MergeStore.fromRows([{ key: 'asset/x', stamps: ['bad'] }], null)).toThrow();
  });

  it('shares small flat values a load reads, and the view uses them as they are', () => {
    const d = new Device('dev', () => 10);
    const camera = { make: 'FUJIFILM', model: 'X-T5' };
    const exposure = { iso: 200, shutter: '1/250', aperture: 2.8, focalLength: 33 };
    for (const id of ['x', 'y']) {
      d.make({ t: 'set', kind: 'asset', id, fields: { ...CREATING, fileId: id, camera: { ...camera }, exposure: { ...exposure } } });
    }
    const copy = MergeStore.deserialize(JSON.parse(JSON.stringify(d.store.serialize())));
    const x = copy.get('asset', 'x')!.fields;
    const y = copy.get('asset', 'y')!.fields;
    expect(x.value('camera')).toBe(y.value('camera'));
    expect(x.value('exposure')).toBe(y.value('exposure'));
    const view = new ViewCache(copy).view;
    expect(view.assets.get(readId('x'))!.camera).toBe(view.assets.get(readId('y'))!.camera);
    expect(view.assets.get(readId('x'))!.camera).toEqual(camera);
    expect(view.assets.get(readId('x'))!.exposure).toEqual(exposure);
  });

  it('rejects malformed serialized data', () => {
    expect(() => MergeStore.deserialize(null)).toThrow();
    expect(() => MergeStore.deserialize({ format: 3 })).toThrow();
    expect(() =>
      MergeStore.deserialize({ format: 2, maxHlc: null, stamps: [], entities: [{ kind: 'nope', id: 'x', writes: [], sets: [] }], history: [] }),
    ).toThrow();
    expect(() =>
      MergeStore.deserialize({
        format: 2,
        maxHlc: null,
        stamps: ['bad-hlc op'],
        entities: [{ kind: 'asset', id: 'x', writes: [[0, { rating: 1 }]], sets: [] }],
        history: [],
      }),
    ).toThrow();
  });
});

describe('ViewCache', () => {
  it('keeps identity for unchanged entities and replaces the view only on change', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { ...CREATING, fileId: 'f1', primaryVersionId: 'vx' } });
    d.make({ t: 'set', kind: 'asset', id: 'y', fields: { ...CREATING, fileId: 'f2', primaryVersionId: 'vy' } });
    const before = d.cache.view;
    const y = before.assets.get(readId('y'));
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { rating: 4 } });
    const after = d.cache.view;
    expect(after).not.toBe(before);
    expect(after.assets.get(readId('y'))).toBe(y);
    expect(after.assets.get(readId('x'))?.rating).toBe(4);
    expect(after.versions).toBe(before.versions);
    const env = d.made[d.made.length - 1]!;
    d.receive([env]);
    expect(d.cache.view).toBe(after);
  });

  it('hides entities whose creating fields have not arrived', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { rating: 5 } });
    expect(d.cache.view.assets.size).toBe(0);
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { fileId: 'f' } });
    // Without its kind, format and primary version it is not one to show yet.
    expect(d.cache.view.assets.size).toBe(0);
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { ...CREATING } });
    expect(d.cache.view.assets.get(readId('x'))?.rating).toBe(5);
  });

  it('leaves out an asset of a kind or format this build does not know, until it is updated', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { ...CREATING, fileId: 'f', format: 'jpeg-2030' } });
    d.make({ t: 'set', kind: 'asset', id: 'y', fields: { ...CREATING, fileId: 'g', kind: 'hologram' } });
    expect(d.cache.view.assets.size).toBe(0);
  });

  it('leaves out an asset with no checksum, and gives only a document a source and a render', () => {
    const d = new Device('dev', () => 10);
    const { sha256: _none, ...noChecksum } = CREATING;
    d.make({ t: 'set', kind: 'asset', id: 'x', fields: { ...noChecksum, fileId: 'f' } });
    d.make({ t: 'set', kind: 'asset', id: 'y', fields: { ...CREATING, fileId: 'g', sha256: '' } });
    expect(d.cache.view.assets.size).toBe(0);
    const source = { assetId: 'x', versionId: 'v', recipeHash: 'r' };
    d.make({ t: 'set', kind: 'asset', id: 'o', fields: { ...CREATING, fileId: 'h', source, renderFileId: 'render' } });
    d.make({ t: 'set', kind: 'asset', id: 'd', fields: { ...CREATING, kind: 'document', fileId: 'i', source, renderFileId: 'render' } });
    expect(d.cache.view.assets.get(readId('o'))).toMatchObject({ kind: 'original', source: null, renderFileId: null });
    expect(d.cache.view.assets.get(readId('d'))).toMatchObject({ kind: 'document', source, renderFileId: 'render' });
  });

  it('shares one recipe among versions with the same few leaves', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'version', id: 'v1', fields: { assetId: 'x', 'recipe.pipeline': 1 } });
    d.make({ t: 'set', kind: 'version', id: 'v2', fields: { assetId: 'y', 'recipe.pipeline': 1 } });
    d.make({ t: 'set', kind: 'version', id: 'v3', fields: { assetId: 'z', 'recipe.pipeline': 1, 'recipe.tone.exposure': 1 } });
    const { versions } = d.cache.view;
    expect(versions.get(readId('v1'))!.recipe).toBe(versions.get(readId('v2'))!.recipe);
    expect(versions.get(readId('v3'))!.recipe).not.toBe(versions.get(readId('v1'))!.recipe);
    expect(versions.get(readId('v3'))!.recipe.tone.exposure).toBe(1);
  });

  it('builds the recipe from recipe fields with clamping', () => {
    const d = new Device('dev', () => 10);
    d.make({ t: 'set', kind: 'version', id: 'v', fields: { assetId: 'x', 'recipe.tone.exposure': 99, 'recipe.color.vibrance': 20 } });
    const v = d.cache.view.versions.get(readId('v'));
    expect(v?.recipe.tone.exposure).toBe(5);
    expect(v?.recipe.color.vibrance).toBe(20);
  });
});
