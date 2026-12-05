import { useState } from 'react';
import { Ellipsis, ListRestart, RotateCcw } from 'lucide-react';
import { MenuButton } from '../MaskPanel/MenuButton';
import { CLEAR_HISTORY_TEXT, ClearHistoryDialog, type ClearHistoryAction } from '../ClearHistoryDialog/ClearHistoryDialog';
import styles from './HistoryMenu.module.css';

export interface HistoryMenuProps {
  /** Something to revert: the edit is not the original, or the history has steps. */
  readonly canRevert: boolean;
  /** Something to reset: a step in History no longer has an effect. */
  readonly canCompact: boolean;
  /** While the edit cannot change (loading, cropping, Before, a refusal, a task under way). */
  readonly isDisabled: boolean;
  readonly onRevertToOriginal: () => void;
  readonly onCompactHistory: () => void;
}

/**
 * The History heading's menu (three dots): Revert to original and Reset to
 * current values. Each asks first (ClearHistoryDialog), since neither can
 * be undone. An item with nothing to do is shown disabled, with why.
 */
export function HistoryMenu({ canRevert, canCompact, isDisabled, onRevertToOriginal, onCompactHistory }: HistoryMenuProps) {
  const [asking, setAsking] = useState<ClearHistoryAction | null>(null);
  return (
    <>
      <MenuButton
        label="History options"
        ariaLabel="History options"
        title="History options"
        className={styles.trigger}
        isDisabled={isDisabled}
        buttonData={{ 'data-history-menu': '' }}
        choices={[
          {
            key: 'revert',
            label: CLEAR_HISTORY_TEXT.revert.name,
            detail: canRevert ? 'Take off every edit and clear History' : 'Nothing to revert: no edits',
            icon: <RotateCcw size={14} aria-hidden />,
            isDisabled: !canRevert,
            onSelect: () => setAsking('revert'),
          },
          {
            key: 'reset',
            label: CLEAR_HISTORY_TEXT.reset.name,
            detail: canCompact ? 'Keep the photo as it is; remove steps with no effect now' : 'Nothing to remove: every step is in effect',
            icon: <ListRestart size={14} aria-hidden />,
            isDisabled: !canCompact,
            onSelect: () => setAsking('reset'),
          },
        ]}
      >
        <Ellipsis size={16} aria-hidden />
      </MenuButton>
      {asking && (
        <ClearHistoryDialog
          action={asking}
          onConfirm={asking === 'revert' ? onRevertToOriginal : onCompactHistory}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}
