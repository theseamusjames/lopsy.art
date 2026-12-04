import { describe, expect, it } from 'vitest';
import { decodeSegment } from './journal';
import { MemoryLocalStore } from './local-store';
import { detailOf, photoFacts } from './detail-defaults';
import { DEFAULT_RECIPE, pickGroups, recipeFromPaths } from './recipe';
import { openLibrary } from './session';
import { TestAdapter } from './test-support/test-adapter';
import type { Json, LibrarySession, NewAsset, OpEnvelope } from './types';
import { readId } from '../core/id';

function raw(n: number, iso: number): NewAsset {
  return {
    kind: 'original',
    fileId: readId(`file-${n}`),
    sha256: `sha-${n}`,
    fileName: `DSCF${1000 + n}.RAF`,
    byteSize: 30_000_000,
    format: 'raf',
    mimeType: 'image/x-fuji-raf',
    capturedAt: null,
    importedAt: '2026-11-15T10:00:00.000Z',
    importId: 'imp-1',
    width: 6240,
    height: 4160,
    orientation: 1,
    camera: null,
    lens: null,
    exposure: { iso, shutter: null, aperture: null, focalLength: null },
    gps: null,
    pairedWith: null,
    source: null,
    renderFileId: null,
  };
}

async function storedOps(adapter: TestAdapter, session: LibrarySession): Promise<OpEnvelope[]> {
  const folder = (await adapter.listChildren(session.layout.journalId)).find((f) => f.name === session.deviceId);
  if (!folder) return [];
  const ops: OpEnvelope[] = [];
  for (const file of await adapter.listChildren(folder.id)) ops.push(...(await decodeSegment(await adapter.readContent(file.id))).ops);
  return ops.sort((a, b) => a.seq - b.seq);
}

function versionWrites(ops: readonly OpEnvelope[], versionId: string): Readonly<Record<string, Json>>[] {
  return ops.flatMap((env) => (env.op.t === 'set' && env.op.kind === 'version' && env.op.id === versionId ? [env.op.fields] : []));
}

describe("sharpening and noise reduction at the photo's default, in the library", () => {
  it('a new version keeps an explicit 0 and leaves an unset leaf unwritten', async () => {
    const adapter = new TestAdapter();
    const session = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
    const { assetId } = session.addAsset(raw(1, 800));
    const zero = session.createVersion(assetId, 'No sharpening', recipeFromPaths({ 'sharpness.amount': 0 }));
    const unset = session.createVersion(assetId, 'Copy', DEFAULT_RECIPE);
    await session.syncNow();
    const ops = await storedOps(adapter, session);
    expect(versionWrites(ops, zero)[0]?.['recipe.sharpness.amount']).toBe(0);
    expect(versionWrites(ops, unset)[0]).not.toHaveProperty('recipe.sharpness.amount');
    expect(session.getView().versions.get(zero)?.recipe.sharpness.amount).toBe(0);
    expect(session.getView().versions.get(unset)?.recipe.sharpness.amount).toBeNull();

    // Read back by another device, from storage.
    const other = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
    await other.syncNow();
    expect(other.getView().versions.get(zero)?.recipe.sharpness.amount).toBe(0);
    expect(other.getView().versions.get(unset)?.recipe.sharpness.amount).toBeNull();
  });

  it("undoing the first Sharpen edit puts it back to the photo's default", async () => {
    const session = await openLibrary({ adapter: new TestAdapter(), store: new MemoryLocalStore(), autoSync: false });
    const { versionId } = session.addAsset(raw(1, 3200));
    session.editRecipe(versionId, { 'sharpness.amount': 80 }, 'Sharpen +80');
    expect(session.getView().versions.get(versionId)?.recipe.sharpness.amount).toBe(80);
    expect(session.undo(versionId)).toBe(true);
    expect(session.getView().versions.get(versionId)?.recipe.sharpness.amount).toBeNull();
    expect(session.redo(versionId)).toBe(true);
    expect(session.getView().versions.get(versionId)?.recipe.sharpness.amount).toBe(80);
  });

  it("pasting an untouched Detail group leaves the target at its own defaults; a set value lands as itself", async () => {
    const session = await openLibrary({ adapter: new TestAdapter(), store: new MemoryLocalStore(), autoSync: false });
    const low = session.addAsset(raw(1, 200));
    const high = session.addAsset(raw(2, 6400));
    const highAsset = session.getView().assets.get(high.assetId);
    expect(highAsset).toBeDefined();
    if (!highAsset) return;
    const facts = photoFacts(highAsset);

    const untouched = session.getView().versions.get(low.versionId)?.recipe ?? DEFAULT_RECIPE;
    session.applyRecipeValues([high.versionId], pickGroups(untouched, ['detail']), 'Paste edits');
    const pasted = session.getView().versions.get(high.versionId)?.recipe ?? DEFAULT_RECIPE;
    expect(pasted.sharpness.amount).toBeNull();
    expect(detailOf(pasted, facts)).toEqual({ amount: 35, radius: 1, edges: 40, luminance: 20, color: 45, detail: 50 });

    session.editRecipe(low.versionId, { 'sharpness.amount': 60, 'noise.color': 0 }, 'Edit');
    const edited = session.getView().versions.get(low.versionId)?.recipe ?? DEFAULT_RECIPE;
    session.applyRecipeValues([high.versionId], pickGroups(edited, ['detail']), 'Paste edits');
    const after = session.getView().versions.get(high.versionId)?.recipe ?? DEFAULT_RECIPE;
    expect(detailOf(after, facts)).toEqual({ amount: 60, radius: 1, edges: 40, luminance: 20, color: 0, detail: 50 });
  });
});
