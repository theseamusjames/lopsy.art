import { describe, expect, it } from 'vitest';
import { readId } from '../core/id';
import { isStorageError } from '../core/errors';
import { MemoryLocalStore } from '../library/local-store';
import { openLibrary } from '../library/session';
import { FakeLibraryLock } from '../library/test-support/fake-lock';
import { MemoryAdapter } from '../storage/memory-adapter';
import { PlaygroundAdapter } from '../storage/playground-adapter';
import type { FileId } from '../storage/types';
import { parsePlaygroundManifest, PlaygroundManifestError, type PlaygroundManifest } from './manifest';
import { playgroundAsset, playgroundFileIds, remoteFilesOf, seedPlayground } from './seed';

const BASE = 'https://files.example.test/playground/manifest.json';

function rawPhoto(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    fileName: `${id}.jpg`,
    format: 'jpeg',
    byteSize: 1000,
    sha256: id.padEnd(64, '0').replace(/[^0-9a-f]/g, 'a').slice(0, 64),
    width: 300,
    height: 200,
    orientation: 1,
    capturedAt: '2026-01-02T03:04:05',
    camera: { make: 'Maker', model: 'Model' },
    lens: null,
    exposure: { iso: 100, shutter: '1/100', aperture: 4, focalLength: 35 },
    original: `originals/${id}.jpg`,
    thumb: { url: `previews/${id}-thumb.jpg`, width: 300, height: 200, byteSize: 10 },
    screen: { url: `previews/${id}-screen.jpg`, width: 300, height: 200, byteSize: 20 },
    ...extra,
  };
}

function manifestOf(ids: readonly string[], id = 'set-1'): PlaygroundManifest {
  return parsePlaygroundManifest({ version: 1, id, photos: ids.map((p) => rawPhoto(p)) }, BASE);
}

/** A fetch that serves `bytes` for every URL, recording what it was asked for. */
function fakeFetch(bytes = new Uint8Array(1000).fill(7)) {
  const asked: { url: string; range: string | null }[] = [];
  const impl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    asked.push({ url: String(input), range: headers.get('Range') });
    return new Response(new Blob([bytes]), { status: 200, headers: { 'content-length': String(bytes.length) } });
  };
  return { impl, asked };
}

async function openPlayground(manifest: PlaygroundManifest, inner = new MemoryAdapter(), store = new MemoryLocalStore(), fetchImpl = fakeFetch().impl) {
  const adapter = new PlaygroundAdapter({ inner, remote: remoteFilesOf(manifest), label: 'the playground', fetch: fetchImpl });
  const session = await openLibrary({ adapter, store, autoSync: false, lock: new FakeLibraryLock() });
  return { session, adapter, inner, store };
}

describe('parsePlaygroundManifest', () => {
  it('resolves every URL against the manifest', () => {
    const photo = manifestOf(['a1']).photos[0];
    expect(photo?.original).toBe('https://files.example.test/playground/originals/a1.jpg');
    expect(photo?.thumb.url).toBe('https://files.example.test/playground/previews/a1-thumb.jpg');
  });

  it('refuses a manifest of another version, one with no photos, and URLs that are not web addresses', () => {
    expect(() => parsePlaygroundManifest({ version: 2, id: 'x', photos: [rawPhoto('a')] }, BASE)).toThrow(PlaygroundManifestError);
    expect(() => parsePlaygroundManifest({ version: 1, id: 'x', photos: [] }, BASE)).toThrow(PlaygroundManifestError);
    expect(() => parsePlaygroundManifest({ version: 1, id: 'x', photos: [rawPhoto('a', { original: 'javascript:alert(1)' })] }, BASE)).toThrow(
      PlaygroundManifestError,
    );
  });

  it('keeps a photo listed twice once, and reads no GPS position', () => {
    const m = parsePlaygroundManifest({ version: 1, id: 'x', photos: [rawPhoto('a', { gps: { lat: 1, lon: 2 } }), rawPhoto('a')] }, BASE);
    expect(m.photos).toHaveLength(1);
    expect(Object.keys(m.photos[0] ?? {})).not.toContain('gps');
  });
});

describe('PlaygroundAdapter', () => {
  it('downloads a remote file with progress, and refuses to change it', async () => {
    const { impl, asked } = fakeFetch();
    const manifest = manifestOf(['a1']);
    const adapter = new PlaygroundAdapter({ inner: new MemoryAdapter(), remote: remoteFilesOf(manifest), label: 'p', fetch: impl });
    const id = playgroundFileIds({ id: 'a1' }).original;
    const progress: number[] = [];
    const blob = await adapter.readContent(id, { onProgress: (received) => progress.push(received) });
    expect(blob.size).toBe(1000);
    expect(progress.at(-1)).toBe(1000);
    expect(asked[0]?.url).toBe('https://files.example.test/playground/originals/a1.jpg');
    await expect(adapter.updateContent(id, new Blob(['x']))).rejects.toSatisfy(isStorageError);
    await expect(adapter.move(id, readId<FileId>('elsewhere'))).rejects.toSatisfy(isStorageError);
    // Deleting outright is a no-op on the site's files: the library never deletes an original.
    await adapter.deletePermanently(id);
    expect(await adapter.getFile(id)).not.toBeNull();
  });

  it('asks for a range, and cuts it from a whole answer', async () => {
    const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
    const { impl, asked } = fakeFetch(bytes);
    const manifest = manifestOf(['a1']);
    const adapter = new PlaygroundAdapter({ inner: new MemoryAdapter(), remote: remoteFilesOf(manifest), label: 'p', fetch: impl });
    const part = await adapter.readContent(playgroundFileIds({ id: 'a1' }).original, { range: { start: 10, end: 20 } });
    expect(asked[0]?.range).toBe('bytes=10-19');
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  });

  it('says what went wrong when the site answers with an error', async () => {
    const adapter = new PlaygroundAdapter({
      inner: new MemoryAdapter(),
      remote: remoteFilesOf(manifestOf(['a1'])),
      label: 'p',
      fetch: async () => new Response('', { status: 404 }),
    });
    await expect(adapter.readContent(playgroundFileIds({ id: 'a1' }).original)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('trashes a remote file for this page load only', async () => {
    const adapter = new PlaygroundAdapter({ inner: new MemoryAdapter(), remote: remoteFilesOf(manifestOf(['a1'])), label: 'p' });
    const id = playgroundFileIds({ id: 'a1' }).original;
    await adapter.trash(id);
    expect((await adapter.getFile(id))?.trashed).toBe(true);
    await adapter.untrash(id);
    expect((await adapter.getFile(id))?.trashed).toBe(false);
  });
});

describe('seedPlayground', () => {
  it('adds the photos in their order, with the previews from the site', async () => {
    const manifest = manifestOf(['first', 'second', 'third']);
    const { session } = await openPlayground(manifest);
    expect(seedPlayground(session, manifest, 1_800_000_000_000)).toEqual({ added: 3, removed: 0 });
    const assets = [...session.getView().assets.values()].sort((a, b) => b.importedAt.localeCompare(a.importedAt));
    expect(assets.map((a) => a.fileName)).toEqual(['first.jpg', 'second.jpg', 'third.jpg']);
    const version = session.getView().versions.get(assets[0]!.primaryVersionId);
    expect(version?.thumb?.fileId).toBe(playgroundFileIds({ id: 'first' }).thumb);
    expect(version?.screen?.fileId).toBe(playgroundFileIds({ id: 'first' }).screen);
    // Seeding is not something the visitor did: nothing to undo.
    expect(session.libraryHistory().canUndo).toBe(false);
    await session.close();
  });

  it('keeps the visitor’s changes and deletions across a reload, and adds nothing twice', async () => {
    const manifest = manifestOf(['a', 'b']);
    const inner = new MemoryAdapter();
    const store = new MemoryLocalStore();
    const first = await openPlayground(manifest, inner, store);
    seedPlayground(first.session, manifest);
    const a = playgroundAsset(first.session, 'a');
    const b = playgroundAsset(first.session, 'b');
    first.session.setMarks([a!.assetId], { rating: 4 });
    first.session.editRecipe(a!.versionId, { 'tone.exposure': 0.5 }, 'Exposure');
    first.session.deleteAssets([b!.assetId]);
    await first.session.syncNow();
    await first.session.close();

    const again = await openPlayground(manifest, inner, store);
    expect(seedPlayground(again.session, manifest)).toEqual({ added: 0, removed: 0 });
    const asset = again.session.getView().assets.get(a!.assetId);
    expect(asset?.rating).toBe(4);
    expect(again.session.getView().versions.get(a!.versionId)?.recipe.tone.exposure).toBe(0.5);
    expect(playgroundAsset(again.session, 'b')).toBeNull();
    await again.session.close();
  });

  it('follows a new manifest: adds what is new and takes out what is gone', async () => {
    const { session } = await openPlayground(manifestOf(['a', 'b']));
    seedPlayground(session, manifestOf(['a', 'b']));
    const next = manifestOf(['b', 'c'], 'set-2');
    expect(seedPlayground(session, next)).toEqual({ added: 1, removed: 1 });
    expect(playgroundAsset(session, 'a')).toBeNull();
    expect(playgroundAsset(session, 'c')).not.toBeNull();
    await session.close();
  });

  it('puts a photo a new set adds in its place in the set’s order', async () => {
    const { session } = await openPlayground(manifestOf(['a', 'c']));
    seedPlayground(session, manifestOf(['a', 'c']), 1_800_000_000_000);
    seedPlayground(session, manifestOf(['a', 'b', 'c', 'd'], 'set-2'), 1_800_000_900_000);
    const order = [...session.getView().assets.values()]
      .filter((asset) => !asset.deleted)
      .sort((x, y) => y.importedAt.localeCompare(x.importedAt))
      .map((asset) => asset.fileName);
    expect(order).toEqual(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
    await session.close();
  });

  it('keeps the library’s own files in the inner storage, never on the site', async () => {
    const manifest = manifestOf(['a']);
    const { impl, asked } = fakeFetch();
    const inner = new MemoryAdapter();
    const { session } = await openPlayground(manifest, inner, new MemoryLocalStore(), impl);
    seedPlayground(session, manifest);
    await session.syncNow();
    // Opening and saving the library read nothing from the site.
    expect(asked).toEqual([]);
    const root = await inner.getRoot();
    expect((await inner.listChildren(root.id)).map((f) => f.name)).toContain('Photonamous');
    await session.close();
  });
});
