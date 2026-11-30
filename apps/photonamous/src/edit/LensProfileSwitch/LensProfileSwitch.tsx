import { useId } from 'react';
import type { LensCorrects } from '../../engine/lens';
import { lensNote, offersLensData } from './lens-note';
import styles from './LensProfileSwitch.module.css';

export interface LensProfileSwitchProps {
  /** The recipe's `lens.profile`. */
  readonly isOn: boolean;
  /**
   * What the photo's own lens data corrects (`PhotoInfo.lens`): null when it
   * carries none, undefined while the photo is not read yet.
   */
  readonly corrects: LensCorrects | null | undefined;
  /** As the section's sliders are (loading, Before, the section hidden). */
  readonly isDisabled: boolean;
  readonly onChange: (isOn: boolean) => void;
}

/**
 * The Lens section's "Use the photo’s lens data", with a line saying what
 * the data corrects. A photo without any shows it off and unavailable, and
 * says why; it stays focusable so the reason is heard. The recipe keeps its
 * value: the switch only shows it cannot apply to this photo.
 */
export function LensProfileSwitch({ isOn, corrects, isDisabled, onChange }: LensProfileSwitchProps) {
  const noteId = useId();
  const isKnown = corrects !== undefined;
  const isUnavailable = isKnown && !offersLensData(corrects);
  return (
    <div className={styles.row}>
      <label className={styles.option} data-unavailable={isUnavailable || undefined}>
        <input
          type="checkbox"
          checked={isOn && !isUnavailable}
          disabled={isDisabled}
          aria-disabled={isUnavailable || undefined}
          aria-describedby={isKnown ? noteId : undefined}
          // Unavailable, a press changes nothing: the box is controlled, so it shows `checked` again at once.
          onChange={(e) => {
            if (!isUnavailable) onChange(e.target.checked);
          }}
        />
        Use the photo’s lens data
      </label>
      {isKnown && (
        <p id={noteId} className={styles.note}>
          {lensNote(corrects)}
        </p>
      )}
    </div>
  );
}
