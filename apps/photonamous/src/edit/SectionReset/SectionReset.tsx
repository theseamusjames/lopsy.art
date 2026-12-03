import { RotateCcw } from 'lucide-react';
import styles from './SectionReset.module.css';

export interface SectionResetProps {
  /** The section it resets: named "Reset {title}". */
  readonly title: string;
  /** Its name and tooltip when it does something else ("Delete every spot fix"). */
  readonly label?: string;
  /** Off: the controls are, or there is nothing to reset. */
  readonly isDisabled: boolean;
  readonly onReset: () => void;
}

/** The Reset button in an Edit section's heading: a 24 px icon button, off when there is nothing to reset. */
export function SectionReset({ title, label = `Reset ${title}`, isDisabled, onReset }: SectionResetProps) {
  return (
    <button type="button" className={styles.reset} aria-label={label} title={label} disabled={isDisabled} onClick={onReset}>
      <RotateCcw size={14} aria-hidden />
    </button>
  );
}
