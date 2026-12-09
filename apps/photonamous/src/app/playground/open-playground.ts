/**
 * Entering the playground: open its library, order it as the set was
 * chosen, and open the first photo (or the one `?photo=` names) in the
 * Edit view.
 */

import type { LibrarySession } from '@lopsy/photos-core/library/types';
import type { PlaygroundManifest } from '@lopsy/photos-core/playground/manifest';
import { playgroundAsset } from '@lopsy/photos-core/playground/seed';
import { getPlaygroundBackend } from '../backend-registry';
import { useUi, type EditTarget } from '../store';
import { playgroundPhotoParam } from './route';
import { trackPlayground } from './playground-events';
import { wasSentOnFirstVisit } from './first-visit';
import { armWelcome, showWelcomeIfDue } from './welcome';

/** The photo to open: the one asked for, else the first of the set the visitor has not deleted; null when none is left. */
export function playgroundStart(session: Pick<LibrarySession, 'getView'>, manifest: PlaygroundManifest, wanted: string | null): EditTarget | null {
  if (wanted !== null) {
    const asked = playgroundAsset(session, wanted);
    if (asked) return asked;
  }
  for (const photo of manifest.photos) {
    const found = playgroundAsset(session, photo.id);
    if (found) return found;
  }
  return null;
}

/** Opens the playground into the Edit view. Rejects as the backend does (`LibraryBusyError`, a manifest that could not be read). */
export async function openPlayground(options: { readonly takeOver?: boolean } = {}): Promise<void> {
  const backend = getPlaygroundBackend();
  const connection = await backend.connect(undefined, { takeOver: options.takeOver === true });
  const info = backend.playground();
  const ui = useUi.getState();
  ui.setConnection(connection);
  // "Date added" is the set's order (photos-core playground/seed.ts): the grid and the filmstrip show it as chosen.
  ui.setSort({ key: 'imported', descending: true });
  const start = info ? playgroundStart(connection.session, info.manifest, playgroundPhotoParam(location.search)) : null;
  armWelcome();
  // Over the Edit view once it is on screen (EditSlot); at once over the grid when no photo is left to open.
  if (start) ui.setEditing(start);
  else showWelcomeIfDue();
  trackPlayground('opened', wasSentOnFirstVisit() ? 'first_visit' : 'link');
}
