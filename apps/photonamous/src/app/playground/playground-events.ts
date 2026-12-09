/**
 * The playground's usage statistics: enough to say whether it does its
 * job (people open it, edit a photo, want their own photos, go to connect
 * Drive), and nothing about who they are or which photo. One event,
 * `playground`, with `action` and, for the dialog, where it was opened
 * from. Never a photo's name or id, an edit's values, or anything typed.
 */

import type { VersionId } from '@lopsy/photos-core/library/types';
import { track } from '../track';

export type PlaygroundAction = 'opened' | 'photo_edited' | 'own_photos_shown' | 'connect_pressed' | 'welcome_shown';

/** What opened "Use your own photos": Import photos, the playground's note, or photos dropped on the window. */
export type OwnPhotosFrom = 'import' | 'note' | 'drop';

/** How the visitor arrived, with `opened`: sent from the front page on a first visit, or a link to the playground. */
export type ArrivedBy = 'first_visit' | 'link';

export function trackPlayground(action: PlaygroundAction, from?: OwnPhotosFrom | ArrivedBy): void {
  track.event('playground', { action, from });
}

/** Versions edited in this page load: each counts once, so a drag of a slider is one edit, not a hundred. */
const edited = new Set<VersionId>();

/** Counts the first edit of a photo in this page load. */
export function trackPlaygroundEdit(versionId: VersionId): void {
  if (edited.has(versionId)) return;
  edited.add(versionId);
  trackPlayground('photo_edited');
}
