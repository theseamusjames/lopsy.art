import { describe, expect, it } from 'vitest';
import { gunzipText } from './gzip';
import { newId, newShortId } from './ids';
import { MAX_SEGMENT_BYTES, parseSegmentName, SEGMENT_TARGET_BYTES } from './journal';
import { MemoryLocalStore } from './local-store';
import { addArea, BASE_COMPONENT, DEFAULT_RECIPE, strokeValues, type BrushStrokeShape } from './recipe';
import { openLibrary } from './session';
import { TestAdapter } from './test-support/test-adapter';
import type { Json, NewAsset, VersionId } from './types';
import { readId } from '../core/id';

function photo(n: number): NewAsset {
  return {
    kind: 'original',
    fileId: readId(`file-${n}`),
    sha256: `sha-${n}`,
    fileName: `IMG_${n}.JPG`,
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
}

/** A brush mask of 40 strokes of 300 points: about 40 KB of values, as in the review's reproduction. */
function brushMask(): Record<string, Json> {
  const made = addArea(DEFAULT_RECIPE, 'brush', newId(2_000_000));
  if (!made) throw new Error('no area');
  const values: Record<string, Json> = { ...made.values };
  for (let s = 0; s < 40; s++) {
    const p: number[] = [];
    for (let i = 0; i < 300; i++) p.push((i * 37 + s * 101) % 20000, (i * 53 + s * 211) % 20000);
    const stroke: BrushStrokeShape = { p, s: 0.02, f: 50, w: 100, e: false };
    Object.assign(values, strokeValues(made.id, BASE_COMPONENT, newShortId(2_000_100 + s), stroke));
  }
  return values;
}

describe('journal segment size', () => {
  it(
    'cuts a mask pasted onto 5,000 versions into segments every device reads',
    async () => {
      const adapter = new TestAdapter();
      const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
      const versions: VersionId[] = [];
      for (let n = 0; n < 5_000; n++) versions.push(a.addAsset(photo(n)).versionId);
      await a.syncNow();
      const mask = brushMask();
      a.applyRecipeValues(versions, mask, 'Paste mask');
      await a.syncNow();
      expect(a.getSyncStatus()).toMatchObject({ pendingOps: 0, error: null });
      // The state is now past what one JSON string holds: no snapshot, and the panel says why.
      expect(a.getSyncStatus().problems?.some((p) => p.code === 'snapshot-too-large')).toBe(true);

      const segments = adapter.allFiles().filter((f) => !f.isFolder && parseSegmentName(f.name));
      for (const f of segments) {
        const text = await gunzipText(await adapter.readContent(f.id), MAX_SEGMENT_BYTES);
        // One op may take a segment past the target, never past the reader's cap.
        expect(new Blob([text]).size).toBeLessThan(SEGMENT_TARGET_BYTES + 256 * 1024);
      }
      expect(segments.length).toBeGreaterThan(10);

      const b = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, snapshotEvery: 1e9 });
      // The snapshot from before the paste, then the journal past it.
      expect(adapter.allFiles().filter((f) => f.name.endsWith('.json.gz'))).toHaveLength(1);
      await b.syncNow();
      const areaKey = Object.keys(mask).find((k) => k.endsWith('.deleted'))!.split('.')[1]!;
      for (const v of [versions[0]!, versions[2_500]!, versions[4_999]!]) {
        const area = b.getView().versions.get(v)?.recipe.areas[areaKey];
        const brush = area?.components[0];
        expect(brush?.kind).toBe('brush');
        if (brush?.kind === 'brush') expect(brush.strokes).toHaveLength(40);
      }
      expect(b.getSyncStatus().error).toBeNull();
    },
    180_000,
  );
});
