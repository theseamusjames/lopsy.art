import { describe, expect, it } from 'vitest';
import { HybridClock } from './hlc';
import { newId, newShortId } from './ids';
import { MAX_LINE_LENGTH } from './journal';
import { MemoryLocalStore, type LocalStorePatch } from './local-store';
import { MergeStore } from './merge-store';
import { PresetTooLargeError, presetFits } from './presets';
import {
  addArea,
  addComponent,
  BASE_COMPONENT,
  clearStrokesValues,
  DEFAULT_RECIPE,
  duplicateArea,
  liveAreas,
  pickGroups,
  recipeFromPaths,
  recipeToPaths,
  strokeValues,
  type BrushStroke,
  type BrushStrokeShape,
  type Recipe,
  recipeWithChanges,
} from './recipe';
import { openLibrary, type PhotosLibrarySession } from './session';
import { TestAdapter } from './test-support/test-adapter';
import type { Json, NewAsset, OpEnvelope } from './types';
import { LIMITS } from './validate';
import { readId } from '../core/id';

const PHOTO: NewAsset = {
  kind: 'original',
  fileId: readId('f'),
  sha256: 'a'.repeat(64),
  fileName: 'A.JPG',
  byteSize: 1,
  format: 'jpeg',
  mimeType: 'image/jpeg',
  capturedAt: null,
  importedAt: '2026-11-18T00:00:00.000Z',
  importId: 'i',
  width: null,
  height: null,
  orientation: 1,
  camera: null,
  lens: null,
  exposure: null,
  gps: null,
  pairedWith: null,
  source: null,
  renderFileId: null,
};

/** A store that keeps every envelope the session writes, to look at the ops themselves. */
class RecordingStore extends MemoryLocalStore {
  readonly written: OpEnvelope[] = [];

  override async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    if (patch.appendOutbox) this.written.push(...patch.appendOutbox);
    return super.write(libraryId, patch);
  }
}

interface Devices {
  readonly a: PhotosLibrarySession;
  readonly b: PhotosLibrarySession;
  readonly store: RecordingStore;
  readonly versionId: string;
}

async function twoDevices(): Promise<Devices> {
  const adapter = new TestAdapter();
  let wall = 1_000_000;
  const store = new RecordingStore();
  const a = await openLibrary({ adapter, store, autoSync: false, now: () => (wall += 10) });
  const b = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => (wall += 10) + 1 });
  const { versionId } = a.addAsset(PHOTO);
  await a.syncNow();
  await b.syncNow();
  return { a, b, store, versionId };
}

async function exchange(a: PhotosLibrarySession, b: PhotosLibrarySession): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await a.syncNow();
    await b.syncNow();
  }
}

const recipeOf = (s: PhotosLibrarySession, versionId: string): Recipe => s.getView().versions.get(readId(versionId))!.recipe;

/** A 400-point stroke, a few kilobytes as a leaf, different for each `seed`. */
function longStroke(seed: number): BrushStrokeShape {
  const p = Array.from({ length: 400 }, (_, i) => [
    Math.round(2000 + 35 * i + 900 * Math.sin((i + seed) / 7)),
    Math.round(3000 + 25 * i + 700 * Math.cos((i + seed) / 5)),
  ]).flat();
  return { p, s: 0.01, f: 30, w: 80, e: false, r: Array.from({ length: 400 }, (_, i) => 30 + ((i * 7 + seed) % 70)) };
}

const DOT = (seed: number): BrushStrokeShape => ({ p: [seed * 10, seed * 20], s: 0.01, f: 0, w: 100, e: false });

/** The ops written for the step labelled `label`. */
async function opsOf(d: Devices, label: string): Promise<OpEnvelope[]> {
  await d.a.whenDurable();
  return d.store.written.filter((e) => e.step?.label === label);
}

function expectWritable(ops: readonly OpEnvelope[]): void {
  for (const e of ops) {
    expect(e.op.t === 'set' && Object.keys(e.op.fields).length).toBeLessThanOrEqual(LIMITS.fieldsPerOp);
    expect(JSON.stringify(e).length).toBeLessThanOrEqual(MAX_LINE_LENGTH);
  }
  expect(new Set(ops.map((e) => e.step?.id)).size).toBe(1);
}

function strokesOf(recipe: Recipe, areaId: string, componentId: string): readonly BrushStroke[] {
  const c = recipe.areas[areaId]?.components.find((x) => x.id === componentId);
  return c?.kind === 'brush' ? c.strokes : [];
}

describe('large changes are written as several ops', () => {
  it('setRecipe on a version with eight masks: Flip writes them all, in pieces of one step', async () => {
    const d = await twoDevices();
    const { a, b, versionId } = d;
    for (let i = 0; i < 8; i++) a.editRecipe(readId(versionId), addArea(recipeOf(a, versionId), i % 2 ? 'radial' : 'linear', newId(2_000_000 + i))!.values, 'Add mask');
    const recipe = recipeOf(a, versionId);
    expect(liveAreas(recipe)).toHaveLength(8);
    a.setRecipe(readId(versionId), recipeWithChanges(recipe, { 'framing.flipH': true }), 'Flip');
    const ops = await opsOf(d, 'Flip');
    expect(ops.length).toBeGreaterThan(1);
    expectWritable(ops);
    // Every piece carries the same "last edited" stamp.
    const stamps = new Set(ops.map((e) => (e.op.t === 'set' ? e.op.fields['editedAt'] : undefined)));
    expect(stamps.size).toBe(1);
    expect([...stamps][0]).toBe(a.getView().versions.get(readId(versionId))!.editedAt);
    await exchange(a, b);
    for (const s of [a, b]) {
      expect(recipeOf(s, versionId).framing.flipH).toBe(true);
      expect(recipeOf(s, versionId).areas).toEqual(recipe.areas);
    }
    expect(a.undo(readId(versionId))).toBe(true);
    expect(recipeOf(a, versionId).framing.flipH).toBe(false);
  });

  it('an edit of 450 fields is one history step, undone and redone whole, on two devices', async () => {
    const d = await twoDevices();
    const { a, b, versionId } = d;
    const made = addArea(DEFAULT_RECIPE, 'brush', newId(2_000_000))!;
    a.editRecipe(readId(versionId), made.values, 'Add mask');
    const part = addComponent(recipeOf(a, versionId), made.id, 'brush', newShortId(2_000_001), 'add')!;
    a.editRecipe(readId(versionId), part.values, 'Add to mask');
    // A first big step: 220 strokes on the base.
    const baseIds = Array.from({ length: 220 }, (_, i) => newShortId(2_000_100 + i));
    const first: Record<string, Json> = {};
    baseIds.forEach((sid, i) => Object.assign(first, strokeValues(made.id, BASE_COMPONENT, sid, DOT(i))));
    a.editRecipe(readId(versionId), first, 'Paint');
    const afterFirst = recipeOf(a, versionId);
    // The step to undo: every base stroke changed, and 230 new on the part.
    const partIds = Array.from({ length: 230 }, (_, i) => newShortId(2_001_000 + i));
    const second: Record<string, Json> = {};
    baseIds.forEach((sid, i) => Object.assign(second, strokeValues(made.id, BASE_COMPONENT, sid, DOT(i + 1000))));
    partIds.forEach((sid, i) => Object.assign(second, strokeValues(made.id, part.id, sid, DOT(i))));
    expect(Object.keys(second)).toHaveLength(450);
    const stepsBefore = a.history(readId(versionId)).length;
    a.editRecipe(readId(versionId), second, 'Paint more');
    const ops = await opsOf(d, 'Paint more');
    expect(ops.length).toBe(3);
    expectWritable(ops);
    expect(a.history(readId(versionId))).toHaveLength(stepsBefore + 1);
    const afterSecond = recipeOf(a, versionId);
    expect(strokesOf(afterSecond, made.id, part.id)).toHaveLength(230);

    await exchange(a, b);
    expect(recipeOf(b, versionId).areas).toEqual(afterSecond.areas);
    expect(b.history(readId(versionId)).map((s) => s.label)).toEqual(a.history(readId(versionId)).map((s) => s.label));

    // One undo restores every field, whichever piece wrote it: the base strokes to the first step's.
    expect(a.undo(readId(versionId))).toBe(true);
    expect(recipeOf(a, versionId).areas).toEqual(afterFirst.areas);
    expect(a.redo(readId(versionId))).toBe(true);
    expect(recipeOf(a, versionId).areas).toEqual(afterSecond.areas);
    expectWritable(await opsOf(d, 'Undo Paint more'));
    expectWritable(await opsOf(d, 'Redo Paint more'));
    await exchange(a, b);
    expect(recipeOf(b, versionId).areas).toEqual(afterSecond.areas);
  });

  it('duplicates a mask with a 300-stroke brush, and clears and restores the 300 strokes', async () => {
    const d = await twoDevices();
    const { a, b, versionId } = d;
    const made = addArea(DEFAULT_RECIPE, 'brush', newId(2_000_000))!;
    a.editRecipe(readId(versionId), made.values, 'Add mask');
    const paint: Record<string, Json> = {};
    for (let i = 0; i < 300; i++) Object.assign(paint, strokeValues(made.id, BASE_COMPONENT, newShortId(2_000_100 + i), longStroke(i)));
    a.editRecipe(readId(versionId), paint, 'Paint');
    expectWritable(await opsOf(d, 'Paint'));
    const painted = recipeOf(a, versionId);
    expect(strokesOf(painted, made.id, BASE_COMPONENT)).toHaveLength(300);

    const copy = duplicateArea(painted, made.id, newId(3_000_000))!;
    a.editRecipe(readId(versionId), copy.values, 'Duplicate mask');
    const dupOps = await opsOf(d, 'Duplicate mask');
    expect(dupOps.length).toBeGreaterThan(1);
    expectWritable(dupOps);
    const duplicated = recipeOf(a, versionId);
    expect(strokesOf(duplicated, copy.id, BASE_COMPONENT)).toEqual(strokesOf(painted, made.id, BASE_COMPONENT));

    a.editRecipe(readId(versionId), clearStrokesValues(duplicated, made.id, BASE_COMPONENT), 'Clear');
    expectWritable(await opsOf(d, 'Clear'));
    expect(strokesOf(recipeOf(a, versionId), made.id, BASE_COMPONENT)).toEqual([]);
    expect(a.undo(readId(versionId))).toBe(true);
    expect(recipeOf(a, versionId).areas).toEqual(duplicated.areas);
    await exchange(a, b);
    expect(recipeOf(b, versionId).areas).toEqual(duplicated.areas);
  });
});

describe('a version history fold keeps a split step whole', () => {
  it('moves the cut back past the earlier pieces of a step', () => {
    const store = new MergeStore();
    const clock = new HybridClock('dev', () => 1_000);
    let seq = 0;
    const write = (fields: Record<string, Json>, step: { id: string; label: string }) => {
      seq += 1;
      store.applyOps([{ id: `dev:${seq}`, device: 'dev', seq, hlc: clock.now(), v: 1, step, op: { t: 'set', kind: 'version', id: 'v', fields } }]);
    };
    write({ assetId: 'x' } as Record<string, Json>, { id: 'create', label: 'Create' });
    // 49 small steps, a step of three pieces, then enough small steps to fold the history.
    for (let i = 0; i < 49; i++) write({ 'recipe.tone.exposure': i / 100 }, { id: `s${i}`, label: 'Exposure' });
    for (let i = 0; i < 3; i++) write({ [`recipe.tone.contrast`]: i }, { id: 'big', label: 'Big' });
    for (let i = 0; i < 199; i++) write({ 'recipe.tone.shadows': i }, { id: `t${i}`, label: 'Shadows' });
    // 251 writes: the fold's cut would fall after the step's second piece; it keeps all three.
    const writes = store.recipeWrites('v');
    expect(writes.filter((w) => w.step?.id === 'big')).toHaveLength(3);
    expect(writes).toHaveLength(202);
    expect(writes[0]?.step?.id).toBe('big');
  });
});

describe('presets that do not fit', () => {
  it('presetFits holds a preset to what one op field may be, and savePreset refuses one that does not', async () => {
    expect(presetFits({ 'tone.exposure': 1 })).toBe(true);
    // Eight plain masks fit.
    let recipe: Recipe = DEFAULT_RECIPE;
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) {
      const made = addArea(recipe, 'brush', newId(1000 + i))!;
      ids.push(made.id);
      recipe = recipeFromPaths({ ...recipeToPaths(recipe), ...made.values });
    }
    expect(presetFits(pickGroups(recipe, ['areas']))).toBe(true);
    // A brush of long strokes does not.
    const paint: Record<string, Json> = {};
    for (let i = 0; i < 60; i++) Object.assign(paint, strokeValues(ids[0]!, BASE_COMPONENT, newShortId(5000 + i), longStroke(i)));
    const heavy = recipeFromPaths({ ...recipeToPaths(recipe), ...paint });
    const values = pickGroups(heavy, ['areas']);
    expect(presetFits(values)).toBe(false);
    const d = await twoDevices();
    expect(() => d.a.savePreset('Heavy', heavy, ['areas'])).toThrow(PresetTooLargeError);
    expect(() => d.a.savePreset('Heavy', heavy, ['areas'])).toThrow(/too large to save/);
    expect(d.a.savePreset('Light', heavy, ['tone'])).toEqual(expect.any(String));
  });
});
