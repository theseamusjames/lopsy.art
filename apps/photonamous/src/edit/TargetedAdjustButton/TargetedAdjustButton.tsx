import { useId } from 'react';
import { Crosshair } from 'lucide-react';
import styles from './TargetedAdjustButton.module.css';

export interface TargetedAdjustButtonProps {
  /** The section it adjusts ("Color by hue"): names the button. */
  readonly section: string;
  /** What a drag on the photo does and what does it by keyboard, for the title and screen readers. */
  readonly hint: string;
  readonly isOn: boolean;
  readonly isDisabled: boolean;
  readonly onToggle: () => void;
}

/**
 * A section heading's on-photo tool (Color by hue, Curves): pressed, a
 * press and drag on the photo adjusts the section; pressed again, or
 * Escape on the photo, ends it. A toggle, as the white-balance picker's
 * pipette is.
 */
export function TargetedAdjustButton({ section, hint, isOn, isDisabled, onToggle }: TargetedAdjustButtonProps) {
  const hintId = useId();
  return (
    <>
      <button
        type="button"
        className={styles.button}
        aria-label={`Adjust ${section} on the photo`}
        aria-describedby={hintId}
        aria-pressed={isOn}
        title={`Adjust ${section} on the photo: ${hint}`}
        disabled={isDisabled}
        onClick={(e) => {
          e.preventDefault();
          onToggle();
        }}
        data-testid="targeted-adjust-button"
      >
        <Crosshair size={14} aria-hidden />
      </button>
      <span id={hintId} className={styles.srOnly}>
        {hint}
      </span>
    </>
  );
}
