import { describe, expect, it } from 'vitest';
import { decodeSegment, encodeSegment, segmentName } from './journal';
import { MemoryLocalStore } from './local-store';
import { applyXmp } from '../xmp/sidecars';
import { isNewerPipeline, isPreviewCurrent, NewerPipelineError } from './pipeline';
import { DEFAULT_RECIPE, PIPELINE_VERSION, recipeFromPaths, recipeHash, recipeWithChanges } from './recipe';
import { openLibrary } from './session';
import { loadNewestSnapshot } from './snapshot';
import { TestAdapter } from './test-support/test-adapter';
import type { Json, LibrarySession, NewAsset, Op, OpEnvelope, PreviewRef, Version } from './types';
import { OP_SCHEMA_VERSION } from './validate';
import { readId } from '../core/id';

function photo(n: number): NewAsset {
  return {
    kind: 'original',
    fileId: readId(`file-${n}`),
    sha256: `sha-${n}`,
    fileName: `DSCF${1000 + n}.RAF`,
    byteSize: 30_000_000,
    format: 'raf',
    mimeType: 'image/x-fuji-raf',
    capturedAt: '2026-11-14T16:02:11',
    importedAt: '2026-11-15T10:00:00.000Z',
    importId: 'imp-1',
    width: 6240,
    height: 4160,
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

async function open(adapter: TestAdapter, store = new MemoryLocalStore()): Promise<LibrarySession> {
  return openLibrary({ adapter, store, autoSync: false });
}

/** Every op the session's device has written to storage, in seq order. */
async function storedOps(adapter: TestAdapter, session: LibrarySession): Promise<OpEnvelope[]> {
  const folder = (await adapter.listChildren(session.layout.journalId)).find((f) => f.name === session.deviceId);
  if (!folder) return [];
  const ops: OpEnvelope[] = [];
  for (const file of await adapter.listChildren(folder.id)) {
    ops.push(...(await decodeSegment(await adapter.readContent(file.id))).ops);
  }
  return ops.sort((a, b) => a.seq - b.seq);
}

/** The fields of every `set` op the device wrote for one version. */
function versionWrites(ops: readonly OpEnvelope[], versionId: string): Readonly<Record<string, Json>>[] {
  return ops.flatMap((env) => (env.op.t === 'set' && env.op.kind === 'version' && env.op.id === versionId ? [env.op.fields] : []));
}

/**
 * Writes ops into `session`'s own journal folder after its last seq, as a
 * build of another age would have written them; another device reads them
 * from there.
 */
async function writeRawOps(adapter: TestAdapter, session: LibrarySession, ops: readonly Op[]): Promise<void> {
  await session.syncNow();
  const folder = (await adapter.listChildren(session.layout.journalId)).find((f) => f.name === session.deviceId);
  if (!folder) throw new Error('The device has no journal folder yet');
  const first = (await storedOps(adapter, session)).reduce((m, env) => Math.max(m, env.seq), 0) + 1;
  const envelopes: OpEnvelope[] = ops.map((op, i) => ({
    id: `${session.deviceId}:${first + i}`,
    device: session.deviceId,
    seq: first + i,
    hlc: `900000000000000-${String(i).padStart(5, '0')}-${session.deviceId}`,
    v: OP_SCHEMA_VERSION,
    op,
  }));
  await adapter.createFile(
    { parentId: folder.id, name: segmentName(first, first + ops.length - 1), mimeType: 'application/gzip' },
    await encodeSegment(envelopes),
  );
}

/** The asset fields a photo was created with, by a build of any age. */
function assetOp(assetId: string, versionId: string): Op {
  return {
    t: 'set',
    kind: 'asset',
    id: assetId,
    fields: { kind: 'original', fileId: 'file-old', sha256: 'old', fileName: 'OLD.RAF', format: 'raf', primaryVersionId: versionId, deleted: false },
  };
}

describe('the pipeline a version was edited with', () => {
  it('is written with every new version, also at its default', async () => {
    const adapter = new TestAdapter();
    const session = await open(adapter);
    const { assetId, versionId } = session.addAsset(photo(1));
    const second = session.createVersion(assetId, 'B&W');
    const third = session.createVersion(assetId, 'Copy', recipeWithChanges(DEFAULT_RECIPE, { 'tone.exposure': 1 }));
    await session.syncNow();
    const ops = await storedOps(adapter, session);
    for (const id of [versionId, second, third]) {
      const [created] = versionWrites(ops, id);
      expect(created?.['recipe.pipeline']).toBe(PIPELINE_VERSION);
      expect(session.getView().versions.get(id)?.recipe.pipeline).toBe(PIPELINE_VERSION);
    }
    // Only the pipeline is added: other leaves at their default stay out.
    expect(Object.keys(versionWrites(ops, second)[0] ?? {}).filter((k) => k.startsWith('recipe.'))).toEqual(['recipe.pipeline']);
  });

  it('is kept by edits, pastes and presets, which never write it', async () => {
    const adapter = new TestAdapter();
    const session = await open(adapter);
    const { versionId } = session.addAsset(photo(1));
    session.editRecipe(versionId, { 'tone.exposure': 0.5, pipeline: PIPELINE_VERSION + 4 }, 'Exposure');
    session.applyRecipeValues([versionId], { 'tone.contrast': 20, pipeline: PIPELINE_VERSION + 4 }, 'Paste edits');
    session.undo(versionId);
    session.redo(versionId);
    await session.syncNow();
    const writes = versionWrites(await storedOps(adapter, session), versionId);
    expect(writes.slice(1).some((fields) => 'recipe.pipeline' in fields)).toBe(false);
    const recipe = session.getView().versions.get(versionId)?.recipe;
    expect(recipe).toMatchObject({ pipeline: PIPELINE_VERSION, tone: { exposure: 0.5, contrast: 20 } });
  });

  it('reads as pipeline 1 from a journal written before versions recorded it', async () => {
    const adapter = new TestAdapter();
    const writer = await open(adapter);
    writer.setSetting('grid.size', 3);
    // What the app wrote before: no `recipe.pipeline`, only the leaves off their default.
    await writeRawOps(adapter, writer, [
      assetOp('asset-old', 'version-old'),
      {
        t: 'set',
        kind: 'version',
        id: 'version-old',
        fields: { assetId: 'asset-old', name: 'Original', createdAt: '2026-11-01T00:00:00.000Z', thumb: null, screen: null, deleted: false, 'recipe.tone.exposure': 0.7 },
      },
    ]);
    const reader = await open(adapter);
    await reader.syncNow();
    const version = reader.getView().versions.get(readId('version-old'));
    expect(version?.recipe.pipeline).toBe(1);
    expect(version?.recipe.tone.exposure).toBe(0.7);
    // An edit made now leaves it unrecorded, so it keeps reading as 1.
    reader.editRecipe(readId('version-old'), { 'tone.contrast': 10 }, 'Contrast');
    expect(reader.getView().versions.get(readId('version-old'))?.recipe).toMatchObject({ pipeline: 1, tone: { exposure: 0.7, contrast: 10 } });
  });

  it('reads as pipeline 1 when the leaf is missing or broken', () => {
    expect(recipeFromPaths({}).pipeline).toBe(1);
    expect(recipeFromPaths({ pipeline: 'two' }).pipeline).toBe(1);
    expect(recipeFromPaths({ pipeline: 1.5 }).pipeline).toBe(1);
    expect(recipeFromPaths({ pipeline: 3 }).pipeline).toBe(3);
  });
});

describe('the pipeline a preview was rendered by', () => {
  it('round-trips through the journal to another device and through a snapshot', async () => {
    const adapter = new TestAdapter();
    const a = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, snapshotEvery: 1 });
    const { versionId } = a.addAsset(photo(1));
    const hash = recipeHash(DEFAULT_RECIPE);
    a.setPreviews(versionId, {
      thumb: { fileId: readId('thumb-1'), recipeHash: hash, pipeline: PIPELINE_VERSION, width: 512, height: 341 },
      screen: { fileId: readId('screen-1'), recipeHash: hash, pipeline: PIPELINE_VERSION, width: 2048, height: 1365 },
    });
    await a.syncNow();
    // Both sizes in one op.
    const writes = versionWrites(await storedOps(adapter, a), versionId);
    expect(writes).toHaveLength(2);
    const stored = writes[1];
    expect(stored?.['thumb']).toEqual({ fileId: 'thumb-1', recipeHash: hash, pipeline: PIPELINE_VERSION, width: 512, height: 341 });
    expect(stored?.['screen']).toEqual({ fileId: 'screen-1', recipeHash: hash, pipeline: PIPELINE_VERSION, width: 2048, height: 1365 });
    // A new device starts from the snapshot the first one wrote.
    const b = await open(adapter);
    await b.syncNow();
    expect(b.getView().versions.get(versionId)?.thumb).toEqual({ fileId: 'thumb-1', recipeHash: hash, pipeline: PIPELINE_VERSION, width: 512, height: 341 });
  });

  it('reads as pipeline 1 from a reference stored before previews recorded it', async () => {
    const adapter = new TestAdapter();
    const writer = await open(adapter);
    writer.setSetting('grid.size', 3);
    const hash = recipeHash(DEFAULT_RECIPE);
    await writeRawOps(adapter, writer, [
      assetOp('asset-old', 'version-old'),
      {
        t: 'set',
        kind: 'version',
        id: 'version-old',
        fields: {
          assetId: 'asset-old',
          name: 'Original',
          createdAt: '2026-11-01T00:00:00.000Z',
          thumb: { fileId: 'old-thumb', recipeHash: hash, width: 512, height: 341 },
          screen: { fileId: 'old-screen', recipeHash: hash, pipeline: 'one', width: 2048, height: 1365 },
          deleted: false,
        },
      },
    ]);
    const reader = await open(adapter);
    await reader.syncNow();
    const version = reader.getView().versions.get(readId('version-old'));
    expect(version?.thumb).toEqual({ fileId: 'old-thumb', recipeHash: hash, pipeline: 1, width: 512, height: 341 });
    expect(version?.screen?.pipeline).toBe(1);
    // Everything was pipeline 1, so what was current stays current.
    expect(version && isPreviewCurrent(version.thumb, version)).toBe(true);
  });
});

describe('isPreviewCurrent', () => {
  const recipe = recipeWithChanges(DEFAULT_RECIPE, { 'tone.exposure': 1 });
  const hash = recipeHash(recipe);
  const version = (pipeline: number): Version => ({
    id: readId('v'),
    assetId: readId('a'),
    name: 'Original',
    recipe: recipeWithChanges(recipe, { pipeline }),
    createdAt: '',
    thumb: null,
    screen: null,
    deleted: false,
  });
  const preview = (over: Partial<PreviewRef> = {}): PreviewRef => ({
    fileId: readId('f'),
    recipeHash: recipeHash(recipeWithChanges(recipe, { pipeline: over.pipeline ?? PIPELINE_VERSION })),
    pipeline: PIPELINE_VERSION,
    width: 512,
    height: 512,
    ...over,
  });

  it('is true for a preview of the same recipe, rendered by this pipeline for a version of this pipeline', () => {
    expect(isPreviewCurrent(preview(), version(PIPELINE_VERSION))).toBe(true);
    expect(isPreviewCurrent(preview(), version(PIPELINE_VERSION), hash)).toBe(true);
  });

  it('is false when there is no preview, or it shows another edit', () => {
    expect(isPreviewCurrent(null, version(PIPELINE_VERSION))).toBe(false);
    expect(isPreviewCurrent(preview({ recipeHash: 'something-else' }), version(PIPELINE_VERSION))).toBe(false);
  });

  it('is false when another pipeline rendered it or the version is from a newer pipeline', () => {
    const newer = PIPELINE_VERSION + 1;
    expect(isPreviewCurrent(preview({ pipeline: newer }), version(PIPELINE_VERSION))).toBe(false);
    // A version from a newer pipeline is never current here, even with that pipeline's own preview.
    const v = version(newer);
    expect(isPreviewCurrent(preview({ pipeline: newer, recipeHash: recipeHash(v.recipe) }), v)).toBe(false);
  });
});

describe('a version from a newer pipeline', () => {
  const NEWER = PIPELINE_VERSION + 1;
  /** What a newer build wrote: its pipeline, a setting this build does not know and one past this build's range. */
  const newerFields: Readonly<Record<string, Json>> = {
    assetId: 'asset-new',
    name: 'Original',
    createdAt: '2027-01-01T00:00:00.000Z',
    thumb: { fileId: 'new-thumb', recipeHash: 'newer-hash', pipeline: NEWER, width: 512, height: 341 },
    screen: { fileId: 'new-screen', recipeHash: 'newer-hash', pipeline: NEWER, width: 2048, height: 1365 },
    deleted: false,
    'recipe.pipeline': NEWER,
    'recipe.tone.exposure': 7.5,
    'recipe.tone.glow': 30,
    'recipe.areas.a1.kind': 'spiral',
  };

  async function libraryWithNewerVersion(options: { snapshotEvery?: number } = {}) {
    const adapter = new TestAdapter();
    const writer = await open(adapter);
    writer.setSetting('grid.size', 3);
    await writeRawOps(adapter, writer, [assetOp('asset-new', 'version-new'), { t: 'set', kind: 'version', id: 'version-new', fields: newerFields }]);
    const reader = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false, ...options });
    await reader.syncNow();
    return { adapter, reader };
  }

  it('opens, reads its pipeline as written, and its previews as not current', async () => {
    const { reader } = await libraryWithNewerVersion();
    const version = reader.getView().versions.get(readId('version-new'));
    expect(version?.recipe.pipeline).toBe(NEWER);
    expect(version && isNewerPipeline(version.recipe)).toBe(true);
    expect(version && isPreviewCurrent(version.thumb, version)).toBe(false);
  });

  it('is never written: edits throw, pastes and presets pass it by, undo and previews do nothing', async () => {
    const { adapter, reader } = await libraryWithNewerVersion();
    const { versionId: own } = reader.addAsset(photo(1));
    const view = reader.getView();
    const recipe = view.versions.get(readId('version-new'))?.recipe ?? DEFAULT_RECIPE;
    expect(() => reader.editRecipe(readId('version-new'), { 'tone.contrast': 10 }, 'Contrast')).toThrow(NewerPipelineError);
    expect(() => reader.setRecipe(readId('version-new'), DEFAULT_RECIPE, 'Reset to original')).toThrow(NewerPipelineError);
    // A copy of what this build read of it would be labelled newer without all its settings.
    expect(() => reader.createVersion(readId('asset-new'), 'Copy', recipe)).toThrow(NewerPipelineError);
    expect(() => reader.setRecipe(own, recipe, 'Paste')).toThrow(NewerPipelineError);
    reader.applyRecipeValues([readId('version-new'), own], { 'tone.contrast': 10 }, 'Paste edits');
    expect(reader.undo(readId('version-new'))).toBe(false);
    expect(reader.redo(readId('version-new'))).toBe(false);
    reader.setPreviews(readId('version-new'), { thumb: { fileId: readId('old-build'), recipeHash: recipeHash(recipe), pipeline: PIPELINE_VERSION, width: 1, height: 1 } });
    expect(reader.getView().versions.get(own)?.recipe.tone.contrast).toBe(10);
    expect(reader.getView().versions.get(readId('version-new'))?.thumb?.fileId).toBe('new-thumb');
    await reader.syncNow();
    expect(versionWrites(await storedOps(adapter, reader), 'version-new')).toEqual([]);
  });

  it('survives a load and save cycle untouched, through the snapshot too', async () => {
    const { adapter, reader } = await libraryWithNewerVersion({ snapshotEvery: 1 });
    // Other work on the library, which writes the state and a snapshot.
    reader.addAsset(photo(2));
    reader.setMarks([readId('asset-new')], { rating: 4 });
    await reader.syncNow();
    await reader.close();
    const reopened = await open(adapter);
    await reopened.syncNow();
    expect(reopened.getView().assets.get(readId('asset-new'))?.rating).toBe(4);
    const newest = await loadNewestSnapshot(adapter, reopened.layout.snapshotsId, reopened.libraryId);
    const fields = newest.snapshot?.store.get('version', 'version-new')?.fields;
    expect(fields && Object.fromEntries([...fields].map(([path, r]) => [path, r.value]))).toEqual(newerFields);
  });

  it('is not taken from an XMP sidecar a newer pipeline wrote', async () => {
    const session = await open(new TestAdapter());
    const { assetId, versionId } = session.addAsset(photo(1));
    const recipe = recipeWithChanges(DEFAULT_RECIPE, { pipeline: NEWER, 'tone.exposure': 1 });
    const applied = applyXmp(
      session,
      assetId,
      versionId,
      { rating: 3, setAside: null, label: null, keywords: [], title: null, caption: null, recipe, edits: {}, crop: null, orientation: null },
      1,
    );
    expect(applied).toEqual({ marks: true, keywords: 0, recipe: false });
    expect(session.getView().versions.get(versionId)?.recipe).toMatchObject({ pipeline: PIPELINE_VERSION, tone: { exposure: 0 } });
    expect(session.getView().assets.get(assetId)?.rating).toBe(3);
  });
});
