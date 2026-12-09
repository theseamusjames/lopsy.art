import { useEffect, useState } from 'react';
import { Button } from '@lopsy/ui/Button';
import { Modal } from '../Modal/Modal';
import { trackPlayground, type OwnPhotosFrom } from '../../app/playground/playground-events';
import styles from './OwnPhotosDialog.module.css';

export interface OwnPhotosDialogProps {
  /** What opened it: Import photos, the playground's note, or photos dropped on the window. */
  readonly from: OwnPhotosFrom;
  readonly onClose: () => void;
  /** Goes to the start screen's Google sign-in. */
  readonly onConnect: () => void;
}

/**
 * The playground's answer to Import photos: your own photos need a Google
 * Drive library, and the button that takes you to connect one. Opened by
 * Import photos, by "Use your own photos" and by photos dropped on the
 * window.
 */
export function OwnPhotosDialog({ from, onClose, onConnect }: OwnPhotosDialogProps) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => trackPlayground('own_photos_shown', from), [from]);

  return (
    <Modal
      title="Use your own photos"
      width="sm"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Not now</Button>
          <Button
            variant="primary"
            data-autofocus
            aria-disabled={leaving || undefined}
            onClick={() => {
              if (leaving) return;
              setLeaving(true);
              onConnect();
            }}
          >
            Connect Google Drive
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        <p>This playground has sample photos only. To import your own, connect your Google Drive: Photonamous keeps your photos and edits there, in a folder of its own.</p>
        <p className={styles.note}>Your changes to the sample photos stay in this browser.</p>
      </div>
    </Modal>
  );
}
