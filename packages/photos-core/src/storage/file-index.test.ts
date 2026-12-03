import { describe, expect, it } from 'vitest';
import { FileIndex } from './file-index';

describe('FileIndex.load', () => {
  it('loads an index with more tombstones than a spread into Math.max can take', () => {
    const data = FileIndex.create('Root').toJSON();
    const tombstones = Array.from({ length: 200_000 }, (_, i) => ({ id: `gone-${i}`, seq: i + 1 }));
    const index = FileIndex.load({ ...data, tombstones });
    expect(index.cursor).toBe(200_000);
  });
});
