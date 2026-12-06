import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { albumCounts, compareAssets, isEdited, isHiddenPairHalf, isRaw, lastEditedIn, pairPartners, SORT_DESCENDING, SORT_KEYS, SORT_LABELS, SORT_SHORT_LABELS, sortDirectionLabel, sortDirectionWords, queryAssets, sidebarCounts, type AssetQuery, type SortKey } from './asset-query';
import { importBatches } from './finding';
import { makeAsset, makeView } from './test-fixtures';
import { recipeOf } from '@lopsy/photos-core/test-support/recipe';
import { readId } from '@lopsy/photos-core/core/id';
import type { AssetId, VersionId } from '@lopsy/photos-core/library/types';

const byCapture: AssetQuery = { collection: { kind: 'all' }, sort: { key: 'captured', descending: false }, text: '' };

describe('queryAssets', () => {
  it('sorts by capture time, falling back to import time, with stable ties', () => {
    const view = makeView([
      makeAsset('b', { capturedAt: '2026-01-02T00:00:00' }),
      makeAsset('a', { capturedAt: '2026-01-02T00:00:00' }),
      makeAsset('c', { capturedAt: null, importedAt: '2025-01-01T00:00:00Z' }),
    ]);
    expect(queryAssets(view, byCapture)).toEqual(['c', 'a', 'b']);
    expect(queryAssets(view, { ...byCapture, sort: { key: 'captured', descending: true } })).toEqual(['a', 'b', 'c']);
  });

  it('sorts file names numerically', () => {
    const view = makeView([
      makeAsset('x', { fileName: 'IMG_10.jpg' }),
      makeAsset('y', { fileName: 'IMG_9.jpg' }),
    ]);
    expect(queryAssets(view, { ...byCapture, sort: { key: 'name', descending: false } })).toEqual(['y', 'x']);
  });

  it('sorts by rating', () => {
    const view = makeView([makeAsset('a', { rating: 2 }), makeAsset('b', { rating: 5 }), makeAsset('c', { rating: 0 })]);
    expect(queryAssets(view, { ...byCapture, sort: { key: 'rating', descending: true } })).toEqual(['b', 'a', 'c']);
  });

  it('keeps set-aside and deleted photos out of All photos', () => {
    const view = makeView([makeAsset('a'), makeAsset('b', { setAside: true }), makeAsset('c', { deleted: true })]);
    expect(queryAssets(view, byCapture)).toEqual(['a']);
    expect(queryAssets(view, { ...byCapture, collection: { kind: 'set-aside' } })).toEqual(['b']);
  });

  it('shows a RAW+JPEG pair as the RAW alone', () => {
    const view = makeView([
      makeAsset('raw', { format: 'raf', pairedWith: readId<AssetId>('jpg'), fileName: 'DSCF1.RAF' }),
      makeAsset('jpg', { pairedWith: readId<AssetId>('raw'), fileName: 'DSCF1.JPG' }),
    ]);
    expect(queryAssets(view, byCapture)).toEqual(['raw']);
  });

  it('filters by album, keyword, recent import and text', () => {
    const view = makeView(
      [
        makeAsset('a', { keywords: ['beach'], importId: 'old', importedAt: '2026-01-01T00:00:00Z' }),
        makeAsset('b', { title: 'Sunset at the pier', importId: 'new', importedAt: '2026-03-01T00:00:00Z' }),
        makeAsset('c', { importId: 'new', importedAt: '2026-03-01T00:00:01Z' }),
      ],
      [{ id: readId('al'), name: 'Trip', assetIds: [readId('a'), readId('c')], members: [{ assetId: readId('a'), versionId: null }, { assetId: readId('c'), versionId: null }], deleted: false }],
    );
    expect(queryAssets(view, { ...byCapture, collection: { kind: 'album', albumId: readId('al') } })).toEqual(['a', 'c']);
    expect(queryAssets(view, { ...byCapture, collection: { kind: 'keyword', keyword: 'beach' } })).toEqual(['a']);
    expect(queryAssets(view, { ...byCapture, collection: { kind: 'recent' } })).toEqual(['b', 'c']);
    expect(queryAssets(view, { ...byCapture, text: 'PIER' })).toEqual(['b']);
    expect(queryAssets(view, { ...byCapture, text: 'beach' })).toEqual(['a']);
  });

  it('handles 50,000 photos quickly', () => {
    const assets = Array.from({ length: 50_000 }, (_, i) =>
      makeAsset(`a${i}`, { capturedAt: `2026-01-01T00:${String(i % 60).padStart(2, '0')}:00`, fileName: `IMG_${i}.jpg` }),
    );
    const view = makeView(assets);
    const start = performance.now();
    const ids = queryAssets(view, byCapture);
    expect(ids.length).toBe(50_000);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe('sidebarCounts and badges', () => {
  it('counts collections and keywords', () => {
    const view = makeView(
      [makeAsset('a', { keywords: ['x', 'y'] }), makeAsset('b', { setAside: true, keywords: ['x'] })],
      [{ id: readId('al'), name: 'A', assetIds: [readId('a')], members: [{ assetId: readId('a'), versionId: null }], deleted: false }],
    );
    const counts = sidebarCounts(view.assets);
    expect(counts.all).toBe(1);
    expect(counts.setAside).toBe(1);
    expect(counts.recent).toBe(2);
    expect(albumCounts(view).get(readId('al'))).toBe(1);
    expect(counts.keywords).toEqual([
      ['x', 2],
      ['y', 1],
    ]);
  });

  it('knows an edited photo from its recipe', () => {
    const a = makeAsset('a');
    const plain = makeView([a]);
    expect(isEdited(a, plain)).toBe(false);
    const edited = makeView([a], [], [
      {
        id: a.primaryVersionId,
        assetId: readId('a'),
        name: 'Original',
        recipe: recipeOf({ tone: { exposure: 0.5 } }),
        createdAt: a.importedAt,
        thumb: null,
        screen: null,
        deleted: false,
      },
    ]);
    expect(isEdited(a, edited)).toBe(true);
  });
});

describe('RAW+JPEG pairs', () => {
  it('knows the partner from either half, and counts the pair once', () => {
    const raw = makeAsset('r', { format: 'raf' });
    const jpeg = makeAsset('j', { format: 'jpeg', pairedWith: readId<AssetId>('r') });
    const view = makeView([raw, jpeg, makeAsset('x')]);
    const partners = pairPartners(view.assets);
    expect(partners.get(readId('r'))).toBe('j');
    expect(partners.get(readId('j'))).toBe('r');
    expect(partners.has(readId('x'))).toBe(false);
    expect(sidebarCounts(view.assets).all).toBe(2);
    expect(importBatches(view).reduce((n, b) => n + b.count, 0)).toBe(2);
    expect(pairPartners(makeView([raw, { ...jpeg, deleted: true }]).assets).size).toBe(0);
  });

  it('takes RAF, DNG, ARW, CR2 and NEF for RAW, and hides the JPEG paired with one', () => {
    const formats = ['raf', 'dng', 'arw', 'cr2', 'nef', 'jpeg', 'png'] as const;
    expect(formats.map((format) => isRaw(makeAsset('a', { format })))).toEqual([true, true, true, true, true, false, false]);
    const arw = makeAsset('s', { format: 'arw' });
    const jpeg = makeAsset('j', { format: 'jpeg', pairedWith: readId<AssetId>('s') });
    expect(isHiddenPairHalf(jpeg, makeView([arw, jpeg]).assets)).toBe(true);
    expect(isHiddenPairHalf(arw, makeView([arw, jpeg]).assets)).toBe(false);
  });
});

describe('sorting', () => {
  it('gives each order its natural direction and words', () => {
    expect(SORT_DESCENDING.name).toBe(false);
    expect(SORT_DESCENDING.captured).toBe(true);
    expect(sortDirectionLabel({ key: 'name', descending: false })).toMatch(/^A to Z/);
  });

  it('names each order short for buttons, and its direction in words', () => {
    expect(SORT_KEYS.map((key) => SORT_SHORT_LABELS[key])).toEqual(['Date', 'Added', 'Edited', 'Name', 'Rating']);
    expect(SORT_KEYS.map((key) => SORT_LABELS[key])).toEqual(['Date taken', 'Date added', 'Last edited', 'File name', 'Rating']);
    const words = (key: SortKey) => [sortDirectionWords({ key, descending: true }), sortDirectionWords({ key, descending: false })];
    expect(words('captured')).toEqual(['Newest first', 'Oldest first']);
    expect(words('imported')).toEqual(['Newest first', 'Oldest first']);
    expect(words('name')).toEqual(['Z to A', 'A to Z']);
    expect(words('rating')).toEqual(['Highest first', 'Lowest first']);
    expect(words('edited')).toEqual(['Most recently edited first', 'Longest ago first']);
    expect(sortDirectionLabel({ key: 'rating', descending: true })).toBe('Highest first (click to reverse)');
  });

  it('sorts by last edit, unedited photos last either way', () => {
    const [a, b, c] = [makeAsset('a'), makeAsset('b'), makeAsset('c')];
    const edits: Record<string, string | null> = { a: '0002', b: null, c: '0005' };
    const at = (x: { id: string }) => edits[x.id] ?? null;
    const order = (descending: boolean) =>
      [a, b, c].sort((x, y) => compareAssets(x, y, { key: 'edited', descending }, at)).map((x) => x.id);
    expect(order(true)).toEqual(['c', 'a', 'b']);
    expect(order(false)).toEqual(['a', 'c', 'b']);
  });

  it('takes the last edit from any live version, synced from every device', () => {
    const [a, b, c] = [makeAsset('a'), makeAsset('b'), makeAsset('c')];
    const version = (id: string, assetId: string, editedAt: string | undefined, deleted = false) => ({
      id: readId<VersionId>(id),
      assetId: readId<AssetId>(assetId),
      name: id,
      recipe: DEFAULT_RECIPE,
      createdAt: '2026-01-01T00:00:00Z',
      ...(editedAt !== undefined ? { editedAt } : {}),
      thumb: null,
      screen: null,
      deleted,
    });
    const view = makeView([a, b, c], [], [
      version(a.primaryVersionId, 'a', '2026-11-18T10:00:00.000Z'),
      // A second version of c, edited later than anything else; a deleted one of b does not count.
      version('c-2', 'c', '2026-11-18T12:00:00.000Z'),
      version('b-2', 'b', '2026-11-18T13:00:00.000Z', true),
    ]);
    expect(lastEditedIn(view)(c)).toBe('2026-11-18T12:00:00.000Z');
    expect(lastEditedIn(view)(b)).toBeNull();
    expect(queryAssets(view, { ...byCapture, sort: { key: 'edited', descending: true } })).toEqual(['c', 'a', 'b']);
  });
});
