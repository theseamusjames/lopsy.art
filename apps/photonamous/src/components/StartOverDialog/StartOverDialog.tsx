import { useState } from 'react';
import { messageOf } from '@lopsy/photos-core/core/message-of';
import { Button } from '@lopsy/ui/Button';
import { Modal } from '../Modal/Modal';
import styles from './StartOverDialog.module.css';

export interface StartOverDialogProps {
  readonly onClose: () => void;
  /** Deletes the playground's changes and opens it as new (the page reloads). */
  readonly onStartOver: () => Promise<void>;
}

/** Confirms the playground's Start over. It opens on Cancel, not on the button that deletes. */
export function StartOverDialog({ onClose, onStartOver }: StartOverDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal
      title="Start over?"
      width="roomy"
      onClose={onClose}
      footer={
        <>
          <Button size="lg" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="lg"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (busy) return;
              setBusy(true);
              onStartOver().catch((e: unknown) => {
                setError(messageOf(e));
                setBusy(false);
              });
            }}
          >
            Delete my changes
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        <p>Your edits, ratings, versions and everything else you changed in the playground are deleted from this browser. The sample photos come back as they were.</p>
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
