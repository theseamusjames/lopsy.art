import { describe, expect, it } from 'vitest';
import { originalsFolderSegments } from './originals-folders';

describe('originalsFolderSegments', () => {
  it('uses the capture date as written', () => {
    expect(originalsFolderSegments('2026-11-14T16:02:11', new Date(2020, 0, 1))).toEqual(['2026', '2026-11-14']);
    expect(originalsFolderSegments('2026-11-14T23:59:59-08:00', new Date(2020, 0, 1))).toEqual(['2026', '2026-11-14']);
  });

  it('falls back to the given date in local time', () => {
    expect(originalsFolderSegments(null, new Date(2025, 1, 3, 12))).toEqual(['2025', '2025-02-03']);
    expect(originalsFolderSegments('garbage', new Date(2025, 11, 31, 23, 30))).toEqual(['2025', '2025-12-31']);
  });
});
