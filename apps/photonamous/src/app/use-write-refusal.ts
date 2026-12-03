/**
 * Why the library may not be changed now, for disabling the controls that
 * would change it: another tab took it over, or a newer app made it. Null
 * while it may be changed. It follows the session: a lost lock notifies
 * the library's listeners, a read-only library the sync status's.
 */

import { useCallback, useSyncExternalStore } from 'react';
import type { LibrarySession } from '@lopsy/photos-core/library/types';
import { writeRefusal } from './guard-session';

export function useWriteRefusal(session: LibrarySession): string | null {
  const subscribe = useCallback(
    (listener: () => void) => {
      const offLibrary = session.subscribe(listener);
      const offSync = session.subscribeSync(listener);
      return () => {
        offLibrary();
        offSync();
      };
    },
    [session],
  );
  return useSyncExternalStore(subscribe, () => writeRefusal(session));
}
