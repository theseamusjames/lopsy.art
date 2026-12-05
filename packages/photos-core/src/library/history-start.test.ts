import { describe, expect, it } from 'vitest';
import { newId } from './ids';
import { MemoryLocalStore } from './local-store';
import { addArea, DEFAULT_RECIPE, recipeHash, recipeWithChanges } from './recipe';
import { openLibrary } from './session';
import { TestAdapter } from './test-support/test-adapter';
import type { LibrarySession, NewAsset, VersionId } from './types';
import { readId } from '../core/id';

function photo(n: number): NewAsset {
  return {
    kind: 'original',
    fileId: readId(`file-${n}`),
    sha256: String(n).padStart(64, '0'),
    fileName: `IMG_${n}.JPG`,
    byteSize: 1,
    format: 'jpeg',
    mimeType: 'image/jpeg',
    capturedAt: null,
    importedAt: '2026-12-05T00:00:00.000Z',
    importId: 'imp',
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
}

async function oneDevice(store = new MemoryLocalStore(), adapter = new TestAdapter()) {
  let t = 1_000_000;
  const s = await openLibrary({ adapter, store, autoSync: false, now: () => (t += 10) });
  return { s, store, adapter };
}

async function sync(...sessions: LibrarySession[]) {
  for (const s of sessions) await s.syncNow();
  for (const s of sessions) await s.syncNow();
}

const recipeOf = (s: LibrarySession, id: VersionId) => s.getView().versions.get(id)!.recipe;

/** Three edits: exposure, a crop and a mask. */
function edit(s: LibrarySession, versionId: VersionId): string {
  s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure +1.00');
  s.editRecipe(versionId, { 'framing.crop': { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } }, 'Crop');
  const made = addArea(recipeOf(s, versionId), 'radial', newId(2_000_000))!;
  s.editRecipe(versionId, made.values, 'Add mask');
  return made.id;
}

describe('Reset to current values', () => {
  it('keeps the recipe and its previews, and leaves nothing to undo or redo', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    const areaId = edit(s, versionId);
    s.setPreviews(versionId, { thumb: { fileId: readId('t'), recipeHash: recipeHash(recipeOf(s, versionId)), pipeline: DEFAULT_RECIPE.pipeline, width: 512, height: 512 } });
    expect(s.undo(versionId)).toBe(true); // the mask undone: a redo is waiting
    const before = s.getView().versions.get(versionId)!;

    expect(s.resetHistory(versionId)).toBe(true);

    const after = s.getView().versions.get(versionId)!;
    expect(after.recipe).toEqual(before.recipe);
    expect(after.thumb).toEqual(before.thumb);
    expect(after.editedAt).toBe(before.editedAt);
    expect(s.history(versionId)).toEqual([]);
    expect(s.historyStart(versionId)).toEqual({ from: 'kept', isOriginal: false });
    expect(s.undo(versionId)).toBe(false);
    expect(s.redo(versionId)).toBe(false);
    expect(s.goTo(versionId, null)).toBe(false);
    expect(recipeOf(s, versionId)).toEqual(before.recipe);
    expect(recipeOf(s, versionId).areas[areaId]).toBeUndefined();
    expect(recipeOf(s, versionId).framing.crop).toEqual({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 });
  });

  it('starts the history at the kept values: a later step undoes back to them, no further', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    edit(s, versionId);
    s.resetHistory(versionId);
    const kept = recipeOf(s, versionId);
    s.editRecipe(versionId, { 'tone.exposure': -2, 'tone.contrast': 30 }, 'Tone');
    expect(s.history(versionId).map((h) => h.label)).toEqual(['Tone']);
    expect(s.undo(versionId)).toBe(true);
    expect(recipeOf(s, versionId)).toEqual(kept);
    expect(s.undo(versionId)).toBe(false);
    expect(s.redo(versionId)).toBe(true);
    expect(recipeOf(s, versionId).tone).toMatchObject({ exposure: -2, contrast: 30 });
  });

  it('does nothing, and writes nothing, when the history is already empty', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    const pending = s.getSyncStatus().pendingOps;
    expect(s.resetHistory(versionId)).toBe(false);
    s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure');
    expect(s.resetHistory(versionId)).toBe(true);
    const afterOne = s.getSyncStatus().pendingOps;
    expect(afterOne).toBe(pending + 2);
    expect(s.resetHistory(versionId)).toBe(false);
    expect(s.getSyncStatus().pendingOps).toBe(afterOne);
  });

  it('clears again after more steps: each reset is a new start', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'tone.exposure': 1 }, 'One');
    s.resetHistory(versionId);
    s.editRecipe(versionId, { 'tone.exposure': 2 }, 'Two');
    expect(s.resetHistory(versionId)).toBe(true);
    expect(s.history(versionId)).toEqual([]);
    expect(s.undo(versionId)).toBe(false);
    expect(recipeOf(s, versionId).tone.exposure).toBe(2);
  });
});

describe('Revert to original', () => {
  it('takes every edit off, masks and crop included, and leaves nothing to undo or redo', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    edit(s, versionId);
    s.undo(versionId);
    expect(s.historyStart(versionId).isOriginal).toBe(false);

    expect(s.revertToOriginal(versionId)).toBe(true);

    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(s.history(versionId)).toEqual([]);
    expect(s.historyStart(versionId)).toEqual({ from: 'original', isOriginal: true });
    expect(s.undo(versionId)).toBe(false);
    expect(s.redo(versionId)).toBe(false);
    expect(s.goTo(versionId, null)).toBe(false);
    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
  });

  it('goes back to the recipe a version was made with, not the default', async () => {
    const { s } = await oneDevice();
    const { assetId } = s.addAsset(photo(1));
    const made = recipeWithChanges(DEFAULT_RECIPE, { 'tone.exposure': 0.5, 'framing.rotate': 90 });
    const copy = s.createVersion(assetId, 'Copy', made);
    s.editRecipe(copy, { 'tone.exposure': 2, 'tone.contrast': 10 }, 'Tone');
    expect(s.revertToOriginal(copy)).toBe(true);
    expect(recipeHash(recipeOf(s, copy))).toBe(recipeHash(made));
  });

  it('goes to the original past a Reset to current values, which then reads as the original start', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    edit(s, versionId);
    s.resetHistory(versionId);
    expect(s.historyStart(versionId)).toEqual({ from: 'kept', isOriginal: false });
    // Nothing in the history, but the recipe is not the original: there is something to revert.
    expect(s.revertToOriginal(versionId)).toBe(true);
    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(s.historyStart(versionId)).toEqual({ from: 'original', isOriginal: true });
  });

  it('keeps the version pipeline it was made with', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    const pipeline = recipeOf(s, versionId).pipeline;
    s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure');
    s.revertToOriginal(versionId);
    expect(recipeOf(s, versionId).pipeline).toBe(pipeline);
  });

  it('does nothing, and writes nothing, on a version with no edits and no history', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    const pending = s.getSyncStatus().pendingOps;
    expect(s.revertToOriginal(versionId)).toBe(false);
    expect(s.getSyncStatus().pendingOps).toBe(pending);
  });

  it('clears a history whose steps were all undone, with the recipe already the original', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure');
    s.undo(versionId);
    expect(s.historyStart(versionId).isOriginal).toBe(true);
    expect(s.revertToOriginal(versionId)).toBe(true);
    expect(s.history(versionId)).toEqual([]);
    expect(s.redo(versionId)).toBe(false);
  });

  it('edits after a revert undo back to the original', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    edit(s, versionId);
    s.revertToOriginal(versionId);
    s.editRecipe(versionId, { 'tone.exposure': 0.3 }, 'Exposure');
    expect(s.undo(versionId)).toBe(true);
    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(s.undo(versionId)).toBe(false);
  });
});

describe('a cleared history on reload and on another device', () => {
  it('stays cleared after a reload', async () => {
    const adapter = new TestAdapter();
    const store = new MemoryLocalStore();
    const { s } = await oneDevice(store, adapter);
    const { versionId, assetId } = s.addAsset(photo(1));
    const copy = s.createVersion(assetId, 'Copy');
    edit(s, versionId);
    edit(s, copy);
    s.resetHistory(versionId);
    s.revertToOriginal(copy);
    const recipe = recipeOf(s, versionId);
    await s.syncNow();
    await s.close();

    const { s: again } = await oneDevice(store, adapter);
    expect(again.history(versionId)).toEqual([]);
    expect(again.history(copy)).toEqual([]);
    expect(again.historyStart(versionId)).toEqual({ from: 'kept', isOriginal: false });
    expect(again.historyStart(copy)).toEqual({ from: 'original', isOriginal: true });
    expect(again.undo(versionId)).toBe(false);
    expect(again.undo(copy)).toBe(false);
    expect(recipeOf(again, versionId)).toEqual(recipe);
    await again.close();
  });

  it('is cleared on another device too, which keeps the same recipe and can undo none of its own old steps', async () => {
    const adapter = new TestAdapter();
    const { s: a } = await oneDevice(new MemoryLocalStore(), adapter);
    const { s: b } = await oneDevice(new MemoryLocalStore(), adapter);
    const { versionId } = a.addAsset(photo(1));
    await sync(a, b);
    a.editRecipe(versionId, { 'tone.exposure': 1 }, 'A exposure');
    b.editRecipe(versionId, { 'tone.contrast': 20 }, 'B contrast');
    await sync(a, b);
    expect(b.history(versionId)).toHaveLength(2);

    a.resetHistory(versionId);
    await sync(a, b);
    expect(b.history(versionId)).toEqual([]);
    expect(b.undo(versionId)).toBe(false);
    expect(b.historyStart(versionId)).toEqual(a.historyStart(versionId));
    expect(recipeOf(b, versionId)).toEqual(recipeOf(a, versionId));

    b.revertToOriginal(versionId);
    await sync(b, a);
    expect(a.history(versionId)).toEqual([]);
    expect(a.undo(versionId)).toBe(false);
    expect(recipeHash(recipeOf(a, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(recipeOf(a, versionId)).toEqual(recipeOf(b, versionId));
  });

  it('leaves a step another device made before the reset, arriving late, out of the history; its value still applies', async () => {
    const adapter = new TestAdapter();
    let ta = 1_000_000;
    let tb = 1_000_000;
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => ta });
    const b = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => tb });
    const { versionId } = a.addAsset(photo(1));
    await sync(a, b);
    // B edits offline, earlier by the clock than A's reset.
    tb += 1000;
    b.editRecipe(versionId, { 'tone.contrast': 20 }, 'B contrast');
    ta += 2000;
    a.editRecipe(versionId, { 'tone.exposure': 1 }, 'A exposure');
    ta += 1000;
    a.resetHistory(versionId);
    await sync(b, a);
    await sync(a, b);
    for (const s of [a, b]) {
      expect(s.history(versionId)).toEqual([]);
      expect(recipeOf(s, versionId).tone).toMatchObject({ exposure: 1, contrast: 20 });
    }
  });

  it('leaves every other version exactly as it was, in memory and as stored', async () => {
    const store = new MemoryLocalStore();
    const adapter = new TestAdapter();
    const { s } = await oneDevice(store, adapter);
    const { versionId, assetId } = s.addAsset(photo(1));
    const sibling = s.createVersion(assetId, 'Sibling');
    const other = s.addAsset(photo(2)).versionId;
    for (const id of [versionId, sibling, other]) edit(s, id);
    s.undo(sibling);
    await s.syncNow();
    const rowsOf = async () => {
      const saved = await store.load(s.libraryId);
      return JSON.stringify((saved?.state?.rows ?? []).filter((r) => r.key.endsWith(sibling) || r.key.endsWith(other)));
    };
    const views = () => JSON.stringify([sibling, other].map((id) => [s.getView().versions.get(id), s.history(id), s.historyStart(id)]));
    const rowsBefore = await rowsOf();
    const viewsBefore = views();
    expect(rowsBefore).toContain(`history/${sibling}`);

    s.resetHistory(versionId);
    s.editRecipe(versionId, { 'tone.exposure': 3 }, 'Exposure');
    s.revertToOriginal(versionId);
    await s.syncNow();

    expect(views()).toBe(viewsBefore);
    expect(await rowsOf()).toBe(rowsBefore);
    await s.close();
  });
});
