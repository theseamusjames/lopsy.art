import { describe, expect, it } from 'vitest';
import { readId } from '@lopsy/photos-core/core/id';
import type { Asset, AssetId, VersionId } from '@lopsy/photos-core/library/types';
import { findAssets, NO_FACETS, type FindQuery } from './finding';
import { GROUP_CHOICES, GROUP_NAMES, groupButtonWords, gridShown, groupItems, type GroupBy, type GroupSource } from './grouping';
import { assetItemId, versionItemId, type ItemId } from './items';
import type { SortOrder } from './asset-query';
import { makeAsset, makeView } from './test-fixtures';

const newest: SortOrder = { key: 'captured', descending: true };
const id = (s: string) => readId<AssetId>(s);
const source = (ids: readonly string[], attached: Record<string, string> = {}): GroupSource => ({
  ids: ids.map((s) => readId<ItemId>(s)),
  attachedTo: new Map(Object.entries(attached).map(([k, v]) => [id(k), id(v)])),
});
const summary = (groups: ReturnType<typeof groupItems>) => groups.map((g) => [g.key, g.title, g.ids.join(',')]);

describe('the choices', () => {
  it('lists the groupings in menu order with their names and the phone button’s words', () => {
    expect(GROUP_CHOICES.map((g) => GROUP_NAMES[g])).toEqual(['No groups', 'Day', 'Month', 'Year', 'Camera', 'Lens', 'Rating', 'Colour label']);
    expect(groupButtonWords('none')).toBeNull();
    expect(groupButtonWords('month')).toBe('By month');
    expect(groupButtonWords('label')).toBe('By colour label');
  });
});

describe('groupItems by date', () => {
  const view = makeView([
    makeAsset('late', { capturedAt: '2026-11-30T23:59:59+09:00' }),
    makeAsset('early', { capturedAt: '2026-12-01T00:00:01-08:00' }),
    makeAsset('mid', { capturedAt: '2026-11-14T12:00:00' }),
    makeAsset('noDate', { capturedAt: null, importedAt: '2025-02-28T23:30:00.000Z' }),
    makeAsset('bad', { capturedAt: '0000:00:00 00:00:00' }),
  ]);
  const ids = ['early', 'late', 'mid', 'noDate', 'bad'];

  it('reads the day the camera wrote, at midnight and over a month end, newest first', () => {
    expect(summary(groupItems(source(ids), view, 'day', newest))).toEqual([
      ['day:2026-12-01', '1 December 2026', 'early'],
      ['day:2026-11-30', '30 November 2026', 'late'],
      ['day:2026-11-14', '14 November 2026', 'mid'],
      ['day:2025-02-28', '28 February 2025', 'noDate'],
      ['day:', 'Unknown date', 'bad'],
    ]);
  });

  it('groups months and years, with short titles for chips and tabs', () => {
    const months = groupItems(source(ids), view, 'month', newest);
    expect(months.map((g) => [g.key, g.title, g.shortTitle, g.count])).toEqual([
      ['month:2026-12', 'December 2026', 'Dec 2026', 1],
      ['month:2026-11', 'November 2026', 'Nov 2026', 2],
      ['month:2025-02', 'February 2025', 'Feb 2025', 1],
      ['month:', 'Unknown date', 'Unknown date', 1],
    ]);
    expect(groupItems(source(ids), view, 'day', newest)[0]?.shortTitle).toBe('1 Dec 2026');
    expect(summary(groupItems(source(ids), view, 'year', newest))).toEqual([
      ['year:2026', '2026', 'early,late,mid'],
      ['year:2025', '2025', 'noDate'],
      ['year:', 'Unknown date', 'bad'],
    ]);
  });

  it('puts the oldest group first only for Date taken ascending, the unknown date still last', () => {
    const order = (sort: SortOrder) => groupItems(source(ids), view, 'month', sort).map((g) => g.key);
    expect(order({ key: 'captured', descending: false })).toEqual(['month:2025-02', 'month:2026-11', 'month:2026-12', 'month:']);
    expect(order({ key: 'imported', descending: false })).toEqual(['month:2026-12', 'month:2026-11', 'month:2025-02', 'month:']);
    expect(order({ key: 'name', descending: false })[0]).toBe('month:2026-12');
  });

  it('keeps the grid’s order inside a group and counts start places', () => {
    const groups = groupItems(source(['mid', 'early', 'late']), view, 'month', { key: 'name', descending: false });
    expect(groups.map((g) => [g.ids.join(','), g.start])).toEqual([
      ['early', 0],
      ['mid,late', 1],
    ]);
  });
});

describe('groupItems by camera, lens, rating and label', () => {
  const view = makeView([
    makeAsset('z', { camera: { make: 'Make', model: 'Zeta 9' }, lens: 'B lens', rating: 5, label: 'purple' }),
    makeAsset('a', { camera: { make: 'Make', model: 'alpha 10' }, lens: null, rating: 0, label: null }),
    makeAsset('a2', { camera: { make: 'Make', model: 'alpha 2' }, lens: 'a lens', rating: 3, label: 'red' }),
    makeAsset('n', { camera: null, lens: 'a lens', rating: 3, label: 'green' }),
  ]);
  const ids = ['z', 'a', 'a2', 'n'];

  it('orders cameras and lenses A to Z (numbers by value), unknown last', () => {
    expect(summary(groupItems(source(ids), view, 'camera', newest))).toEqual([
      ['camera:alpha 2', 'alpha 2', 'a2'],
      ['camera:alpha 10', 'alpha 10', 'a'],
      ['camera:Zeta 9', 'Zeta 9', 'z'],
      ['camera:', 'Unknown camera', 'n'],
    ]);
    expect(summary(groupItems(source(ids), view, 'lens', newest))).toEqual([
      ['lens:a lens', 'a lens', 'a2,n'],
      ['lens:B lens', 'B lens', 'z'],
      ['lens:', 'Unknown lens', 'a'],
    ]);
  });

  it('orders ratings highest first in stars, No rating last', () => {
    const groups = groupItems(source(ids), view, 'rating', newest);
    expect(summary(groups)).toEqual([
      ['rating:5', '★★★★★', 'z'],
      ['rating:3', '★★★', 'a2,n'],
      ['rating:', 'No rating', 'a'],
    ]);
    expect(groups[1]?.spokenTitle).toBe('3 stars');
    expect(groups[2]?.isUnknown).toBe(true);
  });

  it('orders labels in the app’s label order, No label last', () => {
    expect(summary(groupItems(source(ids), view, 'label', newest))).toEqual([
      ['label:red', 'Red', 'a2'],
      ['label:green', 'Green', 'n'],
      ['label:purple', 'Purple', 'z'],
      ['label:', 'No label', 'a'],
    ]);
  });

  it('gives nothing for No groups or an empty grid', () => {
    expect(groupItems(source(ids), view, 'none', newest)).toEqual([]);
    expect(groupItems(source([]), view, 'rating', newest)).toEqual([]);
  });
});

describe('tiles that go with a photo', () => {
  it('keeps a stack’s version tiles in their photo’s group', () => {
    const view = makeView([makeAsset('p', { rating: 4 }), makeAsset('q', { rating: 1 })]);
    const items = [assetItemId(id('p')), versionItemId(id('p'), readId<VersionId>('v2')), assetItemId(id('q'))];
    const groups = groupItems({ ids: items, attachedTo: new Map() }, view, 'rating', newest);
    expect(groups.map((g) => g.ids)).toEqual([[items[0], items[1]], [items[2]]]);
  });

  it('keeps an open burst’s shots with their cover, even over midnight or with another rating', () => {
    const camera = { make: 'Make', model: 'M' };
    const view = makeView([
      makeAsset('b1', { camera, rating: 5, capturedAt: '2026-11-30T23:59:59' }),
      makeAsset('b2', { camera, rating: 0, capturedAt: '2026-12-01T00:00:00' }),
      makeAsset('b3', { camera, rating: 0, capturedAt: '2026-12-01T00:00:01' }),
      makeAsset('other', { rating: 0, capturedAt: '2026-12-01T09:00:00' }),
    ]);
    const query: FindQuery = {
      collection: { kind: 'all' },
      sort: { key: 'captured', descending: false },
      text: '',
      facets: NO_FACETS,
      groupBursts: true,
      expanded: new Set([id('b1')]),
      savedSearches: [],
    };
    const found = findAssets(view, query, null);
    expect(found.ids).toEqual(['b1', 'b2', 'b3', 'other']);
    expect(summary(groupItems(found, view, 'day', query.sort))).toEqual([
      ['day:2026-11-30', '30 November 2026', 'b1,b2,b3'],
      ['day:2026-12-01', '1 December 2026', 'other'],
    ]);
    expect(summary(groupItems(found, view, 'rating', query.sort))).toEqual([
      ['rating:5', '★★★★★', 'b1,b2,b3'],
      ['rating:', 'No rating', 'other'],
    ]);
  });

  it('keeps an open stack’s documents with the photo they were made from', () => {
    const photo = makeAsset('photo', { label: 'blue' });
    const doc = makeAsset('doc', {
      kind: 'document',
      format: 'lopsy',
      label: null,
      source: { assetId: id('photo'), versionId: readId<VersionId>('v-photo'), recipeHash: 'h' },
    } as Partial<Asset>);
    const view = makeView([photo, doc]);
    const found = findAssets(
      view,
      { collection: { kind: 'all' }, sort: newest, text: '', facets: NO_FACETS, groupBursts: false, expanded: new Set([id('photo')]), savedSearches: [] },
      null,
    );
    expect(found.ids).toEqual(['photo', 'doc']);
    expect(summary(groupItems(found, view, 'label', newest))).toEqual([['label:blue', 'Blue', 'photo,doc']]);
  });

  it('groups an attached photo by itself when the photo it follows is not shown', () => {
    const view = makeView([makeAsset('cover', { rating: 5 }), makeAsset('shot', { rating: 2 })]);
    expect(summary(groupItems(source(['shot'], { shot: 'cover' }), view, 'rating', newest))).toEqual([['rating:2', '★★', 'shot']]);
  });
});

describe('gridShown', () => {
  const view = makeView([
    makeAsset('a', { capturedAt: '2026-11-02T10:00:00' }),
    makeAsset('b', { capturedAt: '2026-10-02T10:00:00' }),
    makeAsset('c', { capturedAt: '2026-11-01T10:00:00' }),
  ]);
  // Ordered by name, so the grouped order differs from the find's.
  const found = source(['a', 'b', 'c']);
  const shown = (groupBy: GroupBy, asTabs: boolean, tab: string | null) => gridShown(found, view, { groupBy, sort: { key: 'name', descending: false }, asTabs, tab });

  it('with no grouping, is the find result’s own list, untouched', () => {
    const s = shown('none', true, 'month:2026-11');
    expect(s.ids).toBe(found.ids);
    expect(s.allIds).toBe(found.ids);
    expect(s.groups).toEqual([]);
    expect(s.sections).toEqual([]);
    expect(s.tab).toBeNull();
  });

  it('in sections, shows every tile in grouped order', () => {
    const s = shown('month', false, 'month:2026-10');
    expect(s.ids).toEqual(['a', 'c', 'b']);
    expect(s.allIds).toBe(s.ids);
    expect(s.sections.map((g) => g.key)).toEqual(['month:2026-11', 'month:2026-10']);
    expect(s.tab).toBeNull();
  });

  it('on a tab, shows only its group, with no sections, and All’s tiles beside', () => {
    const s = shown('month', true, 'month:2026-10');
    expect(s.ids).toEqual(['b']);
    expect(s.allIds).toEqual(['a', 'c', 'b']);
    expect(s.sections).toEqual([]);
    expect(s.tab).toBe('month:2026-10');
  });

  it('falls back to All when the tab’s group is gone', () => {
    const s = shown('month', true, 'month:2020-01');
    expect(s.tab).toBeNull();
    expect(s.ids).toEqual(['a', 'c', 'b']);
    expect(s.sections).toHaveLength(2);
  });
});

describe('a large library', () => {
  it('groups 50,000 tiles quickly', () => {
    const assets: Asset[] = [];
    for (let i = 0; i < 50_000; i++) {
      const month = String((i % 12) + 1).padStart(2, '0');
      assets.push(makeAsset(`p${i}`, { capturedAt: `20${10 + (i % 15)}-${month}-${String((i % 28) + 1).padStart(2, '0')}T10:00:00`, rating: (i % 6) as Asset['rating'] }));
    }
    const view = { assets: new Map(assets.map((a) => [a.id, a])) };
    const found = source(assets.map((a) => a.id));
    const t0 = performance.now();
    const groups = groupItems(found, view, 'day', newest);
    const elapsed = performance.now() - t0;
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(50_000);
    expect(elapsed).toBeLessThan(250);
  });
});
