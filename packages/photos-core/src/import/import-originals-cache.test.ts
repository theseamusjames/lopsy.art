import { describe, expect, it } from 'vitest';
import { MemoryBlobCache } from '../cache/blob-cache';
import { OriginalsCache } from '../cache/originals-cache';
import { sha256Hex } from '../storage/content-hash';
import { startImport } from './importer';
import { buildJpeg } from './test-support/builders';
import { FakeLibrarySession } from './test-support/fake-session';
import { TestMemoryAdapter } from './test-support/memory-adapter';
import type { PreviewRenderer } from './types';

const renderer: PreviewRenderer = {
  async render(_source, maxSize) {
    return { blob: new Blob(['p'], { type: 'image/jpeg' }), width: maxSize, height: maxSize };
  },
};

describe('import and the originals cache (review 2.6)', () => {
  it('keeps each stored original on the device, so a render after import reads it there', async () => {
    const adapter = new TestMemoryAdapter();
    const root = await adapter.getRoot();
    const library = await adapter.createFolder(root.id, 'Photonamous');
    const originals = await adapter.createFolder(library.id, 'Originals');
    const data = await adapter.createFolder(library.id, 'Library data');
    const previews = await adapter.createFolder(data.id, 'previews');
    const session = new FakeLibrarySession(adapter, { rootId: library.id, originalsId: originals.id, previewsId: previews.id });
    const cache = new OriginalsCache(new MemoryBlobCache());
    const bytes = buildJpeg({ width: 600, height: 400 });
    const result = await startImport([new File([bytes], 'A.JPG')], { session, previewRenderer: renderer, originalsCache: cache }).finished;
    expect(result.items.map((item) => item.state)).toEqual(['done']);
    const sha = await sha256Hex(bytes);
    const cached = await cache.cache.get(sha);
    expect(cached?.size).toBe(bytes.length);
  });
});
