import { describe, expect, it } from 'vitest';
import type { ImportItem, ImportItemState } from '@lopsy/photos-core/import/types';
import { testItem } from '../../import/test-items';
import { countWords, isReduced, sizeWords, uploadWords } from './status-text';

describe('status bar words', () => {
  it('counts with the right noun and thousands grouped', () => {
    expect(countWords(1, 'photo')).toBe('1 photo');
    expect(countWords(0, 'photo')).toBe('0 photos');
    expect(countWords(1234, 'photo')).toBe('1,234 photos');
  });

  it('writes a size as width by height in pixels', () => {
    expect(sizeWords({ width: 6240, height: 4160 })).toBe('6240 × 4160 px');
  });

  it('tells a reduced working image from a full-size one', () => {
    expect(isReduced({ photo: { width: 6240, height: 4160 }, working: { width: 3072, height: 2048 } })).toBe(true);
    expect(isReduced({ photo: { width: 800, height: 600 }, working: { width: 800, height: 600 } })).toBe(false);
  });

  it('says which photo an upload is on, and nothing once it has ended', () => {
    const items = (states: readonly ImportItemState[]): ImportItem[] =>
      states.map((state, i) => testItem(state, { id: String(i), fileName: `${i}.jpg` }));
    const running = items([...Array<ImportItemState>(120).fill('done'), 'uploading', ...Array<ImportItemState>(127).fill('queued')]);
    expect(uploadWords({ items: running, finished: false })).toBe('Uploading 121 of 248…');
    // Duplicates and failures are behind it too; the last photo is never "249 of 248".
    expect(uploadWords({ items: items(['done', 'duplicate', 'failed', 'uploading']), finished: false })).toBe('Uploading 4 of 4…');
    expect(uploadWords({ items: items(['done', 'done']), finished: false })).toBe('Uploading 2 of 2…');
    expect(uploadWords({ items: items(Array<ImportItemState>(1500).fill('queued')), finished: false })).toBe('Uploading 1 of 1,500…');
    expect(uploadWords({ items: running, finished: false, needsSignIn: true })).toBe('Upload waiting for Google Drive · 128 of 248 left');
    expect(uploadWords({ items: running, finished: false, stopped: true })).toBe('Stopping the upload…');
    expect(uploadWords({ items: running, finished: true })).toBeNull();
    expect(uploadWords({ items: [], finished: false })).toBeNull();
    expect(uploadWords(null)).toBeNull();
  });
});
