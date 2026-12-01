import { useId } from 'react';
import { Pipette } from 'lucide-react';
import styles from './FringePickButton.module.css';

export interface FringePickButtonProps {
  readonly isPicking: boolean;
  readonly isDisabled: boolean;
  readonly onToggle: () => void;
}

/**
 * Defringe's picker toggle: on, a click on a fringe in the photo sets the
 * hue of the band its colour belongs to. The hue sliders do the same by
 * keyboard.
 */
export function FringePickButton({ isPicking, isDisabled, onToggle }: FringePickButtonProps) {
  const hintId = useId();
  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.button}
        aria-pressed={isPicking}
        aria-describedby={hintId}
        disabled={isDisabled}
        title="Click a coloured fringe in the photo (Esc cancels)"
        onClick={(e) => {
          e.preventDefault();
          onToggle();
        }}
      >
        <Pipette size={14} aria-hidden />
        <span>Pick a fringe</span>
      </button>
      <span id={hintId} className={styles.srOnly}>
        Then click a purple or green fringe in the photo to set that colour&apos;s hue; Escape cancels. The hue sliders set it without the picker.
      </span>
    </div>
  );
}
