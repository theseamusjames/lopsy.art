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
      'The photo stays exactly as it is. History keeps only the steps that are in effect now: if you set a slider to +10 and then to +14, only the +14 step is left. Steps that were undone, or changed back later, are removed too, on every device.',
  },
};

/** The dialog's last words, for each action: what stays as it was, and that it cannot be undone. */
const FINAL_TEXT: Readonly<Record<ClearHistoryAction, string>> = {
  revert: 'Other versions of this photo are not changed. This cannot be undone.',
  reset: 'Other versions of this photo are not changed. This cannot be undone: the removed steps do not come back.',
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
      <p className={styles.final}>{FINAL_TEXT[action]}</p>
    </Modal>
  );
}
