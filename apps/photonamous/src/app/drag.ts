/** Dragging photos from the grid onto an album. */

import { readId } from '@lopsy/photos-core/core/id';
import type { ItemId } from '../library/items';

/** The drag type tiles use to carry grid item ids (`assetId` or `assetId#versionId`). */
export const ASSET_DRAG_TYPE = 'application/x-lopsy-assets';

export function writeDraggedIds(data: DataTransfer, ids: readonly ItemId[]): void {
  data.setData(ASSET_DRAG_TYPE, JSON.stringify(ids));
  data.effectAllowed = 'copy';
}

export function readDraggedIds(data: DataTransfer): ItemId[] {
  const raw = data.getData(ASSET_DRAG_TYPE);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').map((x) => readId<ItemId>(x)) : [];
  } catch {
    return [];
  }
}
