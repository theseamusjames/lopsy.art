import { Button } from '@lopsy/ui/Button';
import { Modal } from '../../components/Modal/Modal';
import styles from './ClearHistoryDialog.module.css';

/** The History menu's two actions, each asked about first. */
export type ClearHistoryAction = 'revert' | 'reset';

export interface ClearHistoryDialogProps {
  readonly action: ClearHistoryAction;
  /** Does it; the dialog then closes. */
  readonly onConfirm: () => void;
  /** Cancel, Escape, Close or a click outside: nothing happens. */
  readonly onClose: () => void;
}

/** Each action's name (the dialog's title, its button and the menu's item) and what it does, in the dialog's words. */
export const CLEAR_HISTORY_TEXT: Readonly<Record<ClearHistoryAction, { readonly name: string; readonly does: string }>> = {
  revert: {
    name: 'Revert to original',
    does:
      'Every edit to this version comes off: adjustments, crop and rotation, masks and spot fixes. The photo goes back to how it was when this version was made, and its History is cleared on every device.',
  },
  reset: {
    name: 'Reset to current values',
    does:
      'The photo keeps the edit it has now. Its History is cleared on every device and starts again from here, so there are no earlier steps to go back to.',
  },
};

/**
 * Asks before Revert to original or Reset to current values, saying what
 * happens to the photo and to its History, and that it cannot be undone.
 * It opens on Cancel, not on the button that clears.
 */
export function ClearHistoryDialog({ action, onConfirm, onClose }: ClearHistoryDialogProps) {
  const { name, does } = CLEAR_HISTORY_TEXT[action];
  const confirm = () => {
    try {
      onConfirm();
    } finally {
      // A refusal (another tab has the library) has said why already: the dialog closes either way.
      onClose();
    }
  };
  return (
    <Modal
      title={`${name}?`}
      width="sm"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirm}>
            {name}
          </Button>
        </>
      }
    >
      <p>{does}</p>
      <p className={styles.final}>Other versions of this photo are not changed. This cannot be undone.</p>
    </Modal>
  );
}
