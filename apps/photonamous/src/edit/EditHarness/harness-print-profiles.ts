/**
 * The harness's printer profiles: kept in memory for the page, as the
 * library keeps them in storage (print-preview.ts `PrintProfileShelf`).
 */

import { useMemo, useState } from 'react';
import type { PrintProfile } from '@lopsy/photos-core/library/print-profiles';
import type { PrintProfileShelf } from '../print-preview';
import { readId } from '@lopsy/photos-core/core/id';

export function useHarnessPrintShelf(): PrintProfileShelf {
  const [kept, setKept] = useState<readonly { readonly profile: PrintProfile; readonly content: Blob }[]>([]);
  return useMemo(
    () => ({
      profiles: kept.map((k) => k.profile).sort((a, b) => a.name.localeCompare(b.name)),
      add: async (profile) => {
        const id = `harness-${Date.now().toString(36)}-${kept.length}`;
        const added: PrintProfile = { id, name: profile.name, fileId: readId(`harness-file:${id}`), device: profile.device, bytes: profile.content.size, addedAt: new Date().toISOString() };
        setKept((list) => [...list, { profile: added, content: profile.content }]);
        return added;
      },
      read: async (profile) => {
        const found = kept.find((k) => k.profile.id === profile.id);
        if (!found) throw new Error('That profile is no longer kept.');
        return found.content;
      },
      remove: async (profile) => {
        setKept((list) => list.filter((k) => k.profile.id !== profile.id));
      },
    }),
    [kept],
  );
}
