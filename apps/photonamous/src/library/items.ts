/**
 * What a grid tile stands for. A plain asset id is a photo shown with its
 * primary version; `assetId#versionId` is another version of it, shown
 * when the photo's stack is open. Selection, focus and the viewers work on
 * these item ids; commands turn them back into assets or versions. Pure.
 */

import { readId, type Id } from '@lopsy/photos-core/core/id';
import type { Album, AssetId, LibraryView, Version, VersionId } from '@lopsy/photos-core/library/types';

/** A grid tile's id: made only here, from the photo or version it shows. */
export type ItemId = Id<'item'>;

const SEP = '#';

/** The tile of a photo, shown with its primary version. */
export function assetItemId(assetId: AssetId): ItemId {
  return readId<ItemId>(assetId);
}

export function versionItemId(assetId: AssetId, versionId: VersionId): ItemId {
  return readId<ItemId>(`${assetId}${SEP}${versionId}`);
}

export interface ParsedItem {
  readonly assetId: AssetId;
  /** null: the asset's primary version. */
  readonly versionId: VersionId | null;
}

export function parseItem(id: ItemId): ParsedItem {
  const at = id.indexOf(SEP);
  return at < 0
    ? { assetId: readId<AssetId>(id), versionId: null }
    : { assetId: readId<AssetId>(id.slice(0, at)), versionId: readId<VersionId>(id.slice(at + 1)) };
}

/** The tile for a version: the photo's own tile for the version it shows, else the version's. */
export function itemForVersion(view: Pick<LibraryView, 'assets'>, assetId: AssetId, versionId: VersionId): ItemId {
  return view.assets.get(assetId)?.primaryVersionId === versionId ? assetItemId(assetId) : versionItemId(assetId, versionId);
}

/** The version a tile shows: its own, else the asset's primary one. */
export function itemVersionId(id: ItemId, view: LibraryView): VersionId | null {
  const { assetId, versionId } = parseItem(id);
  return versionId ?? view.assets.get(assetId)?.primaryVersionId ?? null;
}

/** Distinct asset ids of items, in order. */
export function itemAssets(ids: Iterable<ItemId>): AssetId[] {
  const out: AssetId[] = [];
  const seen = new Set<AssetId>();
  for (const id of ids) {
    const { assetId } = parseItem(id);
    if (seen.has(assetId)) continue;
    seen.add(assetId);
    out.push(assetId);
  }
  return out;
}

const versionIndexes = new WeakMap<LibraryView['versions'], ReadonlyMap<AssetId, readonly Version[]>>();

/**
 * Live versions by asset, oldest first: one index per versions map, shared
 * by every caller. The view keeps the map's object while no version
 * changes (a rating, an album, a setting), so those changes reuse it.
 */
export function versionsByAsset(view: Pick<LibraryView, 'versions'>): ReadonlyMap<AssetId, readonly Version[]> {
  const cached = versionIndexes.get(view.versions);
  if (cached) return cached;
  const out = new Map<AssetId, Version[]>();
  for (const v of view.versions.values()) {
    if (v.deleted) continue;
    const list = out.get(v.assetId) ?? [];
    list.push(v);
    out.set(v.assetId, list);
  }
  for (const list of out.values()) {
    list.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
  }
  versionIndexes.set(view.versions, out);
  return out;
}

/** "Version 2", "Version 3"…: the first number no version of the photo uses. */
export function nextVersionName(existing: readonly string[]): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()));
  for (let n = 2; ; n++) {
    const name = `Version ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** The tiles an album holds as members: a whole photo as its photo tile, a version as that version's tile. */
export function albumItemIds(album: Album): Set<ItemId> {
  const out = new Set<ItemId>();
  for (const m of album.members) out.add(m.versionId === null ? assetItemId(m.assetId) : versionItemId(m.assetId, m.versionId));
  return out;
}
