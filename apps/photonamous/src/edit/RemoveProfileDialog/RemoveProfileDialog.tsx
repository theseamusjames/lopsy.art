import { useState, type ReactNode } from 'react';
import { Button } from '../../components/Button/Button';
import { Modal } from '../../components/Modal/Modal';
import { messageOf } from '@lopsy/photos-core/message-of';
import styles from './RemoveProfileDialog.module.css';

export interface RemoveProfileDialogProps {
  /** The profile's name. */
  readonly name: string;
  /** Where its file goes ("Google Drive’s trash", "the trash"). */
  readonly where: string;
  /** Removes it; rejects with a sentence when it could not. */
  readonly onRemove: () => Promise<void>;
  readonly onClose: () => void;
  /** Shown while removing waits for the library's storage (its sign-in's Reconnect prompt). */
  readonly waiting?: ReactNode;
}

/**
 * Confirms removing a camera profile the user added from the library. It
 * opens on Keep, not on the button that removes: every photo that uses
 * the profile goes back to its camera's own look.
 */
export function RemoveProfileDialog({ name, where, onRemove, onClose, waiting = null }: RemoveProfileDialogProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await onRemove();
      onClose();
    } catch (e) {
      setError(messageOf(e));
      setIsBusy(false);
    }
  };
  return (
    <Modal
      title={`Remove the profile “${name}”?`}
      width="sm"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-autofocus>
            Keep it
          </Button>
          <Button variant="danger" aria-disabled={isBusy || undefined} onClick={() => void remove()}>
            Remove profile
          </Button>
        </>
      }
    >
      <p>
        It leaves the library on every device and its file goes to {where}. Photos that use it are developed with their camera’s own
        look until it is added again.
      </p>
      {isBusy && waiting && <div className={styles.waiting}>{waiting}</div>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
