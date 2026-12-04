import { describe, expect, it, vi } from 'vitest';
import { MemoryLocalStore, type LocalStorePatch } from './local-store';
import { openLibrary } from './session';
import { MAX_ROWS_PER_DEVICE_WRITE } from './sync';
import { ManualTimers } from './test-support/manual-timers';
import { TestAdapter } from './test-support/test-adapter';
import type { NewAsset } from './types';
import { readId } from '../core/id';

/** Records the state rows each device write carries. */
class RowCountingStore extends MemoryLocalStore {
  readonly writes: { rows: string[]; clear: boolean; complete: boolean }[] = [];
  override async write(libraryId: string, patch: LocalStorePatch): Promise<void> {
    if (patch.rows || patch.clearRows || patch.stateComplete) {
      this.writes.push({
        rows: (patch.rows ?? []).map((r) => r.key),
        clear: patch.clearRows === true,
        complete: patch.stateComplete !== undefined,
      });
    }
    await super.write(libraryId, patch);
  }
}

function photo(n: number): NewAsset {
  return {
    kind: 'original',
    fileId: readId(`file-${n}`),
    sha256: String(n).padStart(64, '0'),
    fileName: `IMG_${n}.JPG`,
    byteSize: 1000,
    format: 'jpeg',
    mimeType: 'image/jpeg',
    capturedAt: null,
    importedAt: '2026-01-01T00:00:00.000Z',
    importId: 'imp',
    width: 10,
    height: 10,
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

describe('saving the merged state on the device', () => {
  it('writes the rows of what changed after each sync, not the whole state', async () => {
    const adapter = new TestAdapter();
    const store = new RowCountingStore();
    const timers = new ManualTimers();
    const s = await openLibrary({ adapter, store, autoSync: true, timers });
    const pull = async () => {
      const before = s.getSyncStatus().lastSyncedAt;
      timers.fire(0);
      timers.fire(30_000);
      await vi.waitFor(() => expect(s.getSyncStatus().lastSyncedAt).not.toBe(before));
      await s.whenDurable();
    };
    const a = s.addAsset(photo(1));
    s.addAsset(photo(2));
    await new Promise((r) => setTimeout(r, 2));
    await pull();
    const first = store.writes.at(-1)!;
    expect(first.complete).toBe(true);
    expect(first.rows.sort()).toContain(`asset/${a.assetId}`);
    expect(first.rows).toHaveLength(4);

    s.setMarks([a.assetId], { rating: 3 });
    await new Promise((r) => setTimeout(r, 2));
    await pull();
    expect(store.writes.at(-1)!.rows).toEqual([`asset/${a.assetId}`]);
    // Saved state and outbox agree: nothing waits in the outbox once the state holds it.
    expect((await store.load(s.libraryId))?.outbox.length).toBe(0);

    s.editRecipe(a.versionId, { 'tone.exposure': 1 }, 'Exposure');
    await s.close();
    expect(store.writes.at(-1)!.rows.sort()).toEqual([`history/${a.versionId}`, `version/${a.versionId}`]);

    // What was saved opens again as it was.
    const again = await openLibrary({ adapter, store, autoSync: false });
    expect(again.getView().assets.get(a.assetId)?.rating).toBe(3);
    expect(again.getView().versions.get(a.versionId)?.recipe.tone.exposure).toBe(1);
    expect(again.history(a.versionId).map((h) => h.label)).toEqual(['Exposure']);
    await again.close();
  });

  it('writes a state rebuilt from storage whole, in transactions of a bounded size, the clear first', async () => {
    const adapter = new TestAdapter();
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, snapshotEvery: 1 });
    const photos = Math.ceil(MAX_ROWS_PER_DEVICE_WRITE / 2) + 10;
    for (let n = 0; n < photos; n++) a.addAsset(photo(n));
    await a.syncNow();
    await a.close();

    const store = new RowCountingStore();
    const fresh = await openLibrary({ adapter, store, autoSync: false });
    expect(store.writes).toEqual([]);
    await fresh.syncNow();
    const rows = store.writes.reduce((n, w) => n + w.rows.length, 0);
    expect(store.writes.length).toBeGreaterThan(1);
    expect(store.writes.every((w) => w.rows.length <= MAX_ROWS_PER_DEVICE_WRITE)).toBe(true);
    expect(store.writes.map((w) => w.clear)).toEqual([true, ...store.writes.slice(1).map(() => false)]);
    expect(store.writes.map((w) => w.complete)).toEqual([...store.writes.slice(1).map(() => false), true]);
    expect(rows).toBeGreaterThanOrEqual(photos * 2);
    await fresh.close();

    const again = await openLibrary({ adapter, store, autoSync: false });
    expect(again.getView().assets.size).toBe(photos);
    await again.close();
  });
});
