import { memo, useMemo } from 'react';
import type { HistoryStep } from '@lopsy/photos-core/library/types';
import { ORIGINAL_STEP_ID, currentStepId, reachableSteps } from '../history-nav';
import styles from './HistoryPanel.module.css';

const ORIGINAL_LABEL = 'Original';

export interface HistoryPanelProps {
  /** Oldest first. */
  readonly history: readonly HistoryStep[];
  readonly isDisabled: boolean;
  /** The first row's name: 'Original', or where Reset to current values started the history. */
  readonly startLabel?: string;
  /** Go to a step (or ORIGINAL_STEP_ID): undoing and redoing, never deleting. */
  readonly onGoTo: (stepId: string) => void;
}


/**
 * Every step of the version's history; clicking one goes back (or forward)
 * to it. The current step is marked, and undone ones say so in words as
 * well as in italics. An undone step that later edits replaced stays in
 * the list, since nothing is deleted, but cannot be gone to.
 */
export const HistoryPanel = memo(function HistoryPanel({ history, isDisabled, startLabel = ORIGINAL_LABEL, onGoTo }: HistoryPanelProps) {
  // Which steps can be gone to, and the rows newest first: once per history, not per render or per row.
  const { current, reachable, rows } = useMemo(
    () => ({
      current: currentStepId(history),
      reachable: reachableSteps(history),
      rows: [{ id: ORIGINAL_STEP_ID, label: startLabel, active: true }, ...history].reverse(),
    }),
    [history, startLabel],
  );
  return (
    <ol className={styles.list} aria-label="History" data-testid="history-list">
      {rows.map((step) => {
        const isReachable = reachable.has(step.id);
        return (
          <li key={step.id || 'original'}>
            <button
              type="button"
              className={styles.step}
              aria-current={step.id === current ? 'step' : undefined}
              data-undone={!step.active || undefined}
              data-replaced={!isReachable || undefined}
              aria-disabled={!isReachable || undefined}
              disabled={isDisabled}
              title={isReachable ? undefined : 'Replaced by later edits'}
              onClick={() => {
                if (isReachable) onGoTo(step.id);
              }}
            >
              {step.label}
              {!step.active && <span className="sr-only">{isReachable ? ' (undone)' : ' (undone, replaced by later edits)'}</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
});
