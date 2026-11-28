/**
 * Object URLs for previews, in two small LRUs (grid thumbnails and the
 * 2048 px screen previews). Evicted URLs are revoked, so memory stays
 * bounded however far the grid scrolls.
 *
 * Thumbnails are read through a queue (library/read-queue.ts): a few at a
 * time, the ones nearest the grid's view first, and a read whose tile has
 * gone before its turn is never made. The screen previews are few and
 * are read at once.
 */

import type { LibrarySession, PreviewRef } from '@lopsy/photos-core/library/types';
import { LruCache } from '../library/lru';
import { ReadQueue, type ReadPosition, type ReadRequest, type ReadView } from '../library/read-queue';
import { getBackend } from './backend-registry';

type Size = 'thumb' | 'screen';

const caches: Record<Size, LruCache<string, string>> = {
  thumb: new LruCache<string, string>(900, (_k, url) => URL.revokeObjectURL(url)),
  screen: new LruCache<string, string>(16, (_k, url) => URL.revokeObjectURL(url)),
};

/**
 * Thumbnail reads under way at once. Drive answers ten requests a second
 * (the adapter's pacing), and a read that has been handed to it cannot be
 * overtaken; six keeps that rate fed on a slow connection while leaving no
 * more than six reads between a scroll's end and the tiles it stopped on.
 */
export const THUMBNAIL_READS = 6;

const queues: Record<Size, ReadQueue<string>> = {
  thumb: new ReadQueue<string>(THUMBNAIL_READS),
  screen: new ReadQueue<string>(Number.POSITIVE_INFINITY),
};

export function previewKey(ref: PreviewRef): string {
  return `${ref.fileId}|${ref.recipeHash}`;
}

/** A cached URL, without loading. */
export function peekPreviewUrl(size: Size, ref: PreviewRef): string | undefined {
  return caches[size].get(previewKey(ref));
}

/**
 * Asks for a preview's URL. `position` is the asking tile's place in the
 * grid (its item index), which decides its turn; leave it out for a
 * picture shown by itself, which goes ahead of the grid's. `release` says
 * the asker has gone: a read that has not started by then is dropped and
 * its promise rejects (`isReadDropped`).
 */
export function requestPreviewUrl(session: LibrarySession, size: Size, ref: PreviewRef, position: ReadPosition = null): ReadRequest<string> {
  const key = previewKey(ref);
  const cached = caches[size].get(key);
  if (cached) return { promise: Promise.resolve(cached), release: () => {} };
  return queues[size].request(
    key,
    () =>
      getBackend()
        .readPreview(session, ref)
        .then((blob) => {
          const url = URL.createObjectURL(blob);
          caches[size].set(key, url);
          return url;
        }),
    position,
  );
}

/** A preview's URL, for an asker that waits for it whatever happens. */
export function loadPreviewUrl(session: LibrarySession, size: Size, ref: PreviewRef): Promise<string> {
  return requestPreviewUrl(session, size, ref).promise;
}

/** The grid's items in view (indices, both inclusive), or null when no grid is shown: thumbnails nearest them are read first. */
export function setThumbnailView(view: ReadView | null): void {
  queues.thumb.setView(view);
}

export function clearPreviewCache(): void {
  caches.thumb.clear();
  caches.screen.clear();
  queues.thumb.clear();
  queues.screen.clear();
}
