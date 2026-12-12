/**
 * The import's usage statistics: that a person began an import of photos
 * they chose, from this device or from their Google Drive, and nothing
 * else. One event, `import_photos`, with no properties of its own: no
 * count, format, source, file name, size, album or keyword. Sent by
 * `startImportJob` for the jobs its callers mark `chosen`; not for a
 * resume, the imports a reload interrupted, or Check library's orphans.
 */

import { track } from './track';

export const IMPORT_PHOTOS_EVENT = 'import_photos';

/** Counts one import of chosen photos. */
export function trackImportPhotos(): void {
  track.event(IMPORT_PHOTOS_EVENT);
}
