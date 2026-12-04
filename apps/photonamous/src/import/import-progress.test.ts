import { describe, expect, it } from 'vitest';
import type { ImportItem } from '@lopsy/photos-core/import/types';
import { testItem } from './test-items';
import { noPreviewNote } from '@lopsy/photos-core/import/browser-decode';
import { makeAsset, makeView } from '../library/test-fixtures';
import { cleanEndToast, endedCleanly, estimateLeft, importedPairHalves, importHeadline, importStats, unshownWords } from './import-progress';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId } from '@lopsy/photos-core/library/types';

function item(state: ImportItem['state'], byteSize: number, sentBytes = 0): ImportItem {
  return testItem(state, { id: `${state}-${byteSize}`, fileName: 'x.jpg', byteSize, sentBytes });
}

describe('importStats', () => {
  it('counts outcomes and bytes', () => {
    const s = importStats({
      finished: false,
      items: [item('done', 100), item('duplicate', 100), item('failed', 100), item('uploading', 100, 40), item('queued', 100)],
    });
    expect(s.total).toBe(5);
    expect(s.done).toBe(1);
    expect(s.duplicates).toBe(1);
    expect(s.failed.length).toBe(1);
    expect(s.settled).toBe(3);
    expect(s.sentBytes).toBe(340);
    expect(s.fraction).toBeCloseTo(0.68);
  });

  it('is complete when finished with nothing in it', () => {
    expect(importStats({ finished: true, items: [] }).fraction).toBe(1);
  });
});

describe('paused imports', () => {
  it('counts items a pause left waiting', () => {
    const waiting = testItem('queued', { byteSize: 100, note: { code: 'paused', message: 'Paused' } });
    expect(importStats({ finished: true, items: [item('done', 100), waiting] }).paused).toBe(1);
    expect(importStats({ finished: false, items: [waiting] }).paused).toBe(0);
  });
});

describe('estimateLeft', () => {
  const half = importStats({ finished: false, items: [item('done', 1000), item('queued', 1000)] });
  it('waits for a few seconds of data', () => {
    expect(estimateLeft(half, 500)).toBeNull();
  });
  it('estimates from the rate so far', () => {
    expect(estimateLeft(half, 10_000)).toBe('Less than a minute left');
    expect(estimateLeft(half, 180_000)).toBe('About 3 minutes left');
  });
});

describe('waiting to retry', () => {
  it('lists items the importer parked', () => {
    const parked = testItem('queued', { note: { code: 'waiting-to-retry', message: 'Waiting to retry: network down' } });
    const s = importStats({ finished: true, items: [item('done', 100), parked] });
    expect(s.waiting.map((i) => i.note?.message)).toEqual(['Waiting to retry: network down']);
    expect(s.paused).toBe(0);
  });
});

describe('how an import ends', () => {
  const end = { finished: true, failed: 0, waiting: 0, paused: 0, stopped: 0 };

  it('ends cleanly only when over with nothing failed, waiting, paused or stopped', () => {
    expect(endedCleanly(end)).toBe(true);
    expect(endedCleanly({ ...end, finished: false })).toBe(false);
    expect(endedCleanly({ ...end, failed: 1 })).toBe(false);
    expect(endedCleanly({ ...end, waiting: 1 })).toBe(false);
    expect(endedCleanly({ ...end, paused: 1 })).toBe(false);
    expect(endedCleanly({ ...end, stopped: 1 })).toBe(false);
  });

  it('heads the strip, and a clean end’s toast, with what happened', () => {
    const running = { finished: false, items: [item('done', 1000), item('uploading', 2_000_000, 1000)] };
    expect(importHeadline(running, importStats(running), 0)).toBe('Importing 1 of 2 photos · 2.0 MB left');
    const done = { finished: true, items: [item('done', 100), item('done', 100), item('duplicate', 100)] };
    expect(importHeadline(done, importStats(done), 0)).toBe('Imported 2 photos, skipped 1 already in the library');
    // The JPEG half of a RAW+JPEG pair is a file, not a photo.
    expect(importHeadline(done, importStats(done), 1)).toBe('Imported 1 photo (2 files: a RAW and its JPEG or HEIF count once), skipped 1 already in the library');
    const parked = { finished: true, items: [item('done', 100), testItem('queued', { byteSize: 100, note: { code: 'waiting-to-retry', message: 'Waiting to retry: network down' } })] };
    expect(importHeadline(parked, importStats(parked), 0)).toBe('Imported 1 photo · 1 photo waiting to try again');
    const paused = { finished: true, items: [item('done', 100), testItem('queued', { byteSize: 100, note: { code: 'paused', message: 'Paused' } })] };
    expect(importHeadline(paused, importStats(paused), 0)).toBe('Import paused · 1 photo still to go');
  });
});

describe('photos imported without a preview', () => {
  const noted = (format: 'heic' | 'jxl') => testItem('done', { byteSize: 100, sentBytes: 100, note: { code: 'no-preview', format, message: noPreviewNote(format) } });

  it('says how many, and why, at the end of the headline', () => {
    const progress = { items: [item('done', 100, 100), noted('heic'), noted('heic')], finished: true };
    expect(importHeadline(progress, importStats(progress), 0)).toBe('Imported 3 photos. 2 have no preview: this browser cannot open HEIC photos');
    expect(unshownWords([noted('jxl')])).toBe('. 1 has no preview: this browser cannot open JPEG XL photos');
    expect(unshownWords([noted('heic'), noted('jxl')])).toBe('. 2 have no preview: this browser cannot open HEIC or JPEG XL photos');
    expect(unshownWords([item('done', 100, 100)])).toBe('');
  });
});

describe('a finished import', () => {
  const raw = makeAsset('raw', { format: 'raf', fileName: 'a.raf' });
  const jpeg = makeAsset('jpeg', { pairedWith: readId<AssetId>('raw') });
  const assets = makeView([raw, jpeg]).assets;
  const doneAs = (assetId: string): ImportItem => testItem('done', { byteSize: 100, sentBytes: 100, id: assetId, assetId });

  it('counts the JPEG half of a RAW pair as a file, not a photo', () => {
    const progress = { finished: true, items: [doneAs('raw'), doneAs('jpeg')] };
    expect(importedPairHalves(progress, assets)).toBe(1);
    expect(importedPairHalves({ ...progress, finished: false }, assets)).toBe(0);
    expect(cleanEndToast(progress, assets)).toBe('Imported 1 photo (2 files: a RAW and its JPEG or HEIF count once)');
  });

  it('has no toast while running or when anything failed', () => {
    expect(cleanEndToast({ finished: false, items: [doneAs('raw')] }, assets)).toBeNull();
    expect(cleanEndToast({ finished: true, items: [doneAs('raw'), item('failed', 100)] }, assets)).toBeNull();
  });
});
