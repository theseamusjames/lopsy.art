import { describe, expect, it } from 'vitest';
import { newId } from './ids';
import { MemoryLocalStore } from './local-store';
import { addArea, DEFAULT_RECIPE, recipeHash, recipeWithChanges, removeArea, removeSpot, spotValues } from './recipe';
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
const labels = (s: LibrarySession, id: VersionId) => s.history(id).map((h) => `${h.label}${h.active ? '' : ' (undone)'}`);

/** Three edits: exposure, a crop and a mask. */
function edit(s: LibrarySession, versionId: VersionId): string {
  s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure +1.00');
  s.editRecipe(versionId, { 'framing.crop': { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } }, 'Crop');
  const made = addArea(recipeOf(s, versionId), 'radial', newId(2_000_000))!;
  s.editRecipe(versionId, made.values, 'Add mask');
  return made.id;
}

/** Compacts, holding that the recipe (so its hash and previews), the previews and "Last edited" do not change. */
function compact(s: LibrarySession, versionId: VersionId): void {
  const before = s.getView().versions.get(versionId)!;
  expect(s.compactHistory(versionId)).toBe(true);
  const after = s.getView().versions.get(versionId)!;
  expect(after.recipe).toEqual(before.recipe);
  expect(recipeHash(after.recipe)).toBe(recipeHash(before.recipe));
  expect(after.thumb).toEqual(before.thumb);
  expect(after.screen).toEqual(before.screen);
  expect(after.editedAt).toBe(before.editedAt);
}

/** Undoes every step, holding that it ends at `original`, then redoes every one, holding that it ends where it began. */
function walk(s: LibrarySession, versionId: VersionId, original = DEFAULT_RECIPE): void {
  const current = recipeOf(s, versionId);
  const steps = s.history(versionId).length;
  for (let i = 0; i < steps; i++) expect(s.undo(versionId)).toBe(true);
  expect(s.undo(versionId)).toBe(false);
  expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(original));
  for (let i = 0; i < steps; i++) expect(s.redo(versionId)).toBe(true);
  expect(s.redo(versionId)).toBe(false);
  expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(current));
}

describe('Reset to current values', () => {
  it('keeps only the step that set the value in effect: +10 then +14 leaves the +14 step', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'tone.contrast': 10 }, 'Contrast +10');
    s.editRecipe(versionId, { 'tone.contrast': 14 }, 'Contrast +14');
    s.setPreviews(versionId, { thumb: { fileId: readId('t'), recipeHash: recipeHash(recipeOf(s, versionId)), pipeline: DEFAULT_RECIPE.pipeline, width: 512, height: 512 } });
    expect(s.historyState(versionId).canCompact).toBe(true);
    compact(s, versionId);
    expect(labels(s, versionId)).toEqual(['Contrast +14']);
    expect(s.historyState(versionId)).toEqual({ isOriginal: false, canCompact: false });
    // Undo goes back to the original's value, not to +10.
    expect(s.undo(versionId)).toBe(true);
    expect(recipeOf(s, versionId).tone.contrast).toBe(0);
    expect(s.redo(versionId)).toBe(true);
    expect(recipeOf(s, versionId).tone.contrast).toBe(14);
  });

  it('removes a change that was put back, and steps that were undone', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure +1.00');
    s.editRecipe(versionId, { 'tone.contrast': 20 }, 'Contrast +20');
    s.editRecipe(versionId, { 'tone.exposure': 0 }, 'Exposure 0.00');
    s.editRecipe(versionId, { 'tone.blacks': -5 }, 'Blacks −5');
    s.undo(versionId);
    expect(labels(s, versionId)).toEqual(['Exposure +1.00', 'Contrast +20', 'Exposure 0.00', 'Blacks −5 (undone)']);
    compact(s, versionId);
    expect(labels(s, versionId)).toEqual(['Contrast +20']);
    expect(s.redo(versionId)).toBe(false);
    walk(s, versionId);
  });

  it('keeps a preset, trimmed to what was not changed since, under its own name, with the later changes after it', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'tone.contrast': 20, 'color.saturation': 10, 'color.vibrance': 15 }, 'Preset: Punchy');
    s.editRecipe(versionId, { 'tone.contrast': 30 }, 'Contrast +30');
    s.editRecipe(versionId, { 'color.saturation': 5 }, 'Saturation +5');
    // Every step is in effect, if only in part: there is nothing to remove.
    expect(s.historyState(versionId).canCompact).toBe(false);
    s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure +1.00');
    s.editRecipe(versionId, { 'tone.exposure': 0 }, 'Exposure 0.00');
    compact(s, versionId);
    expect(labels(s, versionId)).toEqual(['Preset: Punchy', 'Contrast +30', 'Saturation +5']);
    // Each undo restores the original's value of what its step set: saturation back to 0, not to the preset's 10.
    expect(s.undo(versionId)).toBe(true);
    expect(recipeOf(s, versionId).color).toEqual({ vibrance: 15, saturation: 0 });
    expect(s.undo(versionId)).toBe(true);
    expect(recipeOf(s, versionId).tone.contrast).toBe(0);
    expect(s.undo(versionId)).toBe(true);
    expect(recipeOf(s, versionId).color.vibrance).toBe(0);
    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    s.redo(versionId);
    s.redo(versionId);
    s.redo(versionId);
    expect(recipeOf(s, versionId).tone.contrast).toBe(30);
    expect(recipeOf(s, versionId).color).toEqual({ vibrance: 15, saturation: 5 });
  });

  it('removes a mask that was added, adjusted and deleted', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'tone.exposure': 0.5 }, 'Exposure +0.50');
    const made = addArea(recipeOf(s, versionId), 'radial', newId(2_000_000))!;
    s.editRecipe(versionId, made.values, 'Add mask');
    s.editRecipe(versionId, { [`areas.${made.id}.adjustments.exposure`]: 1.5 }, 'Mask 1 exposure +1.50');
    s.editRecipe(versionId, removeArea(made.id), 'Delete mask');
    compact(s, versionId);
    expect(labels(s, versionId)).toEqual(['Exposure +0.50']);
    walk(s, versionId);
  });

  it('keeps a mask that was added, moved and adjusted as its making and its adjustment, each whole when undone', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    const made = addArea(recipeOf(s, versionId), 'radial', newId(2_000_000))!;
    const p = `areas.${made.id}.`;
    s.editRecipe(versionId, made.values, 'Add mask');
    s.editRecipe(versionId, { [`${p}adjustments.exposure`]: 1 }, 'Mask 1 exposure +1.00');
    const moved = { cx: 0.2, cy: 0.3, rx: 0.1, ry: 0.2, angle: 15, feather: 30 };
    s.editRecipe(versionId, { [`${p}geometry`]: moved }, 'Mask 1: move');
    s.editRecipe(versionId, { [`${p}adjustments.exposure`]: 1.5 }, 'Mask 1 exposure +1.50');
    s.editRecipe(versionId, { [`${p}adjustments.contrast`]: 10 }, 'Mask 1 contrast +10');
    const current = recipeOf(s, versionId);
    compact(s, versionId);
    // The move is part of the mask's making; the first exposure was superseded.
    expect(labels(s, versionId)).toEqual(['Add mask', 'Mask 1 exposure +1.50', 'Mask 1 contrast +10']);
    s.undo(versionId);
    s.undo(versionId);
    // With its adjustments undone, the mask is still there, where it was moved to, at the default adjustments.
    const area = recipeOf(s, versionId).areas[made.id];
    expect(area?.components[0]).toMatchObject({ kind: 'radial', geometry: moved });
    expect(area?.adjustments.exposure).toBe(0);
    expect(area?.adjustments.contrast).toBe(0);
    s.undo(versionId);
    expect(recipeOf(s, versionId).areas[made.id]).toBeUndefined();
    s.redo(versionId);
    s.redo(versionId);
    s.redo(versionId);
    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(current));
    walk(s, versionId);
  });

  it('keeps a spot fix with its moves in its making, its opacity apart, and drops one placed and removed', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    const spot = { mode: 'heal' as const, shape: { kind: 'circle' as const, cx: 0.4, cy: 0.6, r: 0.02 }, dx: 0.05, dy: -0.01, feather: 40, opacity: 100 };
    s.editRecipe(versionId, spotValues('kept', spot), 'Spot fix: heal');
    s.editRecipe(versionId, { 'spots.kept.source': { dx: -0.1, dy: 0.02 } }, 'Spot fix: move source');
    s.editRecipe(versionId, { 'spots.kept.opacity': 60 }, 'Spot fix: opacity 60');
    s.editRecipe(versionId, spotValues('gone', spot), 'Spot fix: heal');
    s.editRecipe(versionId, removeSpot('gone'), 'Spot fix: remove');
    const current = recipeOf(s, versionId);
    compact(s, versionId);
    // The move is part of the spot's making; its opacity is a setting of its own.
    expect(labels(s, versionId)).toEqual(['Spot fix: heal', 'Spot fix: opacity 60']);
    s.undo(versionId);
    expect(recipeOf(s, versionId).spots.kept).toMatchObject({ dx: -0.1, dy: 0.02, opacity: 100 });
    s.undo(versionId);
    expect(recipeOf(s, versionId).spots).toEqual({});
    s.redo(versionId);
    s.redo(versionId);
    expect(recipeOf(s, versionId)).toEqual(current);
    walk(s, versionId);
  });

  it('keeps the last of two crops', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'framing.crop': { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } }, 'Crop');
    s.editRecipe(versionId, { 'framing.rotate': 90 }, 'Rotate right');
    s.editRecipe(versionId, { 'framing.crop': { x: 0.2, y: 0.2, width: 0.6, height: 0.4 } }, 'Crop again');
    compact(s, versionId);
    expect(labels(s, versionId)).toEqual(['Rotate right', 'Crop again']);
    walk(s, versionId);
  });

  it('walks back to the original a version was made with, and forward to the current edit', async () => {
    const { s } = await oneDevice();
    const { assetId } = s.addAsset(photo(1));
    const made = recipeWithChanges(DEFAULT_RECIPE, { 'tone.exposure': 0.5, 'tone.contrast': 5 });
    const copy = s.createVersion(assetId, 'Copy', made);
    s.editRecipe(copy, { 'tone.exposure': 1 }, 'Exposure +1.00');
    s.editRecipe(copy, { 'tone.contrast': 5 }, 'Contrast +5');
    s.editRecipe(copy, { 'tone.exposure': 2 }, 'Exposure +2.00');
    edit(s, copy);
    compact(s, copy);
    // Contrast +5 set what the version was made with, and Exposure +1.00 (from `edit`) is the exposure in effect.
    expect(labels(s, copy)).toEqual(['Exposure +1.00', 'Crop', 'Add mask']);
    walk(s, copy, made);
  });

  it('does nothing, and writes nothing, when every step is in effect', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    expect(s.compactHistory(versionId)).toBe(false);
    edit(s, versionId);
    const pending = s.getSyncStatus().pendingOps;
    expect(s.historyState(versionId).canCompact).toBe(false);
    expect(s.compactHistory(versionId)).toBe(false);
    expect(s.getSyncStatus().pendingOps).toBe(pending);
  });

  it('can be done again after more edits', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    s.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure +1.00');
    s.editRecipe(versionId, { 'tone.exposure': 2 }, 'Exposure +2.00');
    compact(s, versionId);
    s.editRecipe(versionId, { 'tone.contrast': 10 }, 'Contrast +10');
    s.editRecipe(versionId, { 'tone.exposure': 3 }, 'Exposure +3.00');
    compact(s, versionId);
    expect(labels(s, versionId)).toEqual(['Contrast +10', 'Exposure +3.00']);
    walk(s, versionId);
  });
});

describe('Revert to original', () => {
  it('takes every edit off, masks and crop included, and leaves nothing to undo or redo', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    edit(s, versionId);
    s.undo(versionId);
    expect(s.historyState(versionId).isOriginal).toBe(false);

    expect(s.revertToOriginal(versionId)).toBe(true);

    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(s.history(versionId)).toEqual([]);
    expect(s.historyState(versionId)).toEqual({ isOriginal: true, canCompact: false });
    expect(s.undo(versionId)).toBe(false);
    expect(s.redo(versionId)).toBe(false);
    expect(s.goTo(versionId, null)).toBe(false);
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

  it('goes to the original after a Reset to current values', async () => {
    const { s } = await oneDevice();
    const { versionId } = s.addAsset(photo(1));
    edit(s, versionId);
    s.editRecipe(versionId, { 'tone.exposure': 2 }, 'Exposure +2.00');
    compact(s, versionId);
    expect(s.revertToOriginal(versionId)).toBe(true);
    expect(recipeHash(recipeOf(s, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(s.history(versionId)).toEqual([]);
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
    expect(s.historyState(versionId).isOriginal).toBe(true);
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

describe('a reduced or cleared history on reload and on another device', () => {
  it('is the same after a reload', async () => {
    const adapter = new TestAdapter();
    const store = new MemoryLocalStore();
    const { s } = await oneDevice(store, adapter);
    const { versionId, assetId } = s.addAsset(photo(1));
    const copy = s.createVersion(assetId, 'Copy');
    edit(s, versionId);
    s.editRecipe(versionId, { 'tone.exposure': 2 }, 'Exposure +2.00');
    edit(s, copy);
    compact(s, versionId);
    s.revertToOriginal(copy);
    const recipe = recipeOf(s, versionId);
    const list = labels(s, versionId);
    await s.syncNow();
    await s.close();

    const { s: again } = await oneDevice(store, adapter);
    expect(labels(again, versionId)).toEqual(list);
    expect(list).toEqual(['Crop', 'Add mask', 'Exposure +2.00']);
    expect(again.history(copy)).toEqual([]);
    expect(recipeOf(again, versionId)).toEqual(recipe);
    expect(again.historyState(versionId)).toEqual({ isOriginal: false, canCompact: false });
    walk(again, versionId);
    await again.close();
  });

  it('is the same on another device, which can undo none of the steps (they are the reducing device’s)', async () => {
    const adapter = new TestAdapter();
    const { s: a } = await oneDevice(new MemoryLocalStore(), adapter);
    const { s: b } = await oneDevice(new MemoryLocalStore(), adapter);
    const { versionId } = a.addAsset(photo(1));
    await sync(a, b);
    a.editRecipe(versionId, { 'tone.exposure': 1 }, 'A exposure +1.00');
    b.editRecipe(versionId, { 'tone.contrast': 20 }, 'B contrast +20');
    await sync(a, b);
    a.editRecipe(versionId, { 'tone.exposure': 2 }, 'A exposure +2.00');
    await sync(a, b);
    expect(labels(b, versionId)).toHaveLength(3);

    compact(a, versionId);
    await sync(a, b);
    expect(labels(b, versionId)).toEqual(['B contrast +20', 'A exposure +2.00']);
    expect(labels(b, versionId)).toEqual(labels(a, versionId));
    expect(recipeOf(b, versionId)).toEqual(recipeOf(a, versionId));
    expect(b.undo(versionId)).toBe(false);
    walk(a, versionId);
    await sync(a, b);

    b.revertToOriginal(versionId);
    await sync(b, a);
    expect(a.history(versionId)).toEqual([]);
    expect(recipeHash(recipeOf(a, versionId))).toBe(recipeHash(DEFAULT_RECIPE));
    expect(recipeOf(a, versionId)).toEqual(recipeOf(b, versionId));
  });

  it('shows a step another device made before the reset, arriving late, as Earlier changes at the next reset', async () => {
    const adapter = new TestAdapter();
    let ta = 1_000_000;
    let tb = 1_000_000;
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => ta });
    const b = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => tb });
    const { versionId } = a.addAsset(photo(1));
    await sync(a, b);
    // B edits offline, earlier by the clock than A's reset.
    tb += 1000;
    b.editRecipe(versionId, { 'tone.contrast': 20 }, 'B contrast +20');
    ta += 2000;
    a.editRecipe(versionId, { 'tone.exposure': 1 }, 'Exposure +1.00');
    ta += 10;
    a.editRecipe(versionId, { 'tone.exposure': 2 }, 'Exposure +2.00');
    ta += 1000;
    a.compactHistory(versionId);
    await sync(b, a);
    await sync(a, b);
    for (const s of [a, b]) {
      expect(labels(s, versionId)).toEqual(['Exposure +2.00']);
      expect(recipeOf(s, versionId).tone).toMatchObject({ exposure: 2, contrast: 20 });
    }
    expect(a.historyState(versionId).canCompact).toBe(true);
    ta += 1000;
    compact(a, versionId);
    expect(labels(a, versionId)).toEqual(['Earlier changes', 'Exposure +2.00']);
    walk(a, versionId);
  });

  it('leaves every other version exactly as it was, in memory and as stored', async () => {
    const store = new MemoryLocalStore();
    const adapter = new TestAdapter();
    const { s } = await oneDevice(store, adapter);
    const { versionId, assetId } = s.addAsset(photo(1));
    const sibling = s.createVersion(assetId, 'Sibling');
    const other = s.addAsset(photo(2)).versionId;
    for (const id of [versionId, sibling, other]) edit(s, id);
    s.editRecipe(versionId, { 'tone.exposure': 3 }, 'Exposure +3.00');
    s.undo(sibling);
    await s.syncNow();
    const rowsOf = async () => {
      const saved = await store.load(s.libraryId);
      return JSON.stringify(((saved?.state?.rows ?? []) as readonly { readonly key: string }[]).filter((r) => r.key.endsWith(sibling) || r.key.endsWith(other)));
    };
    const views = () => JSON.stringify([sibling, other].map((id) => [s.getView().versions.get(id), s.history(id), s.historyState(id)]));
    const rowsBefore = await rowsOf();
    const viewsBefore = views();
    expect(rowsBefore).toContain(`history/${sibling}`);

    compact(s, versionId);
    s.editRecipe(versionId, { 'tone.exposure': 4 }, 'Exposure +4.00');
    s.revertToOriginal(versionId);
    await s.syncNow();

    expect(views()).toBe(viewsBefore);
    expect(await rowsOf()).toBe(rowsBefore);
    await s.close();
  });
});
