import { describe, expect, it } from 'vitest';
import { MemoryAdapter } from '@lopsy/photos-core/storage/memory-adapter';
import { MemoryLocalStore } from '@lopsy/photos-core/library/local-store';
import { openLibrary } from '@lopsy/photos-core/library/session';
import { NoopLibraryLock } from '@lopsy/photos-core/library/lock';
import { EditedHere, recordEdits } from './edited-here';
import { readId } from '@lopsy/photos-core/core/id';

describe('versions edited here', () => {
  it('notes the versions recipe commands change, and only those', async () => {
    const raw = await openLibrary({ adapter: new MemoryAdapter(), store: new MemoryLocalStore(), autoSync: false, lock: new NoopLibraryLock() });
    const edited = new EditedHere();
    const session = recordEdits(raw, edited);
    const { assetId, versionId } = raw.addAsset({
      kind: 'original',
      fileId: readId('f'),
      sha256: 'x',
      fileName: 'a.jpg',
      byteSize: 3,
      format: 'jpeg',
      mimeType: 'image/jpeg',
      capturedAt: null,
      importedAt: '2026-01-01T00:00:00Z',
      importId: 'i',
      width: 3,
      height: 2,
      orientation: 1,
      camera: null,
      lens: null,
      exposure: null,
      gps: null,
      pairedWith: null,
      source: null,
      renderFileId: null,
    });
    session.setMarks([assetId], { rating: 2 });
    expect(edited.has(versionId)).toBe(false);
    session.applyRecipeValues([versionId], { 'tone.exposure': 0.5 }, 'Paste edits');
    expect(edited.has(versionId)).toBe(true);
    const second = session.createVersion(assetId, 'Second');
    expect(edited.has(second)).toBe(true);
    await raw.close();
  });

  it('forgets an edit once its claim has passed', () => {
    let now = 0;
    const edited = new EditedHere(() => now, 1000);
    edited.note([readId('a'), readId('b')]);
    now = 500;
    edited.note([readId('b')]);
    now = 1200;
    expect(edited.has(readId('a'))).toBe(false);
    expect(edited.has(readId('b'))).toBe(true);
  });
});
