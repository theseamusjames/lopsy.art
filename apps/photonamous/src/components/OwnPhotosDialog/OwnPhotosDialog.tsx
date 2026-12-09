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
      width="roomy"
      onClose={onClose}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Not now
          </Button>
          <Button
            variant="primary"
            size="lg"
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
      {/* Seamus's words. */}
      <p className={styles.body}>
        To import your own photos, connect your Google Drive. Photonamous will create a folder to store your photos and edits on there, and
        that's the only folder it can access. That way they're available from anywhere.
      </p>
    </Modal>
  );
}
