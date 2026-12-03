import { describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE } from '@lopsy/photos-core/library/recipe';
import { albumItemIds, itemAssets, itemVersionId, nextVersionName, parseItem, versionItemId, versionsByAsset } from './items';
import { albumItemCount } from './asset-query';
import { albumItems, openVersions } from './finding';
import { makeAsset, makeView } from './test-fixtures';
import { readId } from '@lopsy/photos-core/core/id';
import type { Album, AssetId, VersionId } from '@lopsy/photos-core/library/types';

const second = { id: readId<VersionId>('v2'), assetId: readId<AssetId>('a'), name: 'Version 2', recipe: DEFAULT_RECIPE, createdAt: '2026-03-01T00:00:00Z', thumb: null, screen: null, deleted: false };
const gone = { ...second, id: readId<VersionId>('v3'), name: 'Version 3', deleted: true };
const view = makeView([makeAsset('a'), makeAsset('b')], [], [second, gone]);

describe('grid items', () => {
  it('round-trips version items and finds their version', () => {
    const id = versionItemId(readId('a'), readId('v2'));
    expect(parseItem(id)).toEqual({ assetId: 'a', versionId: 'v2' });
    expect(parseItem(readId('a'))).toEqual({ assetId: 'a', versionId: null });
    expect(itemVersionId(id, view)).toBe('v2');
    expect(itemVersionId(readId('a'), view)).toBe('v-a');
    expect(itemAssets([readId('a'), id, readId('b')])).toEqual(['a', 'b']);
  });

  it('lists live versions oldest first and names the next one', () => {
    expect(versionsByAsset(view).get(readId('a'))?.map((v) => v.id)).toEqual(['v-a', 'v2']);
    expect(nextVersionName(['Original'])).toBe('Version 2');
    expect(nextVersionName(['Original', 'Version 2', 'version 3'])).toBe('Version 4');
  });

  it('builds one versions index per versions map, shared by every caller', () => {
    const index = versionsByAsset(view);
    expect(versionsByAsset({ versions: view.versions })).toBe(index);
    // A change to the photos alone keeps the versions map, and so the index.
    expect(versionsByAsset({ ...view, assets: new Map(view.assets) } as typeof view)).toBe(index);
    expect(versionsByAsset({ versions: new Map(view.versions) })).not.toBe(index);
  });

  it('opens a photo’s other versions after it', () => {
    expect(openVersions([readId('a'), readId('b')], view, new Set())).toEqual(['a', 'b']);
    expect(openVersions([readId('a'), readId('b')], view, new Set([readId<AssetId>('a')]))).toEqual(['a', versionItemId(readId('a'), readId('v2')), 'b']);
  });
});

describe('albums of photos and versions', () => {
  const album: Album = {
    id: readId('al'),
    name: 'Picks',
    assetIds: [readId('b')],
    members: [
      { assetId: readId('b'), versionId: null },
      { assetId: readId('a'), versionId: readId<VersionId>('v2') },
      { assetId: readId('a'), versionId: readId<VersionId>('v3') }, // deleted: not shown
    ],
    deleted: false,
  };
  const albumView = makeView([makeAsset('a'), makeAsset('b')], [album], [second, gone]);

  it('shows whole photos and single versions as their own tiles', () => {
    expect(albumItems([readId('a'), readId('b')], album, albumView)).toEqual([versionItemId(readId('a'), readId('v2')), 'b']);
    expect(albumItemCount(album, albumView)).toBe(2);
  });

  it('shows a member version that is the shown one as the photo', () => {
    const shown: Album = { ...album, members: [{ assetId: readId('a'), versionId: readId<VersionId>('v-a') }] };
    expect(albumItems([readId('a'), readId('b')], shown, albumView)).toEqual(['a']);
  });

  it('knows which tiles it holds and adds them the right way', () => {
    const held = albumItemIds(album);
    expect(held.has(readId('b'))).toBe(true);
    expect(held.has(readId('a'))).toBe(false);
    expect(held.has(versionItemId(readId('a'), readId('v2')))).toBe(true);
    // The member each tile adds (commands.ts setAlbumItems): a photo tile the whole photo, a version tile that version.
    expect(parseItem(readId('b'))).toEqual({ assetId: 'b', versionId: null });
    expect(parseItem(versionItemId(readId('a'), readId('v2')))).toEqual({ assetId: 'a', versionId: 'v2' });
  });
});
