import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryAdapter } from '@lopsy/photos-core/storage/memory-adapter';
import { MemoryLocalStore } from '@lopsy/photos-core/library/local-store';
import { openLibrary } from '@lopsy/photos-core/library/session';
import { recipeHash } from '@lopsy/photos-core/library/recipe';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import type { PreviewRenderer } from '@lopsy/photos-core/import/types';
import { acceptHandoff, saveToPhotos, type AcceptedHandoff } from '@lopsy/handoff/lopsy';
import type { ReceivedSave } from '@lopsy/handoff/photos';
import { FakeWindow } from '@lopsy/handoff/fake-window.test-helper';
import { STABLE_READ_ATTEMPTS, editInLopsy, lopsyUrlFor, readStableDocument } from './send-to-lopsy';
import { documentStem, freeStem, pngSize, storeLopsySave } from './store-lopsy-save';
import { DECLINED_ERROR, hrefWithoutReceive, startHandoffReceiver } from './receiver';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId } from '@lopsy/photos-core/library/types';

const PHOTOS = 'https://photos.example/';
const LOPSY = 'https://lopsy.example/';

/** A PNG signature and IHDR (16-bit RGBA, `w` x `h`): enough for the size and the protocol checks. */
function png16(w: number, h: number, marker = 0): ArrayBuffer {
  const bytes = new Uint8Array(34);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, w);
  view.setUint32(20, h);
  bytes[24] = 16;
  bytes[25] = 6;
  bytes[33] = marker;
  return bytes.buffer;
}

function lopsyFile(marker: number): ArrayBuffer {
  return new Uint8Array([0x4c, 0x4f, 0x50, 0x53, 0x59, 0x00, 3, 0, marker, 0, 0, 0]).buffer;
}

const previewRenderer: PreviewRenderer = {
  render: async (_source, maxSize) => ({
    blob: new Blob([`preview ${maxSize}`], { type: 'image/jpeg' }),
    width: maxSize,
    height: Math.round(maxSize * 0.75),
  }),
};

async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

let session: LibrarySession;
let adapter: MemoryAdapter;

async function addOriginal(): Promise<{ assetId: string; versionId: string }> {
  const file = await adapter.createFile(
    { parentId: session.layout.originalsId, name: 'DSCF1234.RAF', mimeType: 'image/x-fuji-raf' },
    new Blob(['raw']),
  );
  return session.addAsset({
    kind: 'original',
    fileId: file.id,
    sha256: 'abc',
    fileName: 'DSCF1234.RAF',
    byteSize: 3,
    format: 'raf',
    mimeType: 'image/x-fuji-raf',
    capturedAt: '2026-11-14T16:02:11',
    importedAt: '2026-11-15T00:00:00.000Z',
    importId: 'imp-1',
    width: 6240,
    height: 4160,
    orientation: 1,
    camera: { make: 'FUJIFILM', model: 'X-T5' },
    lens: 'XF23mm',
    exposure: { iso: 400, shutter: '1/250', aperture: 2.8, focalLength: null },
    gps: null,
    pairedWith: null,
    source: null,
    renderFileId: null,
  });
}

/** Photonamous sends the asset with editInLopsy; a fake Lopsy window accepts it. */
async function openInLopsy(assetId: string, onSaved?: (save: ReceivedSave) => void) {
  const photos = new FakeWindow(`${PHOTOS}library`);
  const renderPng16 = vi.fn(async () => png16(6240, 4160));
  const handoff = editInLopsy({
    session,
    assetId: readId(assetId),
    renderPng16,
    lopsyUrl: LOPSY,
    previewRenderer,
    window: photos,
    ...(onSaved ? { onSaved: (_stored, save) => onSaved(save) } : {}),
  });
  const lopsy = photos.opened[0]!.window;
  const accepted = acceptHandoff({ photosUrl: PHOTOS, id: handoff.id, window: lopsy });
  await flush(10);
  await handoff.delivered;
  return { photos, lopsy, handoff, accepted: await accepted, renderPng16 };
}

function save(lopsy: FakeWindow, accepted: AcceptedHandoff, marker: number) {
  return saveToPhotos({
    photosUrl: PHOTOS,
    connection: accepted.connection,
    payload: { name: 'DSCF1234', lopsy: lopsyFile(marker), render: png16(6240, 4160, marker) },
    window: lopsy,
  });
}

async function readBytes(fileId: string): Promise<number[]> {
  return Array.from(new Uint8Array(await (await adapter.readContent(readId(fileId))).arrayBuffer()));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  adapter = new MemoryAdapter();
  session = await openLibrary({ adapter, store: new MemoryLocalStore(), autoSync: false });
});

afterEach(async () => {
  await session.close();
  vi.useRealTimers();
});

describe('Edit in Lopsy, an original', () => {
  it('sends the developed 16-bit PNG with the version’s source block', async () => {
    const { assetId, versionId } = await addOriginal();
    const { accepted, renderPng16 } = await openInLopsy(assetId);
    expect(renderPng16).toHaveBeenCalledOnce();
    expect(accepted.document.kind).toBe('png16');
    expect(accepted.document.name).toBe('DSCF1234');
    expect(pngSize(accepted.document.bytes)).toEqual({ width: 6240, height: 4160 });
    const version = session.getView().versions.get(readId(versionId))!;
    expect(accepted.document.camera).toEqual({
      make: 'FUJIFILM',
      model: 'X-T5',
      lens: 'XF23mm',
      iso: 400,
      shutter: '1/250',
      aperture: 2.8,
      capturedAt: '2026-11-14T16:02:11',
    });
    expect(accepted.connection.source).toEqual({
      libraryId: session.libraryId,
      assetId,
      versionId,
      recipeHash: recipeHash(version.recipe),
    });
  });

  it('stores the first save as a new document in the photo’s stack, with previews and tags', async () => {
    const { assetId, versionId } = await addOriginal();
    const { accepted, lopsy } = await openInLopsy(assetId);
    const outcome = save(lopsy, accepted, 1);
    await flush(10);
    const result = await outcome;
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const documents = [...session.getView().assets.values()].filter((a) => a.kind === 'document');
    expect(documents).toHaveLength(1);
    const doc = documents[0]!;
    expect(result.documentId).toBe(doc.id);
    expect(doc).toMatchObject({
      format: 'lopsy',
      mimeType: 'application/x-lopsy',
      fileName: 'DSCF1234.lopsy',
      width: 6240,
      height: 4160,
      capturedAt: '2026-11-14T16:02:11',
      camera: { make: 'FUJIFILM', model: 'X-T5' },
      lens: 'XF23mm',
      source: { assetId, versionId, recipeHash: recipeHash(session.getView().versions.get(readId(versionId))!.recipe) },
      title: 'DSCF1234',
    });
    const lopsyStored = await adapter.getFile(doc.fileId);
    const renderStored = await adapter.getFile(doc.renderFileId!);
    expect(lopsyStored).toMatchObject({ parentId: session.layout.documentsId, name: 'DSCF1234.lopsy' });
    expect(lopsyStored!.properties).toMatchObject({ 'lp.lib': session.libraryId, 'lp.role': 'document', 'lp.asset': doc.id });
    expect(renderStored).toMatchObject({ parentId: session.layout.documentsId, name: 'DSCF1234.png' });
    expect(renderStored!.properties).toMatchObject({ 'lp.role': 'render', 'lp.asset': doc.id });
    expect(result.revision).toBe(lopsyStored!.revision);

    const version = session.getView().versions.get(doc.primaryVersionId)!;
    expect(version.thumb).toMatchObject({ width: 512, height: 384 });
    expect(version.screen).toMatchObject({ width: 2048, height: 1536 });
    const thumbFile = await adapter.getFile(version.thumb!.fileId);
    expect(thumbFile).toMatchObject({ parentId: session.layout.previewsId });
    // Lopsy now knows the document, so its next save can update it.
    expect(accepted.connection.source?.documentId).toBe(doc.id);
  });

  it('updates the document in place on the next save and bumps its revision', async () => {
    const { assetId } = await addOriginal();
    const { accepted, lopsy } = await openInLopsy(assetId);
    const first = save(lopsy, accepted, 1);
    await flush(10);
    const r1 = await first;
    const second = save(lopsy, accepted, 2);
    await flush(2000);
    const r2 = await second;
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r2.documentId).toBe(r1.documentId);
    expect(r2.revision).not.toBe(r1.revision);
    const docs = [...session.getView().assets.values()].filter((a) => a.kind === 'document');
    expect(docs).toHaveLength(1);
    expect((await readBytes(docs[0]!.fileId))[8]).toBe(2);
    expect((await readBytes(docs[0]!.renderFileId!))[33]).toBe(2);
    const names = (await adapter.listChildren(session.layout.documentsId)).filter((f) => !f.trashed).map((f) => f.name);
    expect(names.sort()).toEqual(['DSCF1234.lopsy', 'DSCF1234.png']);
  });

  it('saves a copy when the document changed since Lopsy opened it', async () => {
    const { assetId } = await addOriginal();
    const { accepted, lopsy } = await openInLopsy(assetId);
    const first = save(lopsy, accepted, 1);
    await flush(10);
    const r1 = await first;
    if (!r1.ok) throw new Error('first save failed');
    // Another device saved the document meanwhile.
    const doc = session.getView().assets.get(readId<AssetId>(r1.documentId ?? ''))!;
    await adapter.updateContent(doc.fileId, new Blob([lopsyFile(9)]));

    const second = save(lopsy, accepted, 2);
    await flush(2000);
    const r2 = await second;
    if (!r2.ok) throw new Error('second save failed');
    expect(r2.documentId).not.toBe(r1.documentId);
    const copy = session.getView().assets.get(readId<AssetId>(r2.documentId ?? ''))!;
    expect(copy.fileName).toBe('DSCF1234 2.lopsy');
    // The other device's edit is untouched.
    expect((await readBytes(doc.fileId))[8]).toBe(9);
    expect((await readBytes(copy.fileId))[8]).toBe(2);
    // Later saves follow the copy.
    expect(accepted.connection.source?.documentId).toBe(copy.id);
  });
});

describe('Edit in Lopsy, a document', () => {
  it('sends the .lopsy with its current revision and asset id', async () => {
    const { assetId } = await addOriginal();
    const first = await openInLopsy(assetId);
    const saved = save(first.lopsy, first.accepted, 1);
    await flush(10);
    const r1 = await saved;
    if (!r1.ok) throw new Error('save failed');
    first.handoff.close();

    const { accepted, renderPng16 } = await openInLopsy(r1.documentId!);
    expect(renderPng16).not.toHaveBeenCalled();
    expect(accepted.document.kind).toBe('lopsy');
    expect(accepted.document.baseRevision).toBe(r1.revision);
    expect(accepted.connection.source).toMatchObject({ assetId, documentId: r1.documentId });
    // The document carries its photo's camera summary too.
    expect(accepted.document.camera).toMatchObject({ make: 'FUJIFILM', model: 'X-T5', iso: 400 });
    expect(new Uint8Array(accepted.document.bytes)[8]).toBe(1);
  });

  it('refuses an unknown asset before opening Lopsy', () => {
    const photos = new FakeWindow(PHOTOS);
    expect(() =>
      editInLopsy({ session, assetId: readId('nope'), renderPng16: async () => png16(1, 1), lopsyUrl: LOPSY, previewRenderer, window: photos }),
    ).toThrow();
    expect(photos.opened).toHaveLength(0);
  });
});

describe('storeLopsySave for a named document', () => {
  it('saves a copy when the save names a document but no base revision', async () => {
    const first = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(80, 60) }, { previewRenderer });
    const doc = session.getView().assets.get(first.documentId)!;
    const second = await storeLopsySave(
      session,
      {
        id: 'h1',
        name: 'Poster',
        lopsy: lopsyFile(2),
        render: png16(80, 60),
        source: { libraryId: session.libraryId, documentId: doc.id },
      },
      { previewRenderer },
    );
    expect(second.outcome).toBe('copied');
    expect(second.documentId).not.toBe(doc.id);
    expect(second.fileName).toBe('Poster 2.lopsy');
    expect((await readBytes(doc.fileId))[8]).toBe(1);
  });

  it('updates in place when the base revision matches', async () => {
    const first = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(80, 60) }, { previewRenderer });
    const doc = session.getView().assets.get(first.documentId)!;
    const second = await storeLopsySave(
      session,
      {
        id: 'h1',
        name: 'Poster',
        lopsy: lopsyFile(2),
        render: png16(80, 60),
        source: { libraryId: session.libraryId, documentId: doc.id },
        baseRevision: first.revision,
      },
      { previewRenderer },
    );
    expect(second).toMatchObject({ outcome: 'updated', documentId: doc.id });
    expect((await readBytes(doc.fileId))[8]).toBe(2);
  });
});

describe('data integrity', () => {
  it('reads a document again when it changes during the read, so bytes and revision agree', async () => {
    const stored = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer });
    const doc = session.getView().assets.get(stored.documentId)!;
    const realRead = adapter.readContent.bind(adapter);
    let reads = 0;
    vi.spyOn(adapter, 'readContent').mockImplementation(async (id, options) => {
      const content = await realRead(id, options);
      reads += 1;
      // Another device saves while the first read is in flight.
      if (reads === 1) await adapter.updateContent(doc.fileId, new Blob([lopsyFile(7)]));
      return content;
    });
    const { bytes, revision } = await readStableDocument(session, doc);
    expect(reads).toBe(2);
    expect(new Uint8Array(bytes)[8]).toBe(7);
    expect(revision).toBe((await adapter.getFile(doc.fileId))!.revision);
  });

  it('gives up on a document that never stops changing', async () => {
    const stored = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer });
    const doc = session.getView().assets.get(stored.documentId)!;
    const realRead = adapter.readContent.bind(adapter);
    let n = 0;
    vi.spyOn(adapter, 'readContent').mockImplementation(async (id, options) => {
      const content = await realRead(id, options);
      await adapter.updateContent(doc.fileId, new Blob([lopsyFile(++n)]));
      return content;
    });
    await expect(readStableDocument(session, doc)).rejects.toThrow(/kept changing/);
    expect(n).toBe(STABLE_READ_ATTEMPTS);
  });

  it('records the new sha256, size and dimensions after an in-place update', async () => {
    const setAssetFacts = vi.fn();
    Object.assign(session, { setAssetFacts });
    const first = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer });
    expect(setAssetFacts).not.toHaveBeenCalled();
    const lopsy = lopsyFile(2);
    await storeLopsySave(
      session,
      {
        id: 'h1',
        name: 'Poster',
        lopsy,
        render: png16(16, 12),
        source: { libraryId: session.libraryId, documentId: first.documentId },
        baseRevision: first.revision,
      },
      { previewRenderer },
    );
    const { sha256Hex } = await import('@lopsy/photos-core/storage/content-hash');
    expect(setAssetFacts).toHaveBeenCalledWith(first.documentId, {
      sha256: await sha256Hex(lopsyFile(2)),
      byteSize: lopsy.byteLength,
      width: 16,
      height: 12,
    });
  });
});

describe('in-place updates that the session does not take', () => {
  async function savedDocument() {
    const first = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer });
    return { first, doc: session.getView().assets.get(first.documentId)! };
  }

  function resave(documentId: string, baseRevision: string) {
    return storeLopsySave(
      session,
      {
        id: 'h1',
        name: 'Poster',
        lopsy: lopsyFile(2),
        render: png16(8, 6),
        source: { libraryId: session.libraryId, documentId },
        baseRevision,
      },
      { previewRenderer },
    );
  }

  it('keeps the old previews when the version did not take the new ones', async () => {
    const { first, doc } = await savedDocument();
    const version = session.getView().versions.get(doc.primaryVersionId)!;
    const oldThumb = version.thumb!.fileId;
    const oldScreen = version.screen!.fileId;
    // The recipe moved on while the previews rendered, so the session keeps the old ones.
    vi.spyOn(session, 'setPreviews').mockImplementation(() => {});
    await resave(doc.id, first.revision);
    const after = session.getView().versions.get(doc.primaryVersionId)!;
    expect(after.thumb!.fileId).toBe(oldThumb);
    expect((await adapter.getFile(oldThumb))!.trashed).toBe(false);
    expect((await adapter.getFile(oldScreen))!.trashed).toBe(false);
    // The previews nobody points at went to the trash instead.
    const live = (await adapter.listChildren(session.layout.previewsId)).filter((f) => !f.trashed).map((f) => f.id);
    expect(live.sort()).toEqual([oldThumb, oldScreen].sort());
  });

  it('trashes the old previews once the version shows the new ones', async () => {
    const { first, doc } = await savedDocument();
    const oldThumb = session.getView().versions.get(doc.primaryVersionId)!.thumb!.fileId;
    await resave(doc.id, first.revision);
    const newThumb = session.getView().versions.get(doc.primaryVersionId)!.thumb!.fileId;
    expect(newThumb).not.toBe(oldThumb);
    expect((await adapter.getFile(oldThumb))!.trashed).toBe(true);
    expect((await adapter.getFile(newThumb))!.trashed).toBe(false);
  });

  it('fails before changing the file when the session refuses to record the facts', async () => {
    const { first, doc } = await savedDocument();
    Object.assign(session, {
      setAssetFacts: () => {
        throw new Error('The library lock was lost');
      },
    });
    await expect(resave(doc.id, first.revision)).rejects.toThrow('lock was lost');
    expect((await readBytes(doc.fileId))[8]).toBe(1);
    expect((await adapter.getFile(doc.fileId))!.revision).toBe(first.revision);
  });
});

describe('a save lands whole', () => {
  /** Lets the next call of `method` through, then makes the `failures` calls after it fail. */
  function failAfterOne(method: 'createFile' | 'updateContent', failures: number): void {
    const original = adapter[method].bind(adapter) as (...args: unknown[]) => Promise<unknown>;
    vi.spyOn(adapter, method).mockImplementationOnce((async (...args: unknown[]) => {
      const result = await original(...args);
      for (let i = 0; i < failures; i++) adapter.failNext(method);
      return result;
    }) as never);
  }

  /** Runs the fake clock until `promise` settles, letting real async work (the sha256) run between steps. */
  async function settle<T>(promise: Promise<T>): Promise<T> {
    let isDone = false;
    promise.then(
      () => (isDone = true),
      () => (isDone = true),
    );
    while (!isDone) {
      // A message-channel turn: a real macrotask, which the fake clock leaves alone.
      await new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          channel.port1.close();
          resolve();
        };
        channel.port2.postMessage(null);
      });
      await vi.advanceTimersByTimeAsync(500);
    }
    return promise;
  }

  async function liveDocumentFiles(): Promise<string[]> {
    return (await adapter.listChildren(session.layout.documentsId)).filter((f) => !f.trashed).map((f) => f.name);
  }

  function resave(documentId: string, baseRevision: string) {
    return storeLopsySave(
      session,
      { id: 'h1', name: 'Poster', lopsy: lopsyFile(2), render: png16(8, 6, 2), source: { libraryId: session.libraryId, documentId }, baseRevision },
      { previewRenderer, renderRetryDelaysMs: [1000, 3000] },
    );
  }

  it('trashes the .lopsy when the render of a new document cannot be made', async () => {
    failAfterOne('createFile', 1);
    await expect(storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer })).rejects.toThrow(
      'Injected failure',
    );
    expect(await liveDocumentFiles()).toEqual([]);
    expect([...session.getView().assets.values()].filter((a) => a.kind === 'document')).toEqual([]);
  });

  it('trashes both files when the library refuses the entry', async () => {
    vi.spyOn(session, 'addAsset').mockImplementationOnce(() => {
      throw new Error('The library lock was lost');
    });
    await expect(storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer })).rejects.toThrow(
      'lock was lost',
    );
    expect(await liveDocumentFiles()).toEqual([]);
  });

  it('stores the document when its previews cannot be made', async () => {
    const failing: PreviewRenderer = { render: async () => Promise.reject(new Error('no GPU')) };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stored = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer: failing });
    expect(stored.outcome).toBe('created');
    expect((await liveDocumentFiles()).sort()).toEqual(['Poster.lopsy', 'Poster.png']);
    expect(warn).toHaveBeenCalled();
  });

  it('retries an update’s render alone, and the save is whole when a retry lands', async () => {
    const first = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer });
    const doc = session.getView().assets.get(first.documentId)!;
    failAfterOne('updateContent', 1);
    const stored = await settle(resave(doc.id, first.revision));
    expect(stored).toMatchObject({ outcome: 'updated', documentId: doc.id });
    expect(stored.isRenderStale).toBeUndefined();
    expect((await readBytes(doc.renderFileId!))[33]).toBe(2);
    // The .lopsy was written once, the render twice.
    expect(adapter.callCount('updateContent')).toBe(3);
  });

  it('reports a saved document with a stale render when every render retry fails', async () => {
    const first = await storeLopsySave(session, { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(8, 6) }, { previewRenderer });
    const doc = session.getView().assets.get(first.documentId)!;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    failAfterOne('updateContent', 3);
    const stored = await settle(resave(doc.id, first.revision));
    expect(stored).toMatchObject({ outcome: 'updated', documentId: doc.id, isRenderStale: true });
    expect((await readBytes(doc.fileId))[8]).toBe(2);
    expect((await readBytes(doc.renderFileId!))[33]).toBe(0);
    expect(stored.revision).toBe((await adapter.getFile(doc.fileId))!.revision);
    expect(warn).toHaveBeenCalled();
  });
});

describe('storeLopsySave without a source', () => {
  it('files Add to Photonamous as a new document with no source, next to existing names', async () => {
    await adapter.createFile({ parentId: session.layout.documentsId, name: 'Poster.lopsy', mimeType: 'application/x-lopsy' }, new Blob(['x']));
    const stored = await storeLopsySave(
      session,
      { id: 'h1', name: 'Poster', lopsy: lopsyFile(1), render: png16(800, 600) },
      { previewRenderer },
    );
    expect(stored.outcome).toBe('created');
    expect(stored.fileName).toBe('Poster 2.lopsy');
    const doc = session.getView().assets.get(stored.documentId)!;
    expect(doc).toMatchObject({ kind: 'document', source: null, camera: null, width: 800, height: 600 });
  });

  it('ignores a source block from another library', async () => {
    const stored = await storeLopsySave(
      session,
      {
        id: 'h1',
        name: 'Elsewhere',
        lopsy: lopsyFile(1),
        render: png16(10, 10),
        source: { libraryId: 'other', assetId: 'a', versionId: 'v', recipeHash: 'h', documentId: 'doc-1' },
      },
      { previewRenderer },
    );
    expect(stored.outcome).toBe('created');
    expect(session.getView().assets.get(stored.documentId)!.source).toBeNull();
  });
});

describe('the ?receive= page', () => {
  /** A receive page Lopsy opened; `send` posts one save from Lopsy and waits for the page to settle. */
  function receivePage(confirmAdd: (save: ReceivedSave) => Promise<boolean>) {
    const lopsy = new FakeWindow(LOPSY);
    const page = new FakeWindow(`${PHOTOS}?receive=h-123&view=grid#top`);
    page.opener = lopsy.peerFor(page);
    const replaceState = vi.fn();
    const receiver = startHandoffReceiver({
      session,
      lopsyUrl: LOPSY,
      previewRenderer,
      confirmAdd,
      location: page.location,
      history: { replaceState },
      window: page,
    })!;
    const states: string[] = [];
    const settled = new Promise<void>((resolve) => {
      receiver.subscribe(() => {
        const { kind } = receiver.getState();
        states.push(kind);
        if (kind !== 'saving' && kind !== 'confirming') resolve();
      });
    });
    const send = async (fields: Record<string, unknown> = {}) => {
      // Lopsy's side: it opened this page and sends once it says ready.
      const message = { protocol: 1, type: 'lopsy:save', id: 'h-123', saveId: 's-1', name: 'Collage', lopsy: lopsyFile(4), render: png16(300, 200), ...fields };
      await flush();
      page.peerFor(lopsy).postMessage(message, page.origin);
      await flush(10);
      await settled;
      await flush();
      return lopsy.posts.find((p) => (p.data as { type: string }).type === 'photos:saved')?.data;
    };
    return { lopsy, receiver, replaceState, states, send };
  }

  it('strips the parameter, says ready to Lopsy, and stores a save with no source once the user agrees', async () => {
    const confirmAdd = vi.fn(async () => true);
    const { lopsy, receiver, replaceState, states, send } = receivePage(confirmAdd);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/?view=grid#top');
    expect(receiver.getState()).toEqual({ kind: 'waiting' });
    await flush();
    const ready = lopsy.posts.find((p) => (p.data as { type: string }).type === 'photos:ready');
    expect(ready?.targetOrigin).toBe('https://lopsy.example');
    const answer = await send();
    expect(confirmAdd).toHaveBeenCalledWith(expect.objectContaining({ name: 'Collage' }));
    expect(states).toEqual(['confirming', 'saving', 'saved']);
    const state = receiver.getState();
    expect(state.kind).toBe('saved');
    if (state.kind !== 'saved') return;
    expect(session.getView().assets.get(state.stored.documentId)).toMatchObject({ kind: 'document', width: 300, height: 200 });
    expect(answer).toMatchObject({ ok: true, documentId: state.stored.documentId });
  });

  it('stores nothing when the user declines, and tells Lopsy', async () => {
    const { states, send } = receivePage(async () => false);
    const answer = await send();
    expect(states).toEqual(['confirming', 'declined']);
    expect(answer).toMatchObject({ ok: false, error: DECLINED_ERROR });
    expect([...session.getView().assets.values()].filter((a) => a.kind === 'document')).toEqual([]);
    expect((await adapter.listChildren(session.layout.documentsId)).filter((f) => !f.trashed)).toEqual([]);
  });

  it('asks about a save whose source is another library’s', async () => {
    const confirmAdd = vi.fn(async () => false);
    const { send } = receivePage(confirmAdd);
    await send({ source: { libraryId: 'other', assetId: 'a', versionId: 'v', recipeHash: 'h' } });
    expect(confirmAdd).toHaveBeenCalledTimes(1);
  });

  it('stores a save from a photo of this library without asking', async () => {
    const { assetId, versionId } = await addOriginal();
    const confirmAdd = vi.fn(async () => false);
    const { states, send } = receivePage(confirmAdd);
    const answer = await send({ source: { libraryId: session.libraryId, assetId, versionId, recipeHash: 'h' } });
    expect(confirmAdd).not.toHaveBeenCalled();
    expect(states).toEqual(['saving', 'saved']);
    expect(answer).toMatchObject({ ok: true });
  });

  it('does nothing on a page without the parameter', () => {
    expect(
      startHandoffReceiver({ session, lopsyUrl: LOPSY, previewRenderer, confirmAdd: async () => true, location: { href: `${PHOTOS}?view=grid` } }),
    ).toBeNull();
  });

  it('reports a timeout when Lopsy never sends', async () => {
    const lopsy = new FakeWindow(LOPSY);
    const page = new FakeWindow(`${PHOTOS}?receive=h-9`);
    page.opener = lopsy.peerFor(page);
    const receiver = startHandoffReceiver({
      session,
      lopsyUrl: LOPSY,
      previewRenderer,
      confirmAdd: async () => true,
      location: page.location,
      timeoutMs: 1000,
      window: page,
    })!;
    await flush(1001);
    expect(receiver.getState()).toMatchObject({ kind: 'failed' });
  });
});

describe('helpers', () => {
  it('names and URLs', () => {
    expect(documentStem('a/b:c.lopsy')).toBe('a b c');
    expect(documentStem('   ')).toBe('Untitled');
    expect(freeStem(['X.lopsy', 'X 2.png'], 'X')).toBe('X 3');
    expect(hrefWithoutReceive('https://p.example/photos/?receive=1&a=b')).toBe('/photos/?a=b');
    expect(lopsyUrlFor(undefined, true)).toBe('http://localhost:5173/');
    expect(lopsyUrlFor(undefined, false)).toBe('https://lopsy.art/');
    expect(lopsyUrlFor('https://lopsy.art/', true)).toBe('https://lopsy.art/');
    expect(pngSize(new ArrayBuffer(10))).toBeNull();
  });
});
