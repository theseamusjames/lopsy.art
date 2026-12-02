import { useEffect, useId, useRef } from 'react';
import type { LensCorrects, LensDataState } from '../../engine/lens';
import { lensNote, offersLensData } from './lens-note';
import styles from './LensProfileSwitch.module.css';

export interface LensProfileSwitchProps {
  /**
   * How much of the photo's lens data is in use (`lensDataState`): all of
   * it, none, or part, which is a photo left as it opened whose camera had
   * only some of the corrections on.
   */
  readonly state: LensDataState;
  /**
   * What the photo's own lens data corrects (`PhotoInfo.lens`): null when it
   * carries none, undefined while the photo is not read yet.
   */
  readonly corrects: LensCorrects | null | undefined;
  /**
   * The corrections the photo opened with (`PhotoInfo.lensOpens`), while
   * the switch is still as it opened; null or absent once it is set. The
   * line under the switch says so when that is not all of them.
   */
  readonly cameraHad?: LensCorrects | null;
  /** As the section's sliders are (loading, Before, the section hidden). */
  readonly isDisabled: boolean;
  readonly onChange: (isOn: boolean) => void;
}

/**
 * The Lens section's "Use the photo’s lens data", with a line saying what
 * the data corrects. Part of the data in use shows the box mixed, and a
 * press then turns all of it on. A photo without any shows it off and
 * unavailable, and says why; it stays focusable so the reason is heard. The
 * recipe keeps its value: the switch only shows it cannot apply to this
 * photo.
 */
export function LensProfileSwitch({ state, corrects, cameraHad, isDisabled, onChange }: LensProfileSwitchProps) {
  const noteId = useId();
  const box = useRef<HTMLInputElement>(null);
  const isKnown = corrects !== undefined;
  const isUnavailable = isKnown && !offersLensData(corrects);
  const isMixed = state === 'part' && !isUnavailable;
  // Mixed is a property of the element, not an attribute React sets.
  useEffect(() => {
    if (box.current) box.current.indeterminate = isMixed;
  }, [isMixed]);
  return (
    <div className={styles.row}>
      <label className={styles.option} data-unavailable={isUnavailable || undefined}>
        <input
          ref={box}
          type="checkbox"
          checked={state === 'on' && !isUnavailable}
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
          {lensNote(corrects, cameraHad)}
        </p>
      )}
    </div>
  );
}
