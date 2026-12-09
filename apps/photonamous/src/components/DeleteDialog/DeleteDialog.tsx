import { useState } from 'react';
import type { AssetId } from '@lopsy/photos-core/library/types';
import { messageOf } from '@lopsy/photos-core/core/message-of';
import { isMac, useLibrary, useLibraryView, useOrderedIds, usePairPartners } from '../../app/hooks';
import { rememberDelete, selectAfterRemoval, undoDelete } from '../../app/commands';
import { showToast } from '../../app/toasts';
import { useUi } from '../../app/store';
import { formatBytes, plural } from '../../import/import-summary';
import { Button } from '@lopsy/ui/Button';
import { Modal } from '../Modal/Modal';
import styles from './DeleteDialog.module.css';

/** Confirms moving photos to the trash, naming how many and how much space. It opens on Keep, not on the button that deletes. */
export function DeleteDialog({ ids }: { readonly ids: readonly AssetId[] }) {
  const library = useLibrary();
  const { session } = library;
  const view = useLibraryView();
  const orderedIds = useOrderedIds();
  const partners = usePairPartners();
  const close = useUi((s) => s.closeDialog);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const idSet = new Set(ids);
  let bytes = 0;
  for (const id of ids) {
    const a = view.assets.get(id);
    if (!a) continue;
    bytes += a.byteSize;
    // The JPEG half of a pair goes with its RAW.
    const partner = partners.get(id);
    const pair = partner ? view.assets.get(partner) : undefined;
    if (pair && !pair.deleted && !idSet.has(pair.id)) bytes += pair.byteSize;
  }
  const where = session.adapter.kind === 'google-drive' ? 'Google Drive’s trash' : 'the trash';
  // The playground's photos are the site's: deleting one takes it out of the playground in this browser.
  const isPlayground = session.adapter.kind === 'playground';
  const n = plural(ids.length, 'photo');

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const withPairs = new Set(ids);
    for (const id of ids) {
      const pair = partners.get(id);
      if (pair) withPairs.add(pair);
    }
    const removed = [...withPairs];
    const ordered = orderedIds;
    try {
      await library.files.trash(removed);
      close();
      selectAfterRemoval(ordered, removed);
      rememberDelete(removed);
      const done = isPlayground ? `Removed ${n} from the playground.` : `Moved ${n} to ${where}.`;
      showToast(`${done} ${isMac ? '⌘' : 'Ctrl+'}Z brings ${ids.length === 1 ? 'it' : 'them'} back.`, 10_000, {
        label: 'Undo',
        run: () => void undoDelete(removed),
      });
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={isPlayground ? `Remove ${n} from the playground?` : `Move ${n} to the trash?`}
      width="sm"
      onClose={close}
      footer={
        <>
          <Button onClick={close} data-autofocus>
            {ids.length === 1 ? 'Keep it' : 'Keep them'}
          </Button>
          <Button variant="danger" aria-disabled={busy || undefined} onClick={() => void confirm()}>
            {isPlayground ? 'Remove from the playground' : 'Move to the trash'}
          </Button>
        </>
      }
    >
      {isPlayground ? (
        <p>
          {n} will leave the playground in this browser. Start over brings {ids.length === 1 ? 'it' : 'them'} back.
        </p>
      ) : (
        <p>
          {n} ({formatBytes(bytes)}) will leave the library and go to {where}, where{' '}
          {ids.length === 1 ? 'it' : 'they'} can still be recovered for a while.
        </p>
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
