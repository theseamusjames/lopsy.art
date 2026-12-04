import { describe, expect, it } from 'vitest';
import { MemoryLocalStore } from './local-store';
import { openLibrary, OPS_PER_WRITE, type PhotosLibrarySession } from './session';
import { TestAdapter } from './test-support/test-adapter';
import type { NewAsset } from './types';
import { readId } from '../core/id';
import type { AssetId } from './types';

function photo(n: number): NewAsset {
  return {
    kind: 'original',
    fileId: readId(`file-${n}`),
    sha256: `sha-${n}`,
    fileName: `F${n}.JPG`,
    byteSize: 1,
    format: 'jpeg',
    mimeType: 'image/jpeg',
    capturedAt: null,
    importedAt: '2026-11-18T10:00:00.000Z',
    importId: 'i',
    width: 1,
    height: 1,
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

async function library(): Promise<PhotosLibrarySession> {
  return openLibrary({ adapter: new TestAdapter(), store: new MemoryLocalStore(), autoSync: false });
}

describe('library undo', () => {
  it('undoes and redoes marks, keywords and albums, a multi-photo command as one step', async () => {
    const s = await library();
    const a = s.addAsset(photo(1));
    const b = s.addAsset(photo(2));
    const album = s.createAlbum('Trip');
    expect(s.libraryHistory()).toEqual({ canUndo: false, canRedo: false, undoLabel: null, redoLabel: null });
    s.setMarks([a.assetId, b.assetId], { rating: 4 });
    s.setMarks([a.assetId], { label: 'red' });
    s.setMarks([a.assetId, b.assetId], { setAside: true });
    s.setMarks([a.assetId], { title: 'Harbour', caption: 'Dusk' });
    s.setKeyword([a.assetId, b.assetId], 'sea', true);
    s.setAlbumMember(album, a.assetId, true);
    s.setAlbumMember(album, a.assetId, true, a.versionId);
    const asset = (id: string) => s.getView().assets.get(readId(id))!;
    expect(s.libraryHistory().undoLabel).toBe('Add to album');

    const labels: (string | null)[] = [];
    for (let i = 0; i < 7; i++) labels.push(s.undoLibrary());
    expect(labels).toEqual(['Add to album', 'Add to album', 'Add keyword', 'Edit info', 'Drop', 'Label', 'Rating']);
    expect(s.undoLibrary()).toBeNull();
    for (const id of [a.assetId, b.assetId]) {
      expect(asset(id)).toMatchObject({ rating: 0, label: null, setAside: false, title: '', caption: '', keywords: [] });
    }
    expect(s.getView().albums.get(album)?.members).toEqual([]);

    for (let i = 0; i < 7; i++) s.redoLibrary();
    expect(s.redoLibrary()).toBeNull();
    expect(asset(b.assetId)).toMatchObject({ rating: 4, setAside: true, keywords: ['sea'] });
    expect(asset(a.assetId)).toMatchObject({ label: 'red', title: 'Harbour', caption: 'Dusk' });
    expect(s.getView().albums.get(album)?.members).toHaveLength(2);
  });

  it('undoes delete and restore, versions and the shown version', async () => {
    const s = await library();
    const a = s.addAsset(photo(1));
    s.deleteAssets([a.assetId]);
    expect(s.undoLibrary()).toBe('Delete');
    expect(s.getView().assets.get(a.assetId)?.deleted).toBe(false);
    s.deleteAssets([a.assetId]);
    s.restoreAssets([a.assetId]);
    expect(s.undoLibrary()).toBe('Restore');
    expect(s.getView().assets.get(a.assetId)?.deleted).toBe(true);
    s.undoLibrary();

    const v2 = s.createVersion(a.assetId, 'Mono');
    s.renameVersion(v2, 'Black and white');
    // Make it shown, then delete the old one: one step, as the app's Delete version does.
    s.libraryStep('Delete version', () => {
      s.setPrimaryVersion(a.assetId, v2);
      s.deleteVersion(a.versionId);
    });
    expect(s.libraryHistory().undoLabel).toBe('Delete version');
    expect(s.undoLibrary()).toBe('Delete version');
    expect(s.getView().assets.get(a.assetId)?.primaryVersionId).toBe(a.versionId);
    expect(s.getView().versions.get(a.versionId)?.deleted).toBe(false);
    expect(s.undoLibrary()).toBe('Rename version');
    expect(s.getView().versions.get(v2)?.name).toBe('Mono');
    expect(s.undoLibrary()).toBe('New version');
    expect(s.getView().versions.get(v2)?.deleted).toBe(true);
    expect(s.redoLibrary()).toBe('New version');
    expect(s.getView().versions.get(v2)?.deleted).toBe(false);
  });

  it('a new command clears redo; a command that changes nothing adds no step; imports stay out', async () => {
    const s = await library();
    const a = s.addAsset(photo(1));
    s.setMarks([a.assetId], { rating: 2 });
    s.undoLibrary();
    expect(s.libraryHistory().canRedo).toBe(true);
    s.setMarks([a.assetId], { rating: 3 });
    expect(s.libraryHistory()).toMatchObject({ canRedo: false, undoLabel: 'Rating' });
    s.setMarks([a.assetId], { rating: 3 });
    s.withoutLibraryHistory(() => s.setKeyword([a.assetId], 'sidecar', true));
    expect(s.undoLibrary()).toBe('Rating');
    expect(s.undoLibrary()).toBeNull();
    expect(s.getView().assets.get(a.assetId)?.keywords).toEqual(['sidecar']);
  });

  it('never points a photo at a version another device deleted since', async () => {
    const adapter = new TestAdapter();
    let wall = 1_000_000;
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => (wall += 10) });
    const b = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => (wall += 10) });
    const photo1 = a.withoutLibraryHistory(() => a.addAsset(photo(1)));
    const v2 = a.withoutLibraryHistory(() => a.createVersion(photo1.assetId, 'Mono'));
    a.setMarks([photo1.assetId], { rating: 3 });
    a.setPrimaryVersion(photo1.assetId, v2);
    await a.syncNow();
    await b.syncNow();
    b.deleteVersion(photo1.versionId);
    await b.syncNow();
    await a.syncNow();
    // 'Select version' would bring back the deleted V1: it is skipped, and the step before is undone.
    expect(a.undoLibrary()).toBe('Rating');
    expect(a.getView().assets.get(photo1.assetId)).toMatchObject({ primaryVersionId: v2, rating: 0 });
    expect(a.libraryHistory().canUndo).toBe(false);
  });

  it('leaves what another device changed since, and undoes the rest', async () => {
    const adapter = new TestAdapter();
    let wall = 1_000_000;
    const s = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => (wall += 10) });
    const other = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, now: () => (wall += 10) });
    const a = s.addAsset(photo(1));
    const b = s.addAsset(photo(2));
    await s.syncNow();
    await other.syncNow();
    s.setMarks([a.assetId, b.assetId], { rating: 4 });
    s.setMarks([a.assetId], { label: 'blue' });
    await s.syncNow();
    await other.syncNow();
    other.setMarks([a.assetId], { rating: 1 });
    other.setMarks([a.assetId], { label: 'green' });
    await other.syncNow();
    await s.syncNow();
    // The label step is all overwritten: dropped, and Undo goes on to the rating step,
    // which reverts only the photo the other device left alone.
    expect(s.undoLibrary()).toBe('Rating');
    expect(s.getView().assets.get(a.assetId)).toMatchObject({ rating: 1, label: 'green' });
    expect(s.getView().assets.get(b.assetId)?.rating).toBe(0);
    expect(s.redoLibrary()).toBe('Rating');
    expect(s.getView().assets.get(a.assetId)?.rating).toBe(1);
    expect(s.getView().assets.get(b.assetId)?.rating).toBe(4);
    await s.syncNow();
    await other.syncNow();
    expect(other.getView().assets.get(b.assetId)?.rating).toBe(4);
  });
});

describe('editedAt', () => {
  it('is stamped when a recipe changes, by edit, paste, undo and redo, and not by a no-op or a new version', async () => {
    let wall = Date.UTC(2026, 10, 18, 9);
    const s = await openLibrary({ adapter: new TestAdapter(), store: new MemoryLocalStore(), autoSync: false, now: () => wall });
    const a = s.addAsset(photo(1));
    const at = () => s.getView().versions.get(a.versionId)?.editedAt;
    expect(at()).toBeUndefined();
    wall += 1000;
    s.editRecipe(a.versionId, { 'tone.exposure': 1 }, 'Exposure');
    expect(at()).toBe(new Date(wall).toISOString());
    const edited = at();
    wall += 1000;
    s.setRecipe(a.versionId, s.getView().versions.get(a.versionId)!.recipe, 'Paste settings');
    expect(at()).toBe(edited);
    wall += 1000;
    s.applyRecipeValues([a.versionId], { 'color.vibrance': 20 }, 'Paste edits');
    expect(at()).toBe(new Date(wall).toISOString());
    wall += 1000;
    s.undo(a.versionId);
    expect(at()).toBe(new Date(wall).toISOString());
    wall += 1000;
    s.redo(a.versionId);
    expect(at()).toBe(new Date(wall).toISOString());
    const v2 = s.createVersion(a.assetId, 'Copy', s.getView().versions.get(a.versionId)!.recipe);
    expect(s.getView().versions.get(v2)?.editedAt).toBeUndefined();
  });
});

describe('library undo at scale', () => {
  it('keeps undoing an older step after a redo it shared a field with is dropped', async () => {
    const s = await library();
    const a = s.addAsset(photo(1));
    s.setMarks([a.assetId], { rating: 3 });
    s.setMarks([a.assetId], { rating: 5 });
    expect(s.undoLibrary()).toBe('Rating');
    // A new step clears the redo of 3 → 5, whose undo wrote the rating last.
    s.setMarks([a.assetId], { label: 'red' });
    expect(s.undoLibrary()).toBe('Label');
    expect(s.undoLibrary()).toBe('Rating');
    expect(s.getView().assets.get(a.assetId)?.rating).toBe(0);
  });

  it('drops the oldest steps past the entry cap and forgets their op IDs', async () => {
    const s = await library();
    const ids: AssetId[] = [];
    for (let i = 0; i < 30; i++) ids.push(s.addAsset(photo(i)).assetId);
    for (let i = 0; i < 150; i++) s.setMarks(ids, { rating: i % 2 === 0 ? 1 : 2 });
    // At most 100 steps are kept, so at most 100 steps' op IDs (one envelope per photo).
    const held = (s as unknown as { libOps: Map<string, number> }).libOps;
    expect(held.size).toBe(100 * 30);
    let undone = 0;
    while (s.undoLibrary() !== null) undone++;
    expect(undone).toBe(100);
  });

  it('writes a grouped command over ids that are mostly not photos for the photos alone', async () => {
    const s = await library();
    const ids: AssetId[] = [];
    s.withoutLibraryHistory(() => {
      for (let i = 0; i < 2; i++) ids.push(s.addAsset(photo(i)).assetId);
    });
    const many = Array.from({ length: 200_000 }, (_, i) => (i < 2 ? (ids[i] ?? readId<AssetId>('')) : readId<AssetId>(`missing-${i}`)));
    s.libraryStep('Rating', () => s.setMarks(many, { rating: 4 }));
    expect(s.getSyncStatus().pendingOps).toBeLessThan(10);
    expect(s.undoLibrary()).toBe('Rating');
    expect(s.getView().assets.get(ids[0] ?? readId(''))?.rating).toBe(0);
  });

  it('adds many photos to an album as one undo step, written in parts', async () => {
    const s = await library();
    const ids: AssetId[] = [];
    s.withoutLibraryHistory(() => {
      for (let i = 0; i < OPS_PER_WRITE + 10; i++) ids.push(s.addAsset(photo(i)).assetId);
    });
    const album = s.createAlbum('All');
    let heard = 0;
    s.subscribe(() => heard++);
    s.setAlbumMembers(album, ids.map((assetId) => ({ assetId, versionId: null })), true);
    expect(heard).toBe(2); // once for the ops, once for the new undo step
    expect(s.getView().albums.get(album)?.assetIds).toHaveLength(ids.length);
    expect(s.undoLibrary()).toBe('Add to album');
    expect(s.getView().albums.get(album)?.assetIds).toEqual([]);
    expect(s.undoLibrary()).toBeNull();
  });

  it('runs a batch in parts as one undo step and tells listeners once', async () => {
    const s = await library();
    const ids: AssetId[] = [];
    s.withoutLibraryHistory(() => {
      for (let i = 0; i < 25; i++) ids.push(s.addAsset(photo(i)).assetId);
    });
    let heard = 0;
    s.subscribe(() => heard++);
    const progress: number[] = [];
    await s.batch(ids, (part) => s.setMarks(part, { rating: 5 }), { size: 10, label: 'Rating', onProgress: (done) => progress.push(done) });
    expect(progress).toEqual([10, 20, 25]);
    expect(heard).toBe(2); // the ops, then the undo step
    expect(ids.every((id) => s.getView().assets.get(id)?.rating === 5)).toBe(true);
    expect(s.undoLibrary()).toBe('Rating');
    expect(ids.every((id) => s.getView().assets.get(id)?.rating === 0)).toBe(true);
  });

  it('keeps the parts of a refused batch as a step that can be undone', async () => {
    const s = await library();
    const ids: AssetId[] = [];
    s.withoutLibraryHistory(() => {
      for (let i = 0; i < 6; i++) ids.push(s.addAsset(photo(i)).assetId);
    });
    let parts = 0;
    const run = s.batch(
      ids,
      (part) => {
        if (++parts === 2) throw new Error('refused');
        s.setMarks(part, { rating: 2 });
      },
      { size: 3, label: 'Rating' },
    );
    await expect(run).rejects.toThrow('refused');
    expect(s.getView().assets.get(ids[0] ?? readId(''))?.rating).toBe(2);
    expect(s.undoLibrary()).toBe('Rating');
    expect(s.getView().assets.get(ids[0] ?? readId(''))?.rating).toBe(0);
  });
});

describe('history', () => {
  it('goes to a step in one move, telling listeners once', async () => {
    const s = await library();
    const { versionId } = s.addAsset(photo(1));
    for (let i = 1; i <= 5; i++) s.editRecipe(versionId, { 'tone.exposure': i / 10 }, `Exposure ${i}`);
    const steps = s.history(versionId);
    let heard = 0;
    s.subscribe(() => heard++);
    expect(s.goTo(versionId, steps[1]?.id ?? '')).toBe(true);
    expect(heard).toBe(1);
    expect(s.getView().versions.get(versionId)?.recipe.tone.exposure).toBeCloseTo(0.2);
    expect(s.goTo(versionId, steps[3]?.id ?? '')).toBe(true);
    expect(s.getView().versions.get(versionId)?.recipe.tone.exposure).toBeCloseTo(0.4);
    expect(s.goTo(versionId, null)).toBe(true);
    expect(s.getView().versions.get(versionId)?.recipe.tone.exposure).toBe(0);
    expect(s.goTo(versionId, null)).toBe(false);
    expect(s.goTo(versionId, 'unknown')).toBe(false);
  });
});
