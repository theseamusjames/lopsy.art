/** Reads what a reload left of imports into the store, for the open library. */

import type { LibrarySession } from '@lopsy/photos-core/library/types';
import { useUi } from './store';

export function refreshInterruptedImport(session: LibrarySession): void {
  const connection = useUi.getState().connection;
  if (connection?.session !== session) return;
  connection.library.imports
    .interrupted()
    .then((summary) => {
      if (useUi.getState().connection?.session === session) useUi.getState().setInterruptedImport(summary);
    })
    .catch((error: unknown) => console.warn('Interrupted imports could not be read', error));
}
